import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launchPackaged } from '../macos/scripts/packagedHarness.mjs';

const installation = process.argv[2];
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'onboarder-windows-'));
const root = path.join(temp, 'Project with spaces Ω');
await fs.mkdir(root);
await fs.writeFile(path.join(root, 'index.js'), 'export const answer = 42;');
const environment = { ...process.env, ONBOARDER_DESKTOP_TEST_HOME: path.join(temp, 'profile') };
const app = await launchPackaged(path.join(installation, 'runtime/Onboarder.exe'), [], environment);
try {
  // The public Rust launcher sends the project to the running desktop instance.
  const opened = app.waitForEvent('window');
  execFileSync(path.join(installation, 'Onboarder.exe'), [root], { timeout: 30000, env: environment });
  const page = await opened;
  await page.locator('body[data-ready="true"]').waitFor({ timeout: 60000 });
  assert.equal(await page.evaluate(() => window.onboarderDesktop.platform), 'win32');
  const openedPath = await page.evaluate(async () => (await window.onboarderDesktop.initial()).root);
  const expected = await fs.stat(root, { bigint: true });
  const actual = await fs.stat(openedPath, { bigint: true });
  assert.deepEqual([actual.dev, actual.ino], [expected.dev, expected.ino]);
  console.log('Rust launcher opened the selected Unicode project directory.');
  await page.locator('#workspaceNav:not([hidden])').waitFor({ timeout: 60000 });
  for (const view of ['explorer', 'graph', 'code', 'docs', 'intelligence', 'analysis', 'heatmap', 'insights', 'sbom', 'review', 'triage', 'diff', 'workflows', 'about']) {
    const tab = page.locator(`#viewTabs [data-view="${view}"]`);
    await tab.click();
    await page.waitForFunction(name => document.querySelector(`#viewTabs [data-view="${name}"]`).classList.contains('is-active'), view);
  }
  await page.locator('#terminalToggle').click();
  await page.getByRole('tab', { name: 'PowerShell', exact: true }).waitFor();
  await page.evaluate(() => {
    window.testTerminalOutput = {};
    window.onboarderDesktop.subscribe(event => {
      if (event.type === 'terminal-data') window.testTerminalOutput[event.id] = ((window.testTerminalOutput[event.id] || '') + event.data).slice(-32768);
    });
  });
  for (const [kind, command, expected] of [
    ['cmd', 'set /a 100019+72', '100091'],
    ['powershell', 'Write-Output (100020+73)', '100093'],
    ['bash', 'echo $((100021+74))', '100095'],
  ]) {
    await page.getByLabel('Shell profile').selectOption(kind);
    const previous = await page.locator('#terminalSurface [role=tabpanel]:visible').getAttribute('id');
    await page.locator('#newShellTerminal').click();
    await page.waitForFunction(old => {
      const pane = document.querySelector('#terminalSurface [role=tabpanel]:not([hidden])');
      return pane && pane.id !== old;
    }, previous);
    const pane = page.locator('#terminalSurface [role=tabpanel]:visible');
    const id = (await pane.getAttribute('id')).slice('terminal-'.length);
    // ConPTY requests the cursor position on startup; the real xterm UI
    // answers that handshake before the shell prints its first prompt.
    await page.waitForFunction(id => (window.testTerminalOutput[id] || '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').trim().length > 2, id);
    await pane.locator('.xterm-helper-textarea').focus();
    await page.keyboard.insertText(command);
    await page.keyboard.press('Enter');
    await page.waitForFunction(({ id, expected }) => window.testTerminalOutput[id]?.includes(expected), { id, expected });
    console.log(kind + ' passed through the terminal UI');
  }
  await page.locator('#newChatTerminal').click();
  await page.getByRole('tab', { name: 'Onboarder Chat', exact: true }).waitFor();
  const status = await page.evaluate(() => window.onboarderDesktop.update('status'));
  assert.equal(status.platform, 'windows-app');
  const key = 'https://fixture.invalid';
  await page.evaluate(async endpoint => {
    const host = window.onboarderDesktop;
    await host.credential('set', endpoint, 'fixture-only');
    if (await host.credential('get', endpoint) !== 'fixture-only') throw new Error('Credential round trip failed');
    await host.credential('delete', endpoint);
  }, key);
  console.log('Packaged project, terminals and encrypted credentials passed.');
} finally { await app.close(); }

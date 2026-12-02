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
  for (const [kind, command, result] of [
    ['cmd', 'set /a 100019+72', '100091'],
    ['powershell', 'Write-Output (100020+73)', '100093'],
    ['bash', 'echo $((100021+74))', '100095'],
  ]) {
    const output = await page.evaluate(async ({ kind, command, expected }) => {
      const host = window.onboarderDesktop;
      const { id } = await host.terminal('create', { kind, cols: 98, rows: 25 });
      let text = '';
      let unsubscribe;
      try {
        const received = new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error(kind + ' output: ' + text.slice(-1500))), 20000);
          unsubscribe = host.subscribe(event => {
            if (event.type !== 'terminal-data' || event.id !== id) return;
            text += event.data;
            if (text.includes(expected)) { clearTimeout(timeout); resolve(true); }
          });
        });
        await host.terminal('resize', { id, cols: 99, rows: 26 });
        await host.terminal('write', { id, data: command + '\r' });
        return await received;
      } finally { unsubscribe?.(); await host.terminal('close', { id }); }
    }, { kind, command, expected: result });
    assert.equal(output, true);
    console.log(kind + ' passed');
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

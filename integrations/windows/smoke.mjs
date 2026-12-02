import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launchPackaged } from '../macos/scripts/packagedHarness.mjs';

const installation = process.argv[2];
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'onboarder-windows-'));
const root = path.join(temp, 'Project with spaces Ω');
await fs.mkdir(root);
await fs.writeFile(path.join(root, 'index.js'), 'export const answer = 42;\nexport function greet() { return "hi"; }\n');

// Local HTTP Git repository fixture for testing Windows git clone & cancel.
const gitSource = path.join(temp, 'git-fixture');
await fs.mkdir(gitSource);
await fs.writeFile(path.join(gitSource, 'README.md'), '# Clone fixture\n');
execFileSync('git', ['init', '-q', gitSource]);
execFileSync('git', ['add', '.'], { cwd: gitSource });
execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'init'], { cwd: gitSource });
execFileSync('git', ['update-server-info'], { cwd: gitSource });

const gitServer = http.createServer(async (req, res) => {
  if (req.url.startsWith('/slow.git')) {
    await new Promise(resolve => setTimeout(resolve, 1200));
    res.writeHead(404);
    res.end();
    return;
  }
  const rel = new URL(req.url, 'http://127.0.0.1').pathname.replace(/^\/repo\.git/, '');
  const target = path.resolve(gitSource, '.git', '.' + rel);
  if (!target.startsWith(path.join(gitSource, '.git') + path.sep)) {
    res.writeHead(403);
    res.end();
    return;
  }
  try {
    const bytes = await fs.readFile(target);
    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    res.end(bytes);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise(resolve => gitServer.listen(0, '127.0.0.1', resolve));
const repoUrl = `http://127.0.0.1:${gitServer.address().port}/repo.git`;

const environment = { ...process.env, ONBOARDER_DESKTOP_TEST_HOME: path.join(temp, 'profile') };
const app = await launchPackaged(path.join(installation, 'runtime/Onboarder.exe'), [], environment);
const pageErrors = [];
try {
  // The public Rust launcher sends the project to the running desktop instance and exits cleanly.
  const opened = app.waitForEvent('window');
  execFileSync(path.join(installation, 'Onboarder.exe'), [root], { timeout: 30000, env: environment });
  const page = await opened;
  page.on('pageerror', err => pageErrors.push(err.message));
  await page.locator('body[data-ready="true"]').waitFor({ timeout: 60000 });
  assert.equal(await page.evaluate(() => window.onboarderDesktop.platform), 'win32');
  const openedPath = await page.evaluate(async () => (await window.onboarderDesktop.initial()).root);
  const expected = await fs.stat(root, { bigint: true });
  const actual = await fs.stat(openedPath, { bigint: true });
  assert.deepEqual([actual.dev, actual.ino], [expected.dev, expected.ino]);
  console.log('Rust launcher opened the selected Unicode project directory.');

  // Verify Windows titleBarOverlay styling reserves caption space and replaces Ctrl+K hint.
  const searchHint = await page.locator('.search-key-hint').textContent();
  assert.equal(searchHint, 'Ctrl+K');
  const titlebar = await page.locator('.topbar').evaluate(bar => ({
    overlayVisible: navigator.windowControlsOverlay?.visible,
    rightInset: parseFloat(getComputedStyle(bar).paddingRight),
  }));
  assert.equal(titlebar.overlayVisible, true);
  assert.ok(titlebar.rightInset > 80, 'Reserve room for Windows caption controls');
  await page.locator('#workspaceNav:not([hidden])').waitFor({ timeout: 60000 });

  for (const view of ['explorer', 'graph', 'code', 'docs', 'intelligence', 'analysis', 'heatmap', 'insights', 'sbom', 'review', 'triage', 'diff', 'workflows', 'about']) {
    const tab = page.locator(`#viewTabs [data-view="${view}"]`);
    await tab.click();
    await page.waitForFunction(name => document.querySelector(`#viewTabs [data-view="${name}"]`).classList.contains('is-active'), view);
  }

  // Test dynamic shell discovery + PowerShell, CMD, Git Bash + search + Job Object cleanup.
  const catalog = await page.evaluate(() => window.onboarderDesktop.terminal('profiles'));
  assert.ok(Array.isArray(catalog.profiles) && catalog.profiles.some(p => p.id === 'powershell' && p.available));
  assert.ok(catalog.profiles.some(p => p.id === 'cmd' && p.available));

  await page.locator('#terminalToggle').click();
  await page.getByRole('tab', { name: 'PowerShell', exact: true }).waitFor();
  await page.evaluate(() => {
    window.confirm = () => true;
    window.testTerminalOutput = {};
    window.onboarderDesktop.subscribe(event => {
      if (event.type === 'terminal-data') window.testTerminalOutput[event.id] = ((window.testTerminalOutput[event.id] || '') + event.data).slice(-32768);
    });
  });

  for (const [kind, command, expectedText] of [
    ['cmd', 'set /a 100019+72', '100091'],
    ['powershell', 'Write-Output (100020+73); Write-Output ("CLI_" + (onboarder --version))', '100093'],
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
    await page.waitForFunction(id => (window.testTerminalOutput[id] || '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').trim().length > 2, id);
    await pane.locator('.xterm-helper-textarea').focus();
    await page.keyboard.insertText(command);
    await page.keyboard.press('Enter');
    await page.waitForFunction(({ id, expectedText }) => window.testTerminalOutput[id]?.includes(expectedText), { id, expectedText });
    console.log(kind + ' passed through the terminal UI');
  }

  // Test in-terminal search bar.
  await page.locator('#terminalSearchToggle').click();
  await page.locator('#terminalSearchInput').fill('100095');
  await page.waitForFunction(() => /\d+ \/ \d+/.test(document.querySelector('#terminalSearchCount')?.textContent || ''));
  await page.locator('#terminalSearchClose').click();

  // Test clicking terminal-open-file event jumps directly to Code view.
  await page.evaluate(() => {
    document.dispatchEvent(new CustomEvent('terminal-open-file', { detail: { path: 'index.js', line: 2 } }));
  });
  await page.waitForFunction(() => document.querySelector('#viewTabs [data-view="code"]').classList.contains('is-active'));

  // Test Job Object process-tree cleanup when closing a terminal with a live child.
  await page.getByLabel('Shell profile').selectOption('powershell');
  const prevBusy = await page.locator('#terminalSurface [role=tabpanel]:visible').getAttribute('id');
  await page.locator('#newShellTerminal').click();
  await page.waitForFunction(old => {
    const pane = document.querySelector('#terminalSurface [role=tabpanel]:not([hidden])');
    return pane && pane.id !== old;
  }, prevBusy);
  const busyPane = page.locator('#terminalSurface [role=tabpanel]:visible');
  const busyId = (await busyPane.getAttribute('id')).slice('terminal-'.length);
  await page.waitForFunction(id => (window.testTerminalOutput[id] || '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').trim().length > 2, busyId);
  await busyPane.locator('.xterm-helper-textarea').focus();
  const markerPidFile = path.join(temp, 'child-pid.txt');
  await page.keyboard.insertText(`$p = Start-Process powershell.exe -ArgumentList '-NoLogo -NoProfile -Command Start-Sleep 60' -PassThru -WindowStyle Hidden; Set-Content -Path '${markerPidFile}' -Value $p.Id; Write-Output ('PID_READY_' + ($p.Id * 1) + '_DONE')`);
  await page.keyboard.press('Enter');
  await page.waitForFunction(id => /PID_READY_\d+_DONE/.test(window.testTerminalOutput[id] || ''), busyId);
  const childPid = Number((await fs.readFile(markerPidFile, 'utf8')).trim());
  assert.ok(childPid > 0);
  await page.locator(`#terminal-tab-${busyId}`).locator('..').locator('button[aria-label^="Close "]').click();
  await page.waitForFunction(id => !document.getElementById('terminal-' + id), busyId);
  const killDeadline = Date.now() + 4000;
  let alive = true;
  while (Date.now() < killDeadline) {
    try { process.kill(childPid, 0); alive = true; } catch { alive = false; break; }
    await page.waitForTimeout(150);
  }
  assert.equal(alive, false, `Expected Job Object to terminate child PID ${childPid} on tab close`);
  console.log('Win32 Job Object terminated terminal child process tree on tab close.');

  await page.locator('#newChatTerminal').click();
  await page.getByRole('tab', { name: 'Onboarder Chat', exact: true }).waitFor();

  // Exercise Git clone & cancel on Windows from Project Home.
  const existingHome = app.windows().find(w => w !== page);
  const homePromise = existingHome ? null : app.waitForEvent('window');
  await page.locator('#projectHomeBtn').click();
  const home = existingHome || await homePromise;
  await home.locator('#homeDropzone').waitFor();
  await home.locator('input[name="cloneStorage"][value="temporary"]').check();
  await home.locator('#gitInput').fill(repoUrl.replace('/repo.git', '/slow.git'));
  await home.locator('#gitForm').evaluate(f => f.requestSubmit());
  await home.locator('#projectLoading:not([hidden])').waitFor();
  await home.locator('#openingCancel').click();
  await home.locator('#projectLoading[hidden]').waitFor({ state: 'attached' });
  await home.locator('#landingError:not([hidden])').waitFor();
  assert.match(await home.locator('#landingError').textContent(), /cancelled/i);

  const clonedPromise = app.waitForEvent('window');
  await home.locator('#gitInput').fill(repoUrl);
  await home.locator('#gitForm').evaluate(f => f.requestSubmit());
  const clonedWin = await clonedPromise;
  await clonedWin.locator('#workspaceNav:not([hidden])').waitFor({ timeout: 60000 });
  const clonedInit = await clonedWin.evaluate(() => window.onboarderDesktop.initial());
  assert.equal(clonedInit.temporary, true);
  const clonedReadme = await fs.readFile(path.join(clonedInit.root, 'README.md'), 'utf8');
  assert.equal(clonedReadme.replace(/\r\n/g, '\n'), '# Clone fixture\n');
  console.log('Windows Git clone and cancel passed.');

  // Theme switching + credentials round-trip + updater platform check.
  await page.locator('#appearanceHeaderBtn').click();
  await page.locator('#uiSettingsDialog[open]').waitFor();
  await page.locator('#themeDark').check();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await page.locator('#themeLight').check();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await page.locator('#uiSettingsClose').click();

  // Produce a Store listing screenshot from the installed Windows app and its
  // synthetic repository. Keep developer paths and credentials out of the shot.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('#terminalClose').click();
  await page.locator('#viewTabs [data-view="explorer"]').click();
  await page.waitForFunction(() => document.querySelector('#canvasContent svg, #canvasContent .mm-cell'));
  const screenshotDir = path.resolve('integrations/windows/dist/qa/store');
  await fs.mkdir(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, 'onboarder-windows.png'), animations: 'disabled' });

  const status = await page.evaluate(() => window.onboarderDesktop.update('status'));
  assert.equal(status.platform, 'windows-app');
  const key = 'https://fixture.invalid';
  await page.evaluate(async endpoint => {
    const host = window.onboarderDesktop;
    await host.credential('set', endpoint, 'fixture-only');
    if (await host.credential('get', endpoint) !== 'fixture-only') throw new Error('Credential round trip failed');
    await host.credential('delete', endpoint);
  }, key);

  assert.deepEqual(pageErrors, []);
  console.log('Packaged project, advanced terminals, cloning, themes, and encrypted credentials passed.');
} finally {
  await app.close();
  await new Promise(resolve => gitServer.close(resolve));
  await fs.rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}

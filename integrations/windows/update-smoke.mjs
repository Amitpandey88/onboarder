import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launchPackaged } from '../macos/scripts/packagedHarness.mjs';

// End-to-end test of Channel 1 Windows in-app auto-update:
// 1. Copy installed v0.2.0 app into a writable folder with spaces.
// 2. Reject a tampered checksum without modifying v0.2.0.
// 3. Apply a genuine v0.2.1 Inno Setup upgrade via desktop.rs --apply-update.
// 4. Confirm the upgraded installation runs as v0.2.1 with preserved settings.
const baseInstall = process.argv[2];
const nextInstallerPath = process.argv[3];
const nextVersion = process.argv[4] || '0.2.1';

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'onboarder-win-update-'));
const installDir = path.join(temp, 'App With Spaces');
const profileDir = path.join(temp, 'profile');
await fs.cp(baseInstall, installDir, { recursive: true });

const installerBytes = await fs.readFile(nextInstallerPath);
const installerSha = createHash('sha256').update(installerBytes).digest('hex');
const installerName = path.basename(nextInstallerPath);

let tamper = true;
let port = 0;
const server = http.createServer((req, res) => {
  const base = `http://127.0.0.1:${port}`;
  if (req.url.startsWith('/releases')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify([{
      tag_name: `windows-v${nextVersion}`,
      draft: false,
      prerelease: true,
      html_url: `https://github.com/Amitpandey88/onboarder/releases/tag/windows-v${nextVersion}`,
      body: 'Automated Windows in-app auto-update check.',
      assets: [
        { name: installerName, browser_download_url: `${base}/download/${installerName}`, size: installerBytes.length },
        { name: 'SHA256SUMS', browser_download_url: `${base}/download/SHA256SUMS`, size: 128 },
      ],
    }]));
    return;
  }
  if (req.url === '/download/SHA256SUMS') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end(`${installerSha}  ${installerName}\n`);
    return;
  }
  if (req.url === `/download/${installerName}`) {
    const payload = tamper ? Buffer.from('MZ-tampered-bytes') : installerBytes;
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(payload.length) });
    res.end(payload);
    return;
  }
  res.writeHead(404);
  res.end();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
port = server.address().port;

const env = {
  ...process.env,
  ONBOARDER_DESKTOP_TEST_HOME: profileDir,
  ONBOARDER_DESKTOP_UPDATE_API_URL: `http://127.0.0.1:${port}/releases`,
};

async function cleanupInstalledProcesses() {
  const script = `
    Get-CimInstance Win32_Process | Where-Object {
      $_.ExecutablePath -and ($_.ExecutablePath -like '${installDir.replace(/'/g, "''")}*' -or $_.ExecutablePath -like '${profileDir.replace(/'/g, "''")}*')
    } | ForEach-Object {
      Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
    }
  `;
  try {
    execFileSync('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', script], { stdio: 'ignore', timeout: 15000 });
  } catch {}
}

let app;
try {
  console.log('Starting the installed desktop against the update fixture.');
  app = await launchPackaged(path.join(installDir, 'runtime/Onboarder.exe'), [], env);
  const page = await app.firstWindow();
  await page.locator('body[data-ready="true"]').waitFor({ timeout: 60000 });
  await page.locator('#updatePopup[open]').waitFor({ timeout: 20000 });
  await page.locator('#updatePopupDetails').click();
  await page.locator('#updateDrawer:not([hidden])').waitFor();

  const initialStatus = await page.evaluate(() => window.onboarderDesktop.update('status'));
  assert.equal(initialStatus.canAutoUpdate, true);

  // Set reduced motion preference to prove preferences survive upgrade.
  await page.evaluate(() => window.onboarderDesktop.preferences({ motion: 'reduced' }));

  // 1. Tampered payload must be rejected cleanly.
  await page.locator('#updateInstallBtn').click();
  await page.locator('#updateConsoleVerdict.is-err').waitFor({ timeout: 30000 });
  assert.match(await page.locator('#updateConsoleVerdict').textContent(), /checksum mismatch/i);
  tamper = false;
  console.log('Tampered Windows update rejected.');

  // 2. Valid payload downloads, verifies, and prepares Restart to Update.
  await page.locator('#updateInstallBtn').click();
  await page.locator('#updateRestartBtn:not([hidden])').waitFor({ timeout: 60000 });
  const readyStatus = await page.evaluate(() => window.onboarderDesktop.update('status'));
  assert.equal(readyStatus.updateReadyToRestart, true);
  assert.equal(readyStatus.pendingVersion, nextVersion);
  console.log('Verified fixture installer is ready to restart.');

  // 3. Trigger Restart Onboarder -> Electron exits, Rust helper upgrades to nextVersion and relaunches.
  const childExited = new Promise(resolve => app.process().once('exit', resolve));
  await page.locator('#updateRestartBtn').click();
  await Promise.race([childExited, new Promise((_, reject) => setTimeout(() => reject(new Error('Electron did not exit for update')), 20000))]);

  // Wait up to 90s for Inno silent upgrade to write build-info.json v0.2.1 and relaunch.
  const buildInfoPath = path.join(installDir, 'runtime/resources/workspace/build-info.json');
  const deadline = Date.now() + 90000;
  let upgradedVersion = '';
  while (Date.now() < deadline) {
    try {
      const info = JSON.parse(await fs.readFile(buildInfoPath, 'utf8'));
      if (info.version === nextVersion) {
        upgradedVersion = info.version;
        break;
      }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  assert.equal(upgradedVersion, nextVersion, `Expected upgraded build-info.json version ${nextVersion}`);

  // Clean up any auto-relaunched instance before opening CDP verification window on the upgraded app.
  await new Promise(resolve => setTimeout(resolve, 1500));
  await cleanupInstalledProcesses();

  const upgradedApp = await launchPackaged(path.join(installDir, 'runtime/Onboarder.exe'), [], {
    ...process.env,
    ONBOARDER_DESKTOP_TEST_HOME: profileDir,
  });
  try {
    const upgradedPage = await upgradedApp.firstWindow();
    await upgradedPage.locator('body[data-ready="true"]').waitFor({ timeout: 60000 });
    const postUpdate = await upgradedPage.evaluate(() => window.onboarderDesktop.initial());
    assert.equal(postUpdate.version, nextVersion);
    assert.equal(postUpdate.appearance.motion, 'reduced');
    console.log(`End-to-end Windows in-app auto-update passed (upgraded to v${nextVersion}, preferences preserved).`);
  } finally {
    await upgradedApp.close().catch(() => {});
  }
} finally {
  await app?.close().catch(() => {});
  await cleanupInstalledProcesses();
  await new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
  await fs.rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}

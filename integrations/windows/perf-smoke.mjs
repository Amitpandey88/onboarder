import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launchPackaged } from '../macos/scripts/packagedHarness.mjs';

const installation = process.argv[2];
const installerPath = process.argv[3];
const reportDir = process.argv[4] || path.resolve('integrations/windows/dist/qa');

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'onboarder-win-perf-'));
const repo = path.join(temp, 'perf-repo');
await fs.mkdir(repo);
const fileCount = 320;
for (let i = 0; i < fileCount; i++) {
  await fs.writeFile(
    path.join(repo, `module-${String(i).padStart(3, '0')}.js`),
    `export function fn${i}(x) { return x + ${i}; }\n`,
  );
}

const buildInfo = JSON.parse(
  await fs.readFile(path.join(installation, 'runtime/resources/workspace/build-info.json'), 'utf8'),
);
const installerStat = await fs.stat(installerPath);
const installerMB = Number((installerStat.size / (1024 * 1024)).toFixed(2));

async function countFiles(dir) {
  let count = 0;
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) count += await countFiles(path.join(dir, entry.name));
    else if (entry.isFile()) count++;
  }
  return count;
}

const installedFiles = await countFiles(installation);
assert.ok(buildInfo.excludedMapsOrDts >= 500, `Expected >=500 maps/d.ts excluded, got ${buildInfo.excludedMapsOrDts}`);
assert.ok(installerMB <= 172, `Installer size ${installerMB} MB exceeded ceiling (172 MB)`);

const env = {
  ...process.env,
  ONBOARDER_DESKTOP_TEST_HOME: path.join(temp, 'profile'),
};
const startMs = Date.now();
const app = await launchPackaged(path.join(installation, 'runtime/Onboarder.exe'), [`--project=${repo}`], env);
try {
  const page = await app.firstWindow();
  await page.locator('body[data-ready="true"]').waitFor({ timeout: 60000 });
  const coldStartMs = Date.now() - startMs;
  await page.locator('#workspaceNav:not([hidden])').waitFor({ timeout: 60000 });
  await page.locator('#projectLoading[hidden]').waitFor({ state: 'attached' });

  await page.locator('#viewTabs [data-view="code"]').click();
  try {
    await page.waitForFunction(() => window.monaco?.editor?.getModels().length > 0);
  } catch (error) {
    const diagnostic = await page.evaluate(() => ({
      loader: typeof window.require,
      codeNotice: document.querySelector('#codeAlt')?.textContent?.slice(0, 300),
    }));
    throw new Error('Packaged Monaco did not load: ' + JSON.stringify(diagnostic), { cause: error });
  }
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

  const frames = await page.evaluate(async () => {
    const durations = [];
    let prev = 0;
    const tree = document.querySelector('#fileTree');
    for (let i = 0; i < 90; i++) {
      const now = await new Promise(requestAnimationFrame);
      if (prev) durations.push(now - prev);
      prev = now;
      tree.scrollTop = i < 45 ? i * 14 : (90 - i) * 14;
    }
    durations.sort((a, b) => a - b);
    return {
      p50: Number(durations[Math.floor(durations.length * 0.5)].toFixed(2)),
      p95: Number(durations[Math.floor(durations.length * 0.95)].toFixed(2)),
    };
  });
  assert.ok(frames.p95 < 100, `UI frame p95 ${frames.p95}ms exceeded 100ms`);

  function totalWorkingSetMB() {
    const script = `
      $procs = Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${installation.replace(/'/g, "''")}*' }
      if (-not $procs) { 0; exit }
      $sum = 0
      foreach ($p in $procs) {
        $proc = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue
        if ($proc) { $sum += $proc.WorkingSet64 }
      }
      [math]::Round($sum / 1MB, 2)
    `;
    const out = execFileSync('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', script], { encoding: 'utf8' });
    return Number(out.trim()) || 0;
  }

  const idleRamMB = totalWorkingSetMB();
  await page.locator('#terminalToggle').click();
  await page.getByRole('tab', { name: 'PowerShell', exact: true }).waitFor();
  await page.locator('#newShellTerminal').click();
  await page.waitForFunction(() => document.querySelectorAll('#terminalTabs [role=tab]').length === 2);
  await page.locator('#newShellTerminal').click();
  await page.waitForFunction(() => document.querySelectorAll('#terminalTabs [role=tab]').length === 3);
  const threeTerminalsRamMB = totalWorkingSetMB();

  await fs.mkdir(reportDir, { recursive: true });
  const report = {
    version: buildInfo.version,
    arch: buildInfo.arch,
    installerBytes: installerStat.size,
    installerMB,
    installedFiles,
    coreFilesCopied: buildInfo.coreFilesCopied,
    excludedMapsOrDts: buildInfo.excludedMapsOrDts,
    coldStartMs,
    frames,
    idleRamMB,
    threeTerminalsRamMB,
  };
  await fs.writeFile(path.join(reportDir, 'perf-report.json'), JSON.stringify(report, null, 2));
  console.log('Performance report:', JSON.stringify(report, null, 2));
} finally {
  await app.close();
  await fs.rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}

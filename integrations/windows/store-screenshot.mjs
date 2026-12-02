import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged } from '../macos/scripts/packagedHarness.mjs';

const installDir = process.argv[2];
const customProject = process.argv[3] ? path.resolve(process.argv[3]) : null;
const outRoot = process.argv[4] ? path.resolve(process.argv[4]) : path.resolve('integrations/windows/dist/qa');

const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'onboarder-store-'));
let project = customProject;
if (!project) {
  project = path.join(fixture, 'Atlas Notes');
  const files = {
    'src/app.ts': "import { createNotebook } from './notebooks';\nimport { renderNotes } from './view';\nrenderNotes(createNotebook());\n",
    'src/notebooks.ts': "import { readNotes } from './storage';\nimport { findNotes } from './search';\nexport function createNotebook() { return findNotes(readNotes(), 'atlas'); }\n",
    'src/storage.ts': "export const readNotes = () => [{ title: 'Atlas', body: 'Plan the next field trip' }];\n",
    'src/search.ts': "export function findNotes(notes: {title: string}[], query: string) { return notes.filter(n => n.title.toLowerCase().includes(query)); }\n",
    'src/view.ts': "export const renderNotes = (notes: unknown[]) => console.log(notes);\n",
    'README.md': '# Atlas Notes\n\nA small local notebook for the Onboarder Store screenshot.\n',
  };
  await fs.mkdir(path.join(project, 'src'), { recursive: true });
  for (const [name, source] of Object.entries(files)) {
    await fs.writeFile(path.join(project, name), source);
  }
}

async function capturePng(devtools, destination) {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  const { data } = await devtools.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const image = Buffer.from(data, 'base64');
  assert.ok(image.readUInt32BE(16) >= 1366 && image.readUInt32BE(20) >= 768, `Screenshot too small: ${destination}`);
  await fs.writeFile(destination, image);
}

const app = await launchPackaged(path.join(installDir, 'runtime/Onboarder.exe'), [`--project=${project}`], {
  ...process.env,
  ONBOARDER_DESKTOP_TEST_HOME: path.join(fixture, 'profile'),
});
try {
  const page = await app.firstWindow();
  await page.locator('#workspaceNav:not([hidden])').waitFor({ timeout: 60000 });
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await page.waitForFunction(() => Boolean(document.querySelector('#canvasContent svg, #canvasContent .mm-cell')));
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

  const layout = await page.evaluate(() => {
    const brand = document.querySelector('.brand')?.getBoundingClientRect();
    const home = document.querySelector('#projectHomeBtn')?.getBoundingClientRect();
    const right = document.querySelector('.topbar-right')?.getBoundingClientRect();
    const firstRightBtn = document.querySelector('#appearanceHeaderBtn')?.getBoundingClientRect();
    const bar = document.querySelector('.topbar');
    return {
      brandRight: brand?.right ?? 0,
      homeRight: home?.right ?? 0,
      rightLeft: right?.left ?? 0,
      settingsLeft: firstRightBtn?.left ?? 0,
      paddingRight: bar ? parseFloat(getComputedStyle(bar).paddingRight) : 0,
    };
  });
  assert.ok(layout.brandRight <= layout.rightLeft + 1, `Topbar brand overlapped right controls: ${JSON.stringify(layout)}`);
  assert.ok(layout.homeRight <= layout.settingsLeft + 1, `Home button overlapped Settings: ${JSON.stringify(layout)}`);
  assert.ok(layout.paddingRight >= 120 && layout.paddingRight <= 220, `Unexpected Win32 titlebar inset: ${JSON.stringify(layout)}`);

  // 1. Official 1440x900 Light Explore Store screenshot + gallery copy.
  const storeShot = path.join(outRoot, 'store/onboarder-windows.png');
  const shotsDir = path.join(outRoot, 'screenshots');
  await capturePng(devtools, storeShot);
  await fs.mkdir(shotsDir, { recursive: true });
  await fs.copyFile(storeShot, path.join(shotsDir, '01-explore-light.png'));

  // 2. Integrated PowerShell terminal in Windows workspace.
  await page.evaluate(() => {
    window.__shotTermOut = '';
    window.onboarderDesktop.subscribe(event => {
      if (event.type === 'terminal-data') window.__shotTermOut += event.data;
    });
  });
  await page.locator('#terminalToggle').click();
  await page.getByRole('tab', { name: 'PowerShell', exact: true }).waitFor();
  const pane = page.locator('#terminalSurface [role=tabpanel]:visible');
  await page.waitForFunction(() => {
    const clean = (window.__shotTermOut || '')
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
      .replace(/\r/g, '')
      .trimEnd();
    return clean.endsWith('>');
  }, null, { timeout: 30000 });
  await pane.locator('.xterm-screen').click();
  await pane.locator('.xterm-helper-textarea').focus();
  await page.keyboard.insertText("Get-ChildItem -Name; Write-Output ('READY_' + (100020 + 73))");
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    () => (window.__shotTermOut || '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').includes('READY_100093'),
    null,
    { timeout: 30000 }
  );
  await page.waitForTimeout(300);
  await capturePng(devtools, path.join(shotsDir, '02-terminal-powershell.png'));
  await page.locator('#terminalToggle').click();

  // 3. Dark theme (#211e19) + Monaco Code view.
  await page.locator('#viewTabs [data-view="code"]').click();
  await page.waitForFunction(() => window.monaco?.editor?.getModels().length > 0, null, { timeout: 60000 });
  await page.locator('#appearanceHeaderBtn').click();
  await page.locator('#uiSettingsDialog[open]').waitFor();
  await page.locator('#themeDark').check();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await page.locator('#uiSettingsClose').click();
  await page.waitForTimeout(300);
  await capturePng(devtools, path.join(shotsDir, '03-code-dark.png'));

  // 4. Settings dialog in Light theme.
  await page.locator('#appearanceHeaderBtn').click();
  await page.locator('#uiSettingsDialog[open]').waitFor();
  await page.locator('#themeLight').check();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await capturePng(devtools, path.join(shotsDir, '04-settings-light.png'));
  await page.locator('#uiSettingsClose').click();
} finally {
  await app.close();
  await fs.rm(fixture, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}

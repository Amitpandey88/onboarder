import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(new URL('../macos/package.json', import.meta.url))('playwright');
const home = await fs.mkdtemp(path.join(os.tmpdir(), 'onboarder-web-'));
const root = path.join(home, 'Web fixture Ω');
await fs.mkdir(root);
await fs.writeFile(path.join(root, 'hello.ts'), 'export const greeting = "hello";');
const config = path.join(home, 'settings.json');
const probe = net.createServer();
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
await fs.writeFile(config, JSON.stringify({ host: '127.0.0.1', port, updateCheck: false }));
const workspace = path.join(process.argv[2], 'runtime/resources/workspace');
const server = spawn(path.join(workspace, 'desktop-bin/onboarder.exe'), ['web', '--non-interactive', '--config', config], {
  windowsHide: true, stdio: 'inherit',
});
let browser;
try {
  const url = 'http://127.0.0.1:' + port;
  const timeout = Date.now() + 30000;
  while (!(await fetch(url).then(r => r.ok).catch(() => false))) {
    if (Date.now() > timeout || server.exitCode !== null) throw new Error('Installed web server did not start');
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage();
  await page.goto(url);
  await page.locator('#pathInput').fill(root);
  await page.locator('#pathForm').evaluate(form => form.requestSubmit());
  await page.locator('#workspaceNav:not([hidden])').waitFor();
  assert.equal(await page.evaluate(() => typeof window.onboarderDesktop), 'undefined');
  assert.equal(await page.locator('#terminalToggle').isVisible(), false);
  console.log('The installed standalone web workspace scanned the local fixture in Edge.');
} finally {
  await browser?.close();
  if (server.exitCode === null) await new Promise(resolve => spawn(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/pid', String(server.pid), '/t', '/f']).once('close', resolve));
}

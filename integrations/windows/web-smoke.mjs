import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(new URL('../macos/package.json', import.meta.url))('playwright');
const installation = process.argv[2];

async function reservePort() {
  const probe = net.createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  return port;
}

async function waitForServer(url, proc) {
  const deadline = Date.now() + 30000;
  while (!(await fetch(url).then(r => r.ok).catch(() => false))) {
    if (Date.now() > deadline || proc.exitCode !== null) {
      throw new Error(`Web server at ${url} did not start (exit=${proc.exitCode})`);
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
}

async function killTree(pid) {
  if (!pid) return;
  await new Promise(resolve => {
    const killer = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/taskkill.exe'), ['/pid', String(pid), '/t', '/f'], {
      windowsHide: true,
      stdio: 'ignore',
    });
    killer.once('close', resolve);
    killer.once('error', resolve);
  });
}

const home = await fs.mkdtemp(path.join(os.tmpdir(), 'onboarder-web-'));
const root = path.join(home, 'Web fixture Ω');
await fs.mkdir(root);
await fs.writeFile(path.join(root, 'hello.ts'), 'export const greeting = "hello";\n');

const port1 = await reservePort();
const config1 = path.join(home, 'settings1.json');
await fs.writeFile(config1, JSON.stringify({ host: '127.0.0.1', port: port1, updateCheck: false }));

const cliExe = path.join(installation, 'runtime/resources/workspace/desktop-bin/onboarder.exe');
const trayExe = path.join(installation, 'onboarder-web.exe');

// 1. Test CLI web entry in Edge, verifying ZERO 404 requests (e.g. /desktop/terminal.css).
const server1 = spawn(cliExe, ['web', '--non-interactive', '--config', config1], {
  windowsHide: true,
  stdio: 'inherit',
});
let browser;
try {
  const url1 = `http://127.0.0.1:${port1}`;
  await waitForServer(url1, server1);
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage();
  const badResponses = [];
  const pageErrors = [];
  page.on('response', res => { if (res.status() >= 400) badResponses.push(`${res.status()} ${res.url()}`); });
  page.on('pageerror', err => pageErrors.push(err.message));
  await page.goto(url1);
  await page.locator('#pathInput').fill(root);
  await page.locator('#pathForm').evaluate(form => form.requestSubmit());
  await page.locator('#workspaceNav:not([hidden])').waitFor();
  assert.equal(await page.evaluate(() => typeof window.onboarderDesktop), 'undefined');
  assert.equal(await page.locator('#terminalToggle').isVisible(), false);
  assert.equal(await page.locator('.search-key-hint').textContent(), 'Ctrl+K');
  assert.deepEqual(badResponses, [], `Unexpected HTTP >=400 responses in standalone web mode: ${badResponses.join(', ')}`);
  assert.deepEqual(pageErrors, []);
  console.log('Standalone web workspace via CLI passed in Edge with zero 404s.');
} finally {
  await browser?.close();
  if (server1.exitCode === null) await killTree(server1.pid);
}

// 2. Test console-free Rust onboarder-web.exe launcher.
const port2 = await reservePort();
const config2 = path.join(home, 'settings2.json');
await fs.writeFile(config2, JSON.stringify({ host: '127.0.0.1', port: port2, updateCheck: false }));
const trayServer = spawn(trayExe, ['--no-open', '--no-tray', '--config', config2], {
  windowsHide: true,
  stdio: 'ignore',
});
try {
  const url2 = `http://127.0.0.1:${port2}`;
  await waitForServer(url2, trayServer);
  const res = await fetch(url2);
  assert.equal(res.ok, true);
  console.log('Console-free Rust onboarder-web.exe launcher passed.');
} finally {
  if (trayServer.exitCode === null) await killTree(trayServer.pid);
  await fs.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}

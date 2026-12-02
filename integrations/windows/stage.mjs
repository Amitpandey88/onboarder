import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(here, '../..');
const desktop = path.join(project, 'integrations/macos');
const requireDesktop = createRequire(path.join(desktop, 'package.json'));
const workspace = path.join(here, 'dist/workspace');
const runtime = path.dirname(process.execPath);
const copy = async (source, name) => {
  const destination = path.join(workspace, name);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.cp(source, destination, { recursive: true });
};

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Use the Windows x64 build job.');
await fs.mkdir(workspace, { recursive: true });
const npm = path.join(runtime, 'node_modules/npm/bin/npm-cli.js');
const packlist = JSON.parse(execFileSync(process.execPath, [npm, 'pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: project, encoding: 'utf8', maxBuffer: 8 << 20 }));
for (const entry of (Array.isArray(packlist) ? packlist[0] : Object.values(packlist)[0]).files) {
  if (path.isAbsolute(entry.path) || entry.path.split(/[\\/]/).includes('..')) throw new Error('Invalid core package path.');
  await copy(path.join(project, entry.path), path.join('core', entry.path));
}
for (const name of ['node.exe', 'npm.cmd', 'npx.cmd', 'node_modules/npm']) await copy(path.join(runtime, name), path.join('node', name));
for (const name of ['LICENSE', 'LICENSE.txt']) {
  const source = path.join(runtime, name);
  if (await fs.stat(source).catch(() => null)) { await copy(source, 'licenses/node.txt'); break; }
}
for (const name of ['backend.mjs', 'clones.mjs', 'policy.mjs']) await copy(path.join(desktop, 'src', name), path.join('backend', name));
await copy(path.join(here, 'browser.mjs'), 'browser.mjs');
await copy(path.join(here, 'terminal.mjs'), 'backend/windows-terminal.mjs');
await copy(path.join(here, 'target/release/terminal.exe'), 'terminal.exe');
for (const name of ['onboarder', 'codebase-onboarder']) await copy(path.join(here, 'target/release/onboarder.exe'), 'desktop-bin/' + name + '.exe');
const { build } = requireDesktop('esbuild');
await build({ entryPoints: [path.join(desktop, 'src/terminal.ts')], bundle: true, format: 'esm', platform: 'browser', target: 'es2022', outfile: path.join(workspace, 'desktop/terminal.js'), minify: true, legalComments: 'linked' });
const html = path.join(workspace, 'core/public/index.html');
await fs.writeFile(html, (await fs.readFile(html, 'utf8')).replace('</head>', '<link rel="stylesheet" href="/desktop/terminal.css"></head>').replace('⌘K', 'Ctrl+K'));
for (const name of ['@xterm/xterm', '@xterm/addon-fit']) {
  const dir = path.join(desktop, 'node_modules', name);
  const license = (await fs.readdir(dir)).find(f => /^licen[cs]e/i.test(f));
  await copy(path.join(dir, license), 'licenses/' + name.replace('/', '-') + '.txt');
}

const cargo = JSON.parse(execFileSync('cargo', ['metadata', '--locked', '--offline', '--format-version', '1', '--filter-platform', 'x86_64-pc-windows-msvc'], { cwd: here, encoding: 'utf8' }));
for (const pkg of cargo.packages.filter(pkg => pkg.source)) {
  const dir = path.dirname(pkg.manifest_path);
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.isFile() && /^(licen[cs]e|copying|notice)(?:[-._]|$)/i.test(entry.name)) {
      await copy(path.join(dir, entry.name), path.join('licenses/rust', pkg.name + '-' + pkg.version, entry.name));
    }
  }
}

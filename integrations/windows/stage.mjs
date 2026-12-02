import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(here, '../..');
const desktop = path.join(project, 'integrations/macos');
const requireDesktop = createRequire(path.join(desktop, 'package.json'));

const args = process.argv.slice(2);
const argValue = prefix => args.find(a => a.startsWith(prefix))?.slice(prefix.length) || null;
const targetArch = argValue('--arch=') || process.arch;
const NODE_VERSION = '24.20.0';
const NODE_WIN_SHA256 = {
  x64: '6cac9ffbca8f6a47091e4b5c772e0606049c3871cb67d900c0cedde630e545ba',
  arm64: '31c6799744de8a54601643098040c68c3697e56c94e407d61d0e5fa5f34191d7',
};
if (!NODE_WIN_SHA256[targetArch]) {
  throw new Error(`Unsupported Windows architecture: ${targetArch}`);
}

const config = JSON.parse(await fs.readFile(path.join(here, 'version.json'), 'utf8'));
const version = argValue('--version=') || config.version;
const targetTriple = targetArch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc';
const workspace = path.join(here, 'dist/workspace');

const copy = async (source, name) => {
  const destination = path.join(workspace, name);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.cp(source, destination, { recursive: true });
};

async function resolveNodeRuntime() {
  if (targetArch === process.arch) return path.dirname(process.execPath);
  const cacheDir = path.join(here, 'dist/.cache');
  const zipName = `node-v${NODE_VERSION}-win-${targetArch}.zip`;
  const zipPath = path.join(cacheDir, zipName);
  const extractDir = path.join(cacheDir, `node-v${NODE_VERSION}-win-${targetArch}`);
  await fs.mkdir(cacheDir, { recursive: true });
  let bytes = await fs.readFile(zipPath).catch(() => null);
  if (!bytes) {
    const res = await fetch(`https://nodejs.org/dist/v${NODE_VERSION}/${zipName}`, {
      signal: AbortSignal.timeout(120000),
      redirect: 'error',
    });
    if (!res.ok) throw new Error(`Could not download ${zipName}: HTTP ${res.status}`);
    bytes = Buffer.from(await res.arrayBuffer());
    await fs.writeFile(zipPath, bytes);
  }
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== NODE_WIN_SHA256[targetArch]) {
    await fs.rm(zipPath, { force: true });
    throw new Error(`Node archive checksum mismatch for ${zipName}`);
  }
  await fs.rm(extractDir, { recursive: true, force: true });
  const tarExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  execFileSync(tarExe, ['-xf', zipPath, '-C', cacheDir], { stdio: 'inherit' });
  await fs.stat(path.join(extractDir, 'node.exe'));
  return extractDir;
}

function resolveRustReleaseDir() {
  const targeted = path.join(here, 'target', targetTriple, 'release');
  const plain = path.join(here, 'target/release');
  return fs.stat(path.join(targeted, 'desktop.exe')).then(() => targeted, () => plain);
}

if (process.platform !== 'win32') throw new Error('Run Windows staging on a Windows build runner.');

await fs.rm(workspace, { recursive: true, force: true });
await fs.mkdir(workspace, { recursive: true });

const runtime = await resolveNodeRuntime();
const rustRelease = await resolveRustReleaseDir();
const npm = path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
const packlist = JSON.parse(execFileSync(process.execPath, [npm, 'pack', '--dry-run', '--json', '--ignore-scripts'], {
  cwd: project,
  encoding: 'utf8',
  maxBuffer: 8 << 20,
}));
const packFiles = (Array.isArray(packlist) ? packlist[0] : Object.values(packlist)[0]).files;
let coreFilesCopied = 0;
let excludedMapsOrDts = 0;

for (const entry of packFiles) {
  if (path.isAbsolute(entry.path) || entry.path.split(/[\\/]/).includes('..')) {
    throw new Error('Invalid core package path.');
  }
  // Drop TypeScript declarations and source maps (~530 files, ~4.9 MB) from runtime bundle.
  if (entry.path.endsWith('.map') || entry.path.endsWith('.d.ts')) {
    excludedMapsOrDts++;
    continue;
  }
  await copy(path.join(project, entry.path), path.join('core', entry.path));
  coreFilesCopied++;
}

for (const name of ['node.exe', 'npm.cmd', 'npx.cmd', 'node_modules/npm']) {
  await copy(path.join(runtime, name), path.join('node', name));
}
for (const name of ['LICENSE', 'LICENSE.txt']) {
  const source = path.join(runtime, name);
  if (await fs.stat(source).catch(() => null)) {
    await copy(source, 'licenses/node.txt');
    break;
  }
}

for (const name of ['backend.mjs', 'clones.mjs', 'policy.mjs']) {
  await copy(path.join(desktop, 'src', name), path.join('backend', name));
}
await copy(path.join(here, 'browser.mjs'), 'browser.mjs');
await copy(path.join(here, 'terminal.mjs'), 'backend/windows-terminal.mjs');
await copy(path.join(rustRelease, 'terminal.exe'), 'terminal.exe');
for (const name of ['onboarder', 'codebase-onboarder']) {
  await copy(path.join(rustRelease, 'onboarder.exe'), 'desktop-bin/' + name + '.exe');
}

const { build } = requireDesktop('esbuild');
await build({
  entryPoints: [path.join(desktop, 'src/terminal.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  outfile: path.join(workspace, 'desktop/terminal.js'),
  minify: true,
  legalComments: 'linked',
});

for (const name of ['@xterm/xterm', '@xterm/addon-fit']) {
  const dir = path.join(desktop, 'node_modules', name);
  const license = (await fs.readdir(dir)).find(f => /^licen[cs]e/i.test(f));
  await copy(path.join(dir, license), 'licenses/' + name.replace('/', '-') + '.txt');
}

const cargo = JSON.parse(execFileSync('cargo', [
  'metadata', '--locked', '--offline', '--format-version', '1', '--filter-platform', targetTriple,
], { cwd: here, encoding: 'utf8' }));
for (const pkg of cargo.packages.filter(pkg => pkg.source)) {
  const dir = path.dirname(pkg.manifest_path);
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.isFile() && /^(licen[cs]e|copying|notice)(?:[-._]|$)/i.test(entry.name)) {
      await copy(path.join(dir, entry.name), path.join('licenses/rust', pkg.name + '-' + pkg.version, entry.name));
    }
  }
}

const corePkg = JSON.parse(await fs.readFile(path.join(project, 'package.json'), 'utf8'));
const macPkg = JSON.parse(await fs.readFile(path.join(desktop, 'package.json'), 'utf8'));
await fs.writeFile(path.join(workspace, 'build-info.json'), JSON.stringify({
  version,
  channel: config.channel,
  coreVersion: corePkg.version,
  arch: targetArch,
  nodeVersion: NODE_VERSION,
  electronVersion: macPkg.devDependencies.electron,
  coreFilesCopied,
  excludedMapsOrDts,
  store: config.store,
}, null, 2));

const sbom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  version: 1,
  metadata: {
    component: { type: 'application', name: config.productName, version },
  },
  components: [
    { type: 'runtime', name: 'nodejs', version: NODE_VERSION },
    { type: 'framework', name: 'electron', version: macPkg.devDependencies.electron },
    ...cargo.packages.map(p => ({
      type: 'library',
      name: p.name,
      version: p.version,
      license: p.license || undefined,
    })),
  ],
};
await fs.writeFile(path.join(here, 'dist/sbom.json'), JSON.stringify(sbom, null, 2));
console.log(`Staged Windows ${targetArch} workspace v${version} (${coreFilesCopied} core files, skipped ${excludedMapsOrDts} maps/d.ts).`);

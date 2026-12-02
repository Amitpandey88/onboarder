import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const argValue = prefix => args.find(a => a.startsWith(prefix))?.slice(prefix.length) || null;
const arch = argValue('--arch=') || process.arch;
const triple = arch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc';
const config = JSON.parse(await fs.readFile(path.join(here, 'version.json'), 'utf8'));
const version = argValue('--version=') || config.version;

function findSdkTool(name) {
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const kits = path.join(pf86, 'Windows Kits', '10', 'bin');
  const host = process.arch === 'arm64' ? 'arm64' : 'x64';
  return fs.readdir(kits).then(async entries => {
    const sorted = entries.filter(e => /^\d+\./.test(e)).sort().reverse();
    for (const ver of sorted) {
      const candidate = path.join(kits, ver, host, name);
      if (await fs.stat(candidate).then(s => s.isFile(), () => false)) return candidate;
    }
    throw new Error(`Windows SDK tool ${name} was not found under ${kits}`);
  });
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const makeappx = await findSdkTool('makeappx.exe');
const unpackedSource = path.join(here, 'dist/renderer', arch === 'arm64' ? 'win-arm64-unpacked' : 'win-unpacked');
const rustRelease = await fs.stat(path.join(here, 'target', triple, 'release/onboarder-web.exe'))
  .then(() => path.join(here, 'target', triple, 'release'), () => path.join(here, 'target/release'));

const stageDir = path.join(here, 'dist/msix-stage', arch);
await fs.rm(stageDir, { recursive: true, force: true });
await fs.mkdir(path.join(stageDir, 'runtime'), { recursive: true });
await fs.mkdir(path.join(stageDir, 'assets'), { recursive: true });
await fs.cp(unpackedSource, path.join(stageDir, 'runtime'), { recursive: true });
await fs.copyFile(path.join(rustRelease, 'onboarder-web.exe'), path.join(stageDir, 'onboarder-web.exe'));
await fs.cp(path.join(here, 'dist/msix-assets'), path.join(stageDir, 'assets'), { recursive: true });

const [maj = '0', min = '0', pat = '0'] = version.split('-')[0].split('.');
const manifest = `<?xml version="1.0" encoding="utf-8"?>
<Package
  xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:uap5="http://schemas.microsoft.com/appx/manifest/uap/windows10/5"
  xmlns:uap10="http://schemas.microsoft.com/appx/manifest/uap/windows10/10"
  xmlns:desktop4="http://schemas.microsoft.com/appx/manifest/desktop/windows10/4"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap uap5 uap10 desktop4 rescap">
  <Identity
    Name="${escapeXml(config.store.identityName)}"
    Publisher="${escapeXml(config.store.publisher)}"
    Version="${maj}.${min}.${pat}.0"
    ProcessorArchitecture="${arch}" />
  <Properties>
    <DisplayName>${escapeXml(config.productName)}</DisplayName>
    <PublisherDisplayName>${escapeXml(config.store.publisherDisplayName)}</PublisherDisplayName>
    <Logo>assets\\StoreLogo.png</Logo>
  </Properties>
  <Resources>
    <Resource Language="en-us" />
  </Resources>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0" />
  </Dependencies>
  <Capabilities>
    <rescap:Capability Name="runFullTrust" />
  </Capabilities>
  <Applications>
    <Application
      Id="Onboarder"
      Executable="runtime\\Onboarder.exe"
      EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements
        DisplayName="Onboarder"
        Description="Explore repository maps, review changes, and work with integrated Windows terminals."
        BackgroundColor="transparent"
        Square150x150Logo="assets\\Square150x150Logo.png"
        Square44x44Logo="assets\\Square44x44Logo.png">
        <uap:DefaultTile Wide310x150Logo="assets\\Wide310x150Logo.png" />
      </uap:VisualElements>
    </Application>
    <Application
      Id="OnboarderWeb"
      Executable="onboarder-web.exe"
      EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements
        DisplayName="Onboarder Web"
        Description="Open the standalone Onboarder browser workspace."
        BackgroundColor="transparent"
        Square150x150Logo="assets\\Square150x150Logo.png"
        Square44x44Logo="assets\\Square44x44Logo.png" />
    </Application>
    <Application
      Id="OnboarderCli"
      Executable="runtime\\resources\\workspace\\desktop-bin\\onboarder.exe"
      EntryPoint="Windows.FullTrustApplication"
      desktop4:Subsystem="console"
      desktop4:SupportsMultipleInstances="true">
      <uap:VisualElements
        AppListEntry="none"
        DisplayName="Onboarder CLI"
        Description="Onboarder command-line interface"
        BackgroundColor="transparent"
        Square150x150Logo="assets\\Square150x150Logo.png"
        Square44x44Logo="assets\\Square44x44Logo.png" />
      <Extensions>
        <uap5:Extension Category="windows.appExecutionAlias">
          <uap5:AppExecutionAlias desktop4:Subsystem="console">
            <uap5:ExecutionAlias Alias="onboarder.exe" />
            <uap5:ExecutionAlias Alias="codebase-onboarder.exe" />
          </uap5:AppExecutionAlias>
        </uap5:Extension>
      </Extensions>
    </Application>
  </Applications>
</Package>
`;
await fs.writeFile(path.join(stageDir, 'AppxManifest.xml'), manifest, 'utf8');

const msixDir = path.join(here, 'dist/msix');
await fs.mkdir(msixDir, { recursive: true });
const outFile = path.join(msixDir, `Onboarder-${version}-${arch}.msix`);
await fs.rm(outFile, { force: true });
execFileSync(makeappx, ['pack', '/o', '/d', stageDir, '/p', outFile], { stdio: 'inherit' });

const sha = createHash('sha256').update(await fs.readFile(outFile)).digest('hex');
await fs.writeFile(path.join(msixDir, 'SHA256SUMS'), `${sha}  ${path.basename(outFile)}\n`);
console.log(`Built ${path.basename(outFile)} (${sha})`);

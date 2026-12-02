$ErrorActionPreference = 'Stop'

$winDir = $PSScriptRoot
$versionInfo = Get-Content (Join-Path $winDir 'version.json') -Raw | ConvertFrom-Json
$version = $versionInfo.version

# 1. Static CRT verification: zero VCRUNTIME/MSVCP/UCRT dynamic DLL dependencies on Rust binaries.
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$vsPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
$dumpbin = Get-ChildItem (Join-Path $vsPath 'VC\Tools\MSVC\*\bin\Hostx64\x64\dumpbin.exe') | Select-Object -First 1 -ExpandProperty FullName
if (-not $dumpbin) { throw 'dumpbin.exe was not found for static CRT verification.' }

foreach ($exe in @('desktop.exe', 'onboarder.exe', 'terminal.exe', 'onboarder-web.exe')) {
  $target = Join-Path $winDir "target\release\$exe"
  $deps = (& $dumpbin /dependents $target) | Out-String
  Write-Host "=== Dependents for $exe ==="
  Write-Host $deps
  if ($deps -match '(?i)(VCRUNTIME\d+|MSVCP\d+|ucrtbase|api-ms-win-crt)') {
    throw "$exe dynamically depends on an MSVC/UCRT runtime DLL. Check +crt-static configuration."
  }
}

# 2. Windows Defender scan gate across binaries, unpacked Electron runtime, Inno installer, and MSIX.
$mp = Join-Path $env:ProgramFiles 'Windows Defender\MpCmdRun.exe'
if (Test-Path $mp) {
  try { Update-MpSignature -ErrorAction SilentlyContinue | Out-Null } catch {}
  foreach ($scanTarget in @(
    (Join-Path $winDir 'target\release'),
    (Join-Path $winDir 'dist\renderer\win-unpacked'),
    (Join-Path $winDir 'dist\installer'),
    (Join-Path $winDir 'dist\msix')
  )) {
    Write-Host "Running Defender scan on $scanTarget ..."
    & $mp -Scan -ScanType 3 -File $scanTarget -DisableRemediation
    if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
      if (Test-Path "$env:TEMP\MpCmdRun.log") { Get-Content "$env:TEMP\MpCmdRun.log" -Tail 40 }
      try { Get-MpComputerStatus | Select-Object AMServiceEnabled, AntivirusEnabled, RealTimeProtectionEnabled, AntivirusSignatureVersion | Format-List } catch {}
      throw "Microsoft Defender detected an issue in $scanTarget (exit $LASTEXITCODE)."
    }
  }
  Write-Host 'Microsoft Defender clean across all Windows artifacts.'
} else {
  throw 'MpCmdRun.exe was not found on runner.'
}

# 3. Clean-PC shell fallback simulation (empty ProgramFiles -> PowerShell 5.1 fallback + missing Git Bash hint).
$emptyPf = Join-Path $env:RUNNER_TEMP 'onboarder-empty-pf'
New-Item -ItemType Directory -Path $emptyPf -Force | Out-Null
$termExe = Join-Path $winDir 'target\release\terminal.exe'
node -e "
  const { execFileSync } = require('node:child_process');
  const assert = require('node:assert/strict');
  const emptyPf = process.argv[2];
  const raw = execFileSync(process.argv[1], ['--list-profiles'], {
    encoding: 'utf8',
    env: {
      SystemRoot: process.env.SystemRoot || 'C:\\Windows',
      ProgramFiles: emptyPf,
      'ProgramFiles(x86)': emptyPf,
      LOCALAPPDATA: emptyPf,
      ONBOARDER_DISABLE_PATH_SHELL_LOOKUP: '1',
    },
  });
  const catalog = JSON.parse(raw);
  const ps = catalog.profiles.find(p => p.id === 'powershell');
  const bash = catalog.profiles.find(p => p.id === 'bash');
  assert.ok(ps && ps.available, 'Expected Windows PowerShell 5.1 fallback: ' + raw);
  assert.equal(ps.detail, 'Windows PowerShell 5.1', 'Expected PowerShell 5.1 fallback detail: ' + raw);
  assert.ok(bash && !bash.available, 'Expected Git Bash unavailable when ProgramFiles is empty: ' + raw);
  assert.ok(bash.hint, 'Expected missing Git Bash install hint: ' + raw);
" $termExe $emptyPf
if ($LASTEXITCODE) { throw 'Clean-PC shell fallback simulation failed.' }
Write-Host 'Clean-PC shell fallback simulation passed.'

# 4. Install Inno Setup .exe silently and exercise installed app, CLI, web, and performance.
$installer = Get-Item (Join-Path $winDir "dist\installer\Onboarder-$version-DEVELOPMENT-x64.exe")
$installDir = Join-Path $env:RUNNER_TEMP 'Onboarder installed'
if (Test-Path $installDir) { Remove-Item $installDir -Recurse -Force }
$setup = Start-Process $installer.FullName -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /TASKS=addtopath,contextmenu,webshortcut /DIR=`"$installDir`"" -Wait -PassThru
if ($setup.ExitCode) { throw "Installer exited with $($setup.ExitCode)" }

$cli = Join-Path $installDir 'runtime\resources\workspace\desktop-bin\onboarder.exe'
$cliVer = & $cli --version
if ($LASTEXITCODE) { throw 'Installed CLI failed.' }
Write-Host "Installed CLI version: $cliVer"

# Confirm PATH and Explorer context menu registry keys were created by Inno tasks.
$userPath = (Get-ItemProperty 'HKCU:\Environment').Path
if ($userPath -notlike "*desktop-bin*") { throw 'Expected addtopath task to add desktop-bin to HKCU:\Environment Path.' }
if (-not (Test-Path 'HKCU:\Software\Classes\Directory\shell\Onboarder\command')) { throw 'Expected Explorer contextmenu registry entry.' }

node (Join-Path $winDir 'smoke.mjs') $installDir
if ($LASTEXITCODE) { throw 'Installed desktop smoke failed.' }

node (Join-Path $winDir 'web-smoke.mjs') $installDir
if ($LASTEXITCODE) { throw 'Installed browser workspace smoke failed.' }

node (Join-Path $winDir 'perf-smoke.mjs') $installDir $installer.FullName (Join-Path $winDir 'dist\qa')
if ($LASTEXITCODE) { throw 'Performance budget smoke failed.' }

# 5. Build a fixture 0.2.1 installer (fast compression) and test live 0.2.0 -> 0.2.1 in-app auto-update.
$nextVersion = '0.2.1'
$nextInstallerName = "Onboarder-$nextVersion-DEVELOPMENT-x64"
$iscc = "${env:ProgramFiles(x86)}/Inno Setup 6/ISCC.exe"
$nextExe = Join-Path $winDir "dist\installer\$nextInstallerName.exe"
$nextOut = Join-Path $env:RUNNER_TEMP 'onboarder-021-renderer'
Push-Location (Join-Path $winDir '..\macos')
try {
  node node_modules/electron-builder/cli.js --config ../windows/renderer.json --win dir --x64 --publish never "-c.extraMetadata.version=$nextVersion" "-c.directories.output=$nextOut"
  if ($LASTEXITCODE) { throw 'Could not package 0.2.1 Electron fixture.' }
} finally { Pop-Location }
$nextBuildInfo = Join-Path $nextOut 'win-unpacked\resources\workspace\build-info.json'
node -e "const fs=require('fs'),f=process.argv[1],v=process.argv[2];const d=JSON.parse(fs.readFileSync(f,'utf8'));d.version=v;fs.writeFileSync(f,JSON.stringify(d,null,2));" $nextBuildInfo $nextVersion
& $iscc "/DAppVersion=$nextVersion" "/DAppArch=x64" "/DCompressionMode=lzma2/fast" "/DOutputName=$nextInstallerName" "/DRustDir=target\release" "/DUnpackedDir=$nextOut\win-unpacked" (Join-Path $winDir 'setup.iss')
if ($LASTEXITCODE) { throw 'Could not compile 0.2.1 Electron fixture installer.' }

try {
  node (Join-Path $winDir 'update-smoke.mjs') $installDir $nextExe $nextVersion
  if ($LASTEXITCODE) { throw 'Windows in-app auto-update test failed.' }
} finally {
  Remove-Item $nextExe -Force -ErrorAction SilentlyContinue
  Remove-Item $nextOut -Recurse -Force -ErrorAction SilentlyContinue
}

# 6. Run MSIX self-signed install & AppExecutionAlias smoke.
& (Join-Path $winDir 'msix-smoke.ps1') (Join-Path $winDir "dist\msix\Onboarder-$version-x64.msix")
if ($LASTEXITCODE) { throw 'MSIX smoke failed.' }

# 7. Run uninstaller silently and verify PATH and Explorer context menu cleanup.
$uninstaller = Get-Item (Join-Path $installDir 'unins*.exe')
$uninst = Start-Process $uninstaller.FullName -ArgumentList '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -Wait -PassThru
if ($uninst.ExitCode) { throw "Uninstaller exited with $($uninst.ExitCode)" }
$userPathAfter = (Get-ItemProperty 'HKCU:\Environment' -ErrorAction SilentlyContinue).Path
if ($userPathAfter -and ($userPathAfter -like "*$installDir*")) { throw 'Expected uninstaller to remove desktop-bin from HKCU:\Environment Path.' }
if (Test-Path 'HKCU:\Software\Classes\Directory\shell\Onboarder') { throw 'Expected uninstaller to remove Explorer contextmenu registry entry.' }
Write-Host 'Silent uninstall and registry/PATH cleanup passed.'

$ErrorActionPreference = 'Stop'
$winDir = $PSScriptRoot
$installDir = Join-Path $env:RUNNER_TEMP 'Onboarder installed'

# Build a fixture 0.2.1 installer (fast compression) and test live 0.2.0 -> 0.2.1 in-app auto-update.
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


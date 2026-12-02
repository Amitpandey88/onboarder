$ErrorActionPreference = 'Stop'
$installer = Get-Item "$PSScriptRoot/dist/installer/*.exe"
$installDir = Join-Path $env:RUNNER_TEMP 'Onboarder installed'
$setup = Start-Process $installer.FullName -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /DIR=`"$installDir`"" -Wait -PassThru
if ($setup.ExitCode) { throw "Installer exited with $($setup.ExitCode)" }
$cli = Join-Path $installDir 'runtime/resources/workspace/desktop-bin/onboarder.exe'
& $cli --version
if ($LASTEXITCODE) { throw 'Installed CLI failed.' }
node "$PSScriptRoot/smoke.mjs" $installDir
if ($LASTEXITCODE) { throw 'Installed desktop failed.' }
node "$PSScriptRoot/web-smoke.mjs" $installDir
if ($LASTEXITCODE) { throw 'Installed browser workspace failed.' }

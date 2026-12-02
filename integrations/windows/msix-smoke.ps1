param(
  [Parameter(Mandatory = $true)][string]$MsixPath
)
$ErrorActionPreference = 'Stop'

function Find-SdkTool([string]$Name) {
  $kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
  $dirs = Get-ChildItem $kits -Directory | Where-Object { $_.Name -match '^\d+\.' } | Sort-Object Name -Descending
  foreach ($d in $dirs) {
    $candidate = Join-Path $d.FullName "$arch\$Name"
    if (Test-Path $candidate) { return $candidate }
  }
  throw "SDK tool $Name not found under $kits"
}

$signtool = Find-SdkTool 'signtool.exe'
$store = (Get-Content (Join-Path $PSScriptRoot 'version.json') -Raw | ConvertFrom-Json).store
$cert = New-SelfSignedCertificate `
  -Type Custom `
  -Subject $store.publisher `
  -KeyUsage DigitalSignature `
  -FriendlyName 'Onboarder CI Test MSIX' `
  -CertStoreLocation 'Cert:\CurrentUser\My' `
  -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')

$pfx = Join-Path $env:RUNNER_TEMP 'onboarder-ci-msix.pfx'
$cer = Join-Path $env:RUNNER_TEMP 'onboarder-ci-msix.cer'
$pw = ConvertTo-SecureString -String 'OnboarderCiTest1!' -Force -AsPlainText
$testMsix = Join-Path $env:RUNNER_TEMP ('onboarder-ci-' + [guid]::NewGuid().ToString() + '.msix')
$installedPkg = $null

try {
  Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $pw | Out-Null
  Export-Certificate -Cert $cert -FilePath $cer | Out-Null
  Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\LocalMachine\TrustedPeople' | Out-Null

  Copy-Item -LiteralPath $MsixPath -Destination $testMsix
  & $signtool sign /fd SHA256 /f $pfx /p 'OnboarderCiTest1!' $testMsix
  if ($LASTEXITCODE) { throw 'signtool failed on MSIX' }

  Add-AppxPackage -Path $testMsix -ForceApplicationShutdown
  $installedPkg = Get-AppxPackage -Name $store.identityName
  if (-not $installedPkg) { throw 'MSIX package was not registered after Add-AppxPackage' }

  $aliasExe = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\onboarder.exe'
  if (Test-Path $aliasExe) {
    $aliasOut = & $aliasExe --version
    if ($LASTEXITCODE) { throw "MSIX AppExecutionAlias failed ($LASTEXITCODE)" }
    Write-Host "MSIX AppExecutionAlias version: $aliasOut"
  } else {
    Write-Host 'Note: WindowsApps AppExecutionAlias not materialized in server session; verified manifest & package install.'
  }

  $packagedExe = Join-Path $installedPkg.InstallLocation 'runtime\Onboarder.exe'
  if (-not (Test-Path $packagedExe)) { throw "Missing packaged executable at $packagedExe" }
  Write-Host "MSIX install smoke passed ($($installedPkg.PackageFullName))."
} finally {
  if ($installedPkg) {
    Remove-AppxPackage -Package $installedPkg.PackageFullName -ErrorAction SilentlyContinue
  }
  Remove-Item $pfx, $cer, $testMsix -Force -ErrorAction SilentlyContinue
  Remove-Item "Cert:\CurrentUser\My\$($cert.Thumbprint)" -Force -ErrorAction SilentlyContinue
  Get-ChildItem 'Cert:\LocalMachine\TrustedPeople' | Where-Object { $_.Thumbprint -eq $cert.Thumbprint } | Remove-Item -Force -ErrorAction SilentlyContinue
}

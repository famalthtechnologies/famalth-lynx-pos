#Requires -Version 5.1
<#
.SYNOPSIS
Builds the lightweight Famalth Lynx Inno installer with a matching Node server.
.DESCRIPTION
Bump AppVersion in famalthlynx_fsetup.iss before publishing. This builds both
executables from the current checkout. Setup refreshes server.exe and the
launcher on a provisioned Inno Local Server. Pass -LicenseFile, -SysConfigFile,
or both to create a private installer in installer\Output\Private.

.PARAMETER SkipBuild
Package the existing Famalth Lynx Windows release and the server.exe supplied through
-ServerBinary. Use executables from the intended release.
#>
[CmdletBinding()]
param(
    [string]$LicenseFile,
    [string]$SysConfigFile,
    [string]$LauncherFile,
    [switch]$SkipBuild,
    [string]$ServerBinary
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$setup = Join-Path $PSScriptRoot 'famalthlynx_fsetup.iss'
$version = [regex]::Match((Get-Content -Raw -LiteralPath $setup), '(?m)^AppVersion=(\d+\.\d+\.\d+)\s*$').Groups[1].Value
if (!$version) { throw 'Set a three-part AppVersion in famalthlynx_fsetup.iss.' }

$compiler = (Get-Command ISCC.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1)
if (!$compiler) { $compiler = Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe' }
if (!(Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'Inno Setup 6 (ISCC.exe) is required.' }

function Resolve-UpdateFile([string]$FilePath, [string]$Label) {
    if (!(Test-Path -LiteralPath $FilePath -PathType Leaf)) { throw "$Label file does not exist." }
    $file = Get-Item -LiteralPath $FilePath
    if ($file.Length -eq 0) { throw "$Label file is empty." }
    return $file.FullName
}

$definitions = @()
if ($LicenseFile) {
    $license = Resolve-UpdateFile $LicenseFile 'License'
    try {
        $licenseData = Get-Content -Raw -LiteralPath $license | ConvertFrom-Json
        $expiry = [DateTimeOffset]::Parse([string]$licenseData.valid_till)
    } catch { throw 'License file must be valid JSON with a valid_till date.' }
    if ($expiry -le [DateTimeOffset]::UtcNow) { throw 'The supplied license has expired.' }
    $definitions += "/DLynxLicense=$license"
}
if ($SysConfigFile) {
    $sysConfig = Resolve-UpdateFile $SysConfigFile 'System configuration'
    try {
        $envelope = Get-Content -Raw -LiteralPath $sysConfig | ConvertFrom-Json
        $validEnvelope = ($envelope.iv -match '^[0-9a-fA-F]{32}$') -and
            ($envelope.encryptedData -match '^(?:[0-9a-fA-F]{32})+$')
    } catch { $validEnvelope = $false }
    if (!$validEnvelope) { throw 'System configuration must be a Famalth sysConfig.enc file.' }
    $definitions += "/DLynxSysConfig=$sysConfig"
}
if ($LauncherFile) {
    $launcher = Resolve-UpdateFile $LauncherFile 'Server launcher'
    if ([IO.Path]::GetExtension($launcher) -ne '.vbs') { throw 'The server launcher must use the .vbs extension.' }
    $definitions += "/DLynxServerLauncher=$launcher"
}

if ($SkipBuild) {
    if (!$ServerBinary) { throw 'Pass -ServerBinary with -SkipBuild.' }
    $server = Resolve-UpdateFile $ServerBinary 'Node server'
    & $compiler @definitions "/DLynxServerBinary=$server" $setup
    if ($LASTEXITCODE -ne 0) { throw 'The Famalth Lynx installer build failed.' }
    return
}
if ($ServerBinary) { throw 'Use -ServerBinary with -SkipBuild to package an existing server.exe.' }

$flutter = (Get-Command flutter -ErrorAction Stop).Source
$pkg = (Get-Command pkg.cmd -ErrorAction Stop).Source
$stagedServer = Join-Path $repo ("build\lynx-node-update-" + [guid]::NewGuid() + '.exe')
$null = New-Item -ItemType Directory -Path (Split-Path -Parent $stagedServer) -Force

try {
    Push-Location -LiteralPath (Join-Path $repo 'backend')
    try {
        & $pkg server.js --targets node18-win-x64 --output $stagedServer
        if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $stagedServer -PathType Leaf)) {
            throw 'The Node server build failed.'
        }
    } finally { Pop-Location }

    Push-Location -LiteralPath $repo
    try {
        & $flutter build windows --release --target lib/main.dart --build-name $version --build-number 0
        if ($LASTEXITCODE -ne 0) { throw 'The Famalth Lynx Windows build failed.' }
    } finally { Pop-Location }

    & $compiler @definitions "/DLynxServerBinary=$stagedServer" $setup
    if ($LASTEXITCODE -ne 0) { throw 'The Famalth Lynx installer build failed.' }
} finally {
    if (Test-Path -LiteralPath $stagedServer -PathType Leaf) {
        Remove-Item -LiteralPath $stagedServer -Force
    }
}

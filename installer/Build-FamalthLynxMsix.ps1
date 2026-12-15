#Requires -Version 5.1
<#
.SYNOPSIS
Builds an x64 MSIX for the Famalth Lynx client, Enterprise Console, or Local Server.

.DESCRIPTION
On the first run, enter the three exact values from Partner Center > Product
identity. They are saved next to the MSIX for future runs. If updating an
existing MSIX, also pass -ApplicationId if its manifest uses a different ID.
Increase AppVersion in the selected product's Inno script (or pass -Version)
before each Store update. Each product uses its own Partner Center identity.
The Flutter apps and Local Server keep configuration in writable user storage.
Local Server bundles PostgreSQL and starts it under the signed-in user.
Pass the extracted x64 PostgreSQL 18 binary distribution with -PostgreSqlDistribution.

.EXAMPLE
.\installer\Build-FamalthLynxMsix.ps1

.EXAMPLE
.\installer\Build-FamalthLynxMsix.ps1 -Version 1.1.33

.EXAMPLE
.\installer\Build-FamalthLynxMsix.ps1 -Product EnterpriseConsole

.EXAMPLE
.\installer\Build-FamalthLynxMsix.ps1 -Product LocalServer -PostgreSqlDistribution 'D:\ReleaseTools\PostgreSQL18'

.PARAMETER SkipBuild
Packages an existing release built from the intended product's source. Build
Flutter releases with --dart-define=FAMALTH_STORE_PACKAGE=true. For Local Server,
provide a server executable built from this source with -BackendBinary. Local Server
runs as the signed-in user and requires its licensed configuration.

.PARAMETER PostgreSqlDistribution
Root of a clean PostgreSQL 18 x64 binary distribution with bin, lib, share,
and the upstream license notices. Do not use a customer's server directory.
#>
[CmdletBinding()]
param(
    [ValidateSet('Client', 'EnterpriseConsole', 'LocalServer')]
    [string]$Product = 'Client',
    [string]$PackageName,
    [string]$Publisher,
    [string]$PublisherDisplayName,
    [string]$ApplicationId,
    [string]$Version,
    [string]$BackendBinary,
    [string]$PostgreSqlDistribution,
    [string]$OutputDirectory = (Join-Path $PSScriptRoot 'Output'),
    [switch]$SkipBuild
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repo = Split-Path -Parent $PSScriptRoot
$settings = switch ($Product) {
    'Client' { @{
        Setup = 'famalthlynx_fsetup.iss'; DisplayName = 'Famalth Lynx'
        Executable = 'FamalthLynx.exe'; AppId = 'FamalthLynx'
        Identity = 'FamalthLynx.store.json'; Target = 'lib/main.dart'
    } }
    'EnterpriseConsole' { @{
        Setup = 'enterprise_control_plane.iss'; DisplayName = 'Famalth Enterprise Control Plane'
        Executable = 'FamalthEnterpriseConsole.exe'; AppId = 'FamalthEnterpriseConsole'
        Identity = 'FamalthEnterpriseConsole.store.json'; Target = 'lib/main_control_plane.dart'
    } }
    'LocalServer' { @{
        Setup = 'backend.iss'; DisplayName = 'Famalth Lynx Local Server'
        Executable = 'FamalthLynxLocalServer.exe'; AppId = 'FamalthLynxLocalServer'
        Identity = 'FamalthLynxLocalServer.store.json'; Target = $null
    } }
}
$setup = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot $settings.Setup)
$baseName = [regex]::Match($setup, '(?m)^OutputBaseFilename=([\w.-]+)\s*$').Groups[1].Value
if (!$baseName) { throw "OutputBaseFilename is missing from $($settings.Setup)." }
if ($Product -eq 'LocalServer') { $baseName = 'Famalth_Lynx_Local_Server' }
if (!$Version) {
    $Version = [regex]::Match($setup, '(?m)^AppVersion=(\d+\.\d+\.\d+(?:\.0)?)\s*$').Groups[1].Value
}
if ($Version -notmatch '^[1-9]\d{0,4}\.\d{1,5}\.\d{1,5}(?:\.0)?$' -or
    @($Version.Split('.') | Where-Object { [int]$_ -gt 65535 }).Count -gt 0) {
    throw 'Set a Store version such as 1.1.33 or 1.1.33.0. The fourth component must be zero.'
}
$buildName = ($Version.Split('.') | Select-Object -First 3 | ForEach-Object { [int]$_ }) -join '.'
$packageVersion = "$buildName.0"

$output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
$destination = Join-Path $output "${baseName}_${packageVersion}_x64.msix"
$identityFile = Join-Path $output $settings.Identity
if (Test-Path -LiteralPath $destination) {
    throw "The package already exists at $destination. Use a higher version for the next Store update."
}

$identity = @{}
if (Test-Path -LiteralPath $identityFile) {
    $saved = Get-Content -Raw -LiteralPath $identityFile | ConvertFrom-Json
    foreach ($property in $saved.PSObject.Properties) { $identity[$property.Name] = $property.Value }
}
if (!$PackageName) { $PackageName = $identity['PackageName'] }
if (!$Publisher) { $Publisher = $identity['Publisher'] }
if (!$PublisherDisplayName) { $PublisherDisplayName = $identity['PublisherDisplayName'] }
if (!$ApplicationId) { $ApplicationId = $identity['ApplicationId'] }
if (!$PackageName) { $PackageName = Read-Host 'Partner Center Package/Identity/Name' }
if (!$Publisher) { $Publisher = Read-Host 'Partner Center Package/Identity/Publisher (including CN=)' }
if (!$PublisherDisplayName) { $PublisherDisplayName = Read-Host 'Partner Center Publisher display name' }
if (!$ApplicationId) { $ApplicationId = $settings.AppId }
if ($PackageName -notmatch '^[A-Za-z0-9.-]{3,50}$' -or $Publisher -notmatch '^CN=\S' -or
    [string]::IsNullOrWhiteSpace($PublisherDisplayName) -or
    $ApplicationId -notmatch '^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z][A-Za-z0-9]*)*$' -or $ApplicationId.Length -gt 64) {
    throw 'Enter the exact Package Name and Publisher values from Partner Center and a valid Application ID.'
}

$makeAppxCommand = Get-Command MakeAppx.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
$makeAppx = if ($makeAppxCommand) { $makeAppxCommand.Source } else {
    $sdkBin = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
    Get-ChildItem -LiteralPath $sdkBin -Directory -ErrorAction SilentlyContinue |
        Where-Object Name -Match '^\d+\.\d+\.\d+\.\d+$' |
        Sort-Object { [version]$_.Name } -Descending |
        ForEach-Object { Join-Path $_.FullName 'x64\MakeAppx.exe' } |
        Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } |
        Select-Object -First 1
}
if (!$makeAppx) { throw 'Install the Windows SDK with MakeAppx.exe, then run this script again.' }

if ($Product -eq 'LocalServer') {
    if (!$PostgreSqlDistribution) { throw 'Pass -PostgreSqlDistribution with a clean PostgreSQL 18 x64 binary distribution.' }
    $pgSource = (Resolve-Path -LiteralPath $PostgreSqlDistribution).ProviderPath
    $pgTools = @('postgres.exe', 'initdb.exe', 'pg_ctl.exe', 'psql.exe', 'pg_dump.exe', 'pg_restore.exe')
    foreach ($relative in @('share\postgres.bki', 'lib', 'bin\libpq.dll') + @($pgTools | ForEach-Object { "bin\$_" })) {
        if (!(Test-Path -LiteralPath (Join-Path $pgSource $relative))) {
            throw "The PostgreSQL distribution is missing $relative."
        }
    }
    $postgresExe = Join-Path $pgSource 'bin\postgres.exe'
    $pgHeader = [IO.BinaryReader]::new([IO.File]::OpenRead($postgresExe))
    try {
        $pgHeader.BaseStream.Position = 0x3c
        $pgHeader.BaseStream.Position = $pgHeader.ReadInt32()
        if ($pgHeader.ReadUInt32() -ne 0x4550 -or $pgHeader.ReadUInt16() -ne 0x8664) {
            throw 'The PostgreSQL distribution must contain x64 Windows binaries.'
        }
    } finally { $pgHeader.Dispose() }
    $pgVersion = & $postgresExe --version
    if ($LASTEXITCODE -ne 0 -or $pgVersion -notmatch '^postgres \(PostgreSQL\) 18\.') {
        throw 'Supply a runnable PostgreSQL 18 x64 binary distribution.'
    }
    $pgLicenses = @(Get-ChildItem -LiteralPath $pgSource -File | Where-Object { $_.Name -match 'license|copying|notice' })
    if (!$pgLicenses.Count) { throw 'Include the upstream PostgreSQL license notices in the distribution folder.' }
}

$release = Join-Path $repo 'build\windows\x64\runner\Release'
$runner = 'FamalthLynx.exe'
if ($Product -eq 'EnterpriseConsole' -and $SkipBuild) {
    $release = Join-Path $repo 'build\enterprise_console\Release'
    $runner = $settings.Executable
}

Add-Type -AssemblyName System.Drawing
$null = New-Item -ItemType Directory -Path $output -Force
$work = Join-Path $output ('.msix-' + [guid]::NewGuid().ToString('N'))
$payload = Join-Path $work 'Payload'
$assets = Join-Path $payload 'StoreAssets'
$null = New-Item -ItemType Directory -Path $assets
$flutterProject = $null
$tempRoot = $null

try {
    if ($Product -eq 'LocalServer') {
        $packagedServer = Join-Path $payload 'server.exe'
        if ($SkipBuild) {
            if (!$BackendBinary -or !(Test-Path -LiteralPath $BackendBinary -PathType Leaf)) {
                throw 'For Local Server, pass the path to server.exe as -BackendBinary when using -SkipBuild.'
            }
            Copy-Item -LiteralPath $BackendBinary -Destination $packagedServer
        } else {
            $pkg = Get-Command pkg -ErrorAction Stop
            Push-Location -LiteralPath (Join-Path $repo 'backend')
            try {
                & $pkg server.js --targets node18-win-x64 --output $packagedServer
                if ($LASTEXITCODE -ne 0) { throw "Backend build failed (exit $LASTEXITCODE)." }
            } finally {
                Pop-Location
            }
        }
        if (!(Test-Path -LiteralPath $packagedServer -PathType Leaf)) {
            throw 'The Local Server build did not produce server.exe.'
        }
        $pgPayload = Join-Path $payload 'PostgreSQL'
        $pgBin = Join-Path $pgPayload 'bin'
        $null = New-Item -ItemType Directory -Path $pgBin -Force
        Get-ChildItem -LiteralPath (Join-Path $pgSource 'bin') -Filter '*.dll' -File | Copy-Item -Destination $pgBin
        foreach ($tool in $pgTools) {
            Copy-Item -LiteralPath (Join-Path $pgSource "bin\$tool") -Destination $pgBin
        }
        foreach ($folder in @('lib', 'share')) {
            Copy-Item -LiteralPath (Join-Path $pgSource $folder) -Destination $pgPayload -Recurse
        }
        $pgLicenses | Copy-Item -Destination $pgPayload
        $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
        $launcher = Join-Path $payload $settings.Executable
        $launcherSource = Join-Path $PSScriptRoot 'LocalServerLauncher.cs'
        $postgresSource = Join-Path $PSScriptRoot 'BundledPostgres.cs'
        $launcherIcon = Join-Path $repo 'windows\runner\resources\app_icon.ico'
        & $csc /nologo /target:winexe /platform:x64 "/out:$launcher" "/win32icon:$launcherIcon" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Security.dll /reference:System.Web.Extensions.dll $launcherSource $postgresSource
        if ($LASTEXITCODE -ne 0) { throw "Local Server launcher build failed (exit $LASTEXITCODE)." }
    } else {
        if (!$SkipBuild) {
            $hostArchitecture = if ($env:PROCESSOR_ARCHITEW6432) {
                $env:PROCESSOR_ARCHITEW6432
            } else {
                $env:PROCESSOR_ARCHITECTURE
            }
            if ($hostArchitecture -ne 'AMD64') {
                throw 'Build on an x64 Windows host, or use -SkipBuild with an existing x64 release.'
            }

            $flutter = Get-Command flutter -ErrorAction Stop
            # MSBuild FileTracker needs a short path for nested plugin tracking logs.
            $tempRoot = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).ProviderPath
            $flutterProject = Join-Path $tempRoot ('FL' + [guid]::NewGuid().ToString('N').Substring(0, 8))
            $windowsProject = Join-Path $flutterProject 'windows'
            $null = New-Item -ItemType Directory -Path (Join-Path $windowsProject 'flutter')
            foreach ($input in @('pubspec.yaml', 'pubspec.lock', 'lib', 'assets')) {
                Copy-Item -LiteralPath (Join-Path $repo $input) -Destination $flutterProject -Recurse
            }
            foreach ($input in @('runner', 'CMakeLists.txt')) {
                Copy-Item -LiteralPath (Join-Path $repo "windows\$input") -Destination $windowsProject -Recurse
            }
            Copy-Item -LiteralPath (Join-Path $repo 'windows\flutter\CMakeLists.txt') -Destination (Join-Path $windowsProject 'flutter')
            $metadata = Join-Path $repo '.metadata'
            if (Test-Path -LiteralPath $metadata -PathType Leaf) {
                Copy-Item -LiteralPath $metadata -Destination $flutterProject
            }

            Push-Location -LiteralPath $flutterProject
            try {
                & $flutter build windows --release --target $settings.Target --build-name $buildName --build-number 0 --dart-define=FAMALTH_STORE_PACKAGE=true
                if ($LASTEXITCODE -ne 0) { throw "Flutter Windows build failed (exit $LASTEXITCODE)." }
            } finally {
                Pop-Location
            }
            $release = Join-Path $flutterProject 'build\windows\x64\runner\Release'
        }

        foreach ($file in @($runner, 'flutter_windows.dll', 'data\app.so', 'data\icudtl.dat')) {
            if (!(Test-Path -LiteralPath (Join-Path $release $file) -PathType Leaf)) {
                throw "Required Windows release file is missing: $file. Run the script without -SkipBuild."
            }
        }
        if (!$SkipBuild) {
            $exeVersion = (Get-Item -LiteralPath (Join-Path $release $runner)).VersionInfo
            $actualVersion = '{0}.{1}.{2}.{3}' -f $exeVersion.FileMajorPart, $exeVersion.FileMinorPart,
                $exeVersion.FileBuildPart, $exeVersion.FilePrivatePart
            if ($actualVersion -ne $packageVersion) {
                throw "Expected Windows release $packageVersion, but $runner is $actualVersion."
            }
        }

        Copy-Item -LiteralPath (Join-Path $release $runner) -Destination (Join-Path $payload $settings.Executable)
        Copy-Item -LiteralPath (Join-Path $release 'data') -Destination $payload -Recurse
        Get-ChildItem -LiteralPath $release -Filter '*.dll' -File | Copy-Item -Destination $payload
        $nativeAssets = Join-Path $release 'native_assets.json'
        if (Test-Path -LiteralPath $nativeAssets -PathType Leaf) {
            Copy-Item -LiteralPath $nativeAssets -Destination $payload
        }
    }

    $icon = [Drawing.Icon]::new((Join-Path $repo 'windows\runner\resources\app_icon.ico'), 256, 256)
    try {
        $source = $icon.ToBitmap()
        try {
            foreach ($size in @(44, 50, 150)) {
                $logo = [Drawing.Bitmap]::new($size, $size)
                try {
                    $graphics = [Drawing.Graphics]::FromImage($logo)
                    try {
                        $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                        $graphics.DrawImage($source, 0, 0, $size, $size)
                        $logo.Save((Join-Path $assets "Logo$size.png"), [Drawing.Imaging.ImageFormat]::Png)
                    } finally { $graphics.Dispose() }
                } finally { $logo.Dispose() }
            }
        } finally { $source.Dispose() }
    } finally { $icon.Dispose() }

    $xmlPublisher = [Security.SecurityElement]::Escape($Publisher)
    $xmlDisplayName = [Security.SecurityElement]::Escape($PublisherDisplayName)
    @"
<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
         xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
         xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
         IgnorableNamespaces="uap rescap">
  <Identity Name="$PackageName" Publisher="$xmlPublisher" Version="$packageVersion" ProcessorArchitecture="x64" />
  <Properties>
    <DisplayName>$($settings.DisplayName)</DisplayName>
    <PublisherDisplayName>$xmlDisplayName</PublisherDisplayName>
    <Logo>StoreAssets\Logo50.png</Logo>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.17763.0" MaxVersionTested="10.0.26100.0" />
    <PackageDependency Name="Microsoft.VCLibs.140.00.UWPDesktop" MinVersion="14.0.33728.0"
                       Publisher="CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US" />
  </Dependencies>
  <Resources><Resource Language="en-us" /></Resources>
  <Applications>
    <Application Id="$ApplicationId" Executable="$($settings.Executable)" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="$($settings.DisplayName)" Description="$($settings.DisplayName)"
                          Square150x150Logo="StoreAssets\Logo150.png" Square44x44Logo="StoreAssets\Logo44.png"
                          BackgroundColor="transparent" />
    </Application>
  </Applications>
  <Capabilities><rescap:Capability Name="runFullTrust" /></Capabilities>
</Package>
"@ | Set-Content -LiteralPath (Join-Path $payload 'AppxManifest.xml') -Encoding utf8

    $temporaryPackage = Join-Path $work 'FamalthLynx.msix'
    & $makeAppx pack /d $payload /p $temporaryPackage /no
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $temporaryPackage -PathType Leaf)) {
        throw "MakeAppx failed (exit $LASTEXITCODE)."
    }
    [IO.File]::Move($temporaryPackage, $destination)

    @{
        PackageName = $PackageName
        Publisher = $Publisher
        PublisherDisplayName = $PublisherDisplayName
        ApplicationId = $ApplicationId
    } | ConvertTo-Json | Set-Content -LiteralPath $identityFile -Encoding utf8

    Write-Output "Upload in Partner Center: $destination"
} finally {
    if ($flutterProject -and (Test-Path -LiteralPath $flutterProject -PathType Container)) {
        $resolvedProject = (Resolve-Path -LiteralPath $flutterProject).ProviderPath
        if ($resolvedProject -eq $flutterProject -and (Split-Path -Parent $resolvedProject) -eq $tempRoot) {
            # Delete junctions without traversing Flutter's links into the shared Pub cache.
            [IO.Directory]::Delete($resolvedProject, $true)
        }
    }
    $resolvedWork = (Resolve-Path -LiteralPath $work).ProviderPath
    if ($resolvedWork -eq $work -and (Split-Path -Parent $resolvedWork) -eq $output) {
        Remove-Item -LiteralPath $resolvedWork -Recurse -Force
    }
}

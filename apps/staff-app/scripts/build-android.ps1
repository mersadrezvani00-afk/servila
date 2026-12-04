param(
    [string]$SdkPath = $env:ANDROID_HOME,
    [string]$JavaHome = "",
    [string]$ServerUrl = "",
    [switch]$AllowHttp,
    [string]$KeystorePath = "",
    [string]$KeyAlias = ""
)
$ErrorActionPreference = 'Stop'
$appRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$taskRoot = [IO.Path]::GetFullPath((Join-Path $appRoot '../..'))
if (!$SdkPath) { $SdkPath = $env:ANDROID_SDK_ROOT }
if (!$SdkPath) { $SdkPath = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Android/Sdk' }
$sdk = [IO.Path]::GetFullPath($SdkPath)
if (!(Test-Path -LiteralPath (Join-Path $sdk 'platforms/android-36/android.jar'))) { throw 'Install Android SDK platform 36 in ANDROID_HOME.' }
if (!$JavaHome) {
    $studioJava = Join-Path ${env:ProgramFiles} 'Android/Android Studio/jbr'
    if (Test-Path -LiteralPath (Join-Path $studioJava 'bin/java.exe')) { $JavaHome = $studioJava }
    else { $JavaHome = $env:JAVA_HOME }
}
if (!$JavaHome -or !(Test-Path -LiteralPath (Join-Path $JavaHome 'bin/java.exe'))) { throw 'Set JAVA_HOME or pass -JavaHome pointing to JDK 21.' }
$javaRelease = Join-Path $JavaHome 'release'
if (!(Test-Path -LiteralPath $javaRelease) -or (Get-Content -LiteralPath $javaRelease -Raw) -notmatch 'JAVA_VERSION="(2[1-9]|[3-9][0-9])\.') { throw 'Capacitor 8 requires JDK 21 or newer.' }
if ($ServerUrl) {
    $origin = [Uri]$ServerUrl
    if (!$origin.IsAbsoluteUri -or $origin.UserInfo -or $origin.Query -or $origin.Fragment -or $origin.AbsolutePath -ne '/' -or ($origin.Scheme -ne 'https' -and !($AllowHttp -and $origin.Scheme -eq 'http'))) { throw 'ServerUrl must be an HTTPS origin; local HTTP requires -AllowHttp.' }
    $ServerUrl = $origin.GetLeftPart([UriPartial]::Authority)
}
if ($KeystorePath -and $AllowHttp) { throw 'Release signing requires HTTPS. Remove -AllowHttp.' }
if ($KeystorePath -and (!$KeyAlias -or !$env:ANDROID_KEYSTORE_PASSWORD -or !$env:ANDROID_KEY_PASSWORD)) { throw 'Release signing requires KeyAlias, ANDROID_KEYSTORE_PASSWORD and ANDROID_KEY_PASSWORD.' }
if ($KeystorePath -and !(Test-Path -LiteralPath $KeystorePath)) { throw 'Release keystore does not exist.' }
if (!(Test-Path -LiteralPath (Join-Path $appRoot 'node_modules/@capacitor/cli'))) { throw 'Run npm ci --prefix apps/staff-app first.' }
function Invoke-BuildCommand([string]$File, [string[]]$Arguments) {
    & $File @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$File exited with code $LASTEXITCODE" }
}
$environmentNames = @('JAVA_HOME','ANDROID_HOME','ANDROID_SDK_ROOT','VITE_API_URL','MIZINO_DEBUG_KEYSTORE','MIZINO_RELEASE_KEYSTORE','MIZINO_RELEASE_KEY_ALIAS')
$previous = @{}
foreach ($name in $environmentNames) { $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
Push-Location $appRoot
try {
    $env:JAVA_HOME = $JavaHome
    $env:ANDROID_HOME = $sdk
    $env:ANDROID_SDK_ROOT = $sdk
    $env:VITE_API_URL = $ServerUrl
    $outDir = Join-Path $taskRoot 'output/android'
    New-Item -ItemType Directory -Force -Path $outDir | Out-Null
    $debugKey = Join-Path $outDir 'debug.keystore'
    if (!(Test-Path -LiteralPath $debugKey) -and !$KeystorePath) {
        Invoke-BuildCommand (Join-Path $JavaHome 'bin/keytool.exe') @('-genkeypair','-keystore',$debugKey,'-storepass','android','-keypass','android','-alias','androiddebugkey','-keyalg','RSA','-keysize','2048','-validity','10000','-dname','CN=Android Debug,O=Servila,C=IR')
    }
    $env:MIZINO_DEBUG_KEYSTORE = $debugKey
    $env:MIZINO_RELEASE_KEYSTORE = $KeystorePath
    $env:MIZINO_RELEASE_KEY_ALIAS = $KeyAlias
    if ($AllowHttp) { Invoke-BuildCommand 'npm.cmd' @('run','build:local') }
    else { Invoke-BuildCommand 'npm.cmd' @('run','build') }
    Invoke-BuildCommand 'npx.cmd' @('cap','sync','android')
    $config = Get-Content -LiteralPath 'android/app/src/main/assets/capacitor.config.json' -Raw | ConvertFrom-Json
    if ($config.server.url) { throw 'Refusing to build: Android must bundle its own UI, without a remote server.url.' }
    Push-Location 'android'
    try {
        $variant = if ($KeystorePath) { 'release' } else { 'debug' }
        $gradleTask = if ($KeystorePath) { ':app:assembleRelease' } else { ':app:assembleDebug' }
        Invoke-BuildCommand '.\gradlew.bat' @($gradleTask,'--console=plain','--no-daemon')
        $source = Join-Path (Get-Location) "app/build/outputs/apk/$variant/app-$variant.apk"
    } finally { Pop-Location }
    $suffix = if ($KeystorePath) { 'release' } elseif ($AllowHttp) { 'local-debug' } else { 'debug' }
    $apk = Join-Path $outDir "servila-companion-$suffix.apk"
    Copy-Item -LiteralPath $source -Destination $apk -Force
    $tools = Get-ChildItem -LiteralPath (Join-Path $sdk 'build-tools') -Directory | Where-Object Name -Match '^\d+\.\d+\.\d+$' | Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
    if (!$tools) { throw 'Install Android SDK build-tools 35 or newer.' }
    Invoke-BuildCommand (Join-Path $tools.FullName 'apksigner.bat') @('verify','--verbose','--print-certs',$apk)
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead($apk)
    try {
        if (!$archive.GetEntry('assets/public/index.html') -or !($archive.Entries | Where-Object FullName -Match '^assets/public/assets/.+\.js$')) { throw 'APK does not contain the independent frontend.' }
    } finally { $archive.Dispose() }
    $algorithm = [Security.Cryptography.SHA256]::Create()
    $apkStream = [IO.File]::OpenRead($apk)
    try { $digest = [BitConverter]::ToString($algorithm.ComputeHash($apkStream)).Replace('-', '').ToLowerInvariant() }
    finally { $apkStream.Dispose(); $algorithm.Dispose() }
    $metadata = @{ file = [IO.Path]::GetFileName($apk); sha256 = $digest; bytes = (Get-Item -LiteralPath $apk).Length; builtAt = [DateTime]::UtcNow.ToString('o'); bundledUI = $true; localHttp = $AllowHttp.IsPresent; apiOrigin = $ServerUrl }
    $metadata | ConvertTo-Json | Set-Content -LiteralPath "$apk.json" -Encoding UTF8
    Write-Output "Independent app APK: $apk"
} finally {
    Pop-Location
    foreach ($name in $environmentNames) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
}

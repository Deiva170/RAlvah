param(
    [switch]$NoLaunch
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$BuildExe = Join-Path $ProjectRoot "src-tauri\target\release\RAlvah.exe"

if (-not (Test-Path $BuildExe)) {
    throw "Release binary not found at $BuildExe. Run 'npx tauri build --no-bundle' first."
}

# Detect installed RAlvah directory (running process first, then known install paths)
$InstallDir = $null
$running = Get-Process -Name "RAlvah" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($running -and $running.Path) {
    $InstallDir = Split-Path -Parent $running.Path
}

if (-not $InstallDir) {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA "Programs\AlvahPDF"),
        (Join-Path $env:LOCALAPPDATA "Programs\RAlvah"),
        "C:\Program Files\RAlvah",
        "C:\Program Files\AlvahPDF",
        "C:\Program Files (x86)\RAlvah",
        "C:\Program Files (x86)\AlvahPDF"
    )
    foreach ($dir in $candidates) {
        if (Test-Path (Join-Path $dir "RAlvah.exe")) {
            $InstallDir = $dir
            break
        }
    }
}

if (-not $InstallDir) {
    throw "Could not locate an installed RAlvah.exe directory."
}

Write-Host "Updating installed RAlvah at: $InstallDir"

# Stop running instances cleanly so Windows releases the EXE lock
$procs = Get-Process -Name "RAlvah" -ErrorAction SilentlyContinue
if ($procs) {
    $procs | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 600
}

# Copy updated RAlvah.exe (leaving LibreOfficePortable untouched!)
$TargetExe = Join-Path $InstallDir "RAlvah.exe"
Copy-Item -Path $BuildExe -Destination $TargetExe -Force

# Sync changed DLLs/models only if newer
$RelDir = Split-Path -Parent $BuildExe
Get-ChildItem -Path $RelDir -Filter "*.dll" -ErrorAction SilentlyContinue | ForEach-Object {
    $dest = Join-Path $InstallDir $_.Name
    if ((-not (Test-Path $dest)) -or ($_.LastWriteTimeUtc -gt (Get-Item $dest).LastWriteTimeUtc)) {
        Copy-Item -Path $_.FullName -Destination $dest -Force
    }
}

$ModelsSrc = Join-Path $ProjectRoot "src-tauri\resources\models"
$ModelsDst = Join-Path $InstallDir "resources\models"
if (Test-Path $ModelsSrc) {
    New-Item -ItemType Directory -Force -Path $ModelsDst | Out-Null
    Get-ChildItem -Path $ModelsSrc -File | ForEach-Object {
        $dest = Join-Path $ModelsDst $_.Name
        if ((-not (Test-Path $dest)) -or ($_.LastWriteTimeUtc -gt (Get-Item $dest).LastWriteTimeUtc)) {
            Copy-Item -Path $_.FullName -Destination $dest -Force
        }
    }
}

# Repair LibreOfficePortable if missing or incomplete (missing DLLs cause exit -1073741515)
$LoDst = Join-Path $InstallDir "LibreOfficePortable"
$LoProg = Join-Path $LoDst "App\libreoffice\program"
$loOk = (Test-Path (Join-Path $LoProg "soffice.exe")) -and
        (Test-Path (Join-Path $LoProg "sal3.dll")) -and
        (Test-Path (Join-Path $LoProg "mergedlo.dll")) -and
        ((Get-ChildItem $LoProg -File -ErrorAction SilentlyContinue).Count -ge 160)

if (-not $loOk) {
    $loSources = @(
        (Join-Path $ProjectRoot "dist\RAlvah\LibreOfficePortable"),
        "c:\Users\PC\Documents\A Projects\AlvaPDF\dist\AlvaPDF\LibreOfficePortable"
    )
    $loSrc = $loSources | Where-Object { Test-Path (Join-Path $_ "App\libreoffice\program\sal3.dll") } | Select-Object -First 1
    if ($loSrc) {
        Write-Host "Repairing incomplete LibreOfficePortable from: $loSrc"
        if (Test-Path $LoDst) { Remove-Item $LoDst -Recurse -Force }
        Copy-Item -Path $loSrc -Destination $LoDst -Recurse -Force
        Write-Host ("LO_REPAIRED files=" + (Get-ChildItem (Join-Path $LoDst "App\libreoffice\program") -File).Count)
    } else {
        Write-Warning "Could not locate a complete LibreOfficePortable backup to repair $LoDst"
    }
}

$Updated = Get-Item $TargetExe
Write-Host ("UPDATED_EXE=" + $Updated.FullName + " SIZE=" + $Updated.Length + " TIME=" + $Updated.LastWriteTime)

if (-not $NoLaunch) {
    $launched = Start-Process -FilePath $TargetExe -PassThru
    Start-Sleep -Milliseconds 1200
    $launched.Refresh()
    Write-Host ("RELAUNCHED pid=" + $launched.Id + " hasExited=" + $launched.HasExited)
}

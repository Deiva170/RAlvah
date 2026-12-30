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

# Copy updated RAlvah.exe
$TargetExe = Join-Path $InstallDir "RAlvah.exe"
Copy-Item -Path $BuildExe -Destination $TargetExe -Force

# Sync runtime DLLs (DirectML.dll and pdfium.dll only; exclude internal cdylib)
$RelDir = Split-Path -Parent $BuildExe
$DmlSrc = Join-Path $RelDir "DirectML.dll"
if (Test-Path $DmlSrc) {
    $dmlDst = Join-Path $InstallDir "DirectML.dll"
    if ((-not (Test-Path $dmlDst)) -or ((Get-Item $DmlSrc).LastWriteTimeUtc -gt (Get-Item $dmlDst).LastWriteTimeUtc)) {
        Copy-Item -Path $DmlSrc -Destination $dmlDst -Force
    }
}

$PdfiumSrc = Join-Path $ProjectRoot "src-tauri\resources\pdfium.dll"
if (Test-Path $PdfiumSrc) {
    $pdfiumDst = Join-Path $InstallDir "pdfium.dll"
    if ((-not (Test-Path $pdfiumDst)) -or ((Get-Item $PdfiumSrc).LastWriteTimeUtc -gt (Get-Item $pdfiumDst).LastWriteTimeUtc)) {
        Copy-Item -Path $PdfiumSrc -Destination $pdfiumDst -Force
    }
}

# Sync OCR models only if newer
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

# Remove obsolete LibreOfficePortable folder (replaced by pure-Rust PDF engine)
$LoDst = Join-Path $InstallDir "LibreOfficePortable"
if (Test-Path $LoDst) {
    $loBytes = (Get-ChildItem -Path $LoDst -Recurse -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
    $loMb = [Math]::Round(($loBytes / 1MB), 2)
    Remove-Item -Path $LoDst -Recurse -Force
    Write-Host "REMOVED_OBSOLETE_LIBREOFFICE_MB=$loMb"
}

$Updated = Get-Item $TargetExe
Write-Host ("UPDATED_EXE=" + $Updated.FullName + " SIZE=" + $Updated.Length + " TIME=" + $Updated.LastWriteTime)

if (-not $NoLaunch) {
    $launched = Start-Process -FilePath $TargetExe -PassThru
    Start-Sleep -Milliseconds 1200
    $launched.Refresh()
    Write-Host ("RELAUNCHED pid=" + $launched.Id + " hasExited=" + $launched.HasExited)
}

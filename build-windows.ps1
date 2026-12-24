<#
.SYNOPSIS
Reproducible Windows build script for TurnDot Watch Lab (v1.1.0).

.DESCRIPTION
Installs locked Node/Python dependencies, runs TypeScript + Unicorn Cortex-M4 + 14-ACK
fixture + WP3 Apps + Sound Studio regression tests, bundles the standalone PyInstaller
ARM/AOTA worker, builds the Electron + Vite production artifacts, and packages:
  - dist-win\win-unpacked\TurnDot-Watch-Lab.exe
  - dist-win\TurnDot-Watch-Lab-Setup-1.1.0.exe (unsigned development NSIS installer)
  - dist-win\TurnDot-Watch-Lab-Portable.zip    (unsigned development portable archive)
#>

param(
    [switch]$SkipTests,
    [switch]$SkipInstall
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

function Assert-Ok($Step) {
    if ($LASTEXITCODE -ne 0) {
        throw "Build step failed ($Step) with exit code $LASTEXITCODE"
    }
}

Write-Host "=== TURN.DOT WATCH LAB - WINDOWS BUILD (1.1.0) ===" -ForegroundColor Cyan

if (-not $SkipInstall) {
    Write-Host "`n[1/7] Installing locked Node.js dependencies..." -ForegroundColor Yellow
    if (Test-Path package-lock.json) {
        npm ci
    } else {
        npm install
    }
    Assert-Ok "npm install"

    Write-Host "`n[2/7] Preparing Python 3.11 Unicorn worker environment..." -ForegroundColor Yellow
    if (-not (Test-Path worker\.venv\Scripts\python.exe)) {
        py -3.11 -m venv worker\.venv
        Assert-Ok "python venv"
    }
    worker\.venv\Scripts\python.exe -m pip install -r worker\requirements.txt
    Assert-Ok "pip install worker requirements"
}

Write-Host "`n[3/7] Running TypeScript typecheck..." -ForegroundColor Yellow
npm run typecheck
Assert-Ok "typecheck"

if (-not $SkipTests) {
    Write-Host "`n[4/7] Running automated regression suite (Vitest + Unicorn ARM + 14-ACK replay)..." -ForegroundColor Yellow
    npm test
    Assert-Ok "automated tests"
}

Write-Host "`n[5/7] Generating multi-resolution Windows application icon..." -ForegroundColor Yellow
npm run build:icon
Assert-Ok "build:icon"

Write-Host "`n[6/7] Bundling standalone TurnDot ARM Cortex-M4 worker (PyInstaller)..." -ForegroundColor Yellow
npm run build:worker
Assert-Ok "build:worker"

Write-Host "`n[7/7] Compiling Renderer + Electron and packaging Windows deliverables..." -ForegroundColor Yellow
npm run build
Assert-Ok "npm run build"

npx electron-builder --win nsis zip --x64
Assert-Ok "electron-builder"

Write-Host "`n=== BUILD ARTIFACTS (UNSIGNED DEVELOPMENT BUILDS) ===" -ForegroundColor Green
$artifacts = @(
    "dist-win\win-unpacked\TurnDot-Watch-Lab.exe",
    "dist-win\TurnDot-Watch-Lab-Setup-1.1.0.exe",
    "dist-win\TurnDot-Watch-Lab-Portable.zip"
)
foreach ($a in $artifacts) {
    if (Test-Path $a) {
        $info = Get-Item $a
        $hash = (Get-FileHash $a -Algorithm SHA256).Hash.ToLower()
        Write-Host ("  OK  {0,-48} {1,8:N2} MB  SHA256:{2}" -f $a, ($info.Length / 1MB), $hash.Substring(0, 16))
    } else {
        throw "Expected artifact missing: $a"
    }
}
Write-Host "`nBuild completed successfully." -ForegroundColor Green

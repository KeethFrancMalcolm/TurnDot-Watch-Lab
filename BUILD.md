# Building & Packaging TurnDot Watch Lab (Windows)

## Prerequisites (Developer Machine)

- **Windows 10 / 11 (x64)**
- **Node.js 22+ / 24+** (`npm` included)
- **Python 3.11 (64-bit)** (used to build the standalone `turndot-arm-worker.exe` bundle via PyInstaller with `unicorn==2.1.4`)
- **Git** (optional; upstream references live under `upstream/`)

End users installing `TurnDot-Watch-Lab-Setup-1.0.0.exe` or extracting `TurnDot-Watch-Lab-Portable.zip` do **not** need Node.js, Python, Rust, or MSYS2 installed.

---

## Reproducible One-Command Windows Build

Run from the repository root in PowerShell:

```powershell
.\build-windows.ps1
```

This script performs:
1. Installs locked Node.js dependencies (`npm ci` or `npm install` on first run).
2. Creates/verifies `worker/.venv` with pinned `unicorn==2.1.4`, `numpy==2.2.6`, and `pyinstaller==6.13.0`.
3. Runs automated regression tests (`npm test` — TypeScript protocol tests + Python Unicorn ARM & 14-ACK fixture replay tests).
4. Bundles the standalone Python Unicorn worker into `build-worker/turndot-arm-worker/` via PyInstaller.
5. Compiles the Electron main/preload TypeScript bundles and the Vite React renderer bundle.
6. Builds the Windows application icon (`build/icon.ico`) and packages with Electron Builder:
   - `dist-win/win-unpacked/TurnDot-Watch-Lab.exe`
   - `dist-win/TurnDot-Watch-Lab-Setup-1.0.0.exe` (NSIS installer — unsigned development build)
   - `dist-win/TurnDot-Watch-Lab-Portable.zip` (portable ZIP — unsigned development build)

---

## Individual Commands

| Task | Command |
|---|---|
| Install JS dependencies | `npm install` |
| Install Python worker dependencies | `worker\.venv\Scripts\python.exe -m pip install -r worker\requirements.txt` |
| Start development mode (Vite + Electron) | `npm run dev` |
| Run all automated tests | `npm test` |
| Run Python Unicorn ARM tests only | `npm run test:arm` |
| Run TypeScript unit tests only | `npm run test:unit` |
| Build standalone Python ARM worker EXE | `npm run build:worker` |
| Compile Electron + Renderer bundles | `npm run build` |
| Package Windows EXE, NSIS installer & Portable ZIP | `npm run package:win` |

---

## Unsigned Development Build Notice

No Authenticode signing certificate is configured in this repository. All packaged Windows executables are **unsigned development builds**. Do not distribute them as code-signed production releases.

## First-Run Stock Firmware Resources

Proprietary CMF Watch 3 Pro `1.0.1.77` firmware files are excluded from the build output to respect vendor licensing. On first launch (or via the **Storage** / **Stock Emulator** setup panel), use the guided First-Run Setup Wizard to fetch or import the Watch 3 Pro `1.0.1.77` emulator bundle into `%APPDATA%\TurnDot Watch Lab\stock-cache\wp3-stock\`, after which Mode A operates completely offline.

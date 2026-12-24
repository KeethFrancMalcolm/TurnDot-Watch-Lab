# Building & Packaging TurnDot Watch Lab (Windows)

**Version:** `1.1.0`

## Prerequisites (Developer Machine)

- **Windows 10 / 11 (x64)**
- **Node.js 22+ / 24+** (`npm` included)
- **Python 3.11 (64-bit)** (used to build the standalone `turndot-arm-worker.exe` bundle via PyInstaller with `unicorn==2.1.4` and `worker/wp3_firmware.py`)
- **Git** (optional; upstream references live under `upstream/`)

End users installing `TurnDot-Watch-Lab-Setup-1.1.0.exe` or extracting `TurnDot-Watch-Lab-Portable.zip` do **not** need Node.js, Python, Rust, Pyodide, `netsimd`, or MSYS2 installed.

---

## Reproducible One-Command Windows Build

Run from the repository root in PowerShell:

```powershell
.\build-windows.ps1
```

Optional flags: `-SkipInstall` (skip `npm ci` / `pip install`), `-SkipTests` (skip Vitest + Python test runs).

This script performs:
1. Installs locked Node.js dependencies (`npm ci` or `npm install` on first run).
2. Creates/verifies `worker/.venv` with pinned `unicorn==2.1.4`, `numpy==2.2.6`, and `pyinstaller==6.13.0`.
3. Runs TypeScript typechecking (`npm run typecheck`) and all automated regression tests (`npm test` — 23 Vitest TypeScript tests + 12 Python Unicorn ARM & WP3 firmware unpacker tests).
4. Bundles the standalone Python worker (`turndot_worker.py` + `wp2pkg.py` + `wp3_firmware.py`) into `build-worker/turndot-arm-worker/` via PyInstaller (`scripts/build-worker.mjs`, clearing `IMAGE_DLLCHARACTERISTICS_GUARD_CF` to `0x8160` for Unicorn TCG JIT compatibility).
5. Compiles the Electron main/preload TypeScript bundles and the Vite React renderer bundle.
6. Builds the Windows application icon (`build/icon.ico`) and packages with Electron Builder:
   - `dist-win/win-unpacked/TurnDot-Watch-Lab.exe`
   - `dist-win/TurnDot-Watch-Lab-Setup-1.1.0.exe` (NSIS installer — unsigned development build)
   - `dist-win/TurnDot-Watch-Lab-Portable.zip` (portable ZIP — unsigned development build)

---

## Individual Commands

| Task | Command |
|---|---|
| Install JS dependencies | `npm install` |
| Install Python worker dependencies | `worker\.venv\Scripts\python.exe -m pip install -r worker\requirements.txt` |
| Start development mode (Vite + Electron) | `npm run dev` |
| Typecheck renderer + Electron main | `npm run typecheck` |
| Run all automated tests (`35/35`) | `npm test` |
| Run Python ARM & WP3 firmware tests only (`12/12`) | `npm run test:arm` |
| Run TypeScript unit tests only (`23/23`) | `npm run test:unit` |
| Verify standalone `turndot-arm-worker.exe` (14 ACKs + 3 PNGs) | `node scripts/verify-worker-exe.mjs` |
| Build standalone Python worker EXE | `npm run build:worker` |
| Compile Electron + Renderer bundles | `npm run build` |
| Package Windows EXE, NSIS installer & Portable ZIP | `npm run package:win` |

---

## Unsigned Development Build Notice

No Authenticode signing certificate is configured in this repository. All packaged Windows executables are **unsigned development builds**. Do not distribute them as code-signed production releases.

## First-Run Firmware Resources (Stock & WP3 Apps)

Proprietary CMF Watch 3 Pro stock firmware (`1.0.1.77`) and community-patched WP3 Apps AOTA packages (`1.0.1.77-wp3.2`) are excluded from the build output to respect vendor licensing. On first launch:
- **Pure Stock Mode (`wp3-stock`):** Use the guided setup in **Stock Emulator** / **Storage** to fetch or import the Watch 3 Pro `1.0.1.77` emulator bundle into `%APPDATA%\TurnDot Watch Lab\stock-cache\wp3-stock\`.
- **WP3 Apps Mode (`1.0.1.77-wp3.2` + WP3 App Loader):** Use the **WP3 Apps** setup panel to fetch or import FMC patched firmware (`htlnxi9413x1m1n`) and WP3 App Loader (`mpbt5dxo5ub4qsl`). The bundled `turndot-arm-worker.exe` unpacks the AOTA offline into `%APPDATA%\TurnDot Watch Lab\stock-cache\wp3-apps\`, after which both modes operate 100% offline.

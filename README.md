# TURN·DOT WATCH LAB (`v1.0.0-alpha`)

**Standalone Windows desktop emulator and development laboratory for the CMF Watch 3 Pro (`D399` / `jx402_08` / `ATS3089C`, firmware `1.0.1.77`).**

Built for safe, local, completely virtual development, simulation, and validation of custom smartwatch applications — especially the **TurnDot 0.6.0** navigation application — without ever touching, flashing, or pairing with physical hardware.

---

## Key Capabilities

- **Mode A — Stock Watch 3 Pro (`wp3-stock`):** Boots genuine CMF Watch 3 Pro firmware `1.0.1.77` locally using the upstream AGPL-3.0 ATS3089C QEMU-WASM engine served over a cross-origin isolated loopback HTTP server (`COOP`/`COEP` + `SharedArrayBuffer`). Works 100% offline after one-time guided resource setup.
- **Mode B — TurnDot ARM Development Runtime:** Executes the actual compiled ARM Cortex-M4 Thumb binary (`TurnDot-0.6.0.wp2app`, ABI 1.3, 48,648 loaded bytes) using `unicorn==2.1.4` inside an interactive event-driven worker with pixel-accurate `466×466` RGB565 rendering, crown/touch injection, CPU/RAM snapshots, and crash detection.
- **Mode C — Navigation Simulation & Virtual Pixel Companion:** Simulates Google Maps navigation over the authoritative TurnDot v2 wire protocol (`TD2H`, `TD2N`, `TD2D`, 16-byte `TA2` receipts) with synthetic Sri Lanka/Colombo routes, JSON/GPX route imports, variable playback speed (`0.5×`–`10×`), and deterministic network fault injection.
- **Interactive Physical Watch 3 Pro Model:** Original silver metallic case, rounded aluminum-style bezel, light-grey silicone strap, and interactive textured rotary crown with 2D front/perspective/fullscreen/display-only views, optional interactive Three.js 3D inspection, and a zero-reflection pixel-inspection mode.
- **Hardware Simulation & Developer Tools:** Controls mapped strictly to supported backend interfaces with explicit compatibility ratings (`Emulated`, `Simulated`, `Approximate`, `Unsupported`, `Pending verification`), live UART/event console, wire protocol monitor, ACK tracker, framebuffer inspector, native-resolution PNG capture, session recording/replay, and automated 14-ACK fixture validation.

---

## Quick Start

```powershell
# 1. Install Node.js dependencies
npm install

# 2. Set up the local Python 3.11 Unicorn worker environment
py -3.11 -m venv worker\.venv
worker\.venv\Scripts\python.exe -m pip install -r worker\requirements.txt

# 3. Run in development mode
npm run dev

# 4. Run all automated regression tests (Unit + ARM Cortex-M4 + 14-ACK Fixtures)
npm test

# 5. Build reproducible Windows deliverables (EXE, NSIS Setup, Portable ZIP)
.\build-windows.ps1
```

---

## Repository Layout

- `TurnDot/` — Original preserved TurnDot 0.6.0 project (source, tests, evidence, verified `.wp2app`).
- `upstream/` — Isolated upstream references (`cmf-watch-utils`, `cmf-watch-sdk`).
- `electron/` — Secure Electron main process, loopback HTTP server, stock firmware cache manager, and ARM worker supervisor.
- `worker/` — Event-driven `unicorn==2.1.4` Cortex-M4 worker (`turndot_worker.py`), `.wp2app` package parser, and PyInstaller spec.
- `src/` — React + TypeScript + Tailwind Nothing-inspired desktop UI, Watch 3 Pro 2D/3D chassis, stock WASM adapter, TurnLink protocol engine, and developer tools.
- `tests/` — Automated TypeScript, Python ARM, and fixture replay test suites.

## Documentation Index

- [ARCHITECTURE.md](ARCHITECTURE.md) — System design, backend evaluation, upstream integration, and security model.
- [HARDWARE_COMPATIBILITY.md](HARDWARE_COMPATIBILITY.md) — Feature-by-feature compatibility table across Modes A, B, and C.
- [EMULATOR_LIMITATIONS.md](EMULATOR_LIMITATIONS.md) — Known virtualization limits and safety boundaries.
- [BUILD.md](BUILD.md) — Detailed build, worker bundling, and Windows packaging instructions.
- [TEST_RESULTS.md](TEST_RESULTS.md) — Automated verification and fixture replay results.
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) — AGPL-3.0, MIT, GPL-2.0 attribution and proprietary asset exclusions.
- [ROADMAP.md](ROADMAP.md) · [CHANGELOG.md](CHANGELOG.md) · [PROJECT_STATUS.md](PROJECT_STATUS.md)

---

## Safety Disclaimer

**Virtual laboratory only.** TurnDot Watch Lab never flashes a physical watch, modifies bootloaders, writes to Bluetooth GATT characteristics, pairs with physical hardware, or reads personal notifications/GPS data. Passing tests in this simulator never constitute proof of safe physical installation.

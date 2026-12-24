# TURN·DOT WATCH LAB (`v1.1.0`)

**Standalone Windows desktop emulator and development laboratory for the CMF Watch 3 Pro (`D399` / `jx402_08` / `ATS3089C`, firmware `1.0.1.77` & `1.0.1.77-wp3.2`).**

Built for safe, local, completely virtual development, simulation, and validation of custom smartwatch applications — especially the **TurnDot 0.6.0** navigation application — without ever touching, flashing, or pairing with physical hardware.

---

## Key Capabilities

- **Mode A+ — WP3 Apps Mode (`1.0.1.77-wp3.2` + WP3 App Loader + Virtual BLE HCI):** Boots the genuine patched CMF Watch 3 Pro firmware `1.0.1.77-wp3.2` with the real WP3 App Loader (`wp2-loader`) and compiled `TurnDot-0.6.0.wp2app` staged into virtual NAND (`/WP2APPS/`). Press the virtual crown, open **Apps -> TurnDot**, stream live TurnDot v2 navigation cues over a genuine local **Virtual BLE HCI H4 <-> Zephyr BLE <-> WeWear `K` Channel (`wp3-stub v19`)** pipe (receiving real `TA2` receipts), exit with the crown back to the original Watch 3 Pro watch face without rebooting, and run stock Watch 3 Pro apps (e.g., `Exercise`). Works 100% offline after one-time guided setup (no Pyodide CDN, no `netsimd`, no physical Bluetooth).
- **Mode A — Pure Stock Watch 3 Pro (`wp3-stock`, `1.0.1.77`):** Boots the unmodified stock CMF Watch 3 Pro firmware `1.0.1.77` locally using the upstream AGPL-3.0 ATS3089C QEMU-WASM engine served over a cross-origin isolated loopback HTTP server (`COOP`/`COEP` + `SharedArrayBuffer`). Works 100% offline after one-time guided setup.
- **Mode B — Standalone TurnDot ARM Development Runtime:** Executes the actual compiled ARM Cortex-M4 Thumb binary (`TurnDot-0.6.0.wp2app`, ABI 1.3, 48,648 loaded bytes) using `unicorn==2.1.4` inside an interactive event-driven worker with pixel-accurate `466×466` RGB565 rendering, crown/touch injection, CPU/RAM snapshots, 14-ACK fixture replay, and crash detection.
- **Mode C — Navigation Simulation & Virtual Pixel Companion:** Simulates Google Maps navigation over the authoritative TurnDot v2 wire protocol (`TD2H`, `TD2N`, `TD2D`, 16-byte `TA2` receipts) with synthetic Sri Lanka/Colombo routes, JSON/GPX route imports, variable playback speed (`0.5×`–`10×`), and deterministic network fault injection — targeting either **Mode A+ WP3 Apps** (over Virtual BLE HCI) or **Mode B** (over NDJSON).
- **Experimental Sound Studio (`WP2ACT` Ringtone Lab):** Imports `.wav`, `.mp3`, `.ogg`, `.flac`, `.m4a`, `.aac`, `.webm` or built-in test chimes (`Glyph Pulse`, `Nav Ping`, `Alarm Chime`) into the 11 verified Watch 3 Pro `sdfs_k.bin` `.act` audio slots (`welcome.act`, `ring1..5.act`, `alarm.act`, `find.act`, etc.), resamples to 16 kHz mono Int16 PCM with trim/gain/normalize/fade DSP, previews original vs edited audio, exports WAV, restores single slots or the full bank, and tests playback strictly inside the emulator (`QEMU_WP2_STOCK_AUDIO`, 2 MiB hard DSP limit).
- **Interactive Physical Watch 3 Pro Model & Developer Tools:** Original silver metallic case, rounded aluminum-style bezel, light-grey silicone strap, textured rotary crown (2D front/perspective/fullscreen/display-only views + optional Three.js 3D inspection + zero-reflection pixel-inspection mode), hardware sensor panel with explicit compatibility ratings, live UART/BLE/wire consoles, framebuffer inspector, native 466×466 PNG capture, and session recording/replay.

---

## Quick Start

```powershell
# 1. Install Node.js dependencies
npm install

# 2. Set up the local Python 3.11 Unicorn + WP3 AOTA worker environment
py -3.11 -m venv worker\.venv
worker\.venv\Scripts\python.exe -m pip install -r worker\requirements.txt

# 3. Run in development mode
npm run dev

# 4. Run all automated regression tests (23 Vitest + 12 Python ARM & WP3 Firmware tests)
npm test

# 5. Build reproducible Windows deliverables (EXE, NSIS Setup, Portable ZIP)
.\build-windows.ps1
```

---

## Repository Layout

- `TurnDot/` — Original preserved TurnDot 0.6.0 project (source, tests, evidence, verified `.wp2app`, `SHA256SUMS` intact).
- `upstream/` — Isolated upstream references (`cmf-watch-utils` `d64b763f`, `cmf-watch-sdk` `9545666f`).
- `electron/` — Secure Electron main process, loopback COOP/COEP HTTP server, stock/WP3 Apps cache managers, Sound Studio bank manager, and ARM worker supervisor.
- `worker/` — Event-driven `unicorn==2.1.4` Cortex-M4 worker (`turndot_worker.py`), `.wp2app` package parser (`wp2pkg.py`), offline WP3 AOTA/SDFS unpacker (`wp3_firmware.py`), and PyInstaller bundle script.
- `src/` — React + TypeScript + Tailwind Nothing-inspired desktop UI, Watch 3 Pro 2D/3D chassis, ATS3089C WASM adapter, Virtual BLE HCI H4 controller, NAND `/WP2APPS/` storage mapper, `WP2ACT` audio DSP, TurnLink protocol engine, and developer tools.
- `tests/` — Automated Vitest TypeScript (23 tests) and Python unittest (12 tests) suites.
- `docs/screenshots/` — Live verification screenshots captured directly from the packaged `TurnDot-Watch-Lab.exe`.

## Documentation Index

- [ARCHITECTURE.md](ARCHITECTURE.md) — System design, WP3 Apps NAND/BLE architecture, Sound Studio pipeline, and security model.
- [HARDWARE_COMPATIBILITY.md](HARDWARE_COMPATIBILITY.md) — Feature-by-feature compatibility table across Modes A, A+ (WP3 Apps), B, C, and Sound Studio.
- [EMULATOR_LIMITATIONS.md](EMULATOR_LIMITATIONS.md) — Known virtualization limits, stock vs patched firmware distinction, and safety boundaries.
- [BUILD.md](BUILD.md) — Detailed build, worker bundling, and Windows packaging instructions.
- [TEST_RESULTS.md](TEST_RESULTS.md) — Automated verification, 14-ACK fixture replay, and 9-step packaged Watch 3 Pro test evidence.
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) — AGPL-3.0, MIT, GPL-2.0 attribution and proprietary asset exclusions.
- [ROADMAP.md](ROADMAP.md) · [CHANGELOG.md](CHANGELOG.md) · [PROJECT_STATUS.md](PROJECT_STATUS.md)

---

## Safety Disclaimer

**Virtual laboratory only.** TurnDot Watch Lab never flashes a physical watch, modifies bootloaders, writes to physical Bluetooth GATT characteristics, pairs with physical hardware, or reads personal notifications/GPS data. Passing tests in this simulator never constitute proof of safe physical installation.

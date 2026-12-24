# Changelog

All notable changes to TurnDot Watch Lab are documented here.

## [1.1.0] - 2026-12-21

### Added
- **Genuine WP3 Apps Mode (`1.0.1.77-wp3.2` inside Watch 3 Pro):**
  - Offline Python Watch 3 Pro AOTA & SDFS unpacker (`worker/wp3_firmware.py`) bundled directly into `turndot-arm-worker.exe` (eliminating Pyodide CDN dependencies).
  - TypeScript virtual NOR/NAND FAT16 `/WP2APPS/` storage staging layer (`src/emulator/wp3AppsStorage.ts`) porting upstream `cmf-watch-utils` `d64b763f` `app-storage.mjs` and `boot-image.mjs`.
  - WP3 Apps resource & 8-slot manager (`electron/wp3AppsManager.ts`) supporting guided FMC download or local import of patched Watch 3 Pro firmware `1.0.1.77-wp3.2` (`htlnxi9413x1m1n`) and WP3 App Loader (`mpbt5dxo5ub4qsl`), defaulting Slot 0 to verified `TurnDot-0.6.0.wp2app`.
  - Verified full 9-step end-to-end execution inside packaged `TurnDot-Watch-Lab.exe`: Watch 3 Pro boot -> crown press -> `Apps` -> WP3 App Loader -> launch `TurnDot 0.6.0` -> live changing navigation cues & ETA -> crown exit -> original Watch 3 Pro watch face without reboot -> stock `Exercise` app still functional.
- **Zero-`netsimd` Virtual BLE HCI H4 Bridge (`src/emulator/virtualBleHci.ts`):**
  - Connects compiled-in QEMU `chardev-pipe` + `wp2-hci` to custom Emscripten MEMFS character devices (`/watch/hci.in`, `/watch/hci.out`).
  - Implements ATS3089C BLE HCI controller, L2CAP ATT/Signaling, Zephyr GATT discovery, virtual NOR pairing secret (`AT GETSECRET`/`AT SETSECRET`), stock bind (`0x8047..0x804D`) enabling `wp3_kick()` `host_listens()`, and WP3 Stub v19 `K` channel (`0xFFFF/0x90A5 MSG`, `0x90A7 PING`, `0xB0A6 EVENT` unsolicited `TA2` receipts).
  - Live routing from Mode C Virtual Pixel Phone Companion into TurnDot running inside Watch 3 Pro (`17/17` TX->TA2 receipts verified).
- **Experimental Sound Studio (`src/audio/wp2act.ts`, `electron/soundManager.ts`, `src/components/SoundStudioPanel.tsx`):**
  - Exact 11-slot Watch 3 Pro `sdfs_k.bin` `.act` catalog (`welcome.act`, `ring1..5.act`, `poweroff.act`, `find.act`, `di.act`, `alarm.act`, `aging.act`).
  - Audio import (`.wav/.mp3/.ogg/.flac/.m4a/.aac/.webm`), 3 synthetic test chimes (`Glyph Pulse`, `Nav Ping`, `Alarm Chime`), 16 kHz mono Int16 PCM waveform/trim/gain/normalize/fade DSP, original vs edited Web Audio preview, WAV export, single-slot & full bank restore, and emulator-only playback (`QEMU_WP2_STOCK_AUDIO`, enforcing QEMU's 2 MiB `WP2_DSP_CLIPS` ceiling).
- **Expanded Automated Regression Suite (`35 / 35` passing):**
  - Added `tests/wp3AppsStorage.test.ts` (6 tests: NAND FAT16 `/WP2APPS/` staging, `.wp2app` validation, HCI H4 packet framing regression), `tests/wp2act.test.ts` (5 tests: `WP2ACT` parsing/serialization, 2 MiB cap, WAV export, DSP pipeline), and `tests/test_wp3_firmware.py` (3 tests: AOTA/SDFS unpacking & CRC validation).

### Changed
- Switched ATS3089C QEMU-WASM clock pacing from `-icount shift=3,align=off` to `-icount shift=3,align=on` in `src/emulator/stockAdapter.ts` so guest virtual time aligns 1:1 with host wall time, fixing TurnDot's 2 s skew (`LATE`) / 12 s stale (`UPDATE LOST`) timers under live Virtual BLE and stabilizing Sound Studio audio playback.
- Added automatic TurnDot session resync on `TA2 = 4 (LATE)` in `src/App.tsx` and enabled Virtual Pixel Phone telemetry against active WP3 Apps TurnDot sessions while keeping standalone ARM worker `IDLE`.
- Hardened `WatchChassis.tsx` pointer capture for synthetic/automated touch events and updated Windows installer target to `TurnDot-Watch-Lab-Setup-1.1.0.exe`.

### Fixed
- Fixed a 1-byte off-by-one allocation in `VirtualBleHciController.sendCommandComplete()` (`6 + result.length` instead of `7 + result.length`) that previously appended a trailing zero byte after `HCI Reset`.

---

## [1.0.0-alpha] - 2026-12-21

### Added
- **Phase 1 — Inspection & Architecture:** Preserved original TurnDot 0.6.0 under `TurnDot/`. Cloned upstream `fmctools/cmf-watch-utils` (`d64b763f`, LFS smudge skipped) and `fmctools/cmf-watch-sdk` (`9545666f`). Verified `TurnDot-0.6.0.wp2app` (`SHA-256: 37792b0d7fed9afa87b15b792bbda371efea10cead82dbf58bd5e6b2a2a73717`). Selected Backend A (local WASM ATS3089C over COOP/COEP loopback HTTP) as primary stock backend.
- **Phase 2 — Desktop Foundation & Physical Watch Model:** Secure Electron 35 + React 19 + TypeScript 5.8 + Tailwind CSS desktop application with Nothing-inspired industrial design (`#0D0E10`, `#17181B`, `#FF542E`), original silver metallic / light-grey silicone CMF Watch 3 Pro chassis, textured 2-o'clock crown with drag/wheel/press animations, 2D front/perspective/display-only views, interactive Three.js 3D inspection view, zoom controls, and 1:1 pixel-accurate inspection mode.
- **Phase 3 — Local Watch 3 Pro Stock Emulator (Mode A):** Integrated upstream ATS3089C QEMU-WASM (`wp3-stock`, firmware `1.0.1.77`) through `src/emulator/stockAdapter.ts` served by a loopback-only COOP/COEP HTTP server with `.wasm` MIME headers, First-Run Setup Wizard, local AppData offline cache, DAC Web Audio playback, motor haptic telemetry, UART console, and virtual NOR/NAND flash snapshots.
- **Phase 4 — Interactive TurnDot ARM Runtime (Mode B):** Built event-driven `unicorn==2.1.4` Cortex-M4 NDJSON worker (`worker/turndot_worker.py`) + standalone `.wp2app`/CF5 icon parser (`worker/wp2pkg.py`), bundled into standalone `turndot-arm-worker.exe` via PyInstaller (with `IMAGE_DLLCHARACTERISTICS_GUARD_CF` cleared to match CPython for Unicorn TCG JIT compatibility).
- **Phase 5 — Navigation Simulation & Virtual Pixel Companion (Mode C):** Implemented authoritative `TD2H`/`TD2N`/`TD2D`/`TA2` wire engine (`src/protocol/turnLink.ts`), synthetic Sri Lanka/Colombo journeys (Duplication Rd, Galle Rd, Flower Rd, Colombo Fort Station, Bambalapitiya, Kollupitiya, Marine Drive), JSON/GPX route importers, variable speed playback (`0.5×`–`10×`), and network fault injection.
- **Phase 6 — Hardware Simulation, App Manager & Developer Tools:** Implemented sensor panel with explicit compatibility ratings, interactive tilt pad, Application Manager with `.wp2app` validation & labelled original HTML preview, expandable bottom diagnostics console, framebuffer pixel sampler, 466×466 PNG capture, CPU/RAM snapshots, and session recording/replay.
- **Phase 7 — Validation & Polish:** 21 automated tests (12 Vitest + 9 Python ARM Cortex-M4 tests including 14/14 channel fixture ACKs, 3/3 pixel-exact PNG diffs, and 15-session memory stability test). Fixed heartbeat concurrency guard, 3D caption spacing, `TD2 LIVE` pill wrapping, and stock watch-face ready synchronization.
- **Phase 8 — Windows Distribution:** Reproducible `build-windows.ps1` producing unsigned development deliverables `TurnDot-Watch-Lab.exe`, `TurnDot-Watch-Lab-Setup-1.0.0.exe` (NSIS), and `TurnDot-Watch-Lab-Portable.zip`.

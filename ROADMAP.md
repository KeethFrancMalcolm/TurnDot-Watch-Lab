# TurnDot Watch Lab — Roadmap

## v1.0.0-alpha (Completed)
- Secure Electron + React + TypeScript desktop shell with Nothing-inspired industrial design (`#0D0E10`, `#17181B`, `#FF542E`).
- Original interactive silver/light-grey CMF Watch 3 Pro 2D + optional Three.js 3D hardware chassis.
- Mode A: Local ATS3089C Watch 3 Pro (`1.0.1.77`) WASM emulator over loopback COOP/COEP HTTP with First-Run Setup Wizard, offline cache, DAC audio, motor telemetry, UART console, and NOR/NAND flash snapshots.
- Mode B: Interactive `unicorn==2.1.4` ARM Cortex-M4 runtime for `.wp2app` packages, verified against `TurnDot-0.6.0.wp2app` and bundled via PyInstaller.
- Mode C: Virtual Pixel Phone Companion implementing the authoritative `TD2H`/`TD2N`/`TD2D`/`TA2` protocol, synthetic Colombo routes, JSON/GPX import, and fault injection.
- Application Manager, Hardware Simulation Panel, Developer Console, Session Recording/Replay, and Automated Regression Suite (14-ACK channel fixture validation).

## v1.1.0 (Completed — Current Release)
- **Genuine Watch 3 Pro WP3 Apps Execution (`1.0.1.77-wp3.2`):** Full integration of upstream `cmf-watch-utils` (`d64b763f`) Watch 3 Pro WP3 Apps support with offline Python AOTA/SDFS unpacking (`worker/wp3_firmware.py`), FAT16 NAND `/WP2APPS/` staging (`src/emulator/wp3AppsStorage.ts`), and real `TurnDot-0.6.0.wp2app` launch/exit inside Watch 3 Pro without rebooting.
- **Zero-`netsimd` Virtual BLE HCI H4 Bridge (`src/emulator/virtualBleHci.ts`):** Native Emscripten `/watch/hci` pipe wired directly to QEMU `wp2-hci`, performing Zephyr GATT discovery, virtual NOR pairing, stock bind, and WP3 Stub v19 `K` channel `TD2`/`TA2` live navigation telemetry (`17/17` verified).
- **Real-Time Wall-Clock Pacing (`-icount shift=3,align=on`):** Synchronizes guest `api.now()` 1:1 with host wall time for reliable TurnDot freshness deadlines and Sound Studio playback.
- **Experimental Sound Studio (`WP2ACT` Ringtone Lab):** Custom Watch 3 Pro ringtone import, 16 kHz mono Int16 waveform/trim/gain/normalize/fade editor, original vs edited preview, WAV export, slot/full restore, and emulator-only playback (`QEMU_WP2_STOCK_AUDIO`, 2 MiB hard cap).
- **Expanded Verification & Packaging:** 35/35 automated tests + live 9-step packaged `TurnDot-Watch-Lab.exe` verification across WP3 Apps and Sound Studio.

## v1.2.0 (Next Recommended Milestone)
- **Live Source Rebuild & Hot-Reload Loop:** Integrate optional `cargo build --target thumbv7em-none-eabi` + `wp2apps` repacking directly inside Watch Lab so developers can edit `TurnDot/watch/src/*.rs` and hot-reload the rebuilt `.wp2app` into Mode B or re-stage Slot 0 in WP3 Apps Mode in one click.
- **Native Windows QEMU (Backend B) Managed Runtime:** Guided optional download and automated MSYS2/DLL packaging for faster-than-TCI native `qemu-system-arm.exe` execution and rapid cold boot times (< 15s).
- **WebM / GIF Screen Recording:** Direct native-resolution 466×466 video & animated GIF export alongside session event timelines.

## v1.3.0 (Future)
- **Multi-App SDK Sandbox Expansion:** Support additional ABI 1.4+ SDK slots (widgets, persistent app storage, custom fonts) across both Mode B and WP3 Apps Mode as community WP3 apps mature.
- **Code-Signed Releases:** Integrate Windows Authenticode signing for official production installers.

# TurnDot Watch Lab — Roadmap

## v1.0.0-alpha (Current Milestone)
- Secure Electron + React + TypeScript desktop shell with Nothing-inspired industrial design.
- Original interactive silver/light-grey CMF Watch 3 Pro 2D + optional Three.js 3D hardware chassis.
- Mode A: Local ATS3089C Watch 3 Pro (`1.0.1.77`) WASM emulator over loopback COOP/COEP HTTP with First-Run Setup Wizard, offline cache, DAC audio, motor telemetry, UART console, and NOR/NAND flash snapshots.
- Mode B: Interactive `unicorn==2.1.4` ARM Cortex-M4 runtime for `.wp2app` packages, verified against `TurnDot-0.6.0.wp2app` and bundled via PyInstaller.
- Mode C: Virtual Pixel Phone Companion implementing the authoritative `TD2H`/`TD2N`/`TD2D`/`TA2` protocol, synthetic Colombo routes, JSON/GPX import, and fault injection.
- Application Manager, Hardware Simulation Panel, Developer Console, Session Recording/Replay, and Automated Regression Suite (including 14-ACK channel fixture validation).
- Reproducible Windows deliverables (`TurnDot-Watch-Lab.exe`, NSIS installer, portable ZIP).

## v1.1.0 (Next Recommended Milestone)
- **Live Source Rebuild & Hot-Reload Loop:** Integrate optional `cargo build --target thumbv7em-none-eabi` + `wp2apps` repacking directly inside Watch Lab so developers can edit `TurnDot/watch/src/*.rs` and hot-reload the rebuilt `.wp2app` into Mode B in one click.
- **Native Windows QEMU (Backend B) Managed Runtime:** Guided optional download and automated MSYS2/DLL packaging for higher-FPS native `qemu-system-arm.exe` execution and desktop virtual Bluetooth OTA testing.
- **WebM / GIF Screen Recording:** Direct native-resolution video & animated GIF export from the 466×466 framebuffer alongside session event timelines.

## v1.2.0 (Future)
- **Watch 3 Pro App Loader Integration (Blocked on Upstream):** If `fmctools/cmf-watch-utils` publishes a verified Watch 3 Pro `1.0.1.77` App Loader preset, evaluate running `.wp2app` packages inside Mode A stock firmware alongside Mode B.
- **Multi-App SDK Sandbox Expansion:** Support additional ABI 1.4+ SDK slots (widgets, persistent app storage, custom fonts) as community WP3 apps mature.
- **Code-Signed Releases:** Integrate Windows Authenticode signing for official non-alpha releases.

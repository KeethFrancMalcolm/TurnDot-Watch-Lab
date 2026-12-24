# TurnDot Watch Lab — Project Status

**Current Version:** `1.1.0`  
**Status:** **v1.0.0-alpha (PHASES 1–8) & v1.1.0 UPGRADE (WP3 APPS + VIRTUAL BLE + SOUND STUDIO) COMPLETED & VERIFIED**  
**Last Updated:** 2026-12-21  
**Workspace:** `C:\Users\user\Desktop\TurnDot-Watch-Lab`

---

## Release & Objective Tracker

| Milestone | Scope | Status | Verification Summary |
|---|---|---|---|
| **v1.0.0-alpha (Phases 1–8)** | Desktop shell, Nothing UI, 2D/3D Watch 3 Pro chassis, Pure Stock `1.0.1.77` Mode A, Standalone Unicorn Cortex-M4 Mode B, Virtual Pixel Phone Mode C, Sensors, App Manager, 14-ACK replay, Windows packaging | **DONE** | Original `TurnDot/` preserved (`4/4` `SHA256SUMS` match). All core modes visually verified (`docs/screenshots/01..06*.png`). |
| **v1.1.0 — Primary Objective** | Genuine `TurnDot 0.6.0` ARM execution inside emulated Watch 3 Pro firmware `1.0.1.77-wp3.2` (`jx402_08`) with WP3 App Loader & Virtual BLE HCI H4 | **DONE (9/9 VERIFIED)** | Verified end-to-end on packaged `TurnDot-Watch-Lab.exe` (`ARM: IDLE`): Watch 3 Pro boot -> crown press -> `Apps` -> WP3 App Loader -> launch `TurnDot 0.6.0` -> live `TD2`/`TA2` navigation cues (`17/17` ACKs) -> crown exit -> original Watch 3 Pro watch face without reboot -> stock `Exercise` app works (`docs/screenshots/11..18*.png`). |
| **v1.1.0 — Secondary Objective** | Experimental Sound Studio (`WP2ACT` ringtone import, 16 kHz mono Int16 DSP editor, preview, WAV export, restore, emulator-only playback) | **DONE & VERIFIED** | All 11 Watch 3 Pro `sdfs_k.bin` `.act` slots mapped, 2 MiB QEMU DSP limit enforced, tested via Vitest (5/5) and packaged EXE (`docs/screenshots/10-sound-studio-custom.png`). |
| **v1.1.0 — Regression & Packaging** | Automated regression tests (`35/35`), PyInstaller worker bundle, Windows v1.1.0 EXE / NSIS Setup / Portable ZIP | **DONE & VERIFIED** | `npm run typecheck` (0 errors), `npm run test:unit` (`23/23`), `npm run test:arm` (`12/12`), `verify-worker-exe.mjs` (14/14 ACKs + 3/3 PNGs), packaged `TurnDot-Watch-Lab.exe` live smoke exit `0`. |

## Verified Windows Deliverables (v1.1.0 Unsigned Development Builds)

| Artifact | Location | Size | SHA-256 |
|---|---|---|---|
| Standalone Executable | `dist-win/win-unpacked/TurnDot-Watch-Lab.exe` | 191.91 MB | `67b9ab3d15bc47c5fdbc2c61ac1ccb5bf2a7c4e049033f1a7a80e5e44fa0aa4a` |
| Windows Installer (NSIS) | `dist-win/TurnDot-Watch-Lab-Setup-1.1.0.exe` | 104.55 MB | `44d3e96ce1559f4c4043023dde1803294fb56f0d6df1fc643e967000c919347d` |
| Portable Distribution | `dist-win/TurnDot-Watch-Lab-Portable.zip` | 141.09 MB | `89ae9e77275739988e594403b83fda1c8e835326a2143dfaa767785ec025b693` |

## Recommended Next Milestone (`v1.2.0`)

1. **In-App Rust Watch Rebuild & Hot-Reload:** Add one-click `cargo build --target thumbv7em-none-eabi` + `wp2apps` repacking for rapid edits to `TurnDot/watch/src/*.rs` directly inside Watch Lab (feeding both Mode B and WP3 Apps Slot 0).
2. **Native Windows QEMU Backend B Automation:** Add optional guided setup of `cmf-emulator-windows-x64.tar.gz` + runtime DLLs for faster-than-TCI stock/WP3 Apps cold boots.
3. **WebM / Animated GIF Recording:** Stream native 466×466 canvas frames to WebM/GIF directly from the Testing panel.

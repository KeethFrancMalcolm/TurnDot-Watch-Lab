# Automated Validation & Test Results — TurnDot Watch Lab `1.1.0`

**Date:** 2026-12-21  
**Target Device:** CMF Watch 3 Pro (`Model D399`, `Board jx402_08`, `SoC ATS3089C`, `Firmware 1.0.1.77` & `1.0.1.77-wp3.2`, `466×466`)  
**Host Environment:** Windows 11 x64 (`10.0.26300`), Node.js `v24.16.0`, Python `3.11.2`, Electron `35.7.5`, Unicorn `2.1.4`

---

## Summary Scorecard

| Suite | Passed | Failed | Untested / Blocked | Notes |
|---|---|---|---|---|
| **TypeScript Typecheck (`npm run typecheck`)** | **PASS** | 0 | 0 | Zero renderer or Electron main/preload errors (`tsc --noEmit`) |
| **Vitest TypeScript Suite (`npm run test:unit`)** | **23** | 0 | 0 | 6 test files: `turnLink`, `routes`, `stockManager`, `loopbackServer`, `wp3AppsStorage` (incl. HCI H4), `wp2act` (Sound Studio) |
| **Python ARM & WP3 Firmware Suite (`npm run test:arm`)** | **12** | 0 | 0 | `test_arm_worker.py` (9/9: live ARM `TurnDot-0.6.0.wp2app`, 14/14 ACKs, 3/3 PNGs, 6s/12s timers, snapshots, 15-session leak check) + `test_wp3_firmware.py` (3/3: offline WP3 AOTA/SDFS unpacker) |
| **Standalone PyInstaller EXE (`turndot-arm-worker.exe`)** | **PASS** | 0 | 0 | `node scripts/verify-worker-exe.mjs`: 14/14 ACKs, 3/3 pixel-exact PNGs, `stack_written=984 B`, clean exit `0` (`1.17s`, `DllCharacteristics=0x8160`, bundles `wp3_firmware`) |
| **Packaged `TurnDot-Watch-Lab.exe` — v1.1.0 9-Step WP3 Apps + Sound Studio** | **9/9 + Audio PASS** | 0 | 0 | Executed live on packaged `dist-win/win-unpacked/TurnDot-Watch-Lab.exe` (`--smoke-capture=docs/screenshots --smoke-wp3-apps`, exit code `0`); all 9 screenshots visually inspected |
| **Packaged `TurnDot-Watch-Lab.exe` — v1.0.0 Core Modes A / B / C / 3D** | **PASS** | 0 | 0 | Verified Pure Stock `1.0.1.77`, Mode B TurnDot, Mode C Navigation, 3D Three.js view, and 14-ACK UI replay (`docs/screenshots/01..06*.png`) |
| **Preserved Original TurnDot 0.6.0 Integrity** | **4/4 MATCH** | 0 | 0 | All workspace files listed in `TurnDot/SHA256SUMS` match byte-for-byte |
| **Physical Watch Hardware / BLE / Nothing X** | — | — | **Intentionally Excluded** | Virtual development laboratory only; physical flashing & BLE are excluded by safety policy |

---

## v1.1.0 Packaged Watch 3 Pro Demonstration Matrix (9/9 Steps + Sound Studio)

All steps below were executed inside the packaged `TurnDot-Watch-Lab.exe` with standalone Unicorn ARM explicitly **`ARM: IDLE`** (proving genuine ATS3089C guest execution with zero fake overlays or hidden engine switching):

| Step | Requirement | Status | Observed Runtime Telemetry & Screenshot Evidence |
|---|---|---|---|
| **Pre** | Experimental Sound Studio custom ringtone bank (`WP2ACT`) | **PASSED** | Generated `Glyph Pulse`, saved to slot `#5 (ring1.act)` (`1033 / 2048 KiB`), toggled `Use Custom Sound Bank on Boot` -> [`10-sound-studio-custom.png`](docs/screenshots/10-sound-studio-custom.png) |
| **1** | Boot original Watch 3 Pro interface (`1.0.1.77-wp3.2`) | **PASSED** | Booted to original Watch 3 Pro watch face (`faceReady=true` at `t=72s`, Virtual BLE HCI + `wp3-stub v19 · K` `bleReady=true` at `t=78s`) -> [`11-wp3-apps-watchface.png`](docs/screenshots/11-wp3-apps-watchface.png) |
| **2** | Press virtual crown to open Watch 3 Pro app menu | **PASSED** | Original Watch 3 Pro launcher opened with **`Apps`** entry at top -> [`12-wp3-apps-menu.png`](docs/screenshots/12-wp3-apps-menu.png) |
| **3** | Find `TurnDot` via Watch 3 Pro `Apps` menu | **PASSED** | Tapping `Apps` `(220, 118)` launched WP3 App Loader listing **`TurnDot`** with its 96×96 icon -> [`13-wp3-app-loader.png`](docs/screenshots/13-wp3-app-loader.png) |
| **4** | Launch actual compiled `TurnDot 0.6.0` ARM application | **PASSED** | Tapping TurnDot `(200, 180)` launched compiled binary inside Watch 3 Pro (`runningSlot=0`, `ACTIVE APP: TurnDot`, `WP3 APPS · RUNNING`, `ARM: IDLE`), displaying `TURN.DOT / TAP FOR DEMO` -> [`14-wp3-turndot-launched.png`](docs/screenshots/14-wp3-turndot-launched.png) |
| **5** | Receive simulated navigation instructions over Virtual BLE | **PASSED** | Live `TD2H`/`TD2N` over Virtual BLE HCI -> WeWear `0xFFFF/0x90A5` -> `api.recv()`; real `TA2` receipts returned (`TD2 LIVE`, `ACK 2`, `MISS 0`, `ARM: IDLE`); watch displays `DRIVE / LEFT / 450 M / DUPLICATION RD / ETA 19:05` -> [`15-wp3-turndot-nav-cue1.png`](docs/screenshots/15-wp3-turndot-nav-cue1.png) |
| **6** | Display changing directions, distances, street, and ETA | **PASSED** | Advanced synthetic Colombo route (`TD2 LIVE`, `ACK 10`, `MISS 0`, `ARM: IDLE`); watch updated cleanly to `DRIVE / RIGHT / 160 M / MARINE DRIVE / ETA 19:07` -> [`16-wp3-turndot-nav-cue2.png`](docs/screenshots/16-wp3-turndot-nav-cue2.png) |
| **7** | Exit TurnDot cleanly using virtual crown | **PASSED** | Virtual crown press exited TurnDot back to WP3 App Loader (`runningSlot=255`, `TX MSG 17 / RX TA2 17`) |
| **8** | Return to original Watch 3 Pro watch face without rebooting | **PASSED** | Second crown press returned directly to original Watch 3 Pro watch face (`18:03 Mon 21`, `ACTIVE APP: None (Watch UI)`, `TX MSG 17`, `RX TA2 17`, zero reboot) -> [`17-wp3-after-crown-exit.png`](docs/screenshots/17-wp3-after-crown-exit.png) |
| **9** | Confirm existing stock Watch 3 Pro applications still work | **PASSED** | Opened Watch 3 Pro stock **`Exercise`** app (`Outdoor run / Indoor run`) cleanly after exiting TurnDot without rebooting -> [`18-wp3-stock-app-working.png`](docs/screenshots/18-wp3-stock-app-working.png) |

---

## Detailed Automated Regression Matrix (`35 / 35` Tests)

| Capability | Status | Evidence / Observed Result |
|---|---|---|
| `TurnDot-0.6.0.wp2app` SHA-256 & metadata | **PASSED** | `37792b0d7fed9afa87b15b792bbda371efea10cead82dbf58bd5e6b2a2a73717`, `49,280 B` package, `48,648 B` loaded, target `wp3`, ABI `1.3`, 96×96 CF5 icon decoded |
| Reject incompatible width (`454`) & ABI (`1.2`) | **PASSED** | Guest returned `-1` (width) and `-2` (ABI minor) |
| Framebuffer dimensions (`466×466`) & RGB565->RGBA8888 | **PASSED** | Bit-replicated conversion matches reference PNGs with `0` diff pixels; reserved `88×32` top clock zone verified blank |
| Clockwise / Counterclockwise crown, touch toggle & boundary rejection | **PASSED** | `+1` -> Arrival view, `-1` -> Turn view, `TOUCH_DOWN(233,233)` toggles, `(10,10)` outside radius `233` rejected |
| 6-second Arrival auto-return & 12-second stale timeout | **PASSED** | Exact boundary verified at `t+5999`/`t+6000 ms` and `t+11999`/`t+12000 ms` (`UPDATE LOST`) |
| Rerouting, ETA change, duplicate & old session rejection | **PASSED** | Verified `TA2=0` (OK), `TA2=1` (DUP), `TA2=2` (REOPEN), `TA2=3` (OLD), reconnect with `session+1`, 75s source cap & 4s heartbeat |
| 14-ACK Channel Fixture Replay (`TurnDot/evidence/journeys/channel/wire.txt`) | **PASSED** | **14 / 14** receipts matched byte-for-byte (`[0,0,1,0,3,0,0,0,0,3,0,0,0,0]`), `stack_written = 984 B`, **0 diff pixels** across `expired.png`, `recovered.png`, `last.png` |
| Mode B CPU/RAM/Clock snapshot, exit, restart & 15-session leak test | **PASSED** | Deterministic restore, clean `BUTTON` exit `0`, 15 consecutive sessions `< 512 KB` retained `tracemalloc` delta |
| WP3 Offline AOTA/SDFS Unpacker (`tests/test_wp3_firmware.py`) | **PASSED** | 3/3 tests: synthetic AOTA container unpacking, `sdfs_k.bin` parsing, CRC/board `jx402_08` validation |
| WP3 NAND FAT16 `/WP2APPS/` Staging & Virtual BLE HCI H4 (`tests/wp3AppsStorage.test.ts`) | **PASSED** | 6/6 tests: `LOADER.BIN`/`APP0.BIN`/`INDEX.BIN` staging, `.wp2app` verification, HCI Command Complete framing (`h4PacketSize === 7`) |
| Sound Studio `WP2ACT` DSP & 2 MiB Cap (`tests/wp2act.test.ts`) | **PASSED** | 5/5 tests: 11-slot catalog, `WP2ACT` round-trip, 2 MiB hard ceiling rejection, WAV export, resample/trim/normalize/fade |
| Synthetic Colombo routes + JSON / GPX import + Loopback COOP/COEP | **PASSED** | 12/12 core TypeScript tests passing; `.wasm` MIME, `COOP`/`COEP`, traversal blocking, offline stock cache validation |
| Windows packaging (`TurnDot-Watch-Lab.exe`, NSIS 1.1.0, Portable ZIP) | **PASSED** | All 3 unsigned development deliverables built cleanly via `.\build-windows.ps1` |
| Interactive NSIS GUI install wizard click-through | **UNTESTED** | NSIS installer generated and verified intact; interactive OS install left to user discretion |
| Native Windows QEMU Backend B | **UNTESTED** | Optional settings path provided; MSYS2 UCRT64 is not installed on this host (Backend A WASM verified) |
| Real-time WebM/GIF screen video recording | **UNIMPLEMENTED (v1.2.0)** | Native 466×466 PNG screenshot capture and JSON session recording/replay are implemented and verified |

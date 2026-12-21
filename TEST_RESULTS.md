# Automated Validation & Test Results — TurnDot Watch Lab `1.0.0-alpha`

**Date:** 2026-12-21  
**Target Device:** CMF Watch 3 Pro (`Model D399`, `Board jx402_08`, `SoC ATS3089C`, `Firmware 1.0.1.77`, `466×466`)  
**Host Environment:** Windows 11 x64 (`10.0.26300`), Node.js `v24.16.0`, Python `3.11.2`, Electron `35.7.5`, Unicorn `2.1.4`

---

## Summary Scorecard

| Suite | Passed | Failed | Untested / Blocked | Notes |
|---|---|---|---|---|
| **Vitest TypeScript Suite (`npm run test:unit`)** | **12** | 0 | 0 | Protocol `TD2H`/`TD2N`/`TD2D`/`TA2`, routes, JSON/GPX import, offline stock cache, COOP/COEP loopback server |
| **Python Unicorn Cortex-M4 ARM Suite (`npm run test:arm`)** | **9** | 0 | 0 | Live ARM execution of `TurnDot-0.6.0.wp2app`, 14/14 ACKs, 3/3 PNGs, 6s/12s timers, snapshots, 15-session memory check |
| **Standalone PyInstaller EXE (`turndot-arm-worker.exe`)** | **PASS** | 0 | 0 | Verified zero-Python standalone 14/14 ACKs + 3/3 PNGs (`1.39s`, CFG flag cleared to `0x8160` for Unicorn JIT) |
| **Packaged `TurnDot-Watch-Lab.exe` Live UI & Stock Boot** | **PASS** | 0 | 0 | Verified Mode B TurnDot, Mode C Navigation, 3D Three.js view, 14-ACK UI replay, and Mode A Stock `1.0.1.77` watch face |
| **Preserved Original TurnDot 0.6.0 Integrity** | **4/4 MATCH** | 0 | 0 | All bundled files in `TurnDot/SHA256SUMS` match byte-for-byte |
| **Physical Watch Hardware / BLE / Nothing X** | — | — | **Intentionally Excluded** | Virtual development laboratory only; physical flashing & BLE are excluded by safety policy |

---

## Detailed Automated Verification Matrix

| Capability | Status | Evidence / Observed Result |
|---|---|---|
| `TurnDot-0.6.0.wp2app` SHA-256 & metadata | **PASSED** | `37792b0d7fed9afa87b15b792bbda371efea10cead82dbf58bd5e6b2a2a73717`, `49,280 B` package, `48,648 B` loaded, target `wp3`, ABI `1.3`, 96×96 CF5 icon decoded |
| Reject incompatible width (`454`) & ABI (`1.2`) | **PASSED** | Guest returned `-1` (width) and `-2` (ABI minor) |
| Framebuffer dimensions (`466×466`) & RGB565->RGBA8888 | **PASSED** | Bit-replicated conversion matches reference PNGs with `0` diff pixels; reserved `88×32` top clock zone verified blank |
| Clockwise / Counterclockwise crown & touch toggle | **PASSED** | `+1` -> Arrival view, `-1` -> Turn view, `TOUCH_DOWN(233,233)` toggles |
| Circular screen boundary rejection | **PASSED** | `touch(10, 10)` outside radius `233` cleanly rejected |
| 6-second Arrival automatic return | **PASSED** | Still Arrival at `t+5999 ms`; returns to exact Turn framebuffer at `t+6000 ms` |
| 12-second stale instruction timeout | **PASSED** | Still Guide at `t+11999 ms`; clears to `UPDATE LOST` at `t+12000 ms` |
| Rerouting, ETA change, duplicate & old session rejection | **PASSED** | Verified `TA2=0` (OK), `TA2=1` (DUP), `TA2=2` (REOPEN after pause/resume), `TA2=3` (OLD seq/session), reconnect with `session+1` |
| 75-second source freshness expiry & 4-second heartbeat | **PASSED** | Verified in `tests/turnLink.test.ts`; stale sources downgrade to `TD1|LOST` |
| 14-ACK Channel Fixture Replay (`TurnDot/evidence/journeys/channel/wire.txt`) | **PASSED** | **14 / 14** receipts matched byte-for-byte (`[0,0,1,0,3,0,0,0,0,3,0,0,0,0]`), `stack_written = 984 B`, clean exit code `0` |
| Reference PNG comparisons (`expired.png`, `recovered.png`, `last.png`) | **PASSED** | **0 diff pixels** across all three 466×466 reference images (below 32px simulator clock slot) |
| Mode B CPU/RAM/Clock snapshot & restore | **PASSED** | Deterministic restore verified after state mutation |
| Clean application termination & restart | **PASSED** | `BUTTON` event exits with code `0`; relaunch resets cleanly |
| Memory-leak & multi-session stability | **PASSED** | 15 consecutive full ARM sessions under `tracemalloc` stayed well below 512 KB retained delta; stack `< 2048 B` |
| Synthetic Colombo routes + JSON / GPX import | **PASSED** | Verified Duplication Rd, Galle Rd, Flower Rd, Colombo Fort Station, Bambalapitiya, Kollupitiya, Marine Drive, JSON & GPX parsing |
| Loopback COOP/COEP server & `.wasm` MIME | **PASSED** | `application/wasm`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`, path traversal blocked (`403`/`404`) |
| Offline stock cache & WP3 size enforcement | **PASSED** | Verified offline readiness after local cache setup and rejection of wrong NOR/NAND sizes |
| Stock Watch 3 Pro `1.0.1.77` boot inside packaged EXE | **PASSED** | Booted locally from `%APPDATA%\TurnDot Watch Lab\stock-cache\wp3-stock\` to full analog/digital `14:02 Mon` stock watch face (`view 16 painted`), zero renderer errors |
| Live Three.js 3D Watch 3 Pro inspection view | **PASSED** | Rendered silver metallic case, light-grey strap, knurled crown, and live `ARRIVAL 19:05` OLED texture in packaged EXE |
| Windows packaging (`TurnDot-Watch-Lab.exe`, NSIS, Portable ZIP) | **PASSED** | All 3 unsigned development artifacts built cleanly via `build-windows.ps1` with custom multi-res `.ico` and Windows VersionInfo |
| Interactive NSIS GUI install wizard click-through | **UNTESTED** | NSIS installer generated and verified intact; interactive OS install click-through left to user discretion |
| Native Windows QEMU Backend B | **UNTESTED** | Optional settings path provided; MSYS2 UCRT64 is not installed on this host (Backend A WASM verified as primary) |
| Real-time WebM/GIF screen video recording | **UNIMPLEMENTED (v1.1.0)** | Native 466×466 PNG screenshot capture and JSON session event recording/replay are implemented and verified |

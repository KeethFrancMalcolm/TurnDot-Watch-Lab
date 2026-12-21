# TurnDot Watch Lab — Architecture & Integration Design

**Version:** 1.0.0-alpha  
**Target Hardware:** CMF Watch 3 Pro (`Model D399`, `Board jx402_08`, `SoC ATS3089C`, `Firmware 1.0.1.77`, `Profile wp3-stock`, `Display 466×466 circular`)  
**Workspace Preservation:** Original TurnDot 0.6.0 project is preserved unmodified under `TurnDot/`.

---

## 1. Upstream Source Revisions

| Upstream Repository | Inspected Revision | Verified Baseline | License | Role |
|---|---|---|---|---|
| `fmctools/cmf-watch-utils` | `d64b763f226ff96d052d0ef83112d7234d69f875` (main, 2026-12-17, PR #55) | `7660d625eff7f05484ae699574d20083fa4e3e3b` (`emulator-v0.1.0-preview.12`) | AGPL-3.0 | ATS3089C Watch 3 Pro QEMU/WASM emulator, input/sensor protocol, speaker & storage snapshot modules |
| `fmctools/cmf-watch-sdk` | `9545666ffc720017b4baa66c7fb672df612a4de6` (main) | `9545666ffc720017b4baa66c7fb672df612a4de6` | MIT | `.wp2app` binary package & 96×96 CF5 icon parser (`wp2apps`) |
| `TurnDot 0.6.0` (local) | Packaged `TurnDot-0.6.0.wp2app` (`SHA-256: 37792b0d7fed9afa87b15b792bbda371efea10cead82dbf58bd5e6b2a2a73717`) | 0.6.0 | Local workspace | Compiled ARM Cortex-M4 navigation app, TD2/TA2 wire protocol, QA fixtures |

Upstream repositories are kept isolated under `upstream/` (`cmf-watch-utils` cloned with `GIT_LFS_SKIP_SMUDGE=1` to avoid downloading proprietary firmware blobs into the source tree). Application code interacts with upstream modules exclusively through documented adapter layers in `electron/` and `src/emulator/` so future upstream merges remain decoupled from UI changes.

---

## 2. Emulator Backend Evaluation (Stock Watch Mode A)

| Criterion | Backend A: Local WASM ATS3089C Emulator (Selected Primary) | Backend B: Native Windows QEMU (Optional Advanced) |
|---|---|---|
| **Core engine** | Upstream `qemu-system-arm.wasm` + `qemu-system-arm.js` + `qemu-system-arm.worker.js` (`-M ats3089c-wp2`, `QEMU_WP2_MODEL=wp3`) | Upstream `cmf-emulator-windows-x64.tar.gz` (`qemu-system-arm.exe`) |
| **Windows runtime dependencies** | **Zero** — runs inside Electron's Chromium WebAssembly threads with `SharedArrayBuffer` | Requires MSYS2 UCRT64 DLLs (`glib2`, `pixman`, `dtc`, `libwinpthread`, `zlib`) + GDB for NAND provisioning |
| **Offline capability after setup** | Full offline operation via loopback HTTP server (`127.0.0.1`) serving cached runtime & fixtures from `%APPDATA%\TurnDot Watch Lab\stock-cache\wp3-stock\` | Full offline operation once MSYS2 + fixtures are provisioned |
| **Watch 3 Pro `1.0.1.77` support** | Boots directly to stock watch face with `wp3-stock` profile, touch, crown, accelerometer, gyro, ambient light, GH3220 optical signals, GPS, DAC speaker, motor haptics, and NOR/NAND flash snapshots | Boots to onboarding/stock; faster CPU throughput than TCI WASM, suitable for power users who configure MSYS2 |
| **Storage snapshots** | Supported via `QEMU_WP2_STORAGE_SNAPSHOT=/watch/storage` (`snapshot <seq>` -> `.nor`, `.nand`, `.ack`) persisted locally under user AppData | Supported via host filesystem NOR/NAND files |
| **Licensing & redistribution** | Does not bundle proprietary Nothing/CMF firmware in the installer; First-Run Setup Wizard fetches or imports Watch 3 Pro `1.0.1.77` fixtures locally on the user's machine | Same — firmware never bundled |

**Decision:** **Backend A (Local WASM ATS3089C served over loopback HTTP with COOP/COEP)** is the primary, zero-dependency stock emulator backend. An optional Backend B configuration hook is exposed in Settings for developers who have native `qemu-system-arm.exe` + MSYS2 UCRT64 installed locally.

---

## 3. System Architecture

```
+-----------------------------------------------------------------------------+
|                         TurnDot Watch Lab (Electron)                        |
|  Security: contextIsolation=true, nodeIntegration=false, sandbox=true, CSP  |
+-----------------------------------------------------------------------------+
|  Main Process (electron/main.ts)                                            |
|  - Loopback-only HTTP Server (127.0.0.1:<ephemeral>)                        |
|      * Serves renderer bundle + /stock-runtime/* + /stock-fixtures/*        |
|      * Headers: COOP: same-origin, COEP: require-corp, .wasm MIME           |
|      * Strictly rejects non-loopback requests & path traversal              |
|  - Stock Resource Manager (electron/stockManager.ts)                        |
|      * Guided First-Run Setup: downloads or imports WP3 1.0.1.77 bundle     |
|      * Validates sizes/integrity, caches under %APPDATA%\TurnDot Watch Lab  |
|      * Local NOR/NAND snapshot save/restore/reset on disk                   |
|  - TurnDot ARM Worker Supervisor (electron/armWorkerManager.ts)             |
|      * Spawns worker (PyInstaller turndot-arm-worker.exe or Python 3.11)    |
|      * NDJSON stdin/stdout protocol, timeout & crash recovery               |
|  - Validated IPC Handlers (electron/preload.ts -> ipcMain)                  |
|      * Package inspection (.wp2app), fixture replay, snapshot export, PNG   |
+-----------------------------------------------------------------------------+
        |  Loopback HTTP (COOP/COEP)            |  Typed ContextBridge IPC
        v                                       v
+-----------------------------------+   +-------------------------------------+
| Mode A: Stock Watch Engine        |   | Mode B: TurnDot ARM Cortex-M4       |
| (src/emulator/stockAdapter.ts)    |   | (worker/turndot_worker.py)          |
| - Upstream qemu-system-arm.wasm   |   | - unicorn==2.1.4 Cortex-M4 Thumb    |
| - MEMFS /watch/frame.ppm (466px)  |   | - Loads verified .wp2app + relocs   |
| - MEMFS /watch/input.txt          |   | - Event-driven SDK gate hooks:      |
| - MEMFS /watch/uart.log           |   |   fill_rect(0), present(2),         |
| - MEMFS /watch/motor.log          |   |   next_event(3), millis(5),         |
| - MEMFS /watch/speaker.pcm        |   |   send(7), receive(8)               |
| - snapshot <seq> NOR/NAND export  |   | - 466x466 RGB565 -> RGBA8888        |
+-----------------------------------+   | - Full CPU/RAM/Clock snapshots      |
                                        +-------------------------------------+
                                                        ^
                                                        | TD2H / TD2N / TD2D
                                                        | <-- TA2 ACK (16B)
                                        +-------------------------------------+
                                        | Mode C: Navigation & Virtual Phone  |
                                        | (src/protocol/turnLink.ts)          |
                                        | - Faithfully mirrors TurnLink.java  |
                                        | - 128B limit, 22B LE header, 12s    |
                                        |   TTL, 4s heartbeat, 75s source cap |
                                        | - Synthetic Colombo/SL routes +     |
                                        |   JSON/GPX import + fault injection |
                                        +-------------------------------------+
```

---

## 4. Three Independent Operating Modes

1. **Mode A — Stock Watch (`wp3-stock`, Firmware `1.0.1.77`):** Boots the genuine CMF Watch 3 Pro stock firmware in the local ATS3089C QEMU-WASM engine. Only one heavy emulator runs at a time by default to preserve consumer laptop CPU/RAM.
2. **Mode B — TurnDot Development (Interactive ARM Cortex-M4):** Runs the actual compiled ARM Thumb binary (`TurnDot-0.6.0.wp2app`, ABI 1.3, target `wp3`, 48,648 loaded bytes) inside `unicorn==2.1.4` with event-driven SDK shims. Yields cleanly at `next_event()` for near-zero idle CPU usage. Never substitutes screenshots or mock logic.
3. **Mode C — Navigation Simulation (Virtual Pixel Companion):** Drives Mode B over the authoritative TurnDot v2 wire protocol (`TD2H`, `TD2N`, `TD2D`, `TA2` 16-byte acknowledgements) with route playback (`0.5×`–`10×`), JSON/GPX import, and deterministic network fault injection (latency, drops, duplicates, out-of-order, disconnects, missing ACKs, reconnect delays).

Custom `.wp2app` packages are strictly isolated to Mode B and **never** passed into stock firmware inputs. Stock firmware emulation and standalone ARM app execution are presented as distinct capabilities.

---

## 5. Security Model

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` on all BrowserWindows.
- Strict Content Security Policy (`default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self' blob:`, `connect-src 'self'`).
- Loopback HTTP server binds strictly to `127.0.0.1` on an ephemeral port and enforces `Origin` checks on mutating endpoints.
- Navigation (`will-navigate`) and popups (`setWindowOpenHandler`) are blocked; external documentation links require explicit safe validation.
- No arbitrary shell execution from renderer; all filesystem paths are restricted to validated dialog selections or simulator-owned AppData directories.
- Zero physical hardware flashing, zero BLE/radio access, zero personal notifications or real GPS access.

# TurnDot Watch Lab — Architecture & Integration Design

**Version:** 1.1.0  
**Target Hardware:** CMF Watch 3 Pro (`Model D399`, `Board jx402_08`, `SoC ATS3089C`, `Firmware 1.0.1.77` & `1.0.1.77-wp3.2`, `Display 466×466 circular`)  
**Workspace Preservation:** Original TurnDot 0.6.0 project is preserved unmodified under `TurnDot/` (`4/4` `SHA256SUMS` matches).

---

## 1. Upstream Source Revisions

| Upstream Repository | Inspected Revision | Verified Baseline | License | Role |
|---|---|---|---|---|
| `fmctools/cmf-watch-utils` | `d64b763f226ff96d052d0ef83112d7234d69f875` (main, 2026-12-17, PR #55 — WP3 Apps) | `7660d625eff7f05484ae699574d20083fa4e3e3b` (`emulator-v0.1.0-preview.12`) | AGPL-3.0 | ATS3089C Watch 3 Pro QEMU/WASM emulator, WP3 AOTA/SDFS patcher, NAND `/WP2APPS/` FAT16 storage, `wp2-hci` virtual BLE pipe, speaker & storage snapshots |
| `fmctools/cmf-watch-sdk` | `9545666ffc720017b4baa66c7fb672df612a4de6` (main) | `9545666ffc720017b4baa66c7fb672df612a4de6` | MIT | `.wp2app` binary format, 96×96 CF5 icon decoder (`wp2apps`), `wp3-stub` v19 protocol, `wp2-loader`, `wp3-applist.patch` |
| `TurnDot 0.6.0` (local) | Packaged `TurnDot-0.6.0.wp2app` (`SHA-256: 37792b0d7fed9afa87b15b792bbda371efea10cead82dbf58bd5e6b2a2a73717`) | 0.6.0 | Local workspace | Compiled ARM Cortex-M4 navigation app, TD2/TA2 wire protocol, QA fixtures |

Upstream repositories are kept isolated under `upstream/` (`cmf-watch-utils` cloned with `GIT_LFS_SKIP_SMUDGE=1` to avoid checking proprietary firmware blobs into Git). Application code interacts with upstream modules exclusively through documented adapter layers in `electron/`, `worker/`, and `src/emulator/` so future upstream merges remain decoupled from UI changes.

---

## 2. Emulator Backend Evaluation (Watch 3 Pro Modes A & A+)

| Criterion | Backend A: Local WASM ATS3089C Emulator (Selected Primary) | Backend B: Native Windows QEMU (Optional Advanced) |
|---|---|---|
| **Core engine** | Upstream `qemu-system-arm.wasm` + `qemu-system-arm.js` + `qemu-system-arm.worker.js` (`-M ats3089c-wp2`, `QEMU_WP2_MODEL=wp3`, `-icount shift=3,align=on`) | Upstream `cmf-emulator-windows-x64.tar.gz` (`qemu-system-arm.exe`) |
| **Windows runtime dependencies** | **Zero** — runs inside Electron's Chromium WebAssembly threads with `SharedArrayBuffer` | Requires MSYS2 UCRT64 DLLs (`glib2`, `pixman`, `dtc`, `libwinpthread`, `zlib`) + GDB for NAND provisioning |
| **WP3 Apps + Virtual BLE HCI** | **Built-in, zero `netsimd`** — wires compiled-in `chardev-pipe` + `wp2-hci` to custom Emscripten character devices `/watch/hci.in` & `/watch/hci.out` driven by `VirtualBleHciController` | Requires external `netsimd` or host pipe bridge |
| **Offline capability after setup** | Full offline operation via loopback HTTP server (`127.0.0.1`) serving cached runtime, stock/WP3-Apps fixtures, and custom `WP2ACT` sound bank from `%APPDATA%\TurnDot Watch Lab\` | Full offline operation once MSYS2 + fixtures are provisioned |
| **Watch 3 Pro `1.0.1.77` & `1.0.1.77-wp3.2` support** | Boots pure stock `1.0.1.77` and patched `1.0.1.77-wp3.2` (WP3 Apps + TurnDot + Virtual BLE + Sound Studio `WP2ACT`), with touch, crown, sensors, GPS, DAC speaker, motor haptics, and NOR/NAND snapshots | Boots to stock/patched firmware at higher CPU throughput than TCI WASM |
| **Licensing & redistribution** | Proprietary firmware & patched AOTA binaries are **never** bundled in the installer; guided First-Run / WP3 Apps Setup downloads or imports them locally on the user's machine | Same — firmware never bundled |

**Decision:** **Backend A (Local WASM ATS3089C served over loopback HTTP with COOP/COEP)** remains the primary, zero-dependency backend for both Pure Stock Mode (`1.0.1.77`) and WP3 Apps Mode (`1.0.1.77-wp3.2`). An optional Backend B path configuration hook remains exposed in Settings.

---

## 3. System Architecture (`v1.1.0`)

```
+---------------------------------------------------------------------------------+
|                          TurnDot Watch Lab v1.1.0 (Electron)                    |
|   Security: contextIsolation=true, nodeIntegration=false, sandbox=true, CSP     |
+---------------------------------------------------------------------------------+
|  Main Process (electron/main.ts)                                                |
|  - Loopback-only HTTP Server (127.0.0.1:<ephemeral>)                            |
|      * Serves renderer + /stock-runtime/* + /stock-fixtures/*                   |
|      * Serves /wp3-apps/firmware/* + /wp3-apps/slots/*                          |
|      * Serves /sound-studio/active-stock-audio.bin (WP2ACT DSP bank)            |
|      * Headers: COOP: same-origin, COEP: require-corp, .wasm MIME               |
|  - Stock Resource Manager (electron/stockManager.ts)                            |
|      * Caches unmodified WP3 1.0.1.77 fixtures under %APPDATA%\stock-cache\     |
|  - WP3 Apps Manager (electron/wp3AppsManager.ts)                                |
|      * Fetches/imports FMC htlnxi9413x1m1n (1.0.1.77-wp3.2) & mpbt5dxo5ub4qsl   |
|      * Unpacks AOTA offline via worker/wp3_firmware.py (zero Pyodide CDN)       |
|      * Manages 8 /WP2APPS/ slots (Slot 0 defaults to TurnDot-0.6.0.wp2app)      |
|  - Sound Studio Manager (electron/soundManager.ts)                              |
|      * Manages custom WP2ACT bank (11 sdfs_k.bin slots, <= 2 MiB) & backups     |
|  - ARM & Firmware Worker Supervisor (electron/armWorkerManager.ts)              |
|      * Spawns PyInstaller turndot-arm-worker.exe (Unicorn 2.1.4 + wp3_firmware) |
+---------------------------------------------------------------------------------+
         | Loopback HTTP (COOP/COEP)                     | Typed ContextBridge IPC
         v                                               v
+--------------------------------------------+   +--------------------------------+
| Modes A & A+: ATS3089C QEMU-WASM           |   | Mode B: Standalone ARM Runtime |
| (src/emulator/stockAdapter.ts)             |   | (worker/turndot_worker.py)     |
| - -M ats3089c-wp2, QEMU_WP2_MODEL=wp3      |   | - unicorn==2.1.4 Cortex-M4     |
| - -icount shift=3,align=on (1:1 wall clock)|   | - Verified .wp2app + relocs    |
| - WP3 Apps NAND FAT16 (/WP2APPS/ staging)  |   | - Event-driven SDK ABI 1.3     |
|   via src/emulator/wp3AppsStorage.ts       |   | - 466x466 RGB565 -> RGBA8888   |
| - Custom WP2ACT via QEMU_WP2_STOCK_AUDIO   |   | - Full CPU/RAM/Clock snapshots |
| - Virtual BLE HCI H4 Pipe (/watch/hci.*)   |   +--------------------------------+
|   (src/emulator/virtualBleHci.ts):         |                   ^
|     QEMU wp2-hci <-> HCI H4 <-> L2CAP/ATT  |                   | NDJSON
|     <-> GATT (FFF1/FFF2/FFE2/77D4FF01..02) |                   | TD2 / TA2
|     <-> Virtual NOR pairing + stock bind   |   +--------------------------------+
|     <-> WP3 Stub v19 K Channel:            |<==| Mode C: Virtual Pixel Phone    |
|         0xFFFF/0x90A5 MSG -> api.recv()    |   | (src/protocol/turnLink.ts)     |
|         0xB0A6 EVENT      <- api.send()    |   | - TD2H / TD2N / TD2D / TA2     |
+--------------------------------------------+   | - Colombo routes + JSON/GPX    |
                                                 | - Fault injection (0.5x..10x)  |
                                                 +--------------------------------+
```

---

## 4. Deep-Dive: WP3 Apps Mode & Virtual BLE HCI Architecture

### 4.1 Offline WP3 Firmware Unpacking (`worker/wp3_firmware.py`)
Rather than loading Pyodide from a public CDN inside Electron, `worker/wp3_firmware.py` implements an offline Python port of `cmf-watch-utils`'s `image.py`, `fwkit/aota.py`, and `fwkit/sdfs.py` targeted specifically at Watch 3 Pro (`board="jx402_08"`). It runs inside the bundled `turndot-arm-worker.exe` (`unpack_wp3_firmware` command) to:
1. Inspect and unpack the user-fetched or user-imported patched `1.0.1.77-wp3.2` AOTA container (`htlnxi9413x1m1n`, 45,080,064 B).
2. Extract `app.bin` (`2,889,508` B, verified containing the `wp3-stub` binary marker) and `sdfs_k.bin` (`24,960` B) into `%APPDATA%\TurnDot Watch Lab\stock-cache\wp3-apps\`.
3. Cache the compatible WP3 App Loader (`mpbt5dxo5ub4qsl`, `loader-wp3.wp2app`, `58,892` B) and 8 user-configurable `/WP2APPS/` slots (defaulting Slot 0 to `TurnDot-0.6.0.wp2app`).

### 4.2 Virtual NOR & NAND `/WP2APPS/` Staging (`src/emulator/wp3AppsStorage.ts`)
At boot in WP3 Apps Mode, `src/emulator/wp3AppsStorage.ts` (TypeScript port of upstream `boot-image.mjs` and `app-storage.mjs`):
1. Clones the cached Watch 3 Pro base `nor.bin` (4 MiB) and `nand.bin` (256 MiB) in memory, leaving pure Stock `1.0.1.77` fixtures completely untouched.
2. Calls `stageWp3Nor()` + `applyWp3AppsPreview()` to install `patched-app.bin` and `patched-sdfs.bin` into the virtual NOR partitions and apply the awake watch-face preview patch.
3. Maps the FAT16 `/WP2APPS/` volume inside virtual NAND (`mapWp3AppVolume`), installs `loader-wp3.wp2app` as `/WP2APPS/LOADER.BIN`, writes each staged `.wp2app` into `/WP2APPS/APP<N>.BIN` (with Slot 0 = `TurnDot-0.6.0.wp2app`), and writes the directory index `/WP2APPS/INDEX.BIN` so the Watch 3 Pro `Apps` menu entry natively discovers and executes TurnDot inside the guest OS.

### 4.3 Zero-`netsimd` Virtual BLE HCI H4 Bridge (`src/emulator/virtualBleHci.ts`)
Upstream `qemu-system-arm.wasm` already compiles QEMU's `chardev-pipe` and `wp2-hci` drivers. `StockWatch3ProAdapter` registers custom Emscripten character devices (`/watch/hci.in` and `/watch/hci.out`) backed by `VirtualBleHciController` and launches QEMU with `-chardev pipe,id=wp2-hci,path=/watch/hci` and `-icount shift=3,align=on`:
1. **HCI H4 Controller:** Responds to Zephyr BLE host initialization (`HCI Reset`, `Read Buffer Size`, `LE Read Buffer Size`, `LE Set Advertising Enable`, etc.), injects an `LE Connection Complete` event once Zephyr starts advertising, and maintains ACL flow-control credits (`Number of Completed Packets`).
2. **L2CAP & GATT Discovery:** Discovers the Watch 3 Pro WeWear service handles (`FFF1`/`FFF2`/`FFE2` + `77D4FF01`/`77D4FF02`) and enables notifications/indications.
3. **Virtual NOR Pairing & Stock Bind:** Reads/provisions a synthetic virtual pairing secret via the emulator UART (`AT GETSECRET`/`AT SETSECRET`), performs the local stock bind sequence (`0x8047 -> 0x8049 -> 0x804B -> 0x804D`) so `wp3-stub`'s `ram.host_key != 0` (`host_listens()`), enabling unsolicited `0xB0A6` (`EVENT`) notifications via `wp3_kick()`.
4. **WP3 Stub v19 `K` Channel:** Queries stub info (`0x90A7 PING`) to track active running slot (`0..7` or `255` when idle on watch UI), sends TurnDot `TD2H`/`TD2N`/`TD2D` frames over `0xFFFF/0x90A5` (`MSG`) directly into guest `api.recv()`, and receives genuine 16-byte `TA2` receipts from guest `api.send()` over `0xB0A6` (`EVENT`).
5. **Real-Time Wall-Clock Alignment:** `-icount shift=3,align=on` aligns guest `api.now()` 1:1 with host wall time, preventing TurnDot's genuine 2 s skew (`LATE`) and 12 s stale (`UPDATE LOST`) timers from drifting ahead on fast host CPUs and ensuring smooth Sound Studio audio playback.

---

## 5. Experimental Sound Studio (`WP2ACT` Pipeline)

- **Verified Slot Mapping (`src/audio/wp2act.ts`):** Extracted directly from Watch 3 Pro `sdfs_k.bin`:
  `00: welcome.act`, `01: ring5.act`, `02: ring4.act`, `03: ring3.act`, `04: ring2.act`, `05: ring1.act`, `06: poweroff.act`, `07: find.act`, `08: di.act`, `09: alarm.act`, `10: aging.act`.
- **Binary Bank Format:** Parses and rebuilds `WP2ACT` binary archives while preserving original `.act` clip signatures and strictly enforcing QEMU's **2 MiB (`2,097,152` B)** `WP2_DSP_CLIPS` ceiling.
- **Audio DSP & Preview (`src/components/SoundStudioPanel.tsx`):** Decodes `.wav/.mp3/.ogg/.flac/.m4a/.aac/.webm` via Web Audio `decodeAudioData` (plus 3 built-in synthesized test chimes), resamples to 16 kHz mono Int16 PCM, applies non-destructive trim/gain/normalize/fade-in/fade-out, previews original vs edited audio, and exports `.wav`.
- **Emulator-Only Playback (`electron/soundManager.ts`):** Saves the customized bank under `%APPDATA%\TurnDot Watch Lab\sound-studio\custom-stock-audio.bin` (never overwriting the stock backup) and serves it at `/sound-studio/active-stock-audio.bin` for `QEMU_WP2_STOCK_AUDIO` in both Pure Stock `1.0.1.77` and WP3 Apps `1.0.1.77-wp3.2`.

---

## 6. Security Model

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` on all BrowserWindows.
- Strict Content Security Policy (`default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self' blob:`, `connect-src 'self'`).
- Loopback HTTP server binds strictly to `127.0.0.1` on an ephemeral port and enforces path canonicalization and `Origin` checks on mutating endpoints.
- Navigation (`will-navigate`) and popups (`setWindowOpenHandler`) are blocked; external documentation links require explicit safe validation.
- No arbitrary shell execution from renderer; all filesystem paths are restricted to validated dialog selections or simulator-owned AppData directories.
- Zero physical hardware flashing, zero physical BLE/radio access, zero personal notifications or real GPS access.

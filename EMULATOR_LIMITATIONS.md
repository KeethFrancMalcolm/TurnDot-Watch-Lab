# Emulator Limitations & Safety Boundaries

**Project:** TurnDot Watch Lab (`1.0.0-alpha`)  
**Target:** CMF Watch 3 Pro (`D399` / `jx402_08` / `1.0.1.77`)

---

## 1. Fundamental Virtualization Boundaries

1. **No Physical Hardware Validation:** A successful boot, render, protocol exchange, or test run in TurnDot Watch Lab proves behavior only against simulated hardware models and SDK test doubles. It **never** proves safe installation, flashing compatibility, electrical safety, or crash-free operation on a physical CMF Watch 3 Pro.
2. **No Boot ROM / Recovery Verification:** Stock Mode uses the upstream 64 KiB compatibility ROM (`compat.bin`) and synthetic virtual NOR/NAND maps (`wp3-stock`). It does not emulate the physical Actions SoC boot ROM, secure boot checks, physical recovery, or NAND wear-leveling / bad-block management.
3. **No Bluetooth Radio or Nothing X Pairing:** All companion communication in Mode C runs strictly in-process / locally over NDJSON to the Unicorn ARM worker. There is no physical BLE stack, GATT writing, device pairing, or Nothing X integration.

## 2. Stock Watch Emulator (Mode A — ATS3089C WASM)

- **CPU Performance (TCI Interpreter):** The upstream WebAssembly build uses QEMU's Tiny Code Interpreter (TCI) because upstream Wasm JIT caused guest faults on this Cortex-M workload. First boot takes ~15–60 seconds depending on CPU speed, and animations run slower than real silicon.
- **Memory Footprint:** Emulating the 256 MiB Watch 3 Pro NAND image plus QEMU translation buffer requires ~1.0–1.5 GiB of available RAM while Mode A is active. TurnDot Watch Lab releases Mode A's WASM runtime automatically when switching to Mode B unless multi-engine mode is explicitly enabled.
- **First-Run Firmware Setup:** Proprietary CMF Watch 3 Pro `1.0.1.77` firmware resources are not redistributed in the installer. Users run the one-time First-Run Setup Wizard (automatic fetch or local file import) to cache fixtures locally for full offline operation thereafter.
- **Snapshot Scope:** Stock snapshots (`snapshot <seq>`) save virtual NOR and NAND flash contents, not live CPU registers or volatile RAM. Restoring a stock snapshot reboots the watch from that saved flash state.
- **Custom `.wp2app` Isolation:** Upstream Watch 3 Pro stock `1.0.1.77` does not currently have a verified public App Loader integrated in stock mode. TurnDot Watch Lab strictly prevents loading `.wp2app` files into stock firmware inputs and executes them solely in Mode B.
- **Sensor Precision:** Battery percentage is a stock firmware override (not physical discharge), GPS supplies coordinate updates without satellite RF simulation, and optical sensors feed synthetic PPG waveforms or direct overrides.

## 3. TurnDot ARM Runtime (Mode B — Unicorn Cortex-M4)

- **SDK Test-Double Surface:** Only the SDK ABI 1.3 hooks required by `.wp2app` applications (`fill_rect`, `present`, `next_event`, `millis`, `send`, `receive`) are implemented in `turndot_worker.py`. Full Zephyr OS / LVGL system services are not present in Mode B; that belongs to Mode A.
- **Single-App Execution:** Mode B executes one `.wp2app` package per isolated Unicorn instance with an 8 KiB stack and 128 KiB app RAM (`APP_SIZE = 0x20000`).
- **Swipe Gestures on TurnDot 0.6.0:** The compiled `TurnDot-0.6.0.wp2app` binary handles `TOUCH_DOWN`, `CROWN`, `BUTTON`, `MESSAGE`, `PAUSE`, and `RESUME` (see `TurnDot/watch/src/main.rs`). Touch swipes inside Mode B are captured by the desktop touch inspector and honestly reported as unsupported by the TurnDot 0.6.0 guest handler (which reacts to `TOUCH_DOWN` taps).

## 4. Packaging & Code Signing

- **Unsigned Development Builds:** Because no Authenticode code-signing certificate is configured in this development environment, `TurnDot-Watch-Lab.exe`, `TurnDot-Watch-Lab-Setup-1.0.0.exe`, and `TurnDot-Watch-Lab-Portable.zip` are distributed as **unsigned development builds**. Windows SmartScreen may prompt on first launch; builds are clearly labelled as unsigned.

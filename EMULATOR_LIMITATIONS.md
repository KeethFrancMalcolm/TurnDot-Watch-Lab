# Emulator Limitations & Safety Boundaries

**Project:** TurnDot Watch Lab (`1.1.0`)  
**Target:** CMF Watch 3 Pro (`D399` / `jx402_08` / `1.0.1.77` & `1.0.1.77-wp3.2`)

---

## 1. Fundamental Virtualization Boundaries

1. **No Physical Hardware Validation:** A successful boot, render, WP3 App Loader execution, Virtual BLE protocol exchange, Sound Studio audio test, or automated test run in TurnDot Watch Lab proves behavior only against simulated hardware models and SDK test doubles. It **never** proves safe installation, flashing compatibility, electrical safety, or crash-free operation on a physical CMF Watch 3 Pro.
2. **No Boot ROM / Recovery Verification:** Modes A and A+ use the upstream 64 KiB compatibility ROM (`compat.bin`) and synthetic virtual NOR/NAND maps. They do not emulate the physical Actions SoC boot ROM, secure boot signature verification, physical recovery mode, or NAND wear-leveling / bad-block management.
3. **No Physical Bluetooth Radio or Nothing X Pairing:** All companion communication in Mode C runs strictly locally — either over the virtual in-memory Emscripten `/watch/hci` pipe into QEMU `wp2-hci` (Mode A+ WP3 Apps) or over local NDJSON stdin/stdout to the Unicorn ARM worker (Mode B). There is zero physical BLE radio, real GATT writing, phone pairing, or Nothing X integration.

## 2. Pure Stock (`1.0.1.77`) vs. WP3 Apps Mode (`1.0.1.77-wp3.2`)

- **Unmodified Stock `1.0.1.77` Has No App Loader:** Pure stock `1.0.1.77` (`wp3-stock`) does not contain `wp3-stub` or `wp2-loader`. Running custom `.wp2app` applications inside the Watch 3 Pro OS requires **WP3 Apps Mode (`1.0.1.77-wp3.2`)**, which patches only an isolated in-memory clone of virtual NOR/NAND while keeping pure stock fixtures untouched.
- **TCI Interpreter Cold Boot Time:** Because the upstream WebAssembly build uses QEMU's Tiny Code Interpreter (TCI) with real-time wall-clock pacing (`-icount shift=3,align=on`), cold boot takes ~60–85 seconds (including full Zephyr BLE GATT discovery and virtual stock bind in WP3 Apps Mode), and animations run slower than real silicon.
- **Memory Footprint:** Emulating the 256 MiB Watch 3 Pro NAND image plus QEMU translation state requires ~1.0–1.5 GiB of available RAM while Mode A or Mode A+ is active. TurnDot Watch Lab releases the WASM runtime automatically when switching back to standalone Mode B unless multi-engine mode is explicitly enabled.
- **First-Run Firmware Setup:** Proprietary CMF Watch 3 Pro `1.0.1.77` firmware and patched `1.0.1.77-wp3.2` AOTA images are **never** bundled in the repository or Windows installer. Users run the guided local download or local file import once, after which both Stock and WP3 Apps modes run 100% offline from `%APPDATA%\TurnDot Watch Lab\stock-cache\`.
- **Snapshot Scope:** Virtual Watch 3 Pro snapshots (`snapshot <seq>`) save virtual NOR and NAND flash contents, not live CPU registers or volatile RAM. Restoring a flash snapshot reboots the watch from that saved flash state.
- **Sensor Precision:** Battery percentage is a stock firmware override (not physical discharge), GPS supplies coordinate updates without satellite RF simulation, and optical sensors feed synthetic PPG waveforms or direct overrides.

## 3. Experimental Sound Studio (`WP2ACT`) Limitations

- **Emulator-Only Audio Bank:** Custom ringtones edited in Sound Studio replace clips inside a local virtual `WP2ACT` binary bank passed solely to QEMU (`QEMU_WP2_STOCK_AUDIO`). Sound Studio **never** patches real watch firmware `.bin` files or writes to a physical watch.
- **Hard 2 MiB QEMU DSP Bank Cap:** Upstream QEMU's `WP2_DSP_CLIPS` virtual buffer limits the combined 11-slot `WP2ACT` bank to **2,097,152 bytes (2 MiB)**. Attempting to exceed 2 MiB is rejected cleanly before saving; users can trim clips or restore unused slots to stay within budget.
- **Fixed Playback Format & Pacing:** All imported audio is converted to **16 kHz mono signed 16-bit PCM**. Under QEMU TCI WebAssembly execution, DAC playback pacing is approximate compared to dedicated DSP silicon.

## 4. Standalone TurnDot ARM Runtime (Mode B — Unicorn Cortex-M4)

- **SDK Test-Double Surface:** Only the SDK ABI 1.3 hooks required by `.wp2app` applications (`fill_rect`, `present`, `next_event`, `millis`, `send`, `receive`) are implemented in `turndot_worker.py`. Full Zephyr OS / LVGL system services run in Modes A / A+, not Mode B.
- **Single-App Execution:** Mode B executes one `.wp2app` package per isolated Unicorn instance with an 8 KiB stack and 128 KiB app RAM (`APP_SIZE = 0x20000`).
- **Swipe Gestures on TurnDot 0.6.0:** The compiled `TurnDot-0.6.0.wp2app` binary handles `TOUCH_DOWN`, `CROWN`, `BUTTON`, `MESSAGE`, `PAUSE`, and `RESUME` (see `TurnDot/watch/src/main.rs`). Touch swipes inside Mode B are captured by the desktop touch inspector and honestly reported as unsupported by the TurnDot 0.6.0 guest handler.

## 5. Packaging & Code Signing

- **Unsigned Development Builds:** Because no Authenticode code-signing certificate is configured in this development environment, `TurnDot-Watch-Lab.exe`, `TurnDot-Watch-Lab-Setup-1.1.0.exe`, and `TurnDot-Watch-Lab-Portable.zip` are distributed as **unsigned development builds**. Windows SmartScreen may prompt on first launch; builds are clearly labelled as unsigned.

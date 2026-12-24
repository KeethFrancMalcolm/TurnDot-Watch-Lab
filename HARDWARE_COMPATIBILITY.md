# Hardware & Feature Compatibility Matrix — CMF Watch 3 Pro

**Version:** `1.1.0`  
**Target Device:** CMF Watch 3 Pro (`Model D399`, `Board jx402_08`, `SoC ATS3089C`, `Firmware 1.0.1.77` & `1.0.1.77-wp3.2`, `466×466 circular AMOLED`)  
**Scope:** Virtual development laboratory only. Passing emulator checks never proves physical watch compatibility or flashing safety.

## Status Definitions

| Status | Meaning |
|---|---|
| **Emulated** | Guest firmware or compiled ARM app executes against a modeled hardware peripheral, virtual bus, or SDK ABI interface. |
| **Simulated** | Controlled synthetic stimulus injected into guest drivers or virtual companion protocol. |
| **Approximate** | Modeled behavior differs in timing, precision, or physical characteristics from real silicon. |
| **Unsupported** | Not implemented in the virtual hardware model or intentionally excluded for safety. |
| **Pending verification** | Interface exists in upstream model or plan, awaiting automated/manual verification in this build. |

---

## Mode A+ — WP3 Apps Mode (`1.0.1.77-wp3.2`, ATS3089C QEMU-WASM + WP3 App Loader + Virtual BLE)

| Subsystem / Feature | Status | Upstream Interface / Notes |
|---|---|---|
| Patched Watch 3 Pro Firmware (`1.0.1.77-wp3.2`) | **Emulated** (`Approximate` CPU speed) | Genuine Watch 3 Pro OS patched with `wp3-stub v19` + `wp3-applist.patch`, unpacked offline via `worker/wp3_firmware.py` and staged into virtual NOR. |
| WP3 App Loader (`wp2-loader`) & `/WP2APPS/` FAT16 NAND Storage | **Emulated** | `LOADER.BIN`, `INDEX.BIN`, and up to 8 `.wp2app` slots (`APP0.BIN`..`APP7.BIN`) staged directly onto the 256 MiB virtual NAND FAT16 partition via `src/emulator/wp3AppsStorage.ts`. |
| Compiled `TurnDot-0.6.0.wp2app` Inside Watch 3 Pro OS | **Emulated** | Launched from the Watch 3 Pro app menu (`Apps` -> `TurnDot`) directly on ATS3089C guest CPU (standalone Unicorn ARM worker stays `IDLE`). Clean crown exit returns to Watch 3 Pro UI without rebooting; stock apps (`Exercise`, etc.) continue working. |
| Virtual BLE HCI H4 Controller & Zephyr GATT Stack | **Emulated** (virtual local pipe) | Upstream QEMU `wp2-hci` + `chardev-pipe` wired to Emscripten `/watch/hci.in` & `/watch/hci.out`. Runs genuine Zephyr BLE host init, L2CAP ATT/Signaling, GATT discovery, virtual NOR pairing secret (`AT GETSECRET`/`AT SETSECRET`), and stock bind. Zero physical Bluetooth radio used. |
| WP3 Stub v19 `K` Channel (`0xFFFF/0x90A5` & `0xB0A6` `TA2` Receipts) | **Emulated** | Delivers live `TD2H`/`TD2N`/`TD2D` frames from Mode C Virtual Pixel Phone to TurnDot's `api.recv()` and receives real 16-byte `TA2` receipts from `api.send()` via `wp3_kick()` (`17/17` verified). |
| Real-Time Wall-Clock Pacing (`-icount shift=3,align=on`) | **Emulated** (`Approximate` TCI speed) | Locks guest virtual clock (`api.now()`) 1:1 with host wall clock for accurate TurnDot freshness watchdogs (`LATE` / `UPDATE LOST`) and audio playback. |
| Experimental Sound Studio (`WP2ACT` Custom Ringtones) | **Emulated** (emulator DSP only, `Approximate` pacing) | Replaces any of the 11 verified Watch 3 Pro `sdfs_k.bin` `.act` audio clips (`welcome.act`, `ring1..5.act`, `alarm.act`, `find.act`, etc.) via `QEMU_WP2_STOCK_AUDIO` within QEMU's 2 MiB `WP2_DSP_CLIPS` ceiling. |
| Physical Watch OTA / Physical BLE / Flashing | **Unsupported** | Strictly excluded by safety requirements. |

---

## Mode A — Pure Stock Watch 3 Pro (`wp3-stock`, Unmodified `1.0.1.77` ATS3089C QEMU-WASM)

| Subsystem / Feature | Status | Upstream Interface / Notes |
|---|---|---|
| ARM Cortex-M / ATS3089C SoC Execution | **Emulated** (`Approximate` timing) | QEMU TCI interpreter in WebAssembly (`-M ats3089c-wp2`, `QEMU_WP2_MODEL=wp3`, `-icount shift=3,align=on`). Slower than real silicon; does not model power draw. |
| 466×466 Circular Display (ICNA3312 / DE / GPU / JPEG) | **Emulated** | Renders native 466×466 RGB888 to `/watch/frame.ppm` via upstream ATS3089C display engine. |
| Touchscreen (CST820 Tap, Drag, Swipe) | **Emulated** | Input stream `t <0|1> <x> <y>` mapped to 466×466 guest coordinates; out-of-circle touches rejected. |
| Rotary Crown Rotation (CW / CCW) & Press / Hold | **Emulated** | Input streams `r <delta>` (`-320..320`) and `c <0|1>`. Verified on Watch 3 Pro launcher, lists, and apps. |
| Display Brightness Slider | **Simulated** | Input stream `b <0..100>` scales rendered panel brightness (`100%` uses firmware brightness). |
| Battery Percentage & Charging State | **Simulated** | Stock firmware override via `p 4000 <charger> <percent>`; not a physical battery discharge curve. |
| Virtual Charger Connection | **Emulated** | `QEMU_WP2_UNPLUGGED` + `p` charger flag triggers stock charging state. |
| Accelerometer (LSM6DSO / STK8321 X, Y, Z) | **Simulated** | Input stream `a <ax> <ay> <az>` in milligravity (`mg`). |
| Gyroscope (LSM6DSO X, Y, Z, WP3-only) | **Simulated** | Input stream `w <gx> <gy> <gz>` in millidegrees/sec (`°/s × 1000`). |
| Raise to Wake | **Approximate** | Driven by accelerometer/gyro tilt orientation input; stock gesture thresholds depend on firmware tuning. |
| Wrist Detection (Off-Wrist / On-Wrist) | **Simulated** | GH3220 GPIO 22 & status bits `0x0400`/`0x0800` via `o <0|1|2>` (`1` unworn, `2` worn). |
| Ambient Light Sensor (W1160 I²C) | **Simulated** | Input stream `l <0..19267>` lux over emulated I²C bus. |
| Heart Rate & Blood Oxygen (GH3220) | **Simulated** | Supports direct result override (`h <0|1> <hr> <spo2>`) and raw synthetic waveform FIFO (`o 2`). |
| GPS / GNSS Fix (SYN477xx SPI2 / NMEA) | **Simulated** | Input stream `g <0|1> <lat_e6> <lon_e6>`; stationary or stepped coordinates. No real satellite RF. |
| GPS Altitude / Speed / Heading | **Approximate** | Upstream `g` interface accepts latitude/longitude only; altitude/speed/heading tracked in virtual companion telemetry & route engine. |
| Speaker Audio (Emulated DAC PCM + Sound Studio `WP2ACT`) | **Emulated** (`Approximate` pacing) | Reads `/watch/speaker.pcm` via upstream `speaker.mjs`; supports optional Sound Studio `WP2ACT` custom bank (`QEMU_WP2_STOCK_AUDIO`). |
| Vibration Motor Haptics | **Emulated** (telemetry) | Guest writes duty cycle (‰) and frequency (Hz) to `/watch/motor.log`; displayed visually in UI & haptics monitor. |
| Virtual NOR (4 MiB) & NAND (256 MiB) Flash | **Emulated** | Loaded in MEMFS; live snapshots exported via `snapshot <seq>` and persisted under user AppData. |
| Screen Timeout & Always-On Display (AOD) | **Approximate** | Preview patch starts awake; stock AOD power states are not physically modeled. |
| Custom `.wp2app` Installation Inside Unmodified Stock `1.0.1.77` | **Unsupported** | Unmodified stock `1.0.1.77` lacks `wp3-stub` and `wp2-loader`. Use **Mode A+ (WP3 Apps `1.0.1.77-wp3.2`)** for in-OS execution or **Mode B** for fast standalone ARM execution. |
| Physical Bluetooth Radio / Nothing X Pairing / Flashing | **Unsupported** | Strictly excluded by safety requirements. |

---

## Mode B — Standalone TurnDot ARM Runtime (Unicorn Cortex-M4)

| Subsystem / Feature | Status | Implementation / Notes |
|---|---|---|
| ARM Cortex-M4 Thumb CPU Execution | **Emulated** | `unicorn==2.1.4` (`UC_ARCH_ARM`, `UC_MODE_MCLASS | UC_MODE_THUMB`, `UC_CPU_ARM_CORTEX_M4`). |
| `.wp2app` Loading, CRC32 & Relocations | **Emulated** | Full `WP2A` header/body CRC verification, `R_ARM_ABS32` relocation patching to `0x20000000`, WP3 model & ABI 1.3 checks. |
| 466×466 RGB565 Framebuffer (`fill_rect`, `present`) | **Emulated** | Exact pixel-accurate guest drawing converted cleanly to RGBA8888 (bit-replication). |
| Rotary Crown (`delta > 0` Arrival / `delta < 0` Turn) & Press (`BUTTON`) | **Emulated** | Injected via SDK `next_event` (`kind=3`/`kind=4`). Triggers compiled Rust `Trip::turn()` and clean exit `0`. |
| Touchscreen Tap (`TOUCH_DOWN` -> Toggle / Demo) | **Emulated** | Injected via SDK `next_event` (`kind=1`, `x`, `y`); rejected outside radius `233`. |
| Lifecycle Pause / Resume (`PAUSE` / `RESUME`) | **Emulated** | Injected via SDK `next_event` (`kind=5` / `kind=6`); clears active session & guidance per `main.rs`. |
| TurnDot v2 Wire Protocol (`TD2H`/`TD2N`/`TD2D`/`TA2`) | **Emulated** | Binary packets delivered through SDK `MESSAGE` (`kind=7`) + `receive` (slot 8); 16-byte `TA2` receipts captured from `send` (slot 7). |
| Virtual Clock & Timers (6s Arrival Auto-Return, 12s Stale Timeout) | **Emulated** | Driven by guest `millis()` (slot 5) and `next_event(timeout)` deadlines. |
| Crash, Stack Overflow Detection & CPU/RAM Snapshots | **Emulated** | Captures Unicorn exceptions, registers (`PC`, `LR`, `SP`, `R0..R3`), `0xA5` stack high-water mark, and deterministic snapshot restore. |

---

## Mode C — Virtual Pixel Phone Companion & Navigation Simulation

| Feature | Status | Notes |
|---|---|---|
| Google Maps Notification Synthesis & Parsing | **Simulated** | Synthetic Colombo/Sri Lanka journeys + custom cue builder; never accesses real Android notifications or personal GPS. |
| `TurnLink` Session / Sequence / Retry / Reconnect Engine | **Simulated** | TypeScript implementation faithfully matching `TurnDot/phone/src/lk/turndot/TurnLink.java` and `TurnDot/PROTOCOL.md`. Drives both Mode A+ (Virtual BLE HCI) and Mode B (Unicorn NDJSON). |
| JSON & GPX Route Import | **Simulated** | Parses local JSON route definitions and GPX `<trkpt>`/`<rtept>` tracks into synthetic TD1 turn cues. |
| Network Fault Injection | **Simulated** | Configurable latency, packet drop, duplication, out-of-order delivery, disconnect, dropped ACKs, and reconnect delay. |

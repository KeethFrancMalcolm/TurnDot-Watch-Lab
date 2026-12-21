# Hardware & Feature Compatibility Matrix — CMF Watch 3 Pro

**Target Device:** CMF Watch 3 Pro (`Model D399`, `Board jx402_08`, `SoC ATS3089C`, `Firmware 1.0.1.77`, `466×466 circular AMOLED`)  
**Scope:** Virtual development laboratory only. Passing emulator checks never proves physical watch compatibility or flashing safety.

## Status Definitions

| Status | Meaning |
|---|---|
| **Emulated** | Guest firmware or compiled ARM app executes against a modeled hardware peripheral or SDK ABI interface. |
| **Simulated** | Controlled synthetic stimulus injected into guest drivers or virtual companion protocol. |
| **Approximate** | Modeled behavior differs in timing, precision, or physical characteristics from real silicon. |
| **Unsupported** | Not implemented in the virtual hardware model or intentionally excluded for safety. |
| **Pending verification** | Interface exists in upstream model or plan, awaiting automated/manual verification in this build. |

---

## Mode A — Stock Watch 3 Pro (`wp3-stock`, ATS3089C QEMU-WASM)

| Subsystem / Feature | Status | Upstream Interface / Notes |
|---|---|---|
| ARM Cortex-M / ATS3089C SoC Execution | **Emulated** (`Approximate` timing) | QEMU TCI interpreter in WebAssembly (`-M ats3089c-wp2`, `QEMU_WP2_MODEL=wp3`). Slower than real hardware; does not model real power draw. |
| 466×466 Circular Display (ICNA3312 / DE / GPU / JPEG) | **Emulated** | Renders native 466×466 RGB888 to `/watch/frame.ppm` via upstream ATS3089C display engine. |
| Touchscreen (CST820 Tap, Drag, Swipe) | **Emulated** | Input stream `t <0|1> <x> <y>` mapped to 466×466 guest coordinates; out-of-circle touches rejected. |
| Rotary Crown Rotation (CW / CCW) | **Emulated** | Input stream `r <delta>` (`-320..320`). Verified on Watch 3 Pro stock launcher & lists. |
| Rotary Crown Press / Hold | **Emulated** | Input stream `c <0|1>`. |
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
| GPS Altitude / Speed / Heading | **Approximate** | Upstream `g` interface accepts latitude/longitude only; altitude/speed/heading tracked in virtual companion telemetry & route engine, not separately injected into stock GNSS registers. |
| Speaker Audio (Emulated DAC PCM) | **Emulated** (`Approximate` pacing) | Reads `/watch/speaker.pcm` and plays via Web Audio API using upstream `speaker.mjs`. |
| Vibration Motor Haptics | **Emulated** (telemetry) | Guest writes duty cycle (‰) and frequency (Hz) to `/watch/motor.log`; displayed visually in UI & haptics monitor. |
| Virtual NOR (4 MiB) & NAND (256 MiB) Flash | **Emulated** | Loaded in MEMFS; live snapshots exported via `snapshot <seq>` and persisted under user AppData. |
| Screen Timeout & Always-On Display (AOD) | **Approximate** | Stock browser preview starts awake (`watch_face_preview` patch). Stock AOD variants are partially exercised; full AOD power states are not physically modeled. |
| Bluetooth Radio / Nothing X Pairing | **Unsupported** | Intentionally excluded. No physical BLE adapter, no account pairing, no real phone notifications. |
| Custom `.wp2app` Installation Inside Stock WP3 Firmware | **Unsupported** | Upstream Watch 3 Pro stock `1.0.1.77` has no verified public app loader configured in browser presets. Use Mode B for `.wp2app` execution. |
| Physical Bootloader / Real Hardware Flashing | **Unsupported** | Strictly excluded by safety requirements. |

---

## Mode B — TurnDot Development Runtime (Unicorn Cortex-M4)

| Subsystem / Feature | Status | Implementation / Notes |
|---|---|---|
| ARM Cortex-M4 Thumb CPU Execution | **Emulated** | `unicorn==2.1.4` (`UC_ARCH_ARM`, `UC_MODE_MCLASS | UC_MODE_THUMB`, `UC_CPU_ARM_CORTEX_M4`). |
| `.wp2app` Loading, CRC32 & Relocations | **Emulated** | Full `WP2A` header/body CRC verification, `R_ARM_ABS32` relocation patching to `0x20000000`, WP3 model & ABI 1.3 checks. |
| 466×466 RGB565 Framebuffer (`fill_rect`, `present`) | **Emulated** | Exact pixel-accurate guest drawing converted cleanly to RGBA8888 (bit-replication `(r<<3)|(r>>2)`, `(g<<2)|(g>>4)`, `(b<<3)|(b>>2)`). |
| Rotary Crown (`delta > 0` Arrival / `delta < 0` Turn) | **Emulated** | Injected via SDK `next_event` (`kind=3`, `delta=±N`). Triggers actual compiled Rust `Trip::turn()`. |
| Crown Press (`BUTTON` -> Clean Exit) | **Emulated** | Injected via SDK `next_event` (`kind=4`); app returns exit code `0` cleanly. |
| Touchscreen Tap (`TOUCH_DOWN` -> Toggle / Demo) | **Emulated** | Injected via SDK `next_event` (`kind=1`, `x`, `y`); rejected outside radius `233`. |
| Lifecycle Pause / Resume (`PAUSE` / `RESUME`) | **Emulated** | Injected via SDK `next_event` (`kind=5` / `kind=6`); clears active session & guidance per `main.rs`. |
| TurnDot v2 Wire Protocol (`TD2H`/`TD2N`/`TD2D`/`TA2`) | **Emulated** | Binary packets delivered through SDK `MESSAGE` (`kind=7`) + `receive` (slot 8); 16-byte `TA2` receipts captured from `send` (slot 7). |
| Virtual Clock & Timers (6s Arrival Auto-Return, 12s Stale Timeout) | **Emulated** | Driven by guest `millis()` (slot 5) and `next_event(timeout)` deadlines. |
| Crash & Stack Overflow Detection | **Emulated** | Captures Unicorn exceptions, registers (`PC`, `LR`, `SP`, `R0..R3`), stack high-water mark (`0xA5` canary), and execution count timeouts. |
| Mode B CPU/RAM/Framebuffer Snapshots | **Emulated** | Serializes ARM registers, APP RAM, stack, framebuffer, and virtual clock for deterministic restore. |

---

## Mode C — Virtual Pixel Phone Companion & Navigation Simulation

| Feature | Status | Notes |
|---|---|---|
| Google Maps Notification Synthesis & Parsing | **Simulated** | Synthetic Colombo/Sri Lanka journeys + custom cue builder; never accesses real Android notifications or personal GPS. |
| `TurnLink` Session / Sequence / Retry / Reconnect Engine | **Simulated** | TypeScript implementation faithfully matching `TurnDot/phone/src/lk/turndot/TurnLink.java` and `TurnDot/PROTOCOL.md`. |
| JSON & GPX Route Import | **Simulated** | Parses local JSON route definitions and GPX `<trkpt>`/`<rtept>` tracks into synthetic TD1 turn cues. |
| Network Fault Injection | **Simulated** | Configurable latency, packet drop, duplication, out-of-order delivery, disconnect, dropped ACKs, and reconnect delay. |

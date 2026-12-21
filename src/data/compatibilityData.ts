import type { CompatibilityRating } from '../../shared/types';

export interface CompatibilityRow {
  subsystem: string;
  mode: 'Stock (Mode A)' | 'TurnDot (Mode B)' | 'Companion (Mode C)';
  status: CompatibilityRating;
  interfaceNote: string;
}

export const HARDWARE_COMPATIBILITY_TABLE: CompatibilityRow[] = [
  { subsystem: 'ATS3089C SoC & Zephyr Stock 1.0.1.77', mode: 'Stock (Mode A)', status: 'Emulated', interfaceNote: 'QEMU-WASM TCI (ats3089c-wp2, MODEL=wp3); slower than real silicon' },
  { subsystem: '466×466 Circular Display (ICNA3312)', mode: 'Stock (Mode A)', status: 'Emulated', interfaceNote: 'Native 466×466 RGB888 via /watch/frame.ppm' },
  { subsystem: 'Touchscreen Tap / Drag / Swipe (CST820)', mode: 'Stock (Mode A)', status: 'Emulated', interfaceNote: 'Input stream t <0|1> <x> <y> with circular boundary clipping' },
  { subsystem: 'Rotary & Clickable Crown', mode: 'Stock (Mode A)', status: 'Emulated', interfaceNote: 'Input stream c <0|1> and r <delta>' },
  { subsystem: 'Battery % & Virtual Charger', mode: 'Stock (Mode A)', status: 'Simulated', interfaceNote: 'Stock override p 4000 <charger> <percent>; not a physical discharge curve' },
  { subsystem: 'Screen Brightness Slider', mode: 'Stock (Mode A)', status: 'Simulated', interfaceNote: 'Input stream b <0..100>' },
  { subsystem: 'Screen Timeout & Always-On Display', mode: 'Stock (Mode A)', status: 'Approximate', interfaceNote: 'Stock preview boots awake; physical AMOLED power states not modeled' },
  { subsystem: 'Accelerometer X/Y/Z (LSM6DSO/STK8321)', mode: 'Stock (Mode A)', status: 'Simulated', interfaceNote: 'Input stream a <ax> <ay> <az> in milligravity (mg)' },
  { subsystem: 'Gyroscope X/Y/Z (LSM6DSO, WP3)', mode: 'Stock (Mode A)', status: 'Simulated', interfaceNote: 'Input stream w <gx> <gy> <gz> in millidegrees/s' },
  { subsystem: 'Raise to Wake', mode: 'Stock (Mode A)', status: 'Approximate', interfaceNote: 'Injects synthetic tilt impulse on accel/gyro; threshold tuned by stock FW' },
  { subsystem: 'Wrist Detection (GH3220 Wear State)', mode: 'Stock (Mode A)', status: 'Simulated', interfaceNote: 'Input stream o <0|1|2> driving GPIO 22 & status bits 0x0400/0x0800' },
  { subsystem: 'Heart Rate & Blood Oxygen (GH3220)', mode: 'Stock (Mode A)', status: 'Simulated', interfaceNote: 'Direct override h <en> <hr> <spo2> or synthetic PPG waveform (o 2)' },
  { subsystem: 'Ambient Light Sensor (W1160 I²C)', mode: 'Stock (Mode A)', status: 'Simulated', interfaceNote: 'Input stream l <0..19267> lux' },
  { subsystem: 'GPS Latitude / Longitude (SYN477xx)', mode: 'Stock (Mode A)', status: 'Simulated', interfaceNote: 'Input stream g <en> <lat_e6> <lon_e6>; no satellite RF' },
  { subsystem: 'GPS Altitude / Speed / Heading', mode: 'Stock (Mode A)', status: 'Approximate', interfaceNote: 'Tracked in Companion telemetry; upstream g command takes lat/lon only' },
  { subsystem: 'Speaker DAC Audio', mode: 'Stock (Mode A)', status: 'Emulated', interfaceNote: 'PCM stream /watch/speaker.pcm via Web Audio API' },
  { subsystem: 'Vibration Motor Haptics', mode: 'Stock (Mode A)', status: 'Emulated', interfaceNote: 'Duty cycle & Hz logged from /watch/motor.log with visual pulse indicator' },
  { subsystem: 'Virtual NOR (4 MiB) & NAND (256 MiB) Snapshots', mode: 'Stock (Mode A)', status: 'Emulated', interfaceNote: 'Live flash capture via snapshot <seq>, persisted in user AppData' },
  { subsystem: 'Custom .wp2app Inside Stock WP3 FW', mode: 'Stock (Mode A)', status: 'Unsupported', interfaceNote: 'No verified WP3 stock app loader; run .wp2app packages in Mode B' },
  { subsystem: 'Physical Bluetooth / Nothing X Pairing', mode: 'Stock (Mode A)', status: 'Unsupported', interfaceNote: 'Excluded by safety policy — virtual environment only' },
  { subsystem: 'ARM Cortex-M4 Execution (unicorn 2.1.4)', mode: 'TurnDot (Mode B)', status: 'Emulated', interfaceNote: 'Actual compiled TurnDot-0.6.0.wp2app Thumb instructions + relocations' },
  { subsystem: '466×466 RGB565 Framebuffer Rendering', mode: 'TurnDot (Mode B)', status: 'Emulated', interfaceNote: 'SDK fill_rect (slot 0) + present (slot 2), exact RGB565 bit-replication' },
  { subsystem: 'Crown (+1 Arrival / -1 Turn / Press Exit)', mode: 'TurnDot (Mode B)', status: 'Emulated', interfaceNote: 'SDK next_event CROWN (3) & BUTTON (4) — exact compiled app logic' },
  { subsystem: 'Touch Tap Toggle & Circle Clipping', mode: 'TurnDot (Mode B)', status: 'Emulated', interfaceNote: 'SDK TOUCH_DOWN (1); swipes reported honestly as unsupported by guest' },
  { subsystem: '6s Arrival Return & 12s Stale Timeout', mode: 'TurnDot (Mode B)', status: 'Emulated', interfaceNote: 'Guest virtual clock millis() (slot 5) + next_event timeout deadlines' },
  { subsystem: 'TD2H / TD2N / TD2D & TA2 Protocol', mode: 'Companion (Mode C)', status: 'Simulated', interfaceNote: 'Local virtual link faithfully implementing PROTOCOL.md & TurnLink.java' },
];

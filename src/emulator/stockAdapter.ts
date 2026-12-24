/**
 * Isolated integration layer for upstream fmctools/cmf-watch-utils ATS3089C Watch 3 Pro WASM emulator.
 *
 * Upstream revision: d64b763f226ff96d052d0ef83112d7234d69f875 (AGPL-3.0).
 * Keeps all QEMU-WASM Emscripten FS hooks, PPM framebuffer reading, input command formatting,
 * DAC PCM speaker playback, motor event polling, and NOR/NAND snapshot capture decoupled from UI code.
 */

import type { HardwareSimState, StockBootVariant, Wp3InstalledSlot } from '../../shared/types';
import {
  installWp3AppFilesInPlace,
  stageWp3Nor,
  validateWp3AppPackage,
  type StagedAppPackage,
} from './wp3AppsStorage';
import { VirtualBleHciController, type VirtualBleStatus } from './virtualBleHci';

export interface StockAdapterCallbacks {
  onStatus: (state: StockEngineState, message: string) => void;
  onFrame: (rgba: Uint8ClampedArray, frameCount: number) => void;
  onUart: (text: string) => void;
  onMotor: (statusText: string, dutyPerMille: number, hz: number, rawLog: string) => void;
  onError: (message: string) => void;
  onWatchFaceReady?: () => void;
  onReadinessMissing?: (reason: string) => void;
  onBleStatus?: (status: VirtualBleStatus) => void;
  onBleLog?: (level: 'info' | 'warn' | 'error' | 'success', message: string, detail?: string) => void;
  onWp3AppEvent?: (ev: { seq: number; slot: number; data: Uint8Array }) => void;
}

export type StockEngineState = 'idle' | 'loading' | 'booting' | 'running' | 'halted' | 'error';

interface EmscriptenRuntime {
  FS: {
    mkdir: (path: string) => void;
    writeFile: (path: string, data: Uint8Array | string, opts?: Record<string, unknown>) => void;
    readFile: (path: string, opts?: { encoding?: string }) => Uint8Array | string;
    stat: (path: string) => { ino: number; mtime: Date; size: number };
    open: (path: string, flags: string) => unknown;
    write: (stream: unknown, buf: Uint8Array, offset: number, len: number) => number;
    read: (stream: unknown, buf: Uint8Array, offset: number, len: number, pos: number) => number;
    close: (stream: unknown) => void;
    analyzePath: (path: string) => { exists: boolean };
    unlink: (path: string) => void;
    makedev?: (ma: number, mi: number) => number;
    registerDevice?: (dev: number, ops: Record<string, unknown>) => void;
    mkdev?: (path: string, mode: number, dev?: number) => unknown;
    ErrnoError?: new (errno: number) => Error;
  };
  ENV: Record<string, string>;
  PThread?: {
    terminateAllThreads?: () => void;
    runningWorkers?: Array<{ terminate?: () => void }>;
    unusedWorkers?: Array<{ terminate?: () => void }>;
  };
}

const PPM_HEADER = 'P6\n466 466\n255\n';
const FRAME_METADATA_RECHECK_MS = 250;
const FRAME_METADATA_RECHECK_LOW_RESOURCE_MS = 500;
const DEFAULT_READINESS_TIMEOUT_MS = 120_000;
const FATAL_GUEST_RE = /ZEPHYR FATAL ERROR|\bHARD FAULT\b|Kernel panic|Lockup: can't escalate/i;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function speakerSlice(params: {
  first: number;
  end: number;
  cursor: number | undefined;
  rate: number;
  now: number;
  scheduledUntil: number;
  delay: number;
  flush: boolean;
}) {
  const { first, end, cursor, rate, now, scheduledUntil, delay, flush } = params;
  const start = Math.max(first, cursor ?? first);
  const restarting = scheduledUntil <= now;
  if (restarting && !flush && end - start < Math.ceil(rate * delay)) return null;
  const when = restarting ? now + 0.025 : scheduledUntil;
  const capacity = Math.floor((now + delay - when) * rate);
  const length = Math.min(end - start, capacity);
  if (length <= 0) return null;
  return { start, length, when };
}

export class StockWatch3ProAdapter {
  private runtime: EmscriptenRuntime | null = null;
  private rafId: number | null = null;
  private audioTimer: ReturnType<typeof setInterval> | null = null;
  private halted = false;
  private frames = 0;
  private lastFrameVersion = '';
  private nextMetadataRecheckAt = 0;
  private rgbaBuffer = new Uint8ClampedArray(466 * 466 * 4);
  private firstFrameSeen = false;
  private stockPowerReady = false;
  private wasmStartedAt = 0;
  private readinessTimeoutMs = DEFAULT_READINESS_TIMEOUT_MS;
  private readinessTimedOut = false;
  private crownDown = false;
  private nextLogPoll = 0;
  private nextMotorPoll = 0;
  private motorOffset = 0;
  private uartAccum = '';
  private runtimeLog = '';
  private snapshotSeq = 1;
  private lowResource = false;
  private nextFrameTick = 0;
  private activeBootVariant: StockBootVariant = 'stock';
  private bleController: VirtualBleHciController | null = null;
  private bleDeviceMinor = 0;

  // Web Audio DAC speaker
  private speakerCtx: AudioContext | null = null;
  private speakerGain: GainNode | null = null;
  private speakerEnabled = true;
  private audioFileVer = '';
  private audioData: Uint8Array | null = null;
  private audioChangedAt = 0;
  private audioEpoch: number | undefined;
  private audioCursor: number | undefined;
  private audioTime = 0;
  private lastAudioPacket: { view: DataView; rate: number; first: number; end: number } | null = null;

  constructor(private readonly cb: StockAdapterCallbacks) {}

  get isRunning(): boolean {
    return this.runtime !== null && !this.halted;
  }

  get frameCount(): number {
    return this.frames;
  }

  get hasFirstFrame(): boolean {
    return this.firstFrameSeen;
  }

  get isWatchFaceReady(): boolean {
    return this.stockPowerReady;
  }

  private resetBootState(): void {
    this.frames = 0;
    this.lastFrameVersion = '';
    this.nextMetadataRecheckAt = 0;
    this.firstFrameSeen = false;
    this.stockPowerReady = false;
    this.wasmStartedAt = 0;
    this.readinessTimedOut = false;
    this.crownDown = false;
    this.nextFrameTick = 0;
    this.nextLogPoll = 0;
    this.nextMotorPoll = 0;
    this.motorOffset = 0;
    this.runtimeLog = '';
    this.uartAccum = '';
    this.audioFileVer = '';
    this.audioData = null;
    this.audioChangedAt = 0;
    this.audioEpoch = undefined;
    this.audioCursor = undefined;
    this.audioTime = 0;
    this.lastAudioPacket = null;
  }

  private emitReadinessStatus(): void {
    if (this.halted) return;
    if (this.firstFrameSeen && this.stockPowerReady) {
      this.readinessTimedOut = false;
      if (this.activeBootVariant === 'wp3-apps') {
        const bleReady = Boolean(this.bleController?.getStatus().channelReady);
        this.cb.onStatus(
          'running',
          bleReady
            ? 'Watch face ready (view 16 painted) & Virtual BLE HCI link ready — WP3 Apps running locally.'
            : 'Watch face ready (view 16 painted) — waiting for Virtual BLE HCI link...'
        );
      } else {
        this.cb.onStatus(
          'running',
          'Watch face ready (view 16 painted) — CMF Watch 3 Pro stock firmware 1.0.1.77 running locally.'
        );
      }
      return;
    }
    if (this.firstFrameSeen && !this.stockPowerReady) {
      this.cb.onStatus(
        'booting',
        'Display pixels received (boot logo) — waiting for Watch 3 Pro watch face (view 16 painted)...'
      );
      return;
    }
    if (!this.firstFrameSeen && this.stockPowerReady) {
      this.cb.onStatus(
        'booting',
        'Watch face signal received (view 16 painted) — waiting for first display pixels...'
      );
    }
  }

  get bootVariant(): StockBootVariant {
    return this.activeBootVariant;
  }

  get bleStatus(): VirtualBleStatus | null {
    return this.bleController ? this.bleController.getStatus() : null;
  }

  async sendWp3AppMessage(
    payload: Uint8Array,
    slot = 0xff
  ): Promise<{ ok: boolean; statusCode: number; statusName: string }> {
    if (!this.bleController || !this.isRunning) {
      return { ok: false, statusCode: -1, statusName: 'NOT_RUNNING' };
    }
    return this.bleController.sendAppMessage(payload, slot);
  }

  async pingWp3Stub(): Promise<{ runningSlot: number; appFlags: number } | null> {
    if (!this.bleController || !this.isRunning) return null;
    return this.bleController.pingStub();
  }

  setLowResource(enabled: boolean): void {
    this.lowResource = enabled;
  }

  setSpeakerEnabled(enabled: boolean): void {
    this.speakerEnabled = enabled;
    if (this.speakerGain) {
      this.speakerGain.gain.value = enabled ? 1 : 0;
    }
    if (enabled) this.unlockSpeaker();
  }

  unlockSpeaker(): void {
    if (!this.speakerEnabled || this.halted) return;
    try {
      if (!this.speakerCtx) {
        this.speakerCtx = new AudioContext({ latencyHint: 'interactive' });
        this.speakerGain = this.speakerCtx.createGain();
        this.speakerGain.connect(this.speakerCtx.destination);
      }
      if (this.speakerGain) this.speakerGain.gain.value = 1;
      if (this.speakerCtx.state === 'suspended') {
        void this.speakerCtx.resume().catch(() => {});
      }
    } catch {
      // AudioContext unavailable in headless capture
    }
  }

  private async fetchBytes(url: string, gzip = false): Promise<Uint8Array> {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Missing cached stock file at ${url} (HTTP ${res.status})`);
    if (!gzip) {
      return new Uint8Array(await res.arrayBuffer());
    }
    if (!res.body) throw new Error(`No stream available for ${url}`);
    const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  }

  async boot(options: {
    baseUrl: string;
    bootVariant?: StockBootVariant;
    wp3Slots?: Wp3InstalledSlot[];
    enableVirtualBle?: boolean;
    snapshotId?: string;
    initialHardware: HardwareSimState;
    lowResourceMode?: boolean;
  }): Promise<void> {
    this.stop();
    if (!window.crossOriginIsolated) {
      const msg = 'Cross-Origin Isolation (COOP/COEP + SharedArrayBuffer) is not active; cannot launch QEMU-WASM workers.';
      this.cb.onError(msg);
      this.cb.onStatus('error', msg);
      throw new Error(msg);
    }

    const variant: StockBootVariant = options.bootVariant ?? 'stock';
    const enableBle = options.enableVirtualBle ?? variant === 'wp3-apps';
    this.activeBootVariant = variant;
    this.lowResource = Boolean(options.lowResourceMode);
    this.halted = false;
    this.resetBootState();
    this.speakerEnabled = options.initialHardware.speakerEnabled;

    const originBase = options.baseUrl.replace(/\/$/, '');
    const cachePrefix = `${originBase}/stock-cache`;

    try {
      this.cb.onStatus(
        'loading',
        variant === 'wp3-apps'
          ? 'Loading Watch 3 Pro (1.0.1.77-wp3.2) patched firmware, WP3 App Loader & virtual storage...'
          : 'Loading local CMF Watch 3 Pro (1.0.1.77) virtual flash & WASM runtime...'
      );

      const norUrl = options.snapshotId
        ? `${originBase}/stock-snapshots/${options.snapshotId}/nor.bin`
        : `${cachePrefix}/fixtures/nor.bin`;

      const [baseNor, compat, nandId, appBin, wfcIndex, wasmRes] = await Promise.all([
        this.fetchBytes(norUrl, false),
        this.fetchBytes(`${cachePrefix}/fixtures/compat.bin`, false),
        this.fetchBytes(`${cachePrefix}/fixtures/nand-id.bin`, false),
        this.fetchBytes(`${cachePrefix}/fixtures/app.bin`, false),
        this.fetchBytes(`${cachePrefix}/fixtures/wfc-index.txt`, false),
        fetch(`${cachePrefix}/runtime/qemu-system-arm.wasm`, { cache: 'no-store' }),
      ]);
      if (!wasmRes.ok) throw new Error('Cached qemu-system-arm.wasm not found.');

      let nor = baseNor;
      let nand: Uint8Array;
      if (options.snapshotId) {
        this.cb.onStatus('loading', `Restoring saved Watch 3 Pro NAND snapshot (${options.snapshotId})...`);
        nand = await this.fetchBytes(`${originBase}/stock-snapshots/${options.snapshotId}/nand.bin`, false);
      } else {
        this.cb.onStatus('loading', 'Decompressing 256 MiB Watch 3 Pro virtual NAND image locally...');
        try {
          nand = await this.fetchBytes(`${cachePrefix}/fixtures/nand-defaults.bin.gz`, true);
        } catch {
          nand = await this.fetchBytes(`${cachePrefix}/fixtures/nand-defaults.bin`, false);
        }
      }

      if (nor.byteLength !== 0x400000) {
        throw new Error(`Invalid Watch 3 Pro NOR size: ${nor.byteLength} bytes`);
      }
      if (nand.byteLength !== 2112 * 131072) {
        throw new Error(`Invalid Watch 3 Pro NAND size: ${nand.byteLength} bytes (expected 276,824,064)`);
      }

      // WP3 Apps Mode: stage genuine patched firmware (1.0.1.77-wp3.2) into NOR and
      // install WP3 App Loader (L.pkg) + TurnDot / user apps (0..7.pkg) into NAND FAT16 /WP2APPS/
      if (variant === 'wp3-apps' && !options.snapshotId) {
        this.cb.onStatus('loading', 'Staging patched Watch 3 Pro 1.0.1.77-wp3.2 & installing /WP2APPS/ into virtual NAND...');
        const slots = options.wp3Slots ?? [];
        const [patchedApp, patchedSdfs, loaderBytes, ...slotPayloads] = await Promise.all([
          this.fetchBytes(`${originBase}/wp3-apps/patched-app.bin`, false),
          this.fetchBytes(`${originBase}/wp3-apps/patched-sdfs.bin`, false),
          this.fetchBytes(`${originBase}/wp3-apps/loader-wp3.wp2app`, false),
          ...slots.map((s) => this.fetchBytes(`${originBase}/wp3-apps/slot/${s.slot}.pkg`, false)),
        ]);

        validateWp3AppPackage(loaderBytes, 1);
        const packages: StagedAppPackage[] = [{ name: 'L.pkg', bytes: loaderBytes }];
        slotPayloads.forEach((pkgBytes, idx) => {
          validateWp3AppPackage(pkgBytes, 0);
          packages.push({ name: `${idx}.pkg`, bytes: pkgBytes });
        });

        nor = stageWp3Nor(baseNor, patchedApp, patchedSdfs);
        installWp3AppFilesInPlace(nand, packages);
      }

      // Load active audio bank (Sound Studio custom bank when enabled, otherwise stock-audio.bin)
      let stockAudio: Uint8Array | null = null;
      try {
        stockAudio = await this.fetchBytes(`${originBase}/sound-studio/active-stock-audio.bin`, false);
      } catch {
        try {
          stockAudio = await this.fetchBytes(`${cachePrefix}/fixtures/stock-audio.bin`, false);
        } catch {
          stockAudio = null;
        }
      }

      const files: Array<[string, Uint8Array]> = [
        ['nor.bin', nor],
        ['nand-defaults.bin', nand],
        ['nand-id.bin', nandId],
        ['compat.bin', compat],
        ['app.bin', appBin],
        ['wfc-index.txt', wfcIndex],
      ];
      if (stockAudio) files.push(['stock-audio.bin', stockAudio]);

      const wasmBinary = new Uint8Array(await wasmRes.arrayBuffer());
      const runtimeDirUrl = `${cachePrefix}/runtime/`;
      const scriptUrl = `${runtimeDirUrl}qemu-system-arm.js`;

      this.cb.onStatus(
        'booting',
        variant === 'wp3-apps'
          ? 'Starting ATS3089C QEMU-WASM (Watch 3 Pro 1.0.1.77-wp3.2 + WP3 App Loader + Virtual BLE HCI)...'
          : 'Starting upstream ATS3089C QEMU-WASM engine (wp3-stock)...'
      );

      // Prepare Virtual BLE HCI H4 bridge when enabled
      if (enableBle) {
        let bleReadyEmitted = false;
        this.bleController = new VirtualBleHciController({
          onStatus: (st) => {
            this.cb.onBleStatus?.(st);
            if (st.channelReady && !bleReadyEmitted && this.firstFrameSeen && this.stockPowerReady) {
              bleReadyEmitted = true;
              this.emitReadinessStatus();
            }
          },
          onLog: (lvl, msg, detail) => this.cb.onBleLog?.(lvl, msg, detail),
          onAppEvent: (ev) => this.cb.onWp3AppEvent?.(ev),
        });
      }

      // Dynamic ES import of the locally served Emscripten factory
      const mod = (await import(/* @vite-ignore */ scriptUrl)) as {
        default: (config: Record<string, unknown>) => Promise<EmscriptenRuntime>;
      };

      const appendRuntimeLog = (line: string) => {
        this.runtimeLog = `${this.runtimeLog}\n${line}`.slice(-12000);
        this.cb.onUart(line);
        if (!this.halted && FATAL_GUEST_RE.test(line)) {
          this.markHalted('Guest firmware reported a fatal error. Inspect UART log.');
        }
      };

      const hw = options.initialHardware;
      let pendingFiles: Array<[string, Uint8Array]> | null = files;
      const bleRef = this.bleController;
      const qemuArgs = [
        '-accel',
        'tcg,tb-size=16',
        '-M',
        'ats3089c-wp2',
        '-bios',
        '/watch/compat.bin',
        ...(bleRef ? ['-chardev', 'pipe,id=wp2-hci,path=/watch/hci'] : []),
        '-display',
        'none',
        '-monitor',
        'none',
        '-serial',
        'file:/watch/uart.log',
        '-serial',
        'null',
        '-serial',
        'null',
        '-icount',
        'shift=3,align=on',
      ];

      this.runtime = await mod.default({
        wasmBinary,
        mainScriptUrlOrBlob: scriptUrl,
        locateFile: (name: string) => new URL(name, runtimeDirUrl).href,
        print: appendRuntimeLog,
        printErr: appendRuntimeLog,
        onAbort: (reason: unknown) => this.markHalted(`QEMU-WASM aborted: ${String(reason || 'unknown')}`),
        onExit: (code: number) => this.markHalted(`QEMU-WASM exited with status ${code}`),
        arguments: qemuArgs,
        preRun: [
          (m: EmscriptenRuntime) => {
            m.FS.mkdir('/watch');
            if (pendingFiles) {
              for (const [name, data] of pendingFiles) {
                m.FS.writeFile(`/watch/${name}`, data, { canOwn: true });
              }
              pendingFiles = null;
            }
            m.FS.writeFile('/watch/input.txt', '');

            // Attach Emscripten virtual character devices for QEMU `-chardev pipe,id=wp2-hci,path=/watch/hci`
            if (bleRef && m.FS.makedev && m.FS.registerDevice && m.FS.mkdev) {
              const ErrnoCtor =
                m.FS.ErrnoError ||
                class FallbackErrnoError extends Error {
                  errno: number;
                  constructor(errno: number) {
                    super(`ErrnoError(${errno})`);
                    this.name = 'ErrnoError';
                    this.errno = errno;
                  }
                };
              const minorBase = (this.bleDeviceMinor++ * 2) & 0xfe;
              const devIn = m.FS.makedev(88, minorBase);
              const devOut = m.FS.makedev(88, minorBase + 1);
              m.FS.registerDevice(devIn, bleRef.createInDeviceOps(ErrnoCtor));
              m.FS.registerDevice(devOut, bleRef.createOutDeviceOps(ErrnoCtor));
              m.FS.mkdev('/watch/hci.in', 0o666, devIn);
              m.FS.mkdev('/watch/hci.out', 0o666, devOut);
            }

            Object.assign(m.ENV, {
              QEMU_WP2_MODEL: 'wp3',
              QEMU_WP2_NOR: '/watch/nor.bin',
              QEMU_WP2_NAND: '/watch/nand-defaults.bin',
              QEMU_WP2_FRAME: '/watch/frame.ppm',
              QEMU_WP2_INPUT: '/watch/input.txt',
              QEMU_WP2_LIVE_FRAME: '1',
              QEMU_WP2_PCM_STREAM: '/watch/speaker.pcm',
              QEMU_WP2_MOTOR: '/watch/motor.log',
              QEMU_WP2_STORAGE_SNAPSHOT: '/watch/storage',
              QEMU_WP2_LIVE_SENSORS: '1',
              QEMU_WP2_HOST_RTC: '1',
              QEMU_WP2_UNPLUGGED: hw.charging ? '0' : '1',
              QEMU_WP2_WFC_INDEX: '/watch/wfc-index.txt',
            });
            if (this.lowResource) {
              m.ENV.QEMU_WP2_ECONOMY_DISPLAY = '1';
            }
            if (m.FS.analyzePath('/watch/stock-audio.bin').exists) {
              m.ENV.QEMU_WP2_STOCK_AUDIO = '/watch/stock-audio.bin';
            }
          },
        ],
      });

      if (!this.halted) {
        this.wasmStartedAt = performance.now();
        this.applyHardwareState(hw);
        this.cb.onStatus(
          'booting',
          variant === 'wp3-apps'
            ? 'Waiting for CMF Watch 3 Pro (1.0.1.77-wp3.2 + Apps) first pixels and watch face...'
            : 'Waiting for CMF Watch 3 Pro stock 1.0.1.77 first pixels and watch face...'
        );
        this.startLoops();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.cb.onError(msg);
      this.cb.onStatus('error', msg);
      throw err;
    }
  }

  private markHalted(message: string): void {
    if (this.halted) return;
    this.halted = true;
    if (this.speakerGain) this.speakerGain.gain.value = 0;
    this.cb.onStatus('halted', message);
  }

  private writeInput(line: string): void {
    if (!this.runtime || this.halted) return;
    try {
      const bytes = encoder.encode(`${line}\n`);
      const stream = this.runtime.FS.open('/watch/input.txt', 'a');
      try {
        this.runtime.FS.write(stream, bytes, 0, bytes.length);
      } finally {
        this.runtime.FS.close(stream);
      }
    } catch {
      // Ignore write races during shutdown
    }
  }

  sendTouch(down: boolean, x: number, y: number): void {
    this.writeInput(`t ${down ? 1 : 0} ${Math.round(x)} ${Math.round(y)}`);
  }

  sendCrownPress(down: boolean): void {
    if (this.crownDown === down) return;
    this.crownDown = down;
    this.writeInput(`c ${down ? 1 : 0}`);
  }

  sendCrownRotate(steps: number): void {
    const clamped = Math.max(-320, Math.min(320, Math.round(steps * 40)));
    this.writeInput(`r ${clamped}`);
  }

  sendPower(percent: number, charging: boolean): void {
    if (!this.stockPowerReady) return;
    const pct = Math.max(0, Math.min(100, Math.round(percent)));
    this.writeInput(`p 4000 ${charging ? 1 : 0} ${pct}`);
  }

  sendBrightness(brightness: number): void {
    this.writeInput(`b ${Math.max(0, Math.min(100, Math.round(brightness)))}`);
  }

  sendAccel(x: number, y: number, z: number): void {
    this.writeInput(`a ${Math.round(x)} ${Math.round(y)} ${Math.round(z)}`);
  }

  sendGyro(xDps: number, yDps: number, zDps: number): void {
    const c = (v: number) => Math.max(-2000, Math.min(2000, Math.round(v))) * 1000;
    this.writeInput(`w ${c(xDps)} ${c(yDps)} ${c(zDps)}`);
  }

  sendAmbientLight(lux: number): void {
    this.writeInput(`l ${Math.max(0, Math.min(19267, Math.round(lux)))}`);
  }

  sendOptical(rawOptical: boolean, worn: boolean, overrideEnabled: boolean, hr: number, spo2: number): void {
    this.writeInput(`o ${rawOptical ? (worn ? 2 : 1) : 0}`);
    if (!rawOptical) {
      if (!overrideEnabled) {
        this.writeInput('h 0 72 98');
      } else {
        this.writeInput(`h 1 ${Math.round(hr)} ${Math.round(spo2)}`);
      }
    }
  }

  sendGps(enabled: boolean, lat: number, lon: number): void {
    if (!enabled) {
      this.writeInput('g 0 0 0');
    } else {
      this.writeInput(`g 1 ${Math.round(lat * 1e6)} ${Math.round(lon * 1e6)}`);
    }
  }

  applyHardwareState(hw: HardwareSimState): void {
    this.sendBrightness(hw.brightness);
    this.sendAccel(hw.accelX, hw.accelY, hw.accelZ);
    this.sendGyro(hw.gyroX, hw.gyroY, hw.gyroZ);
    this.sendAmbientLight(hw.ambientLux);
    this.sendOptical(hw.rawOptical, hw.wristWorn, hw.healthOverrideEnabled, hw.heartRateBpm, hw.spo2Percent);
    this.sendGps(hw.gpsEnabled, hw.gpsLat, hw.gpsLon);
    this.sendPower(hw.batteryPercent, hw.charging);
  }

  async captureFlashSnapshot(name: string, serverBaseUrl: string, authToken: string): Promise<{ id: string; name: string }> {
    if (!this.runtime || this.halted || this.frames === 0) {
      throw new Error('Stock Watch 3 Pro must finish booting before saving a flash snapshot.');
    }
    const seq = this.snapshotSeq++;
    this.writeInput(`snapshot ${seq}`);

    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        const ack = String(this.runtime.FS.readFile('/watch/storage.ack', { encoding: 'utf8' })).trim();
        if (ack.startsWith(`${seq} `)) {
          if (!ack.endsWith('ok')) {
            throw new Error(`QEMU flash snapshot failed: ${ack}`);
          }
          const nor = this.runtime.FS.readFile('/watch/storage.nor') as Uint8Array;
          const nand = this.runtime.FS.readFile('/watch/storage.nand') as Uint8Array;
          const combined = new Uint8Array(nor.byteLength + nand.byteLength);
          combined.set(nor, 0);
          combined.set(nand, nor.byteLength);
          const res = await fetch(`${serverBaseUrl.replace(/\/$/, '')}/api/stock-snapshot`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/octet-stream',
              'X-Lab-Token': authToken,
              'X-Nor-Bytes': String(nor.byteLength),
              'X-Snapshot-Name': encodeURIComponent(name),
            },
            body: combined,
          });
          if (!res.ok) throw new Error(`Snapshot upload failed: ${await res.text()}`);
          return (await res.json()) as { id: string; name: string };
        }
      } catch (err) {
        if (err instanceof Error && (err.message.includes('QEMU flash') || err.message.includes('Snapshot upload'))) {
          throw err;
        }
      }
      await new Promise((r) => setTimeout(r, 120));
    }
    throw new Error('Timed out waiting for QEMU flash snapshot acknowledgement.');
  }

  private readLogTail(filePath: string, limit: number, startOffset?: number): string {
    if (!this.runtime) return '';
    const length = this.runtime.FS.stat(filePath).size;
    const offset = startOffset ?? Math.max(0, length - limit);
    const stream = this.runtime.FS.open(filePath, 'r');
    try {
      const bytes = new Uint8Array(Math.min(length - offset, limit));
      const count = this.runtime.FS.read(stream, bytes, 0, bytes.length, offset);
      return decoder.decode(bytes.subarray(0, count));
    } finally {
      this.runtime.FS.close(stream);
    }
  }

  private pollFrame(pollNow?: number): void {
    if (!this.runtime || this.halted) return;
    const now = pollNow ?? performance.now();
    try {
      const { ino, mtime } = this.runtime.FS.stat('/watch/frame.ppm');
      const ver = `${ino}:${mtime.getTime()}`;
      const recheckInterval = this.lowResource
        ? FRAME_METADATA_RECHECK_LOW_RESOURCE_MS
        : FRAME_METADATA_RECHECK_MS;
      if (ver === this.lastFrameVersion) {
        if (now < this.nextMetadataRecheckAt) return;
        this.nextMetadataRecheckAt = now + recheckInterval;
      } else {
        this.nextMetadataRecheckAt = now + recheckInterval;
      }
      const data = this.runtime.FS.readFile('/watch/frame.ppm') as Uint8Array;
      if (data.length !== PPM_HEADER.length + 466 * 466 * 3) return;
      for (let i = 0; i < PPM_HEADER.length; i++) {
        if (data[i] !== PPM_HEADER.charCodeAt(i)) return;
      }
      this.lastFrameVersion = ver;

      const out = this.rgbaBuffer;
      let i = 0;
      let j = PPM_HEADER.length;
      if (this.frames > 0) {
        // Compare every RGB value in the unchanged prefix with the last displayed frame.
        while (
          i < out.length &&
          data[j] === out[i] &&
          data[j + 1] === out[i + 1] &&
          data[j + 2] === out[i + 2]
        ) {
          i += 4;
          j += 3;
        }
        if (i === out.length) return;
      }
      for (; i < out.length; i += 4, j += 3) {
        out[i] = data[j];
        out[i + 1] = data[j + 1];
        out[i + 2] = data[j + 2];
        out[i + 3] = 255;
      }
      this.frames++;
      this.cb.onFrame(out, this.frames);
      if (!this.firstFrameSeen) {
        this.firstFrameSeen = true;
        this.emitReadinessStatus();
      }
    } catch {
      // frame.ppm not created yet during early boot
    }
  }

  private pollUartAndMotor(now: number): void {
    if (!this.runtime || this.halted) return;
    if (now >= this.nextMotorPoll) {
      this.nextMotorPoll = now + 40;
      try {
        const size = this.runtime.FS.stat('/watch/motor.log').size;
        if (size !== this.motorOffset && size > 0) {
          const text = this.readLogTail('/watch/motor.log', 4096);
          this.motorOffset = size;
          const lines = text.trim().split('\n');
          const last = lines[lines.length - 1] || '';
          const m = /^(\d+)\s+(\d+)\s+(\d+)$/.exec(last.trim());
          if (m) {
            const duty = Number(m[2]);
            const hz = Number(m[3]);
            const label = !duty ? 'Off' : hz ? `${(duty / 10).toFixed(0)}% · ${hz} Hz` : 'On';
            this.cb.onMotor(label, duty, hz, text);
          }
        }
      } catch {
        // motor.log not yet created
      }
    }

    if (now >= this.nextLogPoll) {
      this.nextLogPoll = now + 500;
      try {
        const uart = this.readLogTail('/watch/uart.log', 16000)
          .split('\n')
          .filter((l) => !l.includes('#CD:'))
          .join('\n');
        if (uart && uart !== this.uartAccum) {
          const diff = uart.startsWith(this.uartAccum) ? uart.slice(this.uartAccum.length) : uart.slice(-1200);
          this.uartAccum = uart;
          if (diff.trim()) this.cb.onUart(diff.trim());
        }
        if (!this.stockPowerReady && /view 16 painted/.test(uart)) {
          this.stockPowerReady = true;
          this.readinessTimedOut = false;
          this.cb.onWatchFaceReady?.();
          this.emitReadinessStatus();
        }
        if (
          !this.stockPowerReady &&
          !this.readinessTimedOut &&
          this.wasmStartedAt > 0 &&
          now - this.wasmStartedAt >= this.readinessTimeoutMs
        ) {
          this.readinessTimedOut = true;
          const reason = this.firstFrameSeen
            ? 'Display pixels arrived, but watch face readiness signal (view 16 painted) was not observed in UART log. Menu inputs and Stop remain usable, or retry boot.'
            : 'Watch face readiness signal (view 16 painted) not observed in UART log yet. Stop remains usable, or retry boot.';
          this.cb.onReadinessMissing?.(reason);
          this.cb.onStatus('booting', reason);
        }
        if (FATAL_GUEST_RE.test(uart)) {
          this.markHalted('Guest firmware crashed (see UART log).');
        }
      } catch {
        // uart.log not yet ready
      }
    }
  }

  private pollAudio(): void {
    if (!this.runtime || this.halted || !this.speakerEnabled || this.speakerCtx?.state !== 'running') return;
    try {
      const p = '/watch/speaker.pcm';
      const { ino, mtime } = this.runtime.FS.stat(p);
      const ver = `${ino}:${mtime.getTime()}`;
      if (ver !== this.audioFileVer) {
        this.audioData = this.runtime.FS.readFile(p) as Uint8Array;
        this.audioFileVer = ver;
        this.audioChangedAt = performance.now();
      }
      const data = this.audioData;
      if (!data || data.length < 12 || data.length % 2 !== 0) return;
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const rate = view.getUint32(0, true);
      const end = view.getUint32(4, true);
      const epoch = view.getUint32(8, true);
      const first = end - (data.length - 12) / 2;
      if (!rate || first < 0 || end <= first) return;
      const now = this.speakerCtx.currentTime;
      if (epoch !== this.audioEpoch) {
        this.audioEpoch = epoch;
        this.audioCursor = undefined;
      }
      this.lastAudioPacket = { view, rate, first, end };
      const slice = speakerSlice({
        first,
        end,
        cursor: this.audioCursor,
        rate,
        now,
        scheduledUntil: this.audioTime,
        delay: rate === 16000 ? 0.72 : 0.16,
        flush: performance.now() - this.audioChangedAt >= (rate === 16000 ? 750 : 140),
      });
      if (!slice || !this.speakerGain) return;
      const buf = this.speakerCtx.createBuffer(1, slice.length, rate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < slice.length; i++) {
        ch[i] = view.getInt16(12 + (slice.start - first + i) * 2, true) / 32768;
      }
      const src = this.speakerCtx.createBufferSource();
      src.buffer = buf;
      src.connect(this.speakerGain);
      src.start(slice.when);
      this.audioTime = slice.when + slice.length / rate;
      this.audioCursor = slice.start + slice.length;
    } catch {
      // speaker.pcm not yet present
    }
  }

  private startLoops(): void {
    const tick = () => {
      this.rafId = requestAnimationFrame(tick);
      const now = performance.now();
      if (now >= this.nextFrameTick) {
        this.nextFrameTick = now + (this.lowResource ? 50 : 16);
        this.pollFrame(now);
      }
      this.pollUartAndMotor(now);
    };
    this.rafId = requestAnimationFrame(tick);
    this.audioTimer = setInterval(() => this.pollAudio(), 25);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.audioTimer !== null) {
      clearInterval(this.audioTimer);
      this.audioTimer = null;
    }
    if (this.speakerCtx) {
      void this.speakerCtx.close().catch(() => {});
      this.speakerCtx = null;
      this.speakerGain = null;
    }
    if (this.bleController) {
      this.bleController.dispose();
      this.bleController = null;
    }
    const rt = this.runtime;
    this.halted = true;
    this.runtime = null;
    if (rt?.PThread) {
      try {
        if (typeof rt.PThread.terminateAllThreads === 'function') {
          rt.PThread.terminateAllThreads();
        } else {
          for (const w of rt.PThread.runningWorkers ?? []) w?.terminate?.();
          for (const w of rt.PThread.unusedWorkers ?? []) w?.terminate?.();
        }
      } catch {
        // Ignore worker teardown races
      }
    }
    this.resetBootState();
    this.cb.onStatus('idle', 'Watch 3 Pro emulator stopped.');
  }
}

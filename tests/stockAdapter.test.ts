import { describe, expect, it, vi } from 'vitest';
import { StockWatch3ProAdapter, type StockEngineState } from '../src/emulator/stockAdapter';

const WIDTH = 466;
const HEIGHT = 466;
const PPM_HEADER = 'P6\n466 466\n255\n';
const HEADER_BYTES = new TextEncoder().encode(PPM_HEADER);
const PAYLOAD_LEN = WIDTH * HEIGHT * 3;
const FULL_PPM_LEN = HEADER_BYTES.length + PAYLOAD_LEN;

function makePpm(fill: [number, number, number] = [0, 0, 0]): Uint8Array {
  const buf = new Uint8Array(FULL_PPM_LEN);
  buf.set(HEADER_BYTES, 0);
  if (fill[0] !== 0 || fill[1] !== 0 || fill[2] !== 0) {
    for (let j = HEADER_BYTES.length; j < buf.length; j += 3) {
      buf[j] = fill[0];
      buf[j + 1] = fill[1];
      buf[j + 2] = fill[2];
    }
  }
  return buf;
}

function setPixel(ppm: Uint8Array, x: number, y: number, r: number, g: number, b: number): void {
  const off = HEADER_BYTES.length + (y * WIDTH + x) * 3;
  ppm[off] = r;
  ppm[off + 1] = g;
  ppm[off + 2] = b;
}

function getRgbaPixel(rgba: Uint8ClampedArray, x: number, y: number): [number, number, number, number] {
  const off = (y * WIDTH + x) * 4;
  return [rgba[off], rgba[off + 1], rgba[off + 2], rgba[off + 3]];
}

interface MockFrameFsState {
  ino: number;
  mtimeMs: number;
  data: Uint8Array;
  statError?: Error | null;
  readError?: Error | null;
  statCalls: number;
  readCalls: number;
  uartText: string;
}

function createHarness() {
  const fsState: MockFrameFsState = {
    ino: 42,
    mtimeMs: 1000,
    data: makePpm([0, 0, 0]),
    statError: null,
    readError: null,
    statCalls: 0,
    readCalls: 0,
    uartText: '',
  };

  const frames: Array<{ rgba: Uint8ClampedArray; count: number }> = [];
  const statuses: Array<{ state: StockEngineState; message: string }> = [];
  const readinessMissingReasons: string[] = [];
  let watchFaceReadyCalls = 0;
  let terminateAllThreadsCalls = 0;
  const writtenInputs: string[] = [];

  const adapter = new StockWatch3ProAdapter({
    onStatus: (state, message) => statuses.push({ state, message }),
    onFrame: (rgba, count) => {
      // Copy immediately because adapter reuses its internal rgbaBuffer across callbacks
      frames.push({ rgba: new Uint8ClampedArray(rgba), count });
    },
    onUart: () => {},
    onMotor: () => {},
    onError: () => {},
    onWatchFaceReady: () => {
      watchFaceReadyCalls++;
    },
    onReadinessMissing: (reason) => {
      readinessMissingReasons.push(reason);
    },
  });

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const mockRuntime = {
    FS: {
      mkdir: () => {},
      writeFile: () => {},
      readFile: (filePath: string) => {
        if (filePath === '/watch/frame.ppm') {
          fsState.readCalls++;
          if (fsState.readError) throw fsState.readError;
          return fsState.data;
        }
        throw new Error(`Unexpected readFile(${filePath})`);
      },
      stat: (filePath: string) => {
        if (filePath === '/watch/frame.ppm') {
          fsState.statCalls++;
          if (fsState.statError) throw fsState.statError;
          return { ino: fsState.ino, mtime: new Date(fsState.mtimeMs), size: fsState.data.length };
        }
        if (filePath === '/watch/uart.log') {
          const bytes = encoder.encode(fsState.uartText);
          return { ino: 99, mtime: new Date(fsState.mtimeMs), size: bytes.length };
        }
        throw new Error(`ENOENT: ${filePath}`);
      },
      open: (filePath: string) => ({ filePath }),
      write: (stream: { filePath: string }, buf: Uint8Array, offset: number, len: number) => {
        if (stream.filePath === '/watch/input.txt') {
          writtenInputs.push(decoder.decode(buf.subarray(offset, offset + len)).trim());
        }
        return len;
      },
      read: (stream: { filePath: string }, buf: Uint8Array, offset: number, len: number, pos: number) => {
        if (stream.filePath === '/watch/uart.log') {
          const bytes = encoder.encode(fsState.uartText);
          const slice = bytes.subarray(pos, pos + len);
          buf.set(slice, offset);
          return slice.length;
        }
        return 0;
      },
      close: () => {},
      analyzePath: () => ({ exists: false }),
      unlink: () => {},
    },
    ENV: {},
    PThread: {
      terminateAllThreads: () => {
        terminateAllThreadsCalls++;
      },
    },
  };

  type AdapterInternals = {
    runtime: typeof mockRuntime | null;
    halted: boolean;
    wasmStartedAt: number;
    readinessTimeoutMs: number;
    pollFrame: () => void;
    pollUartAndMotor: (now: number) => void;
  };
  const internals = adapter as unknown as AdapterInternals;
  const attachRuntime = () => {
    internals.runtime = mockRuntime;
    internals.halted = false;
  };
  attachRuntime();

  return {
    adapter,
    internals,
    fsState,
    frames,
    statuses,
    readinessMissingReasons,
    writtenInputs,
    getWatchFaceReadyCalls: () => watchFaceReadyCalls,
    getTerminateAllThreadsCalls: () => terminateAllThreadsCalls,
    attachRuntime,
    pollFrame: () => internals.pollFrame(),
    pollUart: (now: number) => internals.pollUartAndMotor(now),
  };
}

describe('StockWatch3ProAdapter pollFrame exact comparison and edge cases', () => {
  it('detects a centered 5x5 red square on black, skips duplicate content with newer mtime, and detects return to black', () => {
    const h = createHarness();

    // 1. Initial black frame (stable inode, mtime=1000)
    h.fsState.ino = 42;
    h.fsState.mtimeMs = 1000;
    h.fsState.data = makePpm([0, 0, 0]);
    h.pollFrame();

    expect(h.frames).toHaveLength(1);
    expect(h.frames[0].count).toBe(1);
    expect(getRgbaPixel(h.frames[0].rgba, 233, 233)).toEqual([0, 0, 0, 255]);
    expect(getRgbaPixel(h.frames[0].rgba, 0, 0)).toEqual([0, 0, 0, 255]);

    // 2. Set pixels x=231..235, y=231..235 to RGB(255,0,0) with newer mtime=2000
    const redSquare = makePpm([0, 0, 0]);
    for (let y = 231; y <= 235; y++) {
      for (let x = 231; x <= 235; x++) {
        setPixel(redSquare, x, y, 255, 0, 0);
      }
    }
    h.fsState.mtimeMs = 2000;
    h.fsState.data = redSquare;
    h.pollFrame();

    expect(h.frames).toHaveLength(2);
    expect(h.frames[1].count).toBe(2);
    for (let y = 230; y <= 236; y++) {
      for (let x = 230; x <= 236; x++) {
        const inside = x >= 231 && x <= 235 && y >= 231 && y <= 235;
        expect(getRgbaPixel(h.frames[1].rgba, x, y)).toEqual(inside ? [255, 0, 0, 255] : [0, 0, 0, 255]);
      }
    }

    // 3. Resend identical red-square frame with newer mtime=3000 -> no third callback
    h.fsState.mtimeMs = 3000;
    h.fsState.data = new Uint8Array(redSquare);
    h.pollFrame();
    expect(h.frames).toHaveLength(2);

    // 4. Change back to all black with newer mtime=4000 -> third callback
    h.fsState.mtimeMs = 4000;
    h.fsState.data = makePpm([0, 0, 0]);
    h.pollFrame();

    expect(h.frames).toHaveLength(3);
    expect(h.frames[2].count).toBe(3);
    expect(getRgbaPixel(h.frames[2].rgba, 233, 233)).toEqual([0, 0, 0, 255]);
    // Verify earlier copied frame 2 was not mutated when buffer was reused
    expect(getRgbaPixel(h.frames[1].rgba, 233, 233)).toEqual([255, 0, 0, 255]);
  });

  it('detects single-channel edits (R, G, B), small digit strokes, and first/last pixels', () => {
    const h = createHarness();
    h.fsState.data = makePpm([10, 20, 30]);
    h.fsState.mtimeMs = 1000;
    h.pollFrame();
    expect(h.frames).toHaveLength(1);

    // Single-channel R edit at an off-stride pixel (101, 101)
    const rEdit = new Uint8Array(h.fsState.data);
    setPixel(rEdit, 101, 101, 11, 20, 30);
    h.fsState.mtimeMs = 2000;
    h.fsState.data = rEdit;
    h.pollFrame();
    expect(h.frames).toHaveLength(2);
    expect(getRgbaPixel(h.frames[1].rgba, 101, 101)).toEqual([11, 20, 30, 255]);

    // Single-channel G edit at (101, 101)
    const gEdit = new Uint8Array(rEdit);
    setPixel(gEdit, 101, 101, 11, 21, 30);
    h.fsState.mtimeMs = 3000;
    h.fsState.data = gEdit;
    h.pollFrame();
    expect(h.frames).toHaveLength(3);
    expect(getRgbaPixel(h.frames[2].rgba, 101, 101)).toEqual([11, 21, 30, 255]);

    // Single-channel B edit at (101, 101)
    const bEdit = new Uint8Array(gEdit);
    setPixel(bEdit, 101, 101, 11, 21, 31);
    h.fsState.mtimeMs = 4000;
    h.fsState.data = bEdit;
    h.pollFrame();
    expect(h.frames).toHaveLength(4);
    expect(getRgbaPixel(h.frames[3].rgba, 101, 101)).toEqual([11, 21, 31, 255]);

    // Small digit stroke (1x7 vertical bar at x=212, y=140..146)
    const stroke = new Uint8Array(bEdit);
    for (let y = 140; y <= 146; y++) {
      setPixel(stroke, 212, y, 255, 255, 255);
    }
    h.fsState.mtimeMs = 5000;
    h.fsState.data = stroke;
    h.pollFrame();
    expect(h.frames).toHaveLength(5);
    expect(getRgbaPixel(h.frames[4].rgba, 212, 143)).toEqual([255, 255, 255, 255]);

    // First pixel (0, 0)
    const firstPx = new Uint8Array(stroke);
    setPixel(firstPx, 0, 0, 200, 100, 50);
    h.fsState.mtimeMs = 6000;
    h.fsState.data = firstPx;
    h.pollFrame();
    expect(h.frames).toHaveLength(6);
    expect(getRgbaPixel(h.frames[5].rgba, 0, 0)).toEqual([200, 100, 50, 255]);

    // Last pixel (465, 465)
    const lastPx = new Uint8Array(firstPx);
    setPixel(lastPx, WIDTH - 1, HEIGHT - 1, 12, 34, 56);
    h.fsState.mtimeMs = 7000;
    h.fsState.data = lastPx;
    h.pollFrame();
    expect(h.frames).toHaveLength(7);
    expect(getRgbaPixel(h.frames[6].rgba, WIDTH - 1, HEIGHT - 1)).toEqual([12, 34, 56, 255]);
  });

  it('does not cache malformed, incomplete, or throwing reads as successful frames', () => {
    const h = createHarness();
    h.fsState.mtimeMs = 1000;
    h.fsState.data = makePpm([0, 0, 0]);
    h.pollFrame();
    expect(h.frames).toHaveLength(1);

    // Truncated PPM with newer mtime=2000 -> ignored, MUST NOT cache ver="42:2000"
    h.fsState.mtimeMs = 2000;
    h.fsState.data = makePpm([0, 255, 0]).subarray(0, 1024);
    h.pollFrame();
    expect(h.frames).toHaveLength(1);

    // Valid frame arrives with SAME ino=42, mtime=2000 -> must emit immediately
    h.fsState.data = makePpm([0, 255, 0]);
    h.pollFrame();
    expect(h.frames).toHaveLength(2);
    expect(getRgbaPixel(h.frames[1].rgba, 10, 10)).toEqual([0, 255, 0, 255]);

    // Bad header with mtime=3000 -> ignored, MUST NOT cache ver="42:3000"
    const badHeader = makePpm([0, 0, 255]);
    badHeader[1] = '5'.charCodeAt(0); // P5 instead of P6
    h.fsState.mtimeMs = 3000;
    h.fsState.data = badHeader;
    h.pollFrame();
    expect(h.frames).toHaveLength(2);

    // Valid frame with SAME ino=42, mtime=3000 -> must emit immediately
    h.fsState.data = makePpm([0, 0, 255]);
    h.pollFrame();
    expect(h.frames).toHaveLength(3);
    expect(getRgbaPixel(h.frames[2].rgba, 10, 10)).toEqual([0, 0, 255, 255]);

    // Transient read error with mtime=4000 -> ignored, MUST NOT cache ver="42:4000"
    h.fsState.mtimeMs = 4000;
    h.fsState.readError = new Error('transient EAGAIN');
    h.fsState.data = makePpm([255, 255, 0]);
    h.pollFrame();
    expect(h.frames).toHaveLength(3);

    h.fsState.readError = null;
    h.pollFrame();
    expect(h.frames).toHaveLength(4);
    expect(getRgbaPixel(h.frames[3].rgba, 10, 10)).toEqual([255, 255, 0, 255]);
  });

  it('skips repeated identical frames and resets per-boot state cleanly on stop and reboot', () => {
    const h = createHarness();
    const blue = makePpm([10, 20, 240]);

    h.fsState.ino = 12;
    h.fsState.mtimeMs = 5000;
    h.fsState.data = blue;
    h.pollFrame();
    expect(h.frames).toHaveLength(1);

    // Repeated content across newer timestamps -> skipped
    h.fsState.mtimeMs = 6000;
    h.pollFrame();
    h.fsState.mtimeMs = 7000;
    h.pollFrame();
    expect(h.frames).toHaveLength(1);

    // Stop resets per-boot state; next boot reusing SAME ino, mtime, and pixels MUST emit frame 1
    h.adapter.stop();
    h.attachRuntime();
    h.fsState.ino = 12;
    h.fsState.mtimeMs = 7000;
    h.fsState.data = new Uint8Array(blue);
    h.pollFrame();

    expect(h.frames).toHaveLength(2);
    expect(h.frames[1].count).toBe(1);
    expect(getRgbaPixel(h.frames[1].rgba, 233, 233)).toEqual([10, 20, 240, 255]);
  });

  it('detects a persistent pixel change with identical inode and mtime via bounded recheck without unbounded reads', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(10000);
      const h = createHarness();
      h.fsState.ino = 42;
      h.fsState.mtimeMs = 5000;
      h.fsState.data = makePpm([0, 0, 0]);
      h.pollFrame();
      expect(h.frames).toHaveLength(1);
      const readsAfterFirst = h.fsState.readCalls;

      // Producer updates pixels in-place WITHOUT changing inode or mtime
      const updated = makePpm([0, 0, 0]);
      setPixel(updated, 233, 233, 255, 128, 0);
      h.fsState.data = updated;

      // Immediate high-frequency polls within the bounded window should NOT read file on every tick
      for (let k = 0; k < 5; k++) {
        vi.advanceTimersByTime(16);
        h.pollFrame();
      }
      expect(h.fsState.readCalls).toBe(readsAfterFirst);

      // Advancing past the bounded recheck window triggers one bounded recheck and catches the persistent change
      vi.advanceTimersByTime(300);
      h.pollFrame();
      expect(h.frames).toHaveLength(2);
      expect(getRgbaPixel(h.frames[1].rgba, 233, 233)).toEqual([255, 128, 0, 255]);

      // During 1 second of static idle at 60Hz polls with unchanged metadata, reads stay strictly bounded (<= 5 reads/s)
      const readsAtIdleStart = h.fsState.readCalls;
      for (let k = 0; k < 60; k++) {
        vi.advanceTimersByTime(16);
        h.pollFrame();
      }
      const idleReads = h.fsState.readCalls - readsAtIdleStart;
      expect(idleReads).toBeGreaterThan(0);
      expect(idleReads).toBeLessThanOrEqual(5);
      expect(h.frames).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('StockWatch3ProAdapter boot readiness ordering, missing-signal handling, and worker cleanup', () => {
  it('keeps state booting on first logo pixels until view 16 painted arrives, without requiring BLE', () => {
    const h = createHarness();
    h.fsState.data = makePpm([20, 20, 20]);
    h.fsState.mtimeMs = 1000;
    h.pollFrame();

    expect(h.frames).toHaveLength(1);
    expect(h.adapter.hasFirstFrame).toBe(true);
    expect(h.adapter.isWatchFaceReady).toBe(false);
    expect(h.statuses[h.statuses.length - 1]?.state).toBe('booting');

    // Menu/crown inputs remain usable even before watch-face readiness signal
    h.adapter.sendCrownPress(true);
    h.adapter.sendCrownPress(false);
    h.adapter.sendCrownRotate(2);
    expect(h.writtenInputs).toEqual(['c 1', 'c 0', 'r 80']);

    // Watch face signal arrives in UART log -> transitions cleanly to running without BLE
    h.fsState.uartText = '[45123][ui] view 16 painted\n';
    h.pollUart(1000);
    expect(h.getWatchFaceReadyCalls()).toBe(1);
    expect(h.adapter.isWatchFaceReady).toBe(true);
    expect(h.statuses[h.statuses.length - 1]?.state).toBe('running');
  });

  it('handles reverse ordering where view 16 painted arrives before first display pixels', () => {
    const h = createHarness();

    // view 16 painted arrives before first frame.ppm read
    h.fsState.uartText = '[45123][ui] view 16 painted\n';
    h.pollUart(1000);
    expect(h.getWatchFaceReadyCalls()).toBe(1);
    expect(h.adapter.isWatchFaceReady).toBe(true);
    expect(h.adapter.hasFirstFrame).toBe(false);
    expect(h.statuses[h.statuses.length - 1]?.state).toBe('booting');

    // First valid frame then transitions immediately to running
    h.fsState.data = makePpm([10, 10, 10]);
    h.fsState.mtimeMs = 2000;
    h.pollFrame();
    expect(h.adapter.hasFirstFrame).toBe(true);
    expect(h.statuses[h.statuses.length - 1]?.state).toBe('running');
  });

  it('reports missing readiness evidence clearly without halting inputs or Stop, and recovers if signal arrives later', () => {
    const h = createHarness();
    h.internals.wasmStartedAt = 1000;
    h.internals.readinessTimeoutMs = 5000;

    h.fsState.data = makePpm([5, 5, 5]);
    h.fsState.mtimeMs = 1000;
    h.pollFrame();
    expect(h.statuses[h.statuses.length - 1]?.state).toBe('booting');

    h.fsState.uartText = '[5000][boot] logo active\n';
    h.pollUart(6500);
    expect(h.readinessMissingReasons).toHaveLength(1);
    expect(h.readinessMissingReasons[0]).toContain('view 16 painted');
    expect(h.adapter.isRunning).toBe(true); // Not halted; inputs and Stop stay usable

    h.adapter.sendCrownRotate(-2);
    expect(h.writtenInputs).toContain('r -80');

    // Late watch-face signal still transitions cleanly to running
    h.fsState.uartText += '[9000][ui] view 16 painted\n';
    h.pollUart(7500);
    expect(h.statuses[h.statuses.length - 1]?.state).toBe('running');
  });

  it('terminates Emscripten PThread workers when stop() is called', () => {
    const h = createHarness();
    expect(h.getTerminateAllThreadsCalls()).toBe(0);
    h.adapter.stop();
    expect(h.getTerminateAllThreadsCalls()).toBe(1);
    expect(h.adapter.isRunning).toBe(false);
    expect(h.adapter.hasFirstFrame).toBe(false);
    expect(h.adapter.isWatchFaceReady).toBe(false);
  });
});

import type { SystemMetricsSnapshot } from '../../shared/types';

export const DEFAULT_PROCESS_METRICS: SystemMetricsSnapshot = {
  memoryMb: 0,
  heapUsedMb: 0,
  cpuPercent: 0,
  cpuPercent1Core: 0,
  logicalCores: 1,
  uptimeSec: 0,
  scope: 'electron-app-processes',
  scopeNote: 'Electron app processes (Main + Renderer + GPU + Utility)',
  mainMemoryMb: 0,
  mainCpuPercent: 0,
  rendererMemoryMb: 0,
  rendererCpuPercent: 0,
  gpuMemoryMb: 0,
  gpuCpuPercent: 0,
  otherMemoryMb: 0,
  otherCpuPercent: 0,
  processCount: 0,
  armWorkerActive: false,
  armWorkerPid: null,
  processes: [],
};

/**
 * Bounded sliding-window canvas submission rate tracker.
 * - Counts host canvas putImageData submissions within a bounded window (default 1000 ms).
 * - Decays cleanly to 0 when idle (no paints within the window).
 * - Resets immediately on mode switch or emulator Stop.
 * - Caps internal history length so memory stays O(1) bounded even under bursts.
 */
export class CanvasRateTracker {
  private readonly windowMs: number;
  private readonly maxSamples: number;
  private timestamps: number[] = [];

  constructor(windowMs = 1000, maxSamples = 240) {
    this.windowMs = Math.max(100, windowMs);
    this.maxSamples = Math.max(16, maxSamples);
  }

  record(nowMs: number): void {
    this.prune(nowMs);
    this.timestamps.push(nowMs);
    if (this.timestamps.length > this.maxSamples) {
      this.timestamps.splice(0, this.timestamps.length - this.maxSamples);
    }
  }

  getRate(nowMs: number): number {
    this.prune(nowMs);
    if (this.windowMs === 1000) return this.timestamps.length;
    return Math.round((this.timestamps.length * 1000) / this.windowMs);
  }

  reset(): void {
    this.timestamps = [];
  }

  private prune(nowMs: number): void {
    const cutoff = nowMs - this.windowMs;
    let firstValid = 0;
    while (firstValid < this.timestamps.length && this.timestamps[firstValid] < cutoff) {
      firstValid++;
    }
    if (firstValid > 0) {
      this.timestamps.splice(0, firstValid);
    }
  }
}

export interface LiveMetricsSnapshot {
  canvasFps: number;
  stockFrames: number;
  processMetrics: SystemMetricsSnapshot;
}

/**
 * Lightweight external store for live console metrics.
 * Decouples per-frame canvas paints and periodic counter updates from full App React re-renders:
 * only subscribers (BottomConsole) re-render, and only when published values actually change.
 */
export class LiveMetricsStore {
  private readonly rateTracker: CanvasRateTracker;
  private pendingStockFrames = 0;
  private snapshot: LiveMetricsSnapshot = {
    canvasFps: 0,
    stockFrames: 0,
    processMetrics: DEFAULT_PROCESS_METRICS,
  };
  private listeners = new Set<() => void>();

  constructor(windowMs = 1000) {
    this.rateTracker = new CanvasRateTracker(windowMs);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): LiveMetricsSnapshot => this.snapshot;

  /** Called on canvas paint; updates internal counters without notifying React immediately. */
  recordCanvasPaint(nowMs: number): void {
    this.rateTracker.record(nowMs);
  }

  /** Called when stock adapter emits a frame; published on the next modest-rate tick. */
  setPendingStockFrames(count: number): void {
    this.pendingStockFrames = count;
  }

  /** Called on a modest cadence (e.g. 500 ms) so idle FPS decays to 0 without per-frame re-renders. */
  publishDisplayMetrics(nowMs: number): void {
    const nextFps = this.rateTracker.getRate(nowMs);
    const nextStockFrames = this.pendingStockFrames;
    if (nextFps === this.snapshot.canvasFps && nextStockFrames === this.snapshot.stockFrames) {
      return;
    }
    this.snapshot = {
      ...this.snapshot,
      canvasFps: nextFps,
      stockFrames: nextStockFrames,
    };
    this.emit();
  }

  /** Immediate reset on mode change or emulator Stop. */
  resetDisplayCounters(): void {
    this.rateTracker.reset();
    this.pendingStockFrames = 0;
    if (this.snapshot.canvasFps === 0 && this.snapshot.stockFrames === 0) {
      return;
    }
    this.snapshot = {
      ...this.snapshot,
      canvasFps: 0,
      stockFrames: 0,
    };
    this.emit();
  }

  setProcessMetrics(next: SystemMetricsSnapshot): void {
    this.snapshot = {
      ...this.snapshot,
      processMetrics: next,
    };
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

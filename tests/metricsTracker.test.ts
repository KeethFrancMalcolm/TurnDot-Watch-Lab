import { describe, expect, it, vi } from 'vitest';
import { CanvasRateTracker, LiveMetricsStore } from '../src/utils/metricsTracker';

describe('CanvasRateTracker & LiveMetricsStore', () => {
  it('tracks bounded sliding-window canvas submissions and decays to 0 at idle', () => {
    const tracker = new CanvasRateTracker(1000, 120);
    expect(tracker.getRate(0)).toBe(0);

    for (let i = 0; i < 10; i++) {
      tracker.record(1000 + i * 100);
    }
    expect(tracker.getRate(1950)).toBe(10);
    // Halfway into idle decay: first 5 samples aged out of 1000 ms window
    expect(tracker.getRate(2450)).toBe(5);
    // Past 1000 ms after last sample (1900): decays cleanly to 0
    expect(tracker.getRate(2950)).toBe(0);

    // Resets immediately on Stop or mode switch
    tracker.record(3000);
    expect(tracker.getRate(3010)).toBe(1);
    tracker.reset();
    expect(tracker.getRate(3010)).toBe(0);
  });

  it('publishes LiveMetricsStore changes at modest intervals without notifying on every paint', () => {
    const store = new LiveMetricsStore(1000);
    const listener = vi.fn();
    const unsub = store.subscribe(listener);

    // Recording paints does NOT synchronously notify React subscribers (avoids per-frame App renders)
    store.recordCanvasPaint(1000);
    store.recordCanvasPaint(1100);
    store.recordCanvasPaint(1200);
    store.setPendingStockFrames(3);
    expect(listener).not.toHaveBeenCalled();

    // Modest publish tick emits once with accurate 1 s submission rate & stock frame count
    store.publishDisplayMetrics(1500);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().canvasFps).toBe(3);
    expect(store.getSnapshot().stockFrames).toBe(3);

    // Publishing again with no changed values does NOT cause redundant re-renders
    store.publishDisplayMetrics(1600);
    expect(listener).toHaveBeenCalledTimes(1);

    // After >1000 ms idle, publish decays canvasFps cleanly to 0
    store.publishDisplayMetrics(2300);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().canvasFps).toBe(0);
    expect(store.getSnapshot().stockFrames).toBe(3);

    // Further idle ticks at 0 emit zero notifications
    store.publishDisplayMetrics(2800);
    expect(listener).toHaveBeenCalledTimes(2);

    // Mode switch / Stop resets counters immediately
    store.recordCanvasPaint(3000);
    store.setPendingStockFrames(4);
    store.publishDisplayMetrics(3100);
    expect(store.getSnapshot().canvasFps).toBe(1);
    store.resetDisplayCounters();
    expect(store.getSnapshot().canvasFps).toBe(0);
    expect(store.getSnapshot().stockFrames).toBe(0);

    unsub();
  });
});

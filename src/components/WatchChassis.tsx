import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Eye,
  Maximize2,
  Minimize2,
  RotateCcw,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ActiveMode, WatchViewMode } from '../../shared/types';
import { Watch3DCanvas } from './Watch3DCanvas';

export interface TouchEventInfo {
  phase: 'down' | 'move' | 'up' | 'tap' | 'long_press' | 'swipe' | 'rejected';
  x: number;
  y: number;
  radius: number;
  direction?: 'left' | 'right' | 'up' | 'down';
  note?: string;
}

interface WatchChassisProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  activeMode: ActiveMode;
  frameVersionRef: React.MutableRefObject<number>;
  viewMode: WatchViewMode;
  onViewModeChange: (mode: WatchViewMode) => void;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  pixelAccurate: boolean;
  onPixelAccurateChange: (v: boolean) => void;
  brightness: number;
  screenAwake: boolean;
  motorActive: boolean;
  motorLabel: string;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onCaptureScreenshot: () => void;
  onRestart: () => void;
  onCrownRotate: (delta: number) => void;
  onCrownPressDown: () => void;
  onCrownPressUp: () => void;
  onTouchEvent: (info: TouchEventInfo) => void;
  onHoverPixel?: (info: { x: number; y: number; hex: string; rgb565: string } | null) => void;
  statusBanner?: string | null;
  stockRendered?: boolean;
}

/**
 * Interactive physical CMF Watch 3 Pro hardware chassis:
 * Silver aluminum-style rounded case, light-grey silicone strap, authentic 2-o'clock knurled crown,
 * native 466x466 circular display with exact pointer translation and out-of-circle rejection.
 */
export const WatchChassis: React.FC<WatchChassisProps> = ({
  canvasRef,
  activeMode,
  frameVersionRef,
  viewMode,
  onViewModeChange,
  zoom,
  onZoomChange,
  pixelAccurate,
  onPixelAccurateChange,
  brightness,
  screenAwake,
  motorActive,
  motorLabel,
  isFullscreen,
  onToggleFullscreen,
  onCaptureScreenshot,
  onRestart,
  onCrownRotate,
  onCrownPressDown,
  onCrownPressUp,
  onTouchEvent,
  onHoverPixel,
  statusBanner,
  stockRendered,
}) => {
  const [crownPressed, setCrownPressed] = useState(false);
  const [crownTickOffset, setCrownTickOffset] = useState(0);
  const [crownAngleRad, setCrownAngleRad] = useState(0);
  const [touchRipple, setTouchRipple] = useState<{ x: number; y: number; rejected?: boolean } | null>(null);

  const pointerStartRef = useRef<{
    id: number;
    x: number;
    y: number;
    at: number;
    moved: boolean;
    longPressTimer: ReturnType<typeof setTimeout> | null;
    longPressed: boolean;
  } | null>(null);
  const crownDragRef = useRef<{ id: number; lastY: number; dragged: boolean } | null>(null);

  const screenSizePx = Math.round(356 * zoom);
  const bezelPadPx = viewMode === 'display-only' ? 0 : Math.round(22 * zoom);
  const caseSizePx = screenSizePx + bezelPadPx * 2;

  const triggerCrownStep = useCallback(
    (delta: number) => {
      setCrownTickOffset((v) => (v + delta * 5) % 48);
      setCrownAngleRad((a) => a + delta * 0.42);
      onCrownRotate(delta);
    },
    [onCrownRotate]
  );

  const handleCrownDown = useCallback(() => {
    setCrownPressed(true);
    onCrownPressDown();
  }, [onCrownPressDown]);

  const handleCrownUp = useCallback(() => {
    setCrownPressed((prev) => {
      if (prev) onCrownPressUp();
      return false;
    });
  }, [onCrownPressUp]);

  const mapPointerToGuest = useCallback(
    (clientX: number, clientY: number): { x: number; y: number; radius: number; inside: boolean } | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const rawX = ((clientX - rect.left) * 466) / rect.width;
      const rawY = ((clientY - rect.top) * 466) / rect.height;
      const x = Math.round(rawX);
      const y = Math.round(rawY);
      const radius = Math.hypot(rawX - 233, rawY - 233);
      return { x, y, radius, inside: radius <= 233 };
    },
    [canvasRef]
  );

  const flashRipple = (x: number, y: number, rejected = false) => {
    setTouchRipple({ x, y, rejected });
    setTimeout(() => setTouchRipple(null), 260);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const pt = mapPointerToGuest(e.clientX, e.clientY);
    if (!pt) return;
    if (!pt.inside) {
      flashRipple(Math.max(0, Math.min(465, pt.x)), Math.max(0, Math.min(465, pt.y)), true);
      onTouchEvent({
        phase: 'rejected',
        x: pt.x,
        y: pt.y,
        radius: Math.round(pt.radius),
        note: 'Outside 466px circular display — rejected',
      });
      return;
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events in automated harnesses have no OS pointer capture
    }
    flashRipple(pt.x, pt.y, false);
    const longPressTimer = setTimeout(() => {
      if (pointerStartRef.current && !pointerStartRef.current.moved) {
        pointerStartRef.current.longPressed = true;
        onTouchEvent({
          phase: 'long_press',
          x: pt.x,
          y: pt.y,
          radius: Math.round(pt.radius),
          note: activeMode === 'turndot' ? 'Long press held (TurnDot guest handles TOUCH_DOWN only)' : 'Long press held',
        });
      }
    }, 520);

    pointerStartRef.current = {
      id: e.pointerId,
      x: pt.x,
      y: pt.y,
      at: performance.now(),
      moved: false,
      longPressTimer,
      longPressed: false,
    };

    onTouchEvent({ phase: 'down', x: pt.x, y: pt.y, radius: Math.round(pt.radius) });
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = mapPointerToGuest(e.clientX, e.clientY);
    if (pt && pt.inside && onHoverPixel && canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        const px = ctx.getImageData(Math.max(0, Math.min(465, pt.x)), Math.max(0, Math.min(465, pt.y)), 1, 1).data;
        const hex = `#${px[0].toString(16).padStart(2, '0')}${px[1].toString(16).padStart(2, '0')}${px[2]
          .toString(16)
          .padStart(2, '0')}`.toUpperCase();
        const r5 = (px[0] >> 3) & 31;
        const g6 = (px[1] >> 2) & 63;
        const b5 = (px[2] >> 3) & 31;
        const v565 = (r5 << 11) | (g6 << 5) | b5;
        onHoverPixel({ x: pt.x, y: pt.y, hex, rgb565: `0x${v565.toString(16).padStart(4, '0').toUpperCase()}` });
      }
    } else if (onHoverPixel) {
      onHoverPixel(null);
    }

    const st = pointerStartRef.current;
    if (!st || st.id !== e.pointerId || !pt) return;
    // Clamp active drag to circle rim (matches upstream watch_window.tcl)
    let cx = pt.x;
    let cy = pt.y;
    if (pt.radius > 232) {
      const scale = 232 / pt.radius;
      cx = Math.round(233 + (pt.x - 233) * scale);
      cy = Math.round(233 + (pt.y - 233) * scale);
    }
    if (Math.hypot(cx - st.x, cy - st.y) > 14) {
      st.moved = true;
      if (st.longPressTimer) {
        clearTimeout(st.longPressTimer);
        st.longPressTimer = null;
      }
    }
    onTouchEvent({ phase: 'move', x: cx, y: cy, radius: Math.round(Math.min(pt.radius, 232)) });
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const st = pointerStartRef.current;
    if (!st || st.id !== e.pointerId) return;
    if (st.longPressTimer) clearTimeout(st.longPressTimer);
    pointerStartRef.current = null;

    const pt = mapPointerToGuest(e.clientX, e.clientY);
    const x = pt ? Math.max(0, Math.min(465, pt.x)) : st.x;
    const y = pt ? Math.max(0, Math.min(465, pt.y)) : st.y;
    const dx = x - st.x;
    const dy = y - st.y;
    const dist = Math.hypot(dx, dy);

    onTouchEvent({ phase: 'up', x, y, radius: pt ? Math.round(Math.min(pt.radius, 233)) : 0 });

    if (dist >= 34) {
      const dir: 'left' | 'right' | 'up' | 'down' =
        Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      onTouchEvent({
        phase: 'swipe',
        x,
        y,
        radius: pt ? Math.round(Math.min(pt.radius, 233)) : 0,
        direction: dir,
        note:
          activeMode === 'turndot'
            ? `Swipe ${dir} detected — unsupported by TurnDot 0.6.0 guest binary (handles TOUCH_DOWN tap)`
            : `Swipe ${dir} sent to CST820 touch driver`,
      });
    } else if (!st.longPressed) {
      onTouchEvent({ phase: 'tap', x: st.x, y: st.y, radius: Math.round(Math.hypot(st.x - 233, st.y - 233)) });
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (e.deltaY === 0) return;
    e.preventDefault();
    triggerCrownStep(e.deltaY > 0 ? 1 : -1);
  };

  // Crown interactive drag-to-rotate or click-to-press
  const onCrownPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events in automated harnesses have no OS pointer capture
    }
    crownDragRef.current = { id: e.pointerId, lastY: e.clientY, dragged: false };
    handleCrownDown();
  };
  const onCrownPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = crownDragRef.current;
    if (!drag || drag.id !== e.pointerId) return;
    const dy = e.clientY - drag.lastY;
    if (Math.abs(dy) >= 12) {
      if (!drag.dragged) {
        drag.dragged = true;
        handleCrownUp();
      }
      const steps = Math.trunc(dy / 12);
      if (steps !== 0) {
        triggerCrownStep(steps);
        drag.lastY += steps * 12;
      }
    }
  };
  const onCrownPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!crownDragRef.current || crownDragRef.current.id !== e.pointerId) return;
    crownDragRef.current = null;
    handleCrownUp();
  };

  useEffect(() => {
    const release = () => handleCrownUp();
    window.addEventListener('blur', release);
    return () => window.removeEventListener('blur', release);
  }, [handleCrownUp]);

  const effectiveBrightness = screenAwake ? Math.max(0.08, brightness / 100) : 0.04;

  return (
    <div
      className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden px-4 py-3 dot-grid-bg"
      data-stock-rendered={stockRendered ? 'true' : 'false'}
    >
      {/* Top Floating View Controls */}
      <div className="z-10 flex w-full max-w-[720px] flex-wrap items-center justify-between gap-2 rounded-full border border-lab-border bg-lab-surface/90 px-3 py-1.5 backdrop-blur-sm">
        <div className="flex items-center gap-1">
          {(
            [
              ['front', 'Front', 'view-front'],
              ['perspective', 'Angle', 'view-perspective'],
              ['display-only', 'Display', 'view-display'],
              ['3d', '3D', 'view-3d'],
            ] as const
          ).map(([id, label, testId]) => (
            <button
              key={id}
              type="button"
              data-testid={testId}
              onClick={() => onViewModeChange(id)}
              className={`rounded-full px-3 py-1 font-mono text-[11px] uppercase tracking-wider transition ${
                viewMode === id
                  ? 'bg-lab-accent font-semibold text-lab-bg'
                  : 'text-lab-muted hover:bg-lab-raised hover:text-lab-text'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onPixelAccurateChange(!pixelAccurate)}
            title="Disable all reflections, highlights, and smoothing for pixel-exact inspection"
            className={`flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider transition ${
              pixelAccurate
                ? 'border-lab-success/60 bg-lab-success/15 text-lab-success'
                : 'border-lab-border bg-lab-raised text-lab-muted hover:text-lab-text'
            }`}
          >
            {pixelAccurate ? <Eye className="h-3 w-3" /> : <Sparkles className="h-3 w-3" />}
            {pixelAccurate ? '1:1 Pixel' : 'Studio'}
          </button>

          <div className="mx-0.5 h-4 w-px bg-lab-border" />

          <button
            type="button"
            onClick={() => onZoomChange(Math.max(0.65, Number((zoom - 0.1).toFixed(2))))}
            className="rounded-full p-1.5 text-lab-muted hover:bg-lab-raised hover:text-lab-text"
            title="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-10 text-center font-mono text-[11px] text-lab-muted">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => onZoomChange(Math.min(1.45, Number((zoom + 0.1).toFixed(2))))}
            className="rounded-full p-1.5 text-lab-muted hover:bg-lab-raised hover:text-lab-text"
            title="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          <div className="mx-0.5 h-4 w-px bg-lab-border" />

          <button
            type="button"
            onClick={onCaptureScreenshot}
            className="rounded-full p-1.5 text-lab-muted hover:bg-lab-raised hover:text-lab-text"
            title="Save native 466×466 PNG screenshot"
          >
            <Camera className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="rounded-full p-1.5 text-lab-muted hover:bg-lab-raised hover:text-lab-text"
            title="Restart active simulation (F5)"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="rounded-full p-1.5 text-lab-muted hover:bg-lab-raised hover:text-lab-text"
            title="Toggle full-screen watch view (F11)"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Central Physical Watch Stage */}
      <div className="relative flex flex-1 w-full items-center justify-center overflow-hidden">
        {/* Keep native 466x466 emulator canvas always mounted (hidden only while 3D canvas displays its live texture) */}
        <div
          className={viewMode === '3d' ? 'pointer-events-none absolute opacity-0' : 'relative flex items-center justify-center'}
          style={{
            perspective: viewMode === 'perspective' ? '1000px' : undefined,
          }}
        >
          <div
            className="relative flex items-center justify-center transition-transform duration-300 ease-out"
            style={{
              transform:
                viewMode === 'perspective'
                  ? 'rotateX(16deg) rotateY(-19deg) rotateZ(2deg)'
                  : 'none',
              transformStyle: 'preserve-3d',
            }}
          >
            {/* Light-Grey Silicone Strap (Upper & Lower) */}
            {viewMode !== 'display-only' && (
              <>
                {/* Upper strap */}
                <div
                  className="pointer-events-none absolute left-1/2 -translate-x-1/2"
                  style={{
                    bottom: `${caseSizePx * 0.84}px`,
                    width: `${Math.round(caseSizePx * 0.44)}px`,
                    height: `${Math.round(caseSizePx * 0.42)}px`,
                    borderRadius: `${Math.round(14 * zoom)}px ${Math.round(14 * zoom)}px 4px 4px`,
                    background:
                      'linear-gradient(90deg, #b2b5bb 0%, #d4d7dc 22%, #dde0e5 50%, #cfd2d7 78%, #a6a9b0 100%)',
                    boxShadow: pixelAccurate
                      ? 'none'
                      : 'inset 0 -10px 18px rgba(0,0,0,0.22), 0 12px 28px rgba(0,0,0,0.45)',
                    border: '1px solid rgba(255,255,255,0.16)',
                  }}
                >
                  <div className="mx-auto mt-3 h-1.5 w-3/4 rounded-full bg-black/10" />
                  <div className="mx-auto mt-2 h-1.5 w-3/4 rounded-full bg-black/10" />
                </div>

                {/* Lower strap */}
                <div
                  className="pointer-events-none absolute left-1/2 -translate-x-1/2"
                  style={{
                    top: `${caseSizePx * 0.84}px`,
                    width: `${Math.round(caseSizePx * 0.44)}px`,
                    height: `${Math.round(caseSizePx * 0.42)}px`,
                    borderRadius: `4px 4px ${Math.round(14 * zoom)}px ${Math.round(14 * zoom)}px`,
                    background:
                      'linear-gradient(90deg, #b2b5bb 0%, #d4d7dc 22%, #dde0e5 50%, #cfd2d7 78%, #a6a9b0 100%)',
                    boxShadow: pixelAccurate
                      ? 'none'
                      : 'inset 0 10px 18px rgba(0,0,0,0.25), 0 16px 32px rgba(0,0,0,0.55)',
                    border: '1px solid rgba(255,255,255,0.14)',
                  }}
                >
                  <div className="mx-auto mt-5 flex flex-col items-center gap-3">
                    <div className="h-2.5 w-4 rounded-full bg-black/25 shadow-inner" />
                    <div className="h-2.5 w-4 rounded-full bg-black/25 shadow-inner" />
                    <div className="h-2.5 w-4 rounded-full bg-black/25 shadow-inner" />
                  </div>
                </div>

                {/* Silver Metallic Lugs */}
                {[-1, 1].map((vSign) =>
                  [-1, 1].map((hSign) => (
                    <div
                      key={`${vSign}-${hSign}`}
                      className="pointer-events-none absolute"
                      style={{
                        width: `${Math.round(22 * zoom)}px`,
                        height: `${Math.round(38 * zoom)}px`,
                        left: `calc(50% + ${hSign * Math.round(caseSizePx * 0.225)}px - ${Math.round(11 * zoom)}px)`,
                        top:
                          vSign < 0
                            ? `${Math.round(-12 * zoom)}px`
                            : `${Math.round(caseSizePx - 26 * zoom)}px`,
                        borderRadius: `${Math.round(6 * zoom)}px`,
                        background:
                          'linear-gradient(135deg, #e7eaef 0%, #aeb3bc 52%, #7d828b 100%)',
                        boxShadow: pixelAccurate ? 'none' : '0 4px 10px rgba(0,0,0,0.45)',
                      }}
                    />
                  ))
                )}

                {/* Authentic 2-o'clock Textured Rotating & Clickable Crown */}
                <div
                  role="button"
                  tabIndex={0}
                  data-testid="watch-physical-crown"
                  aria-label="CMF Watch 3 Pro Rotary Crown — Drag up/down to rotate, click to press"
                  onPointerDown={onCrownPointerDown}
                  onPointerMove={onCrownPointerMove}
                  onPointerUp={onCrownPointerUp}
                  onPointerCancel={onCrownPointerUp}
                  onWheel={handleWheel}
                  className="absolute z-20 cursor-ns-resize select-none transition-transform duration-75"
                  style={{
                    width: `${Math.round(28 * zoom)}px`,
                    height: `${Math.round(52 * zoom)}px`,
                    right: `${Math.round(caseSizePx * 0.015)}px`,
                    top: `${Math.round(caseSizePx * 0.165)}px`,
                    transform: `rotate(-29deg) translateX(${crownPressed ? -4 : 0}px)`,
                    borderRadius: `${Math.round(7 * zoom)}px`,
                    background: `repeating-linear-gradient(
                      180deg,
                      #8c9098 ${crownTickOffset}px,
                      #ebedf0 ${crownTickOffset + 2}px,
                      #b7bcc4 ${crownTickOffset + 4}px,
                      #6f737b ${crownTickOffset + 6}px
                    )`,
                    border: '1px solid rgba(255,255,255,0.35)',
                    boxShadow: pixelAccurate
                      ? 'none'
                      : crownPressed
                        ? 'inset 2px 0 6px rgba(0,0,0,0.55)'
                        : '3px 4px 12px rgba(0,0,0,0.55), inset -2px 0 4px rgba(0,0,0,0.35)',
                  }}
                  title="Drag vertically or scroll to rotate crown · Click to press crown"
                >
                  {/* Orange-red accent dot marker on crown center */}
                  <div
                    className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 rounded-full bg-lab-accent"
                    style={{ width: `${Math.max(4, Math.round(5 * zoom))}px`, height: `${Math.max(4, Math.round(5 * zoom))}px` }}
                  />
                </div>
              </>
            )}

            {/* Silver Brushed Aluminum Watch Case & Bezel */}
            <div
              className="relative flex items-center justify-center rounded-full"
              style={{
                width: `${caseSizePx}px`,
                height: `${caseSizePx}px`,
                background:
                  viewMode === 'display-only'
                    ? '#000000'
                    : pixelAccurate
                      ? '#c8ccd2'
                      : 'conic-gradient(from -38deg, #a7acb4, #f4f6f9 16%, #999ea6 31%, #e9ecf0 48%, #6d7179 64%, #dfe2e7 82%, #a7acb4)',
                boxShadow:
                  pixelAccurate || viewMode === 'display-only'
                    ? '0 0 0 1px #2c2e33'
                    : '0 24px 60px rgba(0,0,0,0.72), 0 6px 18px rgba(0,0,0,0.5), inset 1.5px 2px 4px rgba(255,255,255,0.75), inset -2px -3px 7px rgba(24,26,30,0.72)',
              }}
            >
              {/* Vibration Motor Haptic Pulse Ring */}
              {motorActive && (
                <div
                  className="pointer-events-none absolute -inset-2 rounded-full border-2 border-lab-accent/80 animate-ping"
                  style={{ animationDuration: '650ms' }}
                />
              )}

              {/* Inner Black Bezel Chamfer */}
              <div
                className="relative flex items-center justify-center overflow-hidden rounded-full bg-black"
                style={{
                  width: `${screenSizePx + (viewMode === 'display-only' ? 0 : Math.round(14 * zoom))}px`,
                  height: `${screenSizePx + (viewMode === 'display-only' ? 0 : Math.round(14 * zoom))}px`,
                  boxShadow:
                    pixelAccurate || viewMode === 'display-only'
                      ? 'none'
                      : 'inset 0 0 8px rgba(0,0,0,0.95), 0 0 0 1px rgba(0,0,0,0.6)',
                }}
              >
                {/* Exact Native 466x466 Circular Display Canvas */}
                <canvas
                  ref={canvasRef}
                  width={466}
                  height={466}
                  data-testid="watch-display-canvas"
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerCancel={handleCanvasPointerUp}
                  onPointerLeave={() => onHoverPixel?.(null)}
                  onWheel={handleWheel}
                  className={`block rounded-full bg-black select-none touch-none ${pixelAccurate ? 'pixel-crisp' : ''}`}
                  style={{
                    width: `${screenSizePx}px`,
                    height: `${screenSizePx}px`,
                    filter: `brightness(${effectiveBrightness})`,
                  }}
                />

                {/* Touch indicator ripple (strictly hidden in pixel-accurate mode) */}
                {touchRipple && !pixelAccurate && (
                  <div
                    className={`pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${
                      touchRipple.rejected ? 'border-lab-danger bg-lab-danger/25' : 'border-lab-accent bg-lab-accent/20'
                    }`}
                    style={{
                      left: `${(touchRipple.x / 466) * 100}%`,
                      top: `${(touchRipple.y / 466) * 100}%`,
                    }}
                  />
                )}

                {/* Subtle Glass Highlight Reflection (disabled when Pixel-Accurate mode is enabled) */}
                {!pixelAccurate && viewMode !== 'display-only' && (
                  <div
                    className="pointer-events-none absolute inset-0 rounded-full"
                    style={{
                      background:
                        'linear-gradient(135deg, rgba(255,255,255,0.11) 0%, rgba(255,255,255,0.025) 26%, transparent 48%, rgba(255,255,255,0.03) 96%)',
                    }}
                  />
                )}

                {/* Sleep overlay when virtual screen sleep is active */}
                {!screenAwake && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-black/85">
                    <span className="font-mono text-[11px] uppercase tracking-[0.25em] text-lab-muted">
                      DISPLAY ASLEEP · PRESS CROWN
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Interactive Three.js 3D Inspection View */}
        {viewMode === '3d' && (
          <Watch3DCanvas
            sourceCanvas={canvasRef.current}
            frameVersionRef={frameVersionRef}
            crownAngleRad={crownAngleRad}
            crownPressed={crownPressed}
            reflectionsEnabled={!pixelAccurate}
            width={Math.round(Math.min(480, 390 * zoom))}
            height={Math.round(Math.min(460, 380 * zoom))}
          />
        )}
      </div>

      {/* Tactile Crown & Hardware Status Strip Below Watch */}
      <div className="z-10 flex w-full max-w-[640px] flex-col items-center gap-2">
        {statusBanner && (
          <div className="rounded-full border border-lab-border bg-lab-surface px-3.5 py-1 font-mono text-[11px] text-lab-muted">
            {statusBanner}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            data-testid="crown-ccw"
            onClick={() => triggerCrownStep(-1)}
            className="flex items-center gap-1.5 rounded-full border border-lab-border bg-lab-surface px-4 py-1.5 font-mono text-xs text-lab-text transition hover:border-lab-muted hover:bg-lab-raised active:scale-95"
            title="Rotate crown counterclockwise / Up (ArrowUp)"
          >
            <ChevronUp className="h-3.5 w-3.5 text-lab-accent" />
            {activeMode === 'turndot' ? 'Crown CCW · Turn' : 'Crown Up'}
          </button>

          <button
            type="button"
            data-testid="crown-press"
            onPointerDown={handleCrownDown}
            onPointerUp={handleCrownUp}
            onPointerLeave={handleCrownUp}
            onClick={(e) => {
              if (e.detail === 0) {
                handleCrownDown();
                setTimeout(handleCrownUp, 80);
              }
            }}
            className={`flex items-center gap-1.5 rounded-full border px-4 py-1.5 font-mono text-xs font-medium transition active:scale-95 ${
              crownPressed
                ? 'border-lab-accent bg-lab-accent text-lab-bg'
                : 'border-lab-accent/60 bg-lab-accent/15 text-lab-text hover:bg-lab-accent/25'
            }`}
            title="Press rotary crown (Space)"
          >
            <CircleDot className="h-3.5 w-3.5" />
            {activeMode === 'turndot' ? 'Press Crown · Exit' : 'Press Crown'}
          </button>

          <button
            type="button"
            data-testid="crown-cw"
            onClick={() => triggerCrownStep(1)}
            className="flex items-center gap-1.5 rounded-full border border-lab-border bg-lab-surface px-4 py-1.5 font-mono text-xs text-lab-text transition hover:border-lab-muted hover:bg-lab-raised active:scale-95"
            title="Rotate crown clockwise / Down (ArrowDown)"
          >
            <ChevronDown className="h-3.5 w-3.5 text-lab-accent" />
            {activeMode === 'turndot' ? 'Crown CW · Arrival' : 'Crown Down'}
          </button>
        </div>

        <div className="flex items-center gap-4 font-mono text-[10px] uppercase tracking-wider text-lab-muted">
          <span>466 × 466 Circular · Silver / Light Grey</span>
          <span>·</span>
          <span>Motor: {motorLabel}</span>
          <span>·</span>
          <span>Wheel / ↑↓ Rotate · Space Press</span>
        </div>
      </div>
    </div>
  );
};

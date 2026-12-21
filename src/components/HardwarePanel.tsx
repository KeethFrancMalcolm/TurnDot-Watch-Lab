import React, { useRef } from 'react';
import {
  Activity,
  BatteryCharging,
  Compass,
  HeartPulse,
  MapPin,
  RotateCcw,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ActiveMode, CompatibilityRating, HardwareSimState } from '../../shared/types';
import { HARDWARE_COMPATIBILITY_TABLE } from '../data/compatibilityData';

interface HardwarePanelProps {
  activeMode: ActiveMode;
  stockRunning: boolean;
  hw: HardwareSimState;
  onChange: (patch: Partial<HardwareSimState>) => void;
  onRaiseToWake: () => void;
  onResetDefaults: () => void;
  motorLabel: string;
}

const BADGE_STYLE: Record<CompatibilityRating, string> = {
  Emulated: 'bg-lab-success/15 text-lab-success border-lab-success/40',
  Simulated: 'bg-[#3b82f6]/15 text-[#93c5fd] border-[#3b82f6]/40',
  Approximate: 'bg-lab-warning/15 text-lab-warning border-lab-warning/40',
  Unsupported: 'bg-lab-danger/15 text-lab-danger border-lab-danger/40',
  'Pending verification': 'bg-lab-raised text-lab-muted border-lab-border',
};

const Badge: React.FC<{ rating: CompatibilityRating }> = ({ rating }) => (
  <span className={`rounded-full border px-1.5 py-0.5 font-mono text-[9px] uppercase ${BADGE_STYLE[rating]}`}>
    {rating}
  </span>
);

const COLOMBO_PRESETS = [
  { name: 'Duplication Rd', lat: 6.8935, lon: 79.8558 },
  { name: 'Colombo Fort', lat: 6.9337, lon: 79.8501 },
  { name: 'Galle Road', lat: 6.9112, lon: 79.8499 },
  { name: 'Marine Drive', lat: 6.8962, lon: 79.8526 },
];

export const HardwarePanel: React.FC<HardwarePanelProps> = ({
  activeMode,
  stockRunning,
  hw,
  onChange,
  onRaiseToWake,
  onResetDefaults,
  motorLabel,
}) => {
  const dragRef = useRef<{ id: number; startX: number; startY: number; pitch: number; roll: number } | null>(null);
  const affectsGuest = activeMode === 'stock' && stockRunning;

  const updateTilt = (nextPitch: number, nextRoll: number) => {
    const pitch = Math.max(-180, Math.min(180, Math.round(nextPitch)));
    const roll = Math.max(-180, Math.min(180, Math.round(nextRoll)));
    const xRad = (pitch * Math.PI) / 180;
    const yRad = (roll * Math.PI) / 180;
    const ax = Math.round(-Math.sin(yRad) * 1000);
    const ay = Math.round(Math.cos(yRad) * Math.sin(xRad) * 1000);
    const az = Math.round(Math.cos(yRad) * Math.cos(xRad) * 1000);
    onChange({ pitchDeg: pitch, rollDeg: roll, accelX: ax, accelY: ay, accelZ: az });
  };

  return (
    <div className="flex flex-col gap-3 p-3 text-xs">
      {/* Honest Mode Banner */}
      <div
        className={`rounded-xl border px-3 py-2 font-mono text-[10px] ${
          affectsGuest
            ? 'border-lab-success/40 bg-lab-success/10 text-lab-success'
            : 'border-lab-warning/40 bg-lab-warning/10 text-lab-warning'
        }`}
      >
        {affectsGuest
          ? 'LIVE ATS3089C LINK — Supported sensor controls inject directly into Watch 3 Pro stock firmware.'
          : activeMode === 'stock'
            ? 'STOCK WATCH IDLE — Boot Mode A to stream sensor values into the ATS3089C guest drivers.'
            : 'TURNDOT MODE B ACTIVE — TurnDot 0.6.0 reads display, crown, touch, clock & TD2 messages only. Power/motion/GPS controls below apply to Stock Mode A (brightness & display sleep affect visual inspection).'}
      </div>

      {/* POWER & DISPLAY */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
            <BatteryCharging className="h-3.5 w-3.5 text-lab-accent" /> Power & Display
          </span>
          <Badge rating="Simulated" />
        </div>

        <div className="space-y-2.5">
          <div>
            <div className="mb-0.5 flex justify-between font-mono text-[10px]">
              <span className="text-lab-muted">Battery Level</span>
              <span className="text-lab-text">{hw.batteryPercent}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={hw.batteryPercent}
              onChange={(e) => onChange({ batteryPercent: Number(e.target.value) })}
              className="lab-slider"
            />
          </div>

          <div>
            <div className="mb-0.5 flex justify-between font-mono text-[10px]">
              <span className="text-lab-muted">Screen Brightness</span>
              <span className="text-lab-text">{hw.brightness}%</span>
            </div>
            <input
              type="range"
              min={5}
              max={100}
              value={hw.brightness}
              onChange={(e) => onChange({ brightness: Number(e.target.value) })}
              className="lab-slider"
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-lab-border bg-lab-bg px-2 py-1 font-mono text-[10px]">
              <input
                type="checkbox"
                checked={hw.charging}
                onChange={(e) => onChange({ charging: e.target.checked })}
                className="accent-lab-accent"
              />
              Charger Plugged
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-lab-border bg-lab-bg px-2 py-1 font-mono text-[10px]">
              <input
                type="checkbox"
                checked={hw.screenAwake}
                onChange={(e) => onChange({ screenAwake: e.target.checked })}
                className="accent-lab-accent"
              />
              Display Awake
            </label>
          </div>
        </div>
      </section>

      {/* MOTION & ORIENTATION */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
            <Compass className="h-3.5 w-3.5 text-lab-accent" /> Motion (LSM6DSO)
          </span>
          <Badge rating="Simulated" />
        </div>

        {/* Interactive Tilt Pad */}
        <div className="mb-2.5 flex items-center gap-3">
          <div
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              dragRef.current = {
                id: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                pitch: hw.pitchDeg,
                roll: hw.rollDeg,
              };
            }}
            onPointerMove={(e) => {
              const d = dragRef.current;
              if (!d || d.id !== e.pointerId) return;
              updateTilt(d.pitch - (e.clientY - d.startY) * 1.5, d.roll + (e.clientX - d.startX) * 1.5);
            }}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            className="flex h-16 w-16 shrink-0 cursor-move select-none items-center justify-center rounded-xl border border-lab-border bg-lab-bg"
            style={{ perspective: '240px' }}
            title="Drag to tilt watch orientation"
          >
            <div
              className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-[#c9cdd4] bg-black font-mono text-[8px] text-lab-accent"
              style={{ transform: `rotateX(${hw.pitchDeg}deg) rotateY(${hw.rollDeg}deg)` }}
            >
              WP3
            </div>
          </div>

          <div className="flex-1 space-y-1 font-mono text-[10px]">
            <div className="text-lab-text">
              Accel: X {hw.accelX} · Y {hw.accelY} · Z {hw.accelZ} mg
            </div>
            <div className="text-lab-muted">
              Tilt: Pitch {hw.pitchDeg}° · Roll {hw.rollDeg}°
            </div>
            <div className="flex gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={onRaiseToWake}
                className="rounded-full border border-lab-accent/50 bg-lab-accent/15 px-2.5 py-0.5 text-[10px] text-lab-text hover:bg-lab-accent/25"
              >
                Raise to Wake
              </button>
              <button
                type="button"
                onClick={() => updateTilt(0, 0)}
                className="rounded-full border border-lab-border bg-lab-raised px-2 py-0.5 text-[10px] text-lab-muted hover:text-lab-text"
              >
                Flat
              </button>
            </div>
          </div>
        </div>

        {/* Manual Gyroscope °/s */}
        <div className="grid grid-cols-3 gap-1.5">
          {(['gyroX', 'gyroY', 'gyroZ'] as const).map((k, idx) => (
            <div key={k}>
              <label className="block font-mono text-[9px] text-lab-muted">Gyro {['X', 'Y', 'Z'][idx]} (°/s)</label>
              <input
                type="number"
                min={-2000}
                max={2000}
                value={hw[k]}
                onChange={(e) => onChange({ [k]: Number(e.target.value) })}
                className="w-full rounded border border-lab-border bg-lab-bg px-1.5 py-1 font-mono text-[11px] text-lab-text"
              />
            </div>
          ))}
        </div>
      </section>

      {/* OPTICAL & AMBIENT LIGHT */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
            <HeartPulse className="h-3.5 w-3.5 text-lab-accent" /> Optical (GH3220) & Light (W1160)
          </span>
          <Badge rating="Simulated" />
        </div>

        <div className="grid grid-cols-2 gap-1.5 mb-2">
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-lab-border bg-lab-bg px-2 py-1 font-mono text-[10px]">
            <input
              type="checkbox"
              checked={hw.rawOptical}
              onChange={(e) => onChange({ rawOptical: e.target.checked })}
              className="accent-lab-accent"
            />
            Raw PPG Signal
          </label>
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-lab-border bg-lab-bg px-2 py-1 font-mono text-[10px]">
            <input
              type="checkbox"
              checked={hw.wristWorn}
              onChange={(e) => onChange({ wristWorn: e.target.checked })}
              className="accent-lab-accent"
            />
            On-Wrist Worn
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="flex justify-between font-mono text-[10px]">
              <span className="text-lab-muted">Heart Rate</span>
              <span>{hw.heartRateBpm} bpm</span>
            </div>
            <input
              type="range"
              min={30}
              max={220}
              value={hw.heartRateBpm}
              onChange={(e) => onChange({ heartRateBpm: Number(e.target.value), healthOverrideEnabled: true })}
              className="lab-slider"
            />
          </div>
          <div>
            <div className="flex justify-between font-mono text-[10px]">
              <span className="text-lab-muted">SpO₂</span>
              <span>{hw.spo2Percent}%</span>
            </div>
            <input
              type="range"
              min={70}
              max={100}
              value={hw.spo2Percent}
              onChange={(e) => onChange({ spo2Percent: Number(e.target.value), healthOverrideEnabled: true })}
              className="lab-slider"
            />
          </div>
        </div>

        <div className="mt-2">
          <div className="flex justify-between font-mono text-[10px]">
            <span className="flex items-center gap-1 text-lab-muted">
              <Sun className="h-3 w-3" /> Ambient Light (max 19,267 lux)
            </span>
            <span>{hw.ambientLux} lux</span>
          </div>
          <input
            type="range"
            min={0}
            max={19267}
            step={50}
            value={hw.ambientLux}
            onChange={(e) => onChange({ ambientLux: Number(e.target.value) })}
            className="lab-slider"
          />
        </div>
      </section>

      {/* LOCATION (SYN477xx GNSS) */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
            <MapPin className="h-3.5 w-3.5 text-lab-accent" /> Location (SYN477xx GNSS)
          </span>
          <Badge rating="Simulated" />
        </div>

        <div className="mb-2 flex items-center justify-between">
          <label className="flex cursor-pointer items-center gap-1.5 font-mono text-[10px]">
            <input
              type="checkbox"
              checked={hw.gpsEnabled}
              onChange={(e) => onChange({ gpsEnabled: e.target.checked })}
              className="accent-lab-accent"
            />
            Enable Virtual GPS Fix
          </label>
          <select
            value={hw.gpsSignalState}
            onChange={(e) => onChange({ gpsSignalState: e.target.value as HardwareSimState['gpsSignalState'] })}
            className="rounded border border-lab-border bg-lab-bg px-1.5 py-0.5 font-mono text-[10px]"
          >
            <option value="locked">Signal Locked</option>
            <option value="searching">Searching</option>
            <option value="lost">Signal Lost</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label className="block font-mono text-[9px] text-lab-muted">Latitude</label>
            <input
              type="number"
              step="0.0001"
              value={hw.gpsLat}
              onChange={(e) => onChange({ gpsLat: Number(e.target.value) })}
              className="w-full rounded border border-lab-border bg-lab-bg px-2 py-1 font-mono text-[11px]"
            />
          </div>
          <div>
            <label className="block font-mono text-[9px] text-lab-muted">Longitude</label>
            <input
              type="number"
              step="0.0001"
              value={hw.gpsLon}
              onChange={(e) => onChange({ gpsLon: Number(e.target.value) })}
              className="w-full rounded border border-lab-border bg-lab-bg px-2 py-1 font-mono text-[11px]"
            />
          </div>
        </div>

        <div className="mt-1.5 flex flex-wrap gap-1">
          {COLOMBO_PRESETS.map((p) => (
            <button
              key={p.name}
              type="button"
              onClick={() => onChange({ gpsEnabled: true, gpsLat: p.lat, gpsLon: p.lon })}
              className="rounded-full border border-lab-border bg-lab-raised px-2 py-0.5 font-mono text-[9px] text-lab-muted hover:text-lab-text"
            >
              {p.name}
            </button>
          ))}
        </div>

        <div className="mt-2 grid grid-cols-3 gap-1.5 border-t border-lab-border pt-2 font-mono text-[10px] text-lab-muted">
          <div>Alt: {hw.gpsAltitudeM}m</div>
          <div>Spd: {hw.gpsSpeedKmh} km/h</div>
          <div>Hdg: {hw.gpsHeadingDeg}°</div>
        </div>
      </section>

      {/* AUDIO & HAPTICS */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-mono text-[10px]">
            <Activity className="h-3.5 w-3.5 text-lab-accent" />
            <span>Haptics Motor:</span>
            <span className="text-lab-text">{motorLabel}</span>
          </div>
          <button
            type="button"
            onClick={() => onChange({ speakerEnabled: !hw.speakerEnabled })}
            className="flex items-center gap-1 rounded-full border border-lab-border bg-lab-raised px-2.5 py-1 font-mono text-[10px]"
          >
            {hw.speakerEnabled ? <Volume2 className="h-3 w-3 text-lab-success" /> : <VolumeX className="h-3 w-3 text-lab-muted" />}
            {hw.speakerEnabled ? 'Speaker On' : 'Muted'}
          </button>
        </div>
      </section>

      {/* Reset + Compatibility Table */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onResetDefaults}
          className="flex items-center gap-1 rounded-full border border-lab-border bg-lab-raised px-3 py-1 font-mono text-[10px] text-lab-muted hover:text-lab-text"
        >
          <RotateCcw className="h-3 w-3" /> Reset Virtual Sensors
        </button>
      </div>

      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
          Hardware Compatibility Matrix (WP3)
        </div>
        <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
          {HARDWARE_COMPATIBILITY_TABLE.map((row) => (
            <div key={`${row.mode}-${row.subsystem}`} className="rounded-lg border border-lab-border/60 bg-lab-bg p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-lab-text">{row.subsystem}</span>
                <Badge rating={row.status} />
              </div>
              <div className="mt-0.5 font-mono text-[9px] text-lab-muted">
                {row.mode} · {row.interfaceNote}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

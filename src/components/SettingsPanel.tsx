import React, { useState } from 'react';
import { Keyboard, RotateCcw, Settings, ShieldCheck } from 'lucide-react';
import type { LabSettings, ShortcutMap } from '../../shared/types';

interface SettingsPanelProps {
  settings: LabSettings;
  onChange: (next: LabSettings) => void;
  onResetFirstRun: () => void;
}

const SHORTCUT_LABELS: Array<[keyof ShortcutMap, string]> = [
  ['crownUp', 'Rotate Crown Up / CCW'],
  ['crownDown', 'Rotate Crown Down / CW'],
  ['crownPress', 'Press Crown'],
  ['back', 'Back / Exit'],
  ['restart', 'Restart Active Simulation'],
  ['fullscreen', 'Full-Screen Watch View'],
  ['diagnostics', 'Toggle Diagnostics Console'],
  ['saveSnapshot', 'Save Simulation Snapshot'],
];

const DEFAULT_SHORTCUTS: ShortcutMap = {
  crownUp: 'ArrowUp',
  crownDown: 'ArrowDown',
  crownPress: 'Space',
  back: 'Escape',
  restart: 'F5',
  fullscreen: 'F11',
  diagnostics: 'F12',
  saveSnapshot: 'Ctrl+S',
};

export const SettingsPanel: React.FC<SettingsPanelProps> = ({ settings, onChange, onResetFirstRun }) => {
  const [capturing, setCapturing] = useState<keyof ShortcutMap | null>(null);

  const captureKey = (field: keyof ShortcutMap, e: React.KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const parts: string[] = [];
    if (e.ctrlKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    const k = e.code === 'Space' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
    if (!['Control', 'Alt', 'Shift', 'Meta'].includes(k)) {
      parts.push(k);
      onChange({ ...settings, shortcuts: { ...settings.shortcuts, [field]: parts.join('+') } });
      setCapturing(null);
    }
  };

  return (
    <div className="flex flex-col gap-3 p-3 text-xs">
      {/* Performance & Resource Policy */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
          <Settings className="h-3.5 w-3.5 text-lab-accent" /> Performance & Rendering
        </div>
        <div className="space-y-2">
          {(
            [
              ['lowResourceMode', 'Low-Resource Mode (caps Stock frame polling to 20 fps)'],
              ['allowConcurrentEngines', 'Allow Concurrent Mode A + Mode B Engines (high RAM)'],
              ['pixelAccurateInspection', 'Default to 1:1 Pixel Inspection (no reflections/smoothing)'],
              ['autoSaveStockFlash', 'Auto-save Stock NOR/NAND flash on exit'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex cursor-pointer items-start gap-2 text-[11px] text-lab-text">
              <input
                type="checkbox"
                checked={settings[key]}
                onChange={(e) => onChange({ ...settings, [key]: e.target.checked })}
                className="mt-0.5 accent-lab-accent"
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </section>

      {/* Keyboard Shortcuts (Remappable) */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
            <Keyboard className="h-3.5 w-3.5 text-lab-accent" /> Keyboard Shortcuts
          </span>
          <button
            type="button"
            onClick={() => onChange({ ...settings, shortcuts: { ...DEFAULT_SHORTCUTS } })}
            className="flex items-center gap-1 font-mono text-[9px] text-lab-muted hover:text-lab-text"
          >
            <RotateCcw className="h-3 w-3" /> Defaults
          </button>
        </div>

        <div className="space-y-1.5">
          {SHORTCUT_LABELS.map(([key, label]) => (
            <div key={key} className="flex items-center justify-between rounded-lg bg-lab-bg px-2.5 py-1.5">
              <span className="text-[11px] text-lab-muted">{label}</span>
              <button
                type="button"
                onClick={() => setCapturing(capturing === key ? null : key)}
                onKeyDown={capturing === key ? (e) => captureKey(key, e) : undefined}
                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] ${
                  capturing === key
                    ? 'border-lab-accent bg-lab-accent/20 text-lab-accent'
                    : 'border-lab-border bg-lab-raised text-lab-text hover:border-lab-muted'
                }`}
              >
                {capturing === key ? 'Press key...' : settings.shortcuts[key]}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Optional Backend B: Native Windows QEMU Path */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-1 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
          Optional Backend B · Native QEMU (Advanced)
        </div>
        <p className="mb-2 text-[10px] text-lab-muted">
          Primary Backend A (Local WASM ATS3089C) requires zero external dependencies. Optionally record local native
          Windows QEMU & MSYS2 UCRT64 paths for reference.
        </p>
        <div className="space-y-1.5">
          <input
            type="text"
            value={settings.nativeQemuPath}
            onChange={(e) => onChange({ ...settings, nativeQemuPath: e.target.value })}
            placeholder="Path to qemu-system-arm.exe (optional)"
            className="w-full rounded-lg border border-lab-border bg-lab-bg px-2 py-1 font-mono text-[10px] text-lab-text"
          />
          <input
            type="text"
            value={settings.nativeRuntimeDir}
            onChange={(e) => onChange({ ...settings, nativeRuntimeDir: e.target.value })}
            placeholder="Path to MSYS2 ucrt64\bin (optional)"
            className="w-full rounded-lg border border-lab-border bg-lab-bg px-2 py-1 font-mono text-[10px] text-lab-text"
          />
        </div>
      </section>

      {/* Safety & Guided Setup */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-1 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-lab-success">
          <ShieldCheck className="h-3.5 w-3.5" /> Virtual Lab Safety Policy
        </div>
        <p className="text-[10px] text-lab-muted">
          100% virtual development environment. No physical watch flashing, bootloader changes, Bluetooth GATT writes,
          pairing, personal notifications, or real GPS history access. AGPL-3.0 upstream emulator attribution preserved
          in THIRD_PARTY_NOTICES.md.
        </p>
        <button
          type="button"
          onClick={onResetFirstRun}
          className="mt-2 rounded-full border border-lab-border bg-lab-raised px-3 py-1 font-mono text-[10px] text-lab-text hover:border-lab-accent"
        >
          Reopen First-Run Setup Wizard
        </button>
      </section>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  FolderOpen,
  Play,
  RotateCcw,
  Save,
  Sliders,
  Square,
  Volume2,
  Wand2,
} from 'lucide-react';
import type { SoundStudioStatus } from '../../shared/types';
import {
  WP2ACT_MAX_BYTES,
  WP2ACT_SAMPLE_RATE,
  computeWaveformPeaks,
  computeWp2ActByteSize,
  encodeMonoWav16k,
  int16ToFloat32,
  mixDownToMono,
  parseWp2ActBank,
  processClipPcm,
  resampleTo16k,
  serializeWp2ActBank,
  synthesizeTestChime,
  type ClipEditOptions,
  type Wp2ActClip,
} from '../audio/wp2act';

interface SoundStudioPanelProps {
  serverBaseUrl: string;
  authToken: string;
  soundStatus: SoundStudioStatus | null;
  stockReady: boolean;
  onRefreshStatus: () => Promise<void>;
  onTestInEmulator: () => void;
  onLog: (level: 'info' | 'warn' | 'error' | 'success', msg: string) => void;
}

const DEFAULT_EDIT: ClipEditOptions = {
  trimStartSec: 0,
  trimEndSec: 10,
  gainDb: 0,
  normalize: false,
  fadeInMs: 15,
  fadeOutMs: 40,
};

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const SoundStudioPanel: React.FC<SoundStudioPanelProps> = ({
  serverBaseUrl,
  authToken,
  soundStatus,
  stockReady,
  onRefreshStatus,
  onTestInEmulator,
  onLog,
}) => {
  const [stockClips, setStockClips] = useState<Wp2ActClip[] | null>(null);
  const [workingClips, setWorkingClips] = useState<Wp2ActClip[] | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<number>(5); // ring1.act default
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Per-slot pending editor state
  const [draftSource16k, setDraftSource16k] = useState<Float32Array | null>(null);
  const [draftSourceName, setDraftSourceName] = useState<string>('');
  const [editOpts, setEditOpts] = useState<ClipEditOptions>(DEFAULT_EDIT);
  const [playingMode, setPlayingMode] = useState<'none' | 'original' | 'edited'>('none');

  const audioCtxRef = useRef<AudioContext | null>(null);
  const playingNodeRef = useRef<AudioBufferSourceNode | null>(null);

  const stopPreview = useCallback(() => {
    if (playingNodeRef.current) {
      try {
        playingNodeRef.current.stop();
      } catch {
        // already stopped
      }
      playingNodeRef.current.disconnect();
      playingNodeRef.current = null;
    }
    setPlayingMode('none');
  }, []);

  useEffect(() => () => stopPreview(), [stopPreview]);

  const loadBanks = useCallback(async () => {
    if (!serverBaseUrl || !stockReady) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const origin = serverBaseUrl.replace(/\/$/, '');
      const stockRes = await fetch(`${origin}/sound-studio/stock-audio.bin`, { cache: 'no-store' });
      if (!stockRes.ok) {
        throw new Error('Stock sound bank (stock-audio.bin) is not cached yet. Download Watch 3 Pro stock resources first.');
      }
      const stockParsed = parseWp2ActBank(new Uint8Array(await stockRes.arrayBuffer()));
      setStockClips(stockParsed.clips);

      // Load active bank (custom if present, else stock)
      let activeClips: Wp2ActClip[] = stockParsed.clips.map((c) => ({
        ...c,
        encoded: c.encoded.slice(),
        pcm: c.pcm.slice(),
      }));
      if (soundStatus?.customExists) {
        const activeRes = await fetch(`${origin}/sound-studio/active-stock-audio.bin`, { cache: 'no-store' });
        if (activeRes.ok) {
          const parsedActive = parseWp2ActBank(new Uint8Array(await activeRes.arrayBuffer()));
          activeClips = parsedActive.clips;
        }
      }
      setWorkingClips(activeClips);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [serverBaseUrl, stockReady, soundStatus?.customExists]);

  useEffect(() => {
    void loadBanks();
  }, [loadBanks]);

  // Reset editor draft when switching clip slot
  useEffect(() => {
    if (!workingClips) return;
    const clip = workingClips[selectedSlot];
    if (!clip) return;
    stopPreview();
    const f32 = int16ToFloat32(clip.pcm);
    setDraftSource16k(f32);
    setDraftSourceName(soundStatus?.customizedSlots?.[selectedSlot]?.sourceName || clip.filename);
    setEditOpts({
      trimStartSec: 0,
      trimEndSec: Number(clip.durationSec.toFixed(2)),
      gainDb: 0,
      normalize: false,
      fadeInMs: 0,
      fadeOutMs: 0,
    });
  }, [selectedSlot, workingClips, soundStatus?.customizedSlots, stopPreview]);

  const draftDurationSec = useMemo(
    () => (draftSource16k ? draftSource16k.length / WP2ACT_SAMPLE_RATE : 0),
    [draftSource16k]
  );

  const processedDraftPcm = useMemo(() => {
    if (!draftSource16k) return null;
    return processClipPcm(draftSource16k, editOpts);
  }, [draftSource16k, editOpts]);

  const waveformPeaks = useMemo(() => {
    if (!processedDraftPcm) return [];
    return computeWaveformPeaks(processedDraftPcm, 64);
  }, [processedDraftPcm]);

  const projectedBankBytes = useMemo(() => {
    if (!workingClips) return 0;
    const next = workingClips.map((c, idx) =>
      idx === selectedSlot && processedDraftPcm ? { encoded: c.encoded, pcm: processedDraftPcm } : c
    );
    return computeWp2ActByteSize(next);
  }, [workingClips, selectedSlot, processedDraftPcm]);

  const budgetPercent = Math.min(100, (projectedBankBytes / WP2ACT_MAX_BYTES) * 100);
  const overBudget = projectedBankBytes > WP2ACT_MAX_BYTES;

  const playPcm = useCallback(
    (pcm: Int16Array, mode: 'original' | 'edited') => {
      stopPreview();
      try {
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioContext({ latencyHint: 'interactive' });
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') {
          void ctx.resume();
        }
        const buffer = ctx.createBuffer(1, pcm.length, WP2ACT_SAMPLE_RATE);
        const ch = buffer.getChannelData(0);
        for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(ctx.destination);
        src.onended = () => {
          playingNodeRef.current = null;
          setPlayingMode('none');
        };
        playingNodeRef.current = src;
        setPlayingMode(mode);
        src.start();
      } catch (err) {
        onLog('error', `Audio preview failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [stopPreview, onLog]
  );

  const handleImportAudio = async () => {
    setErrorMsg(null);
    try {
      const picked = await window.watchLab.sound.pickAudioFile();
      if (!picked) return;
      const bytes = base64ToUint8(picked.bytesBase64);
      const ctx = new AudioContext();
      try {
        const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        const decoded = await ctx.decodeAudioData(ab);
        const channels: Float32Array[] = [];
        for (let c = 0; c < decoded.numberOfChannels; c++) {
          channels.push(decoded.getChannelData(c));
        }
        const mono = mixDownToMono(channels);
        const resampled = resampleTo16k(mono, decoded.sampleRate);
        // Cap initial trim window to 10s so user doesn't accidentally blow the 2 MiB bank budget
        const fullDur = resampled.length / WP2ACT_SAMPLE_RATE;
        const defaultEnd = Number(Math.min(fullDur, 8.0).toFixed(2));
        setDraftSource16k(resampled);
        setDraftSourceName(picked.name);
        setEditOpts({
          trimStartSec: 0,
          trimEndSec: defaultEnd,
          gainDb: 0,
          normalize: true,
          fadeInMs: 15,
          fadeOutMs: 60,
        });
        onLog(
          'success',
          `Imported "${picked.name}" (${decoded.sampleRate} Hz → 16 kHz mono, ${fullDur.toFixed(2)}s)`
        );
      } finally {
        await ctx.close().catch(() => {});
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(`Failed decoding audio file: ${msg}`);
      onLog('error', `Sound Studio import failed: ${msg}`);
    }
  };

  const handleLoadSyntheticChime = (preset: 'glyph-pulse' | 'nav-ping' | 'alarm-chime', label: string) => {
    const f32 = synthesizeTestChime(preset);
    const dur = Number((f32.length / WP2ACT_SAMPLE_RATE).toFixed(2));
    setDraftSource16k(f32);
    setDraftSourceName(`${label} (Synthetic)`);
    setEditOpts({
      trimStartSec: 0,
      trimEndSec: dur,
      gainDb: 0,
      normalize: true,
      fadeInMs: 10,
      fadeOutMs: 30,
    });
    onLog('info', `Loaded synthetic test tone "${label}" (${dur}s, 16 kHz mono) into editor`);
  };

  const persistBank = async (
    nextClips: Wp2ActClip[],
    nextMeta: SoundStudioStatus['customizedSlots'],
    useCustom = true
  ) => {
    const serialized = serializeWp2ActBank(nextClips);
    const res = await fetch(`${serverBaseUrl.replace(/\/$/, '')}/api/sound-studio/bank`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Lab-Token': authToken,
        'X-Sound-Meta': encodeURIComponent(JSON.stringify(nextMeta)),
        'X-Sound-Use-Custom': useCustom ? '1' : '0',
      },
      body: new Blob([serialized.buffer as ArrayBuffer]),
    });
    if (!res.ok) {
      throw new Error(await res.text());
    }
    setWorkingClips(nextClips);
    await onRefreshStatus();
  };

  const handleApplySlot = async () => {
    if (!workingClips || !processedDraftPcm || overBudget) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const nextClips = workingClips.map((c, idx) =>
        idx === selectedSlot
          ? {
              ...c,
              pcm: processedDraftPcm.slice(),
              durationSec: processedDraftPcm.length / WP2ACT_SAMPLE_RATE,
            }
          : c
      );
      const nextMeta: SoundStudioStatus['customizedSlots'] = {
        ...(soundStatus?.customizedSlots || {}),
        [selectedSlot]: {
          sourceName: draftSourceName || 'Custom Clip',
          updatedAt: new Date().toISOString(),
          durationSec: Number((processedDraftPcm.length / WP2ACT_SAMPLE_RATE).toFixed(2)),
          samples: processedDraftPcm.length,
        },
      };
      await persistBank(nextClips, nextMeta, true);
      onLog(
        'success',
        `Saved custom ringtone "${draftSourceName}" to slot #${selectedSlot} (${workingClips[selectedSlot].filename}). Reboot emulator to hear it in Watch 3 Pro.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      onLog('error', `Failed saving Sound Studio slot: ${msg}`);
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreSlot = async () => {
    if (!workingClips || !stockClips) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const orig = stockClips[selectedSlot];
      const nextClips = workingClips.map((c, idx) =>
        idx === selectedSlot
          ? { ...orig, encoded: orig.encoded.slice(), pcm: orig.pcm.slice() }
          : c
      );
      const nextMeta = { ...(soundStatus?.customizedSlots || {}) };
      delete nextMeta[selectedSlot];
      if (Object.keys(nextMeta).length === 0) {
        await window.watchLab.sound.restoreAll();
        setWorkingClips(nextClips);
        await onRefreshStatus();
      } else {
        await persistBank(nextClips, nextMeta, soundStatus?.useCustomBank ?? true);
      }
      onLog('info', `Restored stock Watch 3 Pro sound for slot #${selectedSlot} (${orig.filename})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreAll = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await window.watchLab.sound.restoreAll();
      await onRefreshStatus();
      if (stockClips) {
        setWorkingClips(stockClips.map((c) => ({ ...c, encoded: c.encoded.slice(), pcm: c.pcm.slice() })));
      }
      onLog('success', 'Restored all 11 Watch 3 Pro stock sounds to factory cached defaults.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleExportWav = async () => {
    if (!processedDraftPcm || !workingClips) return;
    const wav = encodeMonoWav16k(processedDraftPcm);
    const saved = await window.watchLab.sound.saveWav(
      `${workingClips[selectedSlot].filename.replace('.act', '')}-16k.wav`,
      uint8ToBase64(wav)
    );
    if (saved) onLog('success', `Exported 16 kHz mono WAV preview to ${saved}`);
  };

  const activeClip = workingClips?.[selectedSlot] ?? null;
  const stockClip = stockClips?.[selectedSlot] ?? null;
  const customizedCount = Object.keys(soundStatus?.customizedSlots || {}).length;

  return (
    <div className="space-y-3" data-testid="sound-studio-panel">
      {/* Header + Experimental Emulator-Only Safety Banner */}
      <div className="border border-lab-border bg-lab-surface rounded-md p-3">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-lab-accent" />
            <span className="text-xs font-mono uppercase tracking-widest text-lab-text">
              Sound Studio
            </span>
          </div>
          <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded-full bg-lab-warning/15 text-lab-warning border border-lab-warning/30">
            Experimental · Emulator Only
          </span>
        </div>
        <p className="text-[11px] text-lab-muted leading-relaxed">
          Customize the Watch 3 Pro virtual DSP sound bank (<code className="text-lab-text">WP2ACT</code>, 16 kHz mono PCM) for
          local emulator playback testing. Preserves original <code className="text-lab-text">.act</code> signatures and never
          touches physical hardware or stock firmware archives.
        </p>

        {/* Active custom toggle + bank size bar */}
        <div className="mt-2.5 pt-2.5 border-t border-lab-border/70 space-y-2">
          <div className="flex items-center justify-between text-[10px] font-mono">
            <span className="text-lab-muted">
              QEMU DSP BANK BUDGET ({customizedCount} custom {customizedCount === 1 ? 'slot' : 'slots'})
            </span>
            <span className={overBudget ? 'text-red-400 font-semibold' : 'text-lab-text'}>
              {(projectedBankBytes / 1024).toFixed(0)} / 2048 KiB
            </span>
          </div>
          <div className="h-1.5 bg-lab-bg rounded-full overflow-hidden border border-lab-border">
            <div
              className={`h-full transition-all ${
                overBudget ? 'bg-red-500' : budgetPercent > 85 ? 'bg-lab-warning' : 'bg-lab-accent'
              }`}
              style={{ width: `${Math.min(100, budgetPercent)}%` }}
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <label className="flex items-center gap-2 text-[11px] text-lab-text cursor-pointer">
              <input
                type="checkbox"
                className="accent-[#FF542E]"
                disabled={!soundStatus?.customExists}
                checked={Boolean(soundStatus?.useCustomBank)}
                onChange={async (e) => {
                  await window.watchLab.sound.setUseCustomBank(e.target.checked);
                  await onRefreshStatus();
                }}
              />
              <span>Use Custom Sound Bank on Boot</span>
            </label>
            <button
              type="button"
              onClick={onTestInEmulator}
              data-testid="sound-test-emu-btn"
              className="px-2.5 py-1 rounded-full bg-lab-accent text-white text-[10px] font-mono uppercase tracking-wider hover:opacity-90"
            >
              Test in Watch 3 Pro
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="border border-red-500/40 bg-red-500/10 rounded-md p-2.5 text-[11px] text-red-300 font-mono">
          {errorMsg}
        </div>
      )}

      {loading && (
        <div className="border border-lab-border bg-lab-surface rounded-md p-3 text-xs font-mono text-lab-muted">
          Parsing Watch 3 Pro WP2ACT sound bank (11 clips)...
        </div>
      )}

      {/* 11-Slot Stock Ringtone Bank Selector */}
      {workingClips && (
        <div className="border border-lab-border bg-lab-surface rounded-md p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-mono uppercase tracking-widest text-lab-muted">
              Watch 3 Pro Sound Slots (11 ACT Clips)
            </span>
            <button
              type="button"
              onClick={handleRestoreAll}
              disabled={saving || customizedCount === 0}
              data-testid="sound-restore-all-btn"
              className="flex items-center gap-1 text-[10px] font-mono text-lab-muted hover:text-lab-text disabled:opacity-40"
            >
              <RotateCcw className="w-3 h-3" />
              Restore All Stock
            </button>
          </div>

          <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
            {workingClips.map((clip) => {
              const isCustom = Boolean(soundStatus?.customizedSlots?.[clip.slot]);
              const isSelected = clip.slot === selectedSlot;
              return (
                <button
                  key={clip.slot}
                  type="button"
                  onClick={() => setSelectedSlot(clip.slot)}
                  data-testid={`sound-slot-${clip.slot}`}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded text-left border transition-colors ${
                    isSelected
                      ? 'bg-lab-raised border-lab-accent/70 text-lab-text'
                      : 'bg-lab-bg/60 border-lab-border/60 text-lab-muted hover:text-lab-text'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono text-lab-muted">
                        {String(clip.slot).padStart(2, '0')}
                      </span>
                      <span className="text-xs font-medium truncate">{clip.label}</span>
                      {isCustom && (
                        <span className="w-1.5 h-1.5 rounded-full bg-lab-accent shrink-0" title="Customized" />
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-lab-muted/80 truncate">
                      {clip.filename} · {clip.category}
                    </div>
                  </div>
                  <span className="text-[10px] font-mono shrink-0 ml-2">
                    {clip.durationSec.toFixed(2)}s
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Slot Waveform & Trim/DSP Editor */}
      {activeClip && stockClip && processedDraftPcm && (
        <div className="border border-lab-border bg-lab-surface rounded-md p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-lab-text">
                Slot {String(activeClip.slot).padStart(2, '0')} · {activeClip.label}
              </div>
              <div className="text-[10px] font-mono text-lab-muted">
                Source: {draftSourceName} · Trigger: {activeClip.howToTriggerInWatch}
              </div>
            </div>
          </div>

          {/* Import or Synthetic Test Chime bar */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={handleImportAudio}
              data-testid="sound-import-btn"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-lab-raised border border-lab-border text-[11px] text-lab-text hover:border-lab-accent"
            >
              <FolderOpen className="w-3.5 h-3.5 text-lab-accent" />
              Import Audio (WAV/MP3/OGG)
            </button>
            <button
              type="button"
              onClick={() => handleLoadSyntheticChime('glyph-pulse', 'Glyph Pulse')}
              data-testid="sound-synth-glyph"
              className="flex items-center gap-1 px-2 py-1 rounded-full bg-lab-bg border border-lab-border text-[10px] font-mono text-lab-muted hover:text-lab-text"
            >
              <Wand2 className="w-3 h-3 text-lab-accent" />
              Glyph Pulse
            </button>
            <button
              type="button"
              onClick={() => handleLoadSyntheticChime('nav-ping', 'Nav Ping')}
              className="flex items-center gap-1 px-2 py-1 rounded-full bg-lab-bg border border-lab-border text-[10px] font-mono text-lab-muted hover:text-lab-text"
            >
              <Wand2 className="w-3 h-3" />
              Nav Ping
            </button>
            <button
              type="button"
              onClick={() => handleLoadSyntheticChime('alarm-chime', 'Alarm Chime')}
              className="flex items-center gap-1 px-2 py-1 rounded-full bg-lab-bg border border-lab-border text-[10px] font-mono text-lab-muted hover:text-lab-text"
            >
              <Wand2 className="w-3 h-3" />
              Alarm Chime
            </button>
          </div>

          {/* Nothing-style dot-bar waveform visualization */}
          <div className="bg-lab-bg border border-lab-border rounded p-2.5">
            <div className="flex items-end justify-between h-14 gap-[2px]">
              {waveformPeaks.map((p, idx) => (
                <div
                  key={idx}
                  className="flex-1 rounded-sm bg-lab-accent/85 transition-all"
                  style={{ height: `${Math.max(6, Math.round(p * 100))}%` }}
                />
              ))}
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-lab-muted">
              <span>Output: {(processedDraftPcm.length / WP2ACT_SAMPLE_RATE).toFixed(2)}s</span>
              <span>16 kHz · Mono · Int16 PCM ({(processedDraftPcm.byteLength / 1024).toFixed(1)} KiB)</span>
            </div>
          </div>

          {/* Trim & DSP controls */}
          <div className="grid grid-cols-2 gap-2.5 text-[11px]">
            <div>
              <div className="flex justify-between font-mono text-[10px] text-lab-muted mb-1">
                <span>TRIM START</span>
                <span>{editOpts.trimStartSec.toFixed(2)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0.1, Number((draftDurationSec - 0.1).toFixed(2)))}
                step={0.05}
                value={editOpts.trimStartSec}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setEditOpts((o) => ({
                    ...o,
                    trimStartSec: v,
                    trimEndSec: Math.max(v + 0.1, o.trimEndSec),
                  }));
                }}
                className="w-full accent-[#FF542E]"
              />
            </div>

            <div>
              <div className="flex justify-between font-mono text-[10px] text-lab-muted mb-1">
                <span>TRIM END</span>
                <span>{editOpts.trimEndSec.toFixed(2)}s</span>
              </div>
              <input
                type="range"
                min={Math.min(draftDurationSec, editOpts.trimStartSec + 0.1)}
                max={Math.max(0.2, Number(draftDurationSec.toFixed(2)))}
                step={0.05}
                value={Math.min(draftDurationSec, editOpts.trimEndSec)}
                onChange={(e) => setEditOpts((o) => ({ ...o, trimEndSec: Number(e.target.value) }))}
                className="w-full accent-[#FF542E]"
              />
            </div>

            <div>
              <div className="flex justify-between font-mono text-[10px] text-lab-muted mb-1">
                <span>GAIN</span>
                <span>
                  {editOpts.gainDb >= 0 ? '+' : ''}
                  {editOpts.gainDb} dB
                </span>
              </div>
              <input
                type="range"
                min={-12}
                max={12}
                step={1}
                value={editOpts.gainDb}
                onChange={(e) => setEditOpts((o) => ({ ...o, gainDb: Number(e.target.value) }))}
                className="w-full accent-[#FF542E]"
              />
            </div>

            <div>
              <div className="flex justify-between font-mono text-[10px] text-lab-muted mb-1">
                <span>FADE IN / OUT</span>
                <span>
                  {editOpts.fadeInMs}/{editOpts.fadeOutMs} ms
                </span>
              </div>
              <div className="flex gap-1.5">
                <input
                  type="range"
                  min={0}
                  max={400}
                  step={10}
                  value={editOpts.fadeInMs}
                  onChange={(e) => setEditOpts((o) => ({ ...o, fadeInMs: Number(e.target.value) }))}
                  className="w-1/2 accent-[#FF542E]"
                  title="Fade-in ms"
                />
                <input
                  type="range"
                  min={0}
                  max={600}
                  step={10}
                  value={editOpts.fadeOutMs}
                  onChange={(e) => setEditOpts((o) => ({ ...o, fadeOutMs: Number(e.target.value) }))}
                  className="w-1/2 accent-[#FF542E]"
                  title="Fade-out ms"
                />
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-[11px] text-lab-text cursor-pointer">
            <input
              type="checkbox"
              className="accent-[#FF542E]"
              checked={editOpts.normalize}
              onChange={(e) => setEditOpts((o) => ({ ...o, normalize: e.target.checked }))}
            />
            <Sliders className="w-3 h-3 text-lab-muted" />
            <span>Auto-Normalize Peak (-0.7 dBFS)</span>
          </label>

          {/* Preview + Apply + Restore Action Bar */}
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-lab-border/70">
            <button
              type="button"
              onClick={() =>
                playingMode === 'edited' ? stopPreview() : playPcm(processedDraftPcm, 'edited')
              }
              data-testid="sound-preview-edited"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-lab-raised border border-lab-border text-[11px] text-lab-text hover:border-lab-accent"
            >
              {playingMode === 'edited' ? <Square className="w-3 h-3 text-lab-accent" /> : <Play className="w-3 h-3 text-lab-accent" />}
              {playingMode === 'edited' ? 'Stop' : 'Preview Edited'}
            </button>

            <button
              type="button"
              onClick={() =>
                playingMode === 'original' ? stopPreview() : playPcm(stockClip.pcm, 'original')
              }
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-lab-bg border border-lab-border text-[11px] text-lab-muted hover:text-lab-text"
            >
              {playingMode === 'original' ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              Original Stock
            </button>

            <button
              type="button"
              onClick={handleExportWav}
              className="flex items-center gap-1 px-2 py-1 rounded-full bg-lab-bg border border-lab-border text-[10px] font-mono text-lab-muted hover:text-lab-text"
              title="Export 16 kHz Mono WAV"
            >
              <Download className="w-3 h-3" />
              WAV
            </button>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={saving || overBudget}
              onClick={handleApplySlot}
              data-testid="sound-apply-slot-btn"
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-full bg-lab-accent text-white text-xs font-medium hover:opacity-90 disabled:opacity-40"
            >
              {saving ? (
                <span>Saving WP2ACT...</span>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  Apply to Slot #{activeClip.slot}
                </>
              )}
            </button>

            <button
              type="button"
              disabled={saving || !soundStatus?.customizedSlots?.[selectedSlot]}
              onClick={handleRestoreSlot}
              data-testid="sound-restore-slot-btn"
              className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-lab-bg border border-lab-border text-xs text-lab-muted hover:text-lab-text disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Slot
            </button>
          </div>

          {soundStatus?.customizedSlots?.[selectedSlot] && (
            <div className="flex items-center gap-1.5 text-[10px] font-mono text-lab-success">
              <Check className="w-3.5 h-3.5" />
              Slot #{selectedSlot} customized ({soundStatus.customizedSlots[selectedSlot].sourceName}) · Ready for Watch 3 Pro emulator playback.
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * CMF Watch 3 Pro `WP2ACT` Sound Bank Parser, PCM Processor, and Serializer.
 *
 * Matches upstream `fmctools/cmf-watch-utils` binary format:
 *   - emulator/hw/wp2_dsp_audio.h (`WP2_DSP_CLIPS = 11`, max file size `2 * 1024 * 1024` bytes)
 *   - emulator/prepare-stock-audio.py (`b"WP2ACT\x01\x00"` + u32 count + 11 sequential clips)
 *
 * Each clip stores:
 *   - `encoded`: original Watch 3 Pro `.act` match signature bytes (MUST remain intact for QEMU DSP matching)
 *   - `pcm`: 16,000 Hz mono signed 16-bit little-endian PCM samples played through the emulated DAC
 *
 * Strictly emulator-only virtual sound customization: never modifies physical watch flash or firmware.
 */

export const WP2ACT_MAGIC = new Uint8Array([0x57, 0x50, 0x32, 0x41, 0x43, 0x54, 0x01, 0x00]); // "WP2ACT\x01\0"
export const WP2ACT_CLIP_COUNT = 11;
export const WP2ACT_SAMPLE_RATE = 16000;
export const WP2ACT_MAX_BYTES = 2 * 1024 * 1024; // 2 MiB hard QEMU limit in wp2_dsp_load_clips()

export interface StockClipCatalogEntry {
  slot: number;
  filename: string;
  label: string;
  category: 'Ringtone' | 'Alarm' | 'System' | 'Alert';
  howToTriggerInWatch: string;
}

/**
 * Verified 1:1 mapping from Watch 3 Pro 1.0.1.77 `sdfs_k.bin` -> `stock-audio.bin` slot indices 0..10.
 */
export const WP3_STOCK_SOUND_CATALOG: StockClipCatalogEntry[] = [
  {
    slot: 0,
    filename: 'welcome.act',
    label: 'Power On Chime',
    category: 'System',
    howToTriggerInWatch: 'Boot / power-on sequence',
  },
  {
    slot: 1,
    filename: 'ring5.act',
    label: 'Ringtone 5 (Pulse)',
    category: 'Ringtone',
    howToTriggerInWatch: 'Settings → Sound & Vibration → Ringtone',
  },
  {
    slot: 2,
    filename: 'ring4.act',
    label: 'Ringtone 4 (Chime)',
    category: 'Ringtone',
    howToTriggerInWatch: 'Settings → Sound & Vibration → Ringtone',
  },
  {
    slot: 3,
    filename: 'ring3.act',
    label: 'Ringtone 3 (Signal)',
    category: 'Ringtone',
    howToTriggerInWatch: 'Settings → Sound & Vibration → Ringtone',
  },
  {
    slot: 4,
    filename: 'ring2.act',
    label: 'Ringtone 2 (Cascade)',
    category: 'Ringtone',
    howToTriggerInWatch: 'Settings → Sound & Vibration → Ringtone',
  },
  {
    slot: 5,
    filename: 'ring1.act',
    label: 'Ringtone 1 (Default Call)',
    category: 'Ringtone',
    howToTriggerInWatch: 'Settings → Sound & Vibration → Ringtone / Volume preview',
  },
  {
    slot: 6,
    filename: 'poweroff.act',
    label: 'Power Off Chime',
    category: 'System',
    howToTriggerInWatch: 'Power off prompt',
  },
  {
    slot: 7,
    filename: 'find.act',
    label: 'Find My Watch Alert',
    category: 'Alert',
    howToTriggerInWatch: 'Find My Watch ping',
  },
  {
    slot: 8,
    filename: 'di.act',
    label: 'Short Beep (UI / Timer)',
    category: 'System',
    howToTriggerInWatch: 'Timer tick / UI cue',
  },
  {
    slot: 9,
    filename: 'alarm.act',
    label: 'Alarm Tone',
    category: 'Alarm',
    howToTriggerInWatch: 'Alarm app → Preview / Trigger alarm',
  },
  {
    slot: 10,
    filename: 'aging.act',
    label: 'Speaker Test Tone',
    category: 'Alert',
    howToTriggerInWatch: 'Factory / audio diagnostic test',
  },
];

export interface Wp2ActClip {
  slot: number;
  filename: string;
  label: string;
  category: StockClipCatalogEntry['category'];
  howToTriggerInWatch: string;
  encoded: Uint8Array;
  pcm: Int16Array;
  durationSec: number;
}

export interface Wp2ActBank {
  clips: Wp2ActClip[];
  totalBytes: number;
  remainingBytes: number;
}

export function computeWp2ActByteSize(clips: Array<{ encoded: Uint8Array; pcm: Int16Array }>): number {
  let total = 12;
  for (const c of clips) {
    total += 8 + c.encoded.byteLength + c.pcm.length * 2;
  }
  return total;
}

export function parseWp2ActBank(bytes: Uint8Array): Wp2ActBank {
  if (bytes.byteLength < 12 || bytes.byteLength > WP2ACT_MAX_BYTES) {
    throw new Error(`Invalid WP2ACT bank size: ${bytes.byteLength} bytes (max ${WP2ACT_MAX_BYTES}).`);
  }
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== WP2ACT_MAGIC[i]) {
      throw new Error('Invalid WP2ACT header magic.');
    }
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(8, true);
  if (count !== WP2ACT_CLIP_COUNT) {
    throw new Error(`Expected ${WP2ACT_CLIP_COUNT} clips in WP2ACT bank, found ${count}.`);
  }

  const clips: Wp2ActClip[] = [];
  let offset = 12;
  for (let i = 0; i < count; i++) {
    if (offset + 8 > bytes.byteLength) {
      throw new Error(`Truncated WP2ACT clip header at slot ${i}.`);
    }
    const encodedLen = view.getUint32(offset, true);
    const samples = view.getUint32(offset + 4, true);
    offset += 8;
    const pcmBytes = samples * 2;
    if (encodedLen === 0 || samples === 0 || offset + encodedLen + pcmBytes > bytes.byteLength) {
      throw new Error(`Invalid or truncated WP2ACT clip payload at slot ${i}.`);
    }
    const encoded = bytes.slice(offset, offset + encodedLen);
    offset += encodedLen;
    const pcm = new Int16Array(samples);
    for (let s = 0; s < samples; s++) {
      pcm[s] = view.getInt16(offset + s * 2, true);
    }
    offset += pcmBytes;

    const meta = WP3_STOCK_SOUND_CATALOG[i];
    clips.push({
      slot: i,
      filename: meta?.filename ?? `clip_${i}.act`,
      label: meta?.label ?? `Clip ${i}`,
      category: meta?.category ?? 'System',
      howToTriggerInWatch: meta?.howToTriggerInWatch ?? 'System playback',
      encoded,
      pcm,
      durationSec: samples / WP2ACT_SAMPLE_RATE,
    });
  }

  if (offset !== bytes.byteLength) {
    throw new Error(`Unexpected trailing bytes in WP2ACT bank (${bytes.byteLength - offset} extra bytes).`);
  }

  return {
    clips,
    totalBytes: bytes.byteLength,
    remainingBytes: WP2ACT_MAX_BYTES - bytes.byteLength,
  };
}

export function serializeWp2ActBank(clips: Array<{ encoded: Uint8Array; pcm: Int16Array }>): Uint8Array {
  if (clips.length !== WP2ACT_CLIP_COUNT) {
    throw new Error(`WP2ACT bank requires exactly ${WP2ACT_CLIP_COUNT} clips.`);
  }
  const totalBytes = computeWp2ActByteSize(clips);
  if (totalBytes > WP2ACT_MAX_BYTES) {
    throw new Error(
      `Custom sound bank (${(totalBytes / 1024).toFixed(1)} KiB) exceeds Watch 3 Pro QEMU DSP limit of 2,048 KiB (2 MiB). Trim longer clips to fit.`
    );
  }
  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);
  out.set(WP2ACT_MAGIC, 0);
  view.setUint32(8, clips.length, true);

  let offset = 12;
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    if (clip.encoded.byteLength === 0 || clip.pcm.length === 0) {
      throw new Error(`Clip slot ${i} cannot be empty.`);
    }
    view.setUint32(offset, clip.encoded.byteLength, true);
    view.setUint32(offset + 4, clip.pcm.length, true);
    offset += 8;
    out.set(clip.encoded, offset);
    offset += clip.encoded.byteLength;
    for (let s = 0; s < clip.pcm.length; s++) {
      view.setInt16(offset + s * 2, clip.pcm[s], true);
    }
    offset += clip.pcm.length * 2;
  }
  return out;
}

export interface ClipEditOptions {
  trimStartSec: number;
  trimEndSec: number;
  gainDb: number;
  normalize: boolean;
  fadeInMs: number;
  fadeOutMs: number;
}

/**
 * Resamples arbitrary float32 mono audio to 16 kHz mono float32 using linear interpolation.
 */
export function resampleTo16k(input: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate <= 0 || input.length === 0) return new Float32Array(0);
  if (sourceRate === WP2ACT_SAMPLE_RATE) return input.slice();
  const ratio = sourceRate / WP2ACT_SAMPLE_RATE;
  const outLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const a = input[Math.min(idx, input.length - 1)];
    const b = input[Math.min(idx + 1, input.length - 1)];
    out[i] = a + (b - a) * frac;
  }
  return out;
}

/**
 * Mixes multi-channel audio down to mono Float32Array.
 */
export function mixDownToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0].slice();
  const len = channels[0].length;
  const out = new Float32Array(len);
  const inv = 1 / channels.length;
  for (let i = 0; i < len; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels.length; ch++) {
      sum += channels[ch][i] || 0;
    }
    out[i] = sum * inv;
  }
  return out;
}

export function int16ToFloat32(pcm: Int16Array): Float32Array {
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    out[i] = pcm[i] / 32768;
  }
  return out;
}

/**
 * Applies trim, normalize, gain, and fade-in/fade-out, outputting 16 kHz mono Int16 PCM.
 */
export function processClipPcm(source16k: Float32Array, opts: ClipEditOptions): Int16Array {
  const totalSamples = source16k.length;
  if (totalSamples === 0) return new Int16Array(160); // 10ms silence floor

  const startIdx = Math.max(0, Math.min(totalSamples - 1, Math.round(opts.trimStartSec * WP2ACT_SAMPLE_RATE)));
  const endIdx = Math.max(
    startIdx + 160,
    Math.min(totalSamples, Math.round(opts.trimEndSec * WP2ACT_SAMPLE_RATE))
  );
  const slice = source16k.slice(startIdx, endIdx);

  let scale = Math.pow(10, opts.gainDb / 20);
  if (opts.normalize) {
    let peak = 0;
    for (let i = 0; i < slice.length; i++) {
      const a = Math.abs(slice[i]);
      if (a > peak) peak = a;
    }
    if (peak > 1e-5) {
      scale = (0.92 / peak) * Math.pow(10, opts.gainDb / 20);
    }
  }

  const fadeInSamples = Math.min(slice.length, Math.max(0, Math.round((opts.fadeInMs / 1000) * WP2ACT_SAMPLE_RATE)));
  const fadeOutSamples = Math.min(slice.length, Math.max(0, Math.round((opts.fadeOutMs / 1000) * WP2ACT_SAMPLE_RATE)));

  const out = new Int16Array(slice.length);
  for (let i = 0; i < slice.length; i++) {
    let env = 1;
    if (fadeInSamples > 0 && i < fadeInSamples) {
      env *= i / fadeInSamples;
    }
    if (fadeOutSamples > 0 && i >= slice.length - fadeOutSamples) {
      env *= (slice.length - 1 - i) / fadeOutSamples;
    }
    const v = Math.max(-1, Math.min(1, slice[i] * scale * env));
    out[i] = v < 0 ? Math.round(v * 32768) : Math.round(v * 32767);
  }
  return out;
}

/**
 * Extracts normalized [0..1] peak amplitude buckets for crisp waveform rendering.
 */
export function computeWaveformPeaks(pcm: Int16Array | Float32Array, buckets = 96): number[] {
  if (pcm.length === 0 || buckets <= 0) return Array(Math.max(1, buckets)).fill(0);
  const isInt16 = pcm instanceof Int16Array;
  const step = pcm.length / buckets;
  const out: number[] = [];
  for (let b = 0; b < buckets; b++) {
    const from = Math.floor(b * step);
    const to = Math.max(from + 1, Math.min(pcm.length, Math.floor((b + 1) * step)));
    let maxVal = 0;
    for (let i = from; i < to; i++) {
      const a = Math.abs(isInt16 ? pcm[i] / 32768 : pcm[i]);
      if (a > maxVal) maxVal = a;
    }
    out.push(Math.min(1, maxVal));
  }
  return out;
}

/**
 * Encodes 16 kHz mono Int16 PCM into a standard RIFF PCM WAV file for local export / preview.
 */
export function encodeMonoWav16k(pcm: Int16Array): Uint8Array {
  const dataBytes = pcm.length * 2;
  const buf = new Uint8Array(44 + dataBytes);
  const dv = new DataView(buf.buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[off + i] = s.charCodeAt(i);
  };
  writeStr(0, 'RIFF');
  dv.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, 1, true); // Mono
  dv.setUint32(24, WP2ACT_SAMPLE_RATE, true);
  dv.setUint32(28, WP2ACT_SAMPLE_RATE * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  writeStr(36, 'data');
  dv.setUint32(40, dataBytes, true);
  for (let i = 0; i < pcm.length; i++) {
    dv.setInt16(44 + i * 2, pcm[i], true);
  }
  return buf;
}

/**
 * Generates synthetic Nothing/CMF-style tonal test chimes (16 kHz mono Float32) for zero-asset testing.
 */
export function synthesizeTestChime(preset: 'glyph-pulse' | 'nav-ping' | 'alarm-chime'): Float32Array {
  const durationSec = preset === 'nav-ping' ? 0.65 : preset === 'glyph-pulse' ? 1.45 : 2.1;
  const len = Math.round(durationSec * WP2ACT_SAMPLE_RATE);
  const out = new Float32Array(len);

  const notes: Array<{ start: number; dur: number; freq: number; gain: number }> =
    preset === 'nav-ping'
      ? [
          { start: 0.0, dur: 0.16, freq: 880, gain: 0.55 },
          { start: 0.18, dur: 0.36, freq: 1318.5, gain: 0.65 },
        ]
      : preset === 'glyph-pulse'
        ? [
            { start: 0.0, dur: 0.14, freq: 587.33, gain: 0.55 },
            { start: 0.18, dur: 0.14, freq: 880, gain: 0.6 },
            { start: 0.36, dur: 0.18, freq: 1174.66, gain: 0.65 },
            { start: 0.64, dur: 0.14, freq: 880, gain: 0.5 },
            { start: 0.82, dur: 0.45, freq: 1174.66, gain: 0.6 },
          ]
        : [
            { start: 0.0, dur: 0.22, freq: 987.77, gain: 0.6 },
            { start: 0.26, dur: 0.22, freq: 1318.51, gain: 0.65 },
            { start: 0.52, dur: 0.28, freq: 1567.98, gain: 0.65 },
            { start: 1.0, dur: 0.22, freq: 987.77, gain: 0.6 },
            { start: 1.26, dur: 0.22, freq: 1318.51, gain: 0.65 },
            { start: 1.52, dur: 0.45, freq: 1567.98, gain: 0.65 },
          ];

  for (const n of notes) {
    const s0 = Math.round(n.start * WP2ACT_SAMPLE_RATE);
    const sn = Math.round(n.dur * WP2ACT_SAMPLE_RATE);
    for (let i = 0; i < sn && s0 + i < len; i++) {
      const t = i / WP2ACT_SAMPLE_RATE;
      const attack = Math.min(1, i / (WP2ACT_SAMPLE_RATE * 0.008));
      const release = Math.min(1, (sn - i) / (WP2ACT_SAMPLE_RATE * 0.035));
      const env = attack * release;
      const sig =
        Math.sin(2 * Math.PI * n.freq * t) * 0.78 +
        Math.sin(2 * Math.PI * n.freq * 2 * t) * 0.18 +
        Math.sin(2 * Math.PI * n.freq * 3 * t) * 0.04;
      out[s0 + i] += sig * n.gain * env;
    }
  }
  return out;
}

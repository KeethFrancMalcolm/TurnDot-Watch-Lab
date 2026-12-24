import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  WP2ACT_CLIP_COUNT,
  WP2ACT_MAX_BYTES,
  WP2ACT_SAMPLE_RATE,
  computeWaveformPeaks,
  encodeMonoWav16k,
  parseWp2ActBank,
  processClipPcm,
  resampleTo16k,
  serializeWp2ActBank,
  synthesizeTestChime,
} from '../src/audio/wp2act';

function createSyntheticBank(samplesPerClip = 1600): Uint8Array {
  const clips = Array.from({ length: WP2ACT_CLIP_COUNT }, (_, i) => {
    const encoded = new Uint8Array(32 + i * 4);
    encoded.fill(0xa0 + i);
    const pcm = new Int16Array(samplesPerClip);
    for (let s = 0; s < samplesPerClip; s++) {
      pcm[s] = Math.round(Math.sin((2 * Math.PI * (440 + i * 50) * s) / WP2ACT_SAMPLE_RATE) * 12000);
    }
    return { encoded, pcm };
  });
  return serializeWp2ActBank(clips);
}

describe('Sound Studio WP2ACT binary codec & DSP pipeline', () => {
  it('round-trips a 11-clip WP2ACT sound bank byte-for-byte', () => {
    const raw = createSyntheticBank(800);
    const parsed = parseWp2ActBank(raw);
    expect(parsed.clips).toHaveLength(WP2ACT_CLIP_COUNT);
    expect(parsed.clips[0].filename).toBe('welcome.act');
    expect(parsed.clips[5].filename).toBe('ring1.act');
    expect(parsed.clips[9].filename).toBe('alarm.act');

    const rebuilt = serializeWp2ActBank(parsed.clips);
    expect(rebuilt).toEqual(raw);
  });

  it('replaces a single slot PCM while preserving its original .act match signature bytes', () => {
    const raw = createSyntheticBank(800);
    const parsed = parseWp2ActBank(raw);
    const origSig = parsed.clips[5].encoded.slice();

    const customFloat = synthesizeTestChime('glyph-pulse');
    const customPcm = processClipPcm(customFloat, {
      trimStartSec: 0,
      trimEndSec: 1.2,
      gainDb: 0,
      normalize: true,
      fadeInMs: 10,
      fadeOutMs: 30,
    });
    parsed.clips[5] = { ...parsed.clips[5], pcm: customPcm };

    const rebuilt = serializeWp2ActBank(parsed.clips);
    const reparsed = parseWp2ActBank(rebuilt);
    expect(reparsed.clips[5].encoded).toEqual(origSig);
    expect(reparsed.clips[5].pcm).toEqual(customPcm);
  });

  it('enforces the 2 MiB QEMU DSP hard limit', () => {
    const raw = createSyntheticBank(800);
    const parsed = parseWp2ActBank(raw);
    // Attempt to place > 2 MiB of PCM in slot 5
    parsed.clips[5] = { ...parsed.clips[5], pcm: new Int16Array(1_100_000) };
    expect(() => serializeWp2ActBank(parsed.clips)).toThrow(/exceeds Watch 3 Pro QEMU DSP limit/i);
    expect(WP2ACT_MAX_BYTES).toBe(2 * 1024 * 1024);
  });

  it('resamples 48 kHz audio to 16 kHz, computes waveform peaks, and writes valid RIFF WAV', () => {
    const src48k = new Float32Array(48000); // 1.0s
    for (let i = 0; i < src48k.length; i++) {
      src48k[i] = Math.sin((2 * Math.PI * 1000 * i) / 48000) * 0.5;
    }
    const resampled = resampleTo16k(src48k, 48000);
    expect(resampled.length).toBe(16000);

    const pcm = processClipPcm(resampled, {
      trimStartSec: 0.1,
      trimEndSec: 0.6,
      gainDb: 0,
      normalize: true,
      fadeInMs: 20,
      fadeOutMs: 20,
    });
    expect(pcm.length).toBe(8000);

    const peaks = computeWaveformPeaks(pcm, 32);
    expect(peaks).toHaveLength(32);
    expect(Math.max(...peaks)).toBeGreaterThan(0.8);

    const wav = encodeMonoWav16k(pcm);
    expect(new TextDecoder().decode(wav.subarray(0, 4))).toBe('RIFF');
    expect(new TextDecoder().decode(wav.subarray(8, 12))).toBe('WAVE');
    expect(wav.byteLength).toBe(44 + pcm.length * 2);
  });

  it('parses the real cached Watch 3 Pro stock-audio.bin bank when present locally', () => {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    const cached = path.join(appData, 'TurnDot Watch Lab', 'stock-cache', 'wp3-stock', 'fixtures', 'stock-audio.bin');
    if (!fs.existsSync(cached)) return;
    const raw = new Uint8Array(fs.readFileSync(cached));
    const parsed = parseWp2ActBank(raw);
    expect(parsed.clips).toHaveLength(11);
    expect(parsed.totalBytes).toBe(raw.byteLength);
    expect(serializeWp2ActBank(parsed.clips)).toEqual(raw);
  });
});

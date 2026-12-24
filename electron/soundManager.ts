import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { SoundStudioStatus } from '../shared/types';
import { WP2ACT_CLIP_COUNT, WP2ACT_MAGIC, WP2ACT_MAX_BYTES } from '../src/audio/wp2act';

interface SoundStudioManifest {
  useCustomBank: boolean;
  customizedSlots: Record<
    number,
    {
      sourceName: string;
      updatedAt: string;
      durationSec: number;
      samples: number;
    }
  >;
  updatedAt: string;
}

export class SoundStudioManager {
  readonly baseDir: string;
  readonly customBankPath: string;
  readonly manifestPath: string;

  constructor(
    userDataDir: string,
    private readonly stockAudioPath: string
  ) {
    this.baseDir = path.join(userDataDir, 'sound-studio');
    this.customBankPath = path.join(this.baseDir, 'custom-stock-audio.bin');
    this.manifestPath = path.join(this.baseDir, 'manifest.json');
  }

  private ensureDir(): void {
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  private readManifest(): SoundStudioManifest {
    try {
      return JSON.parse(fs.readFileSync(this.manifestPath, 'utf8')) as SoundStudioManifest;
    } catch {
      return {
        useCustomBank: false,
        customizedSlots: {},
        updatedAt: new Date(0).toISOString(),
      };
    }
  }

  private writeManifest(m: SoundStudioManifest): void {
    this.ensureDir();
    fs.writeFileSync(this.manifestPath, JSON.stringify(m, null, 2), 'utf8');
  }

  private validateBankBuffer(buf: Buffer): void {
    if (buf.byteLength < 12 || buf.byteLength > WP2ACT_MAX_BYTES) {
      throw new Error(`Invalid WP2ACT size: ${buf.byteLength} bytes (max ${WP2ACT_MAX_BYTES}).`);
    }
    for (let i = 0; i < 8; i++) {
      if (buf[i] !== WP2ACT_MAGIC[i]) {
        throw new Error('Invalid WP2ACT magic bytes.');
      }
    }
    const count = buf.readUInt32LE(8);
    if (count !== WP2ACT_CLIP_COUNT) {
      throw new Error(`Expected ${WP2ACT_CLIP_COUNT} clips in WP2ACT bank, got ${count}.`);
    }
    let off = 12;
    for (let i = 0; i < count; i++) {
      if (off + 8 > buf.byteLength) throw new Error(`Truncated clip header at slot ${i}`);
      const enc = buf.readUInt32LE(off);
      const samples = buf.readUInt32LE(off + 4);
      off += 8 + enc + samples * 2;
      if (enc === 0 || samples === 0 || off > buf.byteLength) {
        throw new Error(`Invalid clip bounds at slot ${i}`);
      }
    }
    if (off !== buf.byteLength) {
      throw new Error('Trailing bytes in WP2ACT bank.');
    }
  }

  getActiveBankFilePath(): string | null {
    const manifest = this.readManifest();
    if (manifest.useCustomBank && fs.existsSync(this.customBankPath)) {
      return this.customBankPath;
    }
    if (fs.existsSync(this.stockAudioPath)) {
      return this.stockAudioPath;
    }
    return null;
  }

  getStockBankFilePath(): string | null {
    return fs.existsSync(this.stockAudioPath) ? this.stockAudioPath : null;
  }

  getStatus(): SoundStudioStatus {
    this.ensureDir();
    const manifest = this.readManifest();
    const stockAvailable = fs.existsSync(this.stockAudioPath) && fs.statSync(this.stockAudioPath).size > 12;
    const customExists = fs.existsSync(this.customBankPath) && fs.statSync(this.customBankPath).size > 12;
    const activePath = this.getActiveBankFilePath();
    return {
      stockAvailable,
      customExists,
      useCustomBank: Boolean(manifest.useCustomBank && customExists),
      activeBytes: activePath && fs.existsSync(activePath) ? fs.statSync(activePath).size : 0,
      maxBytes: WP2ACT_MAX_BYTES,
      customizedSlots: manifest.customizedSlots,
      updatedAt: manifest.updatedAt,
    };
  }

  async saveCustomBank(
    bankBuffer: Buffer,
    customizedSlots: SoundStudioManifest['customizedSlots'],
    useCustomBank = true
  ): Promise<SoundStudioStatus> {
    this.ensureDir();
    this.validateBankBuffer(bankBuffer);
    const tmp = `${this.customBankPath}.part`;
    await fsp.writeFile(tmp, bankBuffer);
    await fsp.rename(tmp, this.customBankPath);
    this.writeManifest({
      useCustomBank,
      customizedSlots,
      updatedAt: new Date().toISOString(),
    });
    return this.getStatus();
  }

  setUseCustomBank(enabled: boolean): SoundStudioStatus {
    const manifest = this.readManifest();
    manifest.useCustomBank = Boolean(enabled && fs.existsSync(this.customBankPath));
    manifest.updatedAt = new Date().toISOString();
    this.writeManifest(manifest);
    return this.getStatus();
  }

  async restoreAllStockSounds(): Promise<SoundStudioStatus> {
    this.ensureDir();
    await fsp.rm(this.customBankPath, { force: true }).catch(() => {});
    this.writeManifest({
      useCustomBank: false,
      customizedSlots: {},
      updatedAt: new Date().toISOString(),
    });
    return this.getStatus();
  }
}

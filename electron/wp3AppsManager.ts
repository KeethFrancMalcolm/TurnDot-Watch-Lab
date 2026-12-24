import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ArmWorkerManager } from './armWorkerManager';
import type { Wp3AppsCacheStatus, Wp3AppsDownloadProgress, Wp3InstalledSlot } from '../shared/types';

export const FMC_ORIGIN = 'https://fmc.tools';
export const WP3_DEFAULT_FIRMWARE_ID = 'htlnxi9413x1m1n'; // Patched firmware 1.0.1.77-wp3.2
export const WP3_DEFAULT_LOADER_ID = 'mpbt5dxo5ub4qsl'; // App Loader for Watch 3 Pro

interface Wp3AppsManifest {
  model: 'wp3';
  firmwareId: string;
  firmwareName: string;
  firmwareVersion: string;
  firmwareSha256: string;
  appSha256: string;
  sdfsSha256: string;
  hasWp3Stub: boolean;
  loaderId: string;
  loaderName: string;
  loaderVersion: string;
  loaderSha256: string;
  cachedAt: string;
  source: 'fmc-catalog' | 'local-import';
}

interface SlotRegistryFile {
  slots: Wp3InstalledSlot[];
}

function sha256File(filePath: string): string {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(filePath));
  return h.digest('hex');
}

function validateLoaderBytes(buf: Buffer): { name: string; version: number; abiMinor: number } {
  if (buf.length < 64) throw new Error('WP3 App Loader file is truncated.');
  if (buf.subarray(0, 4).toString('ascii') !== 'WP2A') {
    throw new Error('Not a valid WP2A App Loader package.');
  }
  if (buf[6] !== 1) {
    throw new Error('Selected package is an app, not an App Loader (kind must be 1).');
  }
  if (buf[56] !== 2) {
    throw new Error(
      `Refusing non-Watch 3 Pro App Loader (model byte=${buf[56]}, expected 2 for Watch 3 Pro). Never substitute WP2 loader.`
    );
  }
  const rawName = buf.subarray(8, 32);
  const nul = rawName.indexOf(0);
  const name = rawName.subarray(0, nul >= 0 ? nul : rawName.length).toString('utf8') || 'App Loader';
  return { name, version: buf.readUInt32LE(32), abiMinor: buf[7] };
}

export class Wp3AppsManager {
  readonly baseDir: string;
  readonly manifestPath: string;
  readonly slotsPath: string;
  readonly appPath: string;
  readonly sdfsPath: string;
  readonly loaderPath: string;
  readonly rawFirmwarePath: string;
  readonly customAppsDir: string;

  constructor(
    userDataDir: string,
    private readonly bundledTurnDotPath: string,
    private readonly armWorker: ArmWorkerManager
  ) {
    this.baseDir = path.join(userDataDir, 'stock-cache', 'wp3-apps');
    this.manifestPath = path.join(this.baseDir, 'manifest.json');
    this.slotsPath = path.join(this.baseDir, 'slots.json');
    this.appPath = path.join(this.baseDir, 'patched-app.bin');
    this.sdfsPath = path.join(this.baseDir, 'patched-sdfs.bin');
    this.loaderPath = path.join(this.baseDir, 'loader-wp3.wp2app');
    this.rawFirmwarePath = path.join(this.baseDir, 'patched-firmware.bin');
    this.customAppsDir = path.join(this.baseDir, 'apps');
  }

  private ensureDirs(): void {
    fs.mkdirSync(this.baseDir, { recursive: true });
    fs.mkdirSync(this.customAppsDir, { recursive: true });
  }

  private readManifest(): Wp3AppsManifest | null {
    try {
      return JSON.parse(fs.readFileSync(this.manifestPath, 'utf8')) as Wp3AppsManifest;
    } catch {
      return null;
    }
  }

  private writeManifest(m: Wp3AppsManifest): void {
    this.ensureDirs();
    fs.writeFileSync(this.manifestPath, JSON.stringify(m, null, 2), 'utf8');
  }

  getSlots(): Wp3InstalledSlot[] {
    this.ensureDirs();
    try {
      const parsed = JSON.parse(fs.readFileSync(this.slotsPath, 'utf8')) as SlotRegistryFile;
      if (Array.isArray(parsed.slots) && parsed.slots.length > 0) {
        const valid = parsed.slots.filter((s) => s && typeof s.filePath === 'string' && fs.existsSync(s.filePath));
        if (valid.length > 0) return valid;
      }
    } catch {
      // fall through to default slot 0 = bundled TurnDot 0.6.0
    }

    const defaults: Wp3InstalledSlot[] = [];
    if (fs.existsSync(this.bundledTurnDotPath)) {
      const st = fs.statSync(this.bundledTurnDotPath);
      defaults.push({
        slot: 0,
        name: 'TurnDot',
        version: 600,
        abi: '1.3',
        bytes: st.size,
        sha256: sha256File(this.bundledTurnDotPath),
        filePath: this.bundledTurnDotPath,
        bundled: true,
      });
    }
    return defaults;
  }

  private saveSlots(slots: Wp3InstalledSlot[]): Wp3InstalledSlot[] {
    this.ensureDirs();
    const normalized = slots.slice(0, 8).map((s, idx) => ({ ...s, slot: idx }));
    fs.writeFileSync(this.slotsPath, JSON.stringify({ slots: normalized }, null, 2), 'utf8');
    return normalized;
  }

  async addAppSlot(sourcePath: string): Promise<Wp3AppsCacheStatus> {
    this.ensureDirs();
    const slots = this.getSlots();
    if (slots.length >= 8) {
      throw new Error('Watch 3 Pro App Loader supports at most 8 app slots (0..7).');
    }
    const meta = await this.armWorker.inspectPackage(sourcePath);
    if (!meta.valid || !meta.compatible_wp3) {
      throw new Error(
        `Package is not a valid Watch 3 Pro application: ${meta.issues.join('; ') || 'incompatible target'}`
      );
    }
    if (slots.some((s) => s.sha256 === meta.sha256)) {
      return this.getStatus();
    }
    const safeFile = `app-${meta.sha256.slice(0, 12)}.wp2app`;
    const dest = path.join(this.customAppsDir, safeFile);
    await fsp.copyFile(sourcePath, dest);
    slots.push({
      slot: slots.length,
      name: meta.name || path.basename(sourcePath, '.wp2app'),
      version: meta.version ?? 0,
      abi: meta.abi || '1.3',
      bytes: meta.bytes,
      sha256: meta.sha256,
      filePath: dest,
      bundled: false,
    });
    this.saveSlots(slots);
    return this.getStatus();
  }

  removeAppSlot(slotIndex: number): Wp3AppsCacheStatus {
    const slots = this.getSlots().filter((s) => s.slot !== slotIndex);
    this.saveSlots(slots);
    return this.getStatus();
  }

  resetSlotsToTurnDot(): Wp3AppsCacheStatus {
    this.ensureDirs();
    if (fs.existsSync(this.slotsPath)) {
      fs.rmSync(this.slotsPath, { force: true });
    }
    return this.getStatus();
  }

  getSlotFilePath(slotIndex: number): string {
    const found = this.getSlots().find((s) => s.slot === slotIndex);
    if (!found || !fs.existsSync(found.filePath)) {
      throw new Error(`App slot ${slotIndex} not found`);
    }
    return found.filePath;
  }

  getStatus(): Wp3AppsCacheStatus {
    this.ensureDirs();
    const manifest = this.readManifest();
    const appReady = fs.existsSync(this.appPath) && fs.statSync(this.appPath).size > 0x200;
    const sdfsReady = fs.existsSync(this.sdfsPath) && fs.statSync(this.sdfsPath).size > 32;
    const loaderReady = fs.existsSync(this.loaderPath) && fs.statSync(this.loaderPath).size >= 64;
    const ready = appReady && sdfsReady && loaderReady;

    return {
      ready,
      offlineCapable: ready,
      cacheDir: this.baseDir,
      firmwareId: manifest?.firmwareId ?? WP3_DEFAULT_FIRMWARE_ID,
      firmwareName: manifest?.firmwareName ?? 'Patched firmware (1.0.1.77-wp3.2)',
      firmwareVersion: manifest?.firmwareVersion ?? '1.0.1.77-wp3.2',
      hasWp3Stub: manifest?.hasWp3Stub ?? false,
      appBytes: appReady ? fs.statSync(this.appPath).size : 0,
      sdfsBytes: sdfsReady ? fs.statSync(this.sdfsPath).size : 0,
      loaderId: manifest?.loaderId ?? WP3_DEFAULT_LOADER_ID,
      loaderName: manifest?.loaderName ?? 'WP3 App Loader',
      loaderVersion: manifest?.loaderVersion ?? 'pending',
      loaderBytes: loaderReady ? fs.statSync(this.loaderPath).size : 0,
      loaderSha256: manifest?.loaderSha256 ?? null,
      source: manifest?.source ?? null,
      cachedAt: manifest?.cachedAt ?? null,
      slots: this.getSlots(),
    };
  }

  private async fetchCatalogRecord(id: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const url = `${FMC_ORIGIN}/api/collections/firmwares/records/${id}`;
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`Failed loading FMC catalog record ${id} (HTTP ${res.status})`);
    const rec = (await res.json()) as Record<string, unknown>;
    if (rec.device !== 'watch_3_pro' || rec.published !== true) {
      throw new Error(`FMC record ${id} is not a published Watch 3 Pro artifact.`);
    }
    return rec;
  }

  private async downloadToFile(
    url: string,
    destPath: string,
    label: string,
    onProgress: (p: Wp3AppsDownloadProgress) => void,
    signal?: AbortSignal
  ): Promise<void> {
    const partPath = `${destPath}.part`;
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`Failed downloading ${label} (HTTP ${res.status})`);
    if (!res.body) throw new Error(`Empty response stream for ${label}`);

    const totalBytes = Number(res.headers.get('content-length') || 0);
    await fsp.mkdir(path.dirname(destPath), { recursive: true });
    const ws = fs.createWriteStream(partPath);
    let receivedBytes = 0;
    const reader = res.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        receivedBytes += value.byteLength;
        ws.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
        onProgress({
          stage: 'downloading',
          message: `Downloading ${label} (${(receivedBytes / (1024 * 1024)).toFixed(2)} MB${
            totalBytes ? ` / ${(totalBytes / (1024 * 1024)).toFixed(2)} MB` : ''
          })`,
          receivedBytes,
          totalBytes: totalBytes || undefined,
        });
      }
    } catch (err) {
      ws.destroy();
      await fsp.rm(partPath, { force: true }).catch(() => {});
      throw err;
    }
    await new Promise<void>((resolve, reject) => {
      ws.end(() => resolve());
      ws.on('error', reject);
    });
    await fsp.rename(partPath, destPath);
  }

  async downloadAndPrepare(
    onProgress: (p: Wp3AppsDownloadProgress) => void,
    signal?: AbortSignal
  ): Promise<Wp3AppsCacheStatus> {
    this.ensureDirs();
    onProgress({
      stage: 'resolving',
      message: 'Resolving Watch 3 Pro patched firmware (1.0.1.77-wp3.2) and WP3 App Loader from fmc.tools...',
    });

    const [fwRec, loaderRec] = await Promise.all([
      this.fetchCatalogRecord(WP3_DEFAULT_FIRMWARE_ID, signal),
      this.fetchCatalogRecord(WP3_DEFAULT_LOADER_ID, signal),
    ]);
    if (fwRec.kind !== 'patched') {
      throw new Error('Expected a patched Watch 3 Pro firmware record.');
    }
    if (loaderRec.kind !== 'loader') {
      throw new Error('Expected a Watch 3 Pro App Loader record.');
    }

    const loaderTmp = `${this.loaderPath}.dl`;
    await this.downloadToFile(
      `${FMC_ORIGIN}/api/firmwares/${WP3_DEFAULT_LOADER_ID}/download`,
      loaderTmp,
      `WP3 App Loader (${String(loaderRec.version || '')})`,
      onProgress,
      signal
    );
    const loaderBuf = fs.readFileSync(loaderTmp);
    validateLoaderBytes(loaderBuf);
    await fsp.rename(loaderTmp, this.loaderPath);

    await this.downloadToFile(
      `${FMC_ORIGIN}/api/firmwares/${WP3_DEFAULT_FIRMWARE_ID}/download`,
      this.rawFirmwarePath,
      `Patched WP3 Firmware (${String(fwRec.version || '1.0.1.77-wp3.2')})`,
      onProgress,
      signal
    );

    onProgress({
      stage: 'unpacking',
      message: 'Verifying AOTA CRCs and extracting patched Watch 3 Pro app.bin + sdfs.bin offline...',
    });
    const unpacked = await this.armWorker.unpackWp3Firmware(this.rawFirmwarePath, this.appPath, this.sdfsPath);
    if (!unpacked.has_wp3_stub) {
      throw new Error('Unpacked Watch 3 Pro firmware does not contain the WP3S Apps stub.');
    }

    // Remove large raw AOTA archive once unpacked app.bin + sdfs.bin are verified locally
    await fsp.rm(this.rawFirmwarePath, { force: true }).catch(() => {});

    this.writeManifest({
      model: 'wp3',
      firmwareId: WP3_DEFAULT_FIRMWARE_ID,
      firmwareName: String(fwRec.name || 'Patched firmware'),
      firmwareVersion: String(fwRec.version || unpacked.version || '1.0.1.77-wp3.2'),
      firmwareSha256: unpacked.input_sha256,
      appSha256: unpacked.app_sha256,
      sdfsSha256: unpacked.sdfs_sha256,
      hasWp3Stub: unpacked.has_wp3_stub,
      loaderId: WP3_DEFAULT_LOADER_ID,
      loaderName: String(loaderRec.name || 'App Loader'),
      loaderVersion: String(loaderRec.version || 'WP3'),
      loaderSha256: sha256File(this.loaderPath),
      cachedAt: new Date().toISOString(),
      source: 'fmc-catalog',
    });

    onProgress({
      stage: 'done',
      message: 'Watch 3 Pro patched firmware + WP3 App Loader verified and cached for offline use.',
    });
    return this.getStatus();
  }

  async importLocalFirmware(firmwareFilePath: string): Promise<Wp3AppsCacheStatus> {
    this.ensureDirs();
    const unpacked = await this.armWorker.unpackWp3Firmware(firmwareFilePath, this.appPath, this.sdfsPath);
    if (!unpacked.has_wp3_stub) {
      throw new Error('Selected Watch 3 Pro firmware is stock (no WP3S Apps stub found). Select patched WP3 firmware.');
    }
    const prev = this.readManifest();
    this.writeManifest({
      model: 'wp3',
      firmwareId: 'local-file',
      firmwareName: path.basename(firmwareFilePath),
      firmwareVersion: unpacked.version || '1.0.1.77-wp3',
      firmwareSha256: unpacked.input_sha256,
      appSha256: unpacked.app_sha256,
      sdfsSha256: unpacked.sdfs_sha256,
      hasWp3Stub: unpacked.has_wp3_stub,
      loaderId: prev?.loaderId ?? WP3_DEFAULT_LOADER_ID,
      loaderName: prev?.loaderName ?? 'WP3 App Loader',
      loaderVersion: prev?.loaderVersion ?? 'pending',
      loaderSha256: prev?.loaderSha256 ?? '',
      cachedAt: new Date().toISOString(),
      source: 'local-import',
    });
    return this.getStatus();
  }

  async importLocalLoader(loaderFilePath: string): Promise<Wp3AppsCacheStatus> {
    this.ensureDirs();
    const buf = fs.readFileSync(loaderFilePath);
    const info = validateLoaderBytes(buf);
    await fsp.copyFile(loaderFilePath, this.loaderPath);
    const prev = this.readManifest();
    this.writeManifest({
      model: 'wp3',
      firmwareId: prev?.firmwareId ?? WP3_DEFAULT_FIRMWARE_ID,
      firmwareName: prev?.firmwareName ?? 'Patched firmware',
      firmwareVersion: prev?.firmwareVersion ?? 'pending',
      firmwareSha256: prev?.firmwareSha256 ?? '',
      appSha256: prev?.appSha256 ?? '',
      sdfsSha256: prev?.sdfsSha256 ?? '',
      hasWp3Stub: prev?.hasWp3Stub ?? false,
      loaderId: 'local-file',
      loaderName: info.name,
      loaderVersion: `v${info.version} (ABI 1.${info.abiMinor})`,
      loaderSha256: sha256File(this.loaderPath),
      cachedAt: new Date().toISOString(),
      source: 'local-import',
    });
    return this.getStatus();
  }

  async clearCache(): Promise<Wp3AppsCacheStatus> {
    await fsp.rm(this.baseDir, { recursive: true, force: true });
    return this.getStatus();
  }
}

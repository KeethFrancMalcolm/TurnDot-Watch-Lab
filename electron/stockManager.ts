import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { StockCacheStatus, StockDownloadProgress } from '../shared/types';

export const WP3_UPSTREAM_PAGE = 'https://cmf.arnv.dev/emulator/watch-pro-3/';

export interface StockFileSpec {
  name: string;
  relativePath: string;
  required: boolean;
  expectedSize?: number;
}

export const WP3_STOCK_FILES: StockFileSpec[] = [
  { name: 'qemu-system-arm.js', relativePath: 'runtime/qemu-system-arm.js', required: true },
  { name: 'qemu-system-arm.wasm', relativePath: 'runtime/qemu-system-arm.wasm', required: true },
  { name: 'qemu-system-arm.worker.js', relativePath: 'runtime/qemu-system-arm.worker.js', required: true },
  { name: 'compat.bin', relativePath: 'fixtures/compat.bin', required: true, expectedSize: 65536 },
  { name: 'nor.bin', relativePath: 'fixtures/nor.bin', required: true, expectedSize: 0x400000 },
  { name: 'nand-defaults.bin.gz', relativePath: 'fixtures/nand-defaults.bin.gz', required: true },
  { name: 'nand-id.bin', relativePath: 'fixtures/nand-id.bin', required: true, expectedSize: 790 },
  { name: 'app.bin', relativePath: 'fixtures/app.bin', required: true },
  { name: 'wfc-index.txt', relativePath: 'fixtures/wfc-index.txt', required: true },
  { name: 'stock-audio.bin', relativePath: 'fixtures/stock-audio.bin', required: false },
  { name: 'display-demo.bin', relativePath: 'presets/display-demo.bin', required: false },
];

interface CacheManifest {
  profile: 'wp3-stock';
  firmwareVersion: '1.0.1.77';
  assetHash: string;
  sourceUrl: string;
  cachedAt: string;
}

interface SnapshotMeta {
  id: string;
  name: string;
  savedAt: string;
  norBytes: number;
  nandBytes: number;
}

export class StockResourceManager {
  readonly baseDir: string;
  readonly snapshotsDir: string;
  readonly manifestPath: string;
  private serverBaseUrl = '';

  constructor(userDataDir: string) {
    this.baseDir = path.join(userDataDir, 'stock-cache', 'wp3-stock');
    this.snapshotsDir = path.join(userDataDir, 'stock-snapshots', 'wp3-stock');
    this.manifestPath = path.join(this.baseDir, 'manifest.json');
  }

  setServerBaseUrl(url: string): void {
    this.serverBaseUrl = url;
  }

  private ensureDirs(): void {
    fs.mkdirSync(path.join(this.baseDir, 'runtime'), { recursive: true });
    fs.mkdirSync(path.join(this.baseDir, 'fixtures'), { recursive: true });
    fs.mkdirSync(path.join(this.baseDir, 'presets'), { recursive: true });
    fs.mkdirSync(this.snapshotsDir, { recursive: true });
  }

  private readManifest(): CacheManifest | null {
    try {
      return JSON.parse(fs.readFileSync(this.manifestPath, 'utf8')) as CacheManifest;
    } catch {
      return null;
    }
  }

  listSnapshots(): SnapshotMeta[] {
    this.ensureDirs();
    const out: SnapshotMeta[] = [];
    for (const entry of fs.readdirSync(this.snapshotsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const metaPath = path.join(this.snapshotsDir, entry.name, 'meta.json');
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as SnapshotMeta;
        out.push(meta);
      } catch {
        // ignore incomplete snapshot folders
      }
    }
    return out.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }

  getStatus(): StockCacheStatus {
    this.ensureDirs();
    const manifest = this.readManifest();
    let totalBytes = 0;
    const missingFiles: string[] = [];
    const files = WP3_STOCK_FILES.map((spec) => {
      const fullPath = path.join(this.baseDir, spec.relativePath);
      const exists = fs.existsSync(fullPath);
      const size = exists ? fs.statSync(fullPath).size : 0;
      const sizeValid =
        exists && size > 0 && (spec.expectedSize === undefined || size === spec.expectedSize);
      if (exists) totalBytes += size;
      if (spec.required && !sizeValid) {
        // Also allow uncompressed nand-defaults.bin when imported locally
        if (
          spec.name === 'nand-defaults.bin.gz' &&
          fs.existsSync(path.join(this.baseDir, 'fixtures', 'nand-defaults.bin')) &&
          fs.statSync(path.join(this.baseDir, 'fixtures', 'nand-defaults.bin')).size === 2112 * 131072
        ) {
          return {
            name: 'nand-defaults.bin',
            relativePath: 'fixtures/nand-defaults.bin',
            exists: true,
            size: 2112 * 131072,
            required: true,
          };
        }
        missingFiles.push(spec.relativePath);
      }
      return {
        name: spec.name,
        relativePath: spec.relativePath,
        exists: sizeValid,
        size,
        required: spec.required,
      };
    });

    const ready = missingFiles.length === 0;
    return {
      ready,
      offlineCapable: ready,
      cacheDir: this.baseDir,
      assetHash: manifest?.assetHash ?? null,
      sourceUrl: manifest?.sourceUrl ?? WP3_UPSTREAM_PAGE,
      totalBytes,
      missingFiles,
      files,
      snapshots: this.listSnapshots(),
      serverBaseUrl: this.serverBaseUrl,
    };
  }

  async downloadStockResources(
    onProgress: (progress: StockDownloadProgress) => void,
    signal?: AbortSignal
  ): Promise<StockCacheStatus> {
    this.ensureDirs();
    onProgress({
      stage: 'discovering',
      message: 'Discovering official CMF Watch 3 Pro (1.0.1.77) emulator asset manifest...',
    });

    const pageRes = await fetch(WP3_UPSTREAM_PAGE, { signal });
    if (!pageRes.ok) {
      throw new Error(`Unable to reach ${WP3_UPSTREAM_PAGE} (HTTP ${pageRes.status})`);
    }
    const html = await pageRes.text();
    const match = html.match(/assets\/([a-f0-9]+)\/watch\.js/);
    if (!match) {
      throw new Error('Could not locate Watch 3 Pro asset hash on upstream emulator page.');
    }
    const assetHash = match[1];
    const baseAssetUrl = `https://cmf.arnv.dev/emulator/watch-pro-3/assets/${assetHash}/`;

    for (let i = 0; i < WP3_STOCK_FILES.length; i++) {
      const spec = WP3_STOCK_FILES[i];
      const destPath = path.join(this.baseDir, spec.relativePath);
      const partPath = `${destPath}.part`;

      // Reuse already-valid cached file
      if (fs.existsSync(destPath)) {
        const st = fs.statSync(destPath);
        if (st.size > 0 && (spec.expectedSize === undefined || st.size === spec.expectedSize)) {
          continue;
        }
      }

      const fileUrl = `${baseAssetUrl}${spec.relativePath}`;
      onProgress({
        stage: 'downloading',
        currentFile: spec.name,
        fileIndex: i + 1,
        totalFiles: WP3_STOCK_FILES.length,
        receivedBytes: 0,
        message: `Downloading ${spec.name} (${i + 1}/${WP3_STOCK_FILES.length})...`,
      });

      const res = await fetch(fileUrl, { signal });
      if (!res.ok) {
        if (!spec.required && res.status === 404) {
          continue;
        }
        throw new Error(`Failed downloading ${spec.relativePath} (HTTP ${res.status})`);
      }

      const contentLen = Number(res.headers.get('content-length') || 0);
      if (!res.body) throw new Error(`Empty response stream for ${spec.relativePath}`);

      await fsp.mkdir(path.dirname(destPath), { recursive: true });
      const ws = fs.createWriteStream(partPath);
      let received = 0;
      const reader = res.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.byteLength;
          ws.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
          onProgress({
            stage: 'downloading',
            currentFile: spec.name,
            fileIndex: i + 1,
            totalFiles: WP3_STOCK_FILES.length,
            receivedBytes: received,
            totalBytes: contentLen || undefined,
            message: `Downloading ${spec.name} (${(received / (1024 * 1024)).toFixed(1)} MB${
              contentLen ? ` / ${(contentLen / (1024 * 1024)).toFixed(1)} MB` : ''
            })`,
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

      const finalSize = fs.statSync(partPath).size;
      if (finalSize === 0 || (spec.expectedSize !== undefined && finalSize !== spec.expectedSize)) {
        await fsp.rm(partPath, { force: true }).catch(() => {});
        throw new Error(
          `Size verification failed for ${spec.name}: got ${finalSize} bytes${
            spec.expectedSize ? `, expected ${spec.expectedSize}` : ''
          }`
        );
      }
      await fsp.rename(partPath, destPath);
    }

    onProgress({ stage: 'verifying', message: 'Verifying cached Watch 3 Pro bundle for offline use...' });
    const manifest: CacheManifest = {
      profile: 'wp3-stock',
      firmwareVersion: '1.0.1.77',
      assetHash,
      sourceUrl: WP3_UPSTREAM_PAGE,
      cachedAt: new Date().toISOString(),
    };
    await fsp.writeFile(this.manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    const status = this.getStatus();
    if (!status.ready) {
      throw new Error(`Incomplete stock setup; missing: ${status.missingFiles.join(', ')}`);
    }
    onProgress({ stage: 'done', message: 'Watch 3 Pro 1.0.1.77 cached locally. Offline mode ready.' });
    return status;
  }

  async importLocalFolder(folderPath: string): Promise<StockCacheStatus> {
    this.ensureDirs();
    const candidates = [
      ...WP3_STOCK_FILES,
      { name: 'nand-defaults.bin', relativePath: 'fixtures/nand-defaults.bin', required: false, expectedSize: 2112 * 131072 },
    ];
    let copied = 0;
    for (const spec of candidates) {
      const direct = path.join(folderPath, spec.relativePath);
      const flat = path.join(folderPath, spec.name);
      const src = fs.existsSync(direct) ? direct : fs.existsSync(flat) ? flat : null;
      if (!src) continue;
      const st = fs.statSync(src);
      if (spec.expectedSize !== undefined && st.size !== spec.expectedSize) {
        throw new Error(`Imported ${spec.name} has ${st.size} bytes, expected ${spec.expectedSize} bytes (Watch 3 Pro only).`);
      }
      const dest = path.join(this.baseDir, spec.relativePath);
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.copyFile(src, dest);
      copied++;
    }
    if (copied === 0) {
      throw new Error('No recognized Watch 3 Pro emulator runtime or fixture files found in selected folder.');
    }
    const manifest: CacheManifest = {
      profile: 'wp3-stock',
      firmwareVersion: '1.0.1.77',
      assetHash: 'local-import',
      sourceUrl: folderPath,
      cachedAt: new Date().toISOString(),
    };
    await fsp.writeFile(this.manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
    return this.getStatus();
  }

  async saveSnapshot(name: string, nor: Buffer, nand: Buffer): Promise<SnapshotMeta> {
    this.ensureDirs();
    if (nor.byteLength !== 0x400000) {
      throw new Error(`Invalid Watch 3 Pro NOR size: ${nor.byteLength} (expected ${0x400000})`);
    }
    if (nand.byteLength !== 2112 * 131072) {
      throw new Error(`Invalid Watch 3 Pro NAND size: ${nand.byteLength} (expected ${2112 * 131072})`);
    }
    const id = `snap-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const dir = path.join(this.snapshotsDir, id);
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(path.join(dir, 'nor.bin'), nor);
    await fsp.writeFile(path.join(dir, 'nand.bin'), nand);
    const meta: SnapshotMeta = {
      id,
      name: name.trim() || `WP3 Snapshot ${new Date().toLocaleTimeString()}`,
      savedAt: new Date().toISOString(),
      norBytes: nor.byteLength,
      nandBytes: nand.byteLength,
    };
    await fsp.writeFile(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
    return meta;
  }

  getSnapshotPaths(id: string): { norPath: string; nandPath: string } {
    if (!/^snap-[a-z0-9-]+$/i.test(id)) throw new Error('Invalid snapshot id');
    const dir = path.join(this.snapshotsDir, id);
    const norPath = path.join(dir, 'nor.bin');
    const nandPath = path.join(dir, 'nand.bin');
    if (!fs.existsSync(norPath) || !fs.existsSync(nandPath)) {
      throw new Error(`Snapshot ${id} not found`);
    }
    return { norPath, nandPath };
  }

  async deleteSnapshot(id: string): Promise<void> {
    if (!/^snap-[a-z0-9-]+$/i.test(id)) throw new Error('Invalid snapshot id');
    await fsp.rm(path.join(this.snapshotsDir, id), { recursive: true, force: true });
  }

  async clearCache(): Promise<StockCacheStatus> {
    await fsp.rm(this.baseDir, { recursive: true, force: true });
    return this.getStatus();
  }

  async resetAllSnapshots(): Promise<void> {
    await fsp.rm(this.snapshotsDir, { recursive: true, force: true });
    this.ensureDirs();
  }
}

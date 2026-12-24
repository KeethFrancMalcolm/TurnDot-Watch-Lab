import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { StockResourceManager } from './stockManager';
import type { Wp3AppsManager } from './wp3AppsManager';
import type { SoundStudioManager } from './soundManager';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.gz': 'application/octet-stream',
  '.wp2app': 'application/octet-stream',
};

export interface LoopbackServerOptions {
  rendererDistDir: string;
  upstreamWebDir: string;
  bundledAppsDir: string;
  stockManager: StockResourceManager;
  wp3AppsManager?: Wp3AppsManager;
  soundManager?: SoundStudioManager;
  allowDevOrigin?: string;
}

export class LoopbackAssetServer {
  private server: http.Server | null = null;
  readonly authToken = crypto.randomBytes(24).toString('hex');
  port = 0;

  constructor(private readonly opts: LoopbackServerOptions) {}

  get baseUrl(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  private isSafeInside(baseDir: string, targetPath: string): boolean {
    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(targetPath);
    return resolvedTarget === resolvedBase || resolvedTarget.startsWith(resolvedBase + path.sep);
  }

  private setIsolationHeaders(res: http.ServerResponse, allowCorsOrigin?: string): void {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    if (allowCorsOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowCorsOrigin);
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, X-Lab-Token, X-Nor-Bytes, X-Snapshot-Name, X-Sound-Meta, X-Sound-Use-Custom'
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    }
  }

  private serveFile(filePath: string, res: http.ServerResponse, allowCorsOrigin?: string): void {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      this.setIsolationHeaders(res, allowCorsOrigin);
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const stat = fs.statSync(filePath);
    this.setIsolationHeaders(res, allowCorsOrigin);
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    res.setHeader('Content-Length', String(stat.size));
    fs.createReadStream(filePath).pipe(res);
  }

  async start(): Promise<string> {
    if (this.server) return this.baseUrl;

    this.server = http.createServer((req, res) => {
      const remote = req.socket.remoteAddress || '';
      if (remote !== '127.0.0.1' && remote !== '::ffff:127.0.0.1' && remote !== '::1') {
        res.statusCode = 403;
        res.end('Loopback only');
        return;
      }

      const origin = req.headers.origin;
      const corsOrigin =
        this.opts.allowDevOrigin && origin === this.opts.allowDevOrigin ? this.opts.allowDevOrigin : undefined;

      if (req.method === 'OPTIONS') {
        this.setIsolationHeaders(res, corsOrigin);
        res.statusCode = 204;
        res.end();
        return;
      }

      const urlObj = new URL(req.url || '/', `http://127.0.0.1:${this.port || 80}`);
      const pathname = decodeURIComponent(urlObj.pathname);

      // Streaming upload for large Watch 3 Pro NOR+NAND snapshots (avoids IPC structured-clone overhead)
      if (req.method === 'PUT' && pathname === '/api/stock-snapshot') {
        this.setIsolationHeaders(res, corsOrigin);
        const token = req.headers['x-lab-token'];
        if (token !== this.authToken) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        const norBytes = Number(req.headers['x-nor-bytes'] || 0);
        const rawName = String(req.headers['x-snapshot-name'] || 'Watch 3 Pro Snapshot');
        if (norBytes !== 0x400000) {
          res.statusCode = 400;
          res.end('Invalid NOR length');
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        const maxTotal = 0x400000 + 2112 * 131072 + 1024;
        req.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxTotal) {
            res.statusCode = 413;
            res.end('Snapshot too large');
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        req.on('end', async () => {
          try {
            const combined = Buffer.concat(chunks, total);
            const nor = combined.subarray(0, norBytes);
            const nand = combined.subarray(norBytes);
            const meta = await this.opts.stockManager.saveSnapshot(decodeURIComponent(rawName), nor, nand);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(meta));
          } catch (err) {
            res.statusCode = 400;
            res.end(err instanceof Error ? err.message : 'Snapshot save failed');
          }
        });
        return;
      }

      // Streaming upload for Sound Studio custom WP2ACT bank (<= 2 MiB)
      if (req.method === 'PUT' && pathname === '/api/sound-studio/bank') {
        this.setIsolationHeaders(res, corsOrigin);
        const token = req.headers['x-lab-token'];
        if (token !== this.authToken) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        const rawMeta = String(req.headers['x-sound-meta'] || '{}');
        const useCustom = String(req.headers['x-sound-use-custom'] || '1') !== '0';
        const chunks: Buffer[] = [];
        let total = 0;
        const maxTotal = 2 * 1024 * 1024 + 64;
        req.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxTotal) {
            res.statusCode = 413;
            res.end('WP2ACT bank exceeds 2 MiB QEMU limit');
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        req.on('end', async () => {
          if (!this.opts.soundManager) {
            res.statusCode = 503;
            res.end('Sound Studio manager unavailable');
            return;
          }
          try {
            const meta = JSON.parse(decodeURIComponent(rawMeta)) as Record<
              number,
              { sourceName: string; updatedAt: string; durationSec: number; samples: number }
            >;
            const buf = Buffer.concat(chunks, total);
            const status = await this.opts.soundManager.saveCustomBank(buf, meta, useCustom);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(status));
          } catch (err) {
            res.statusCode = 400;
            res.end(err instanceof Error ? err.message : 'Sound bank save failed');
          }
        });
        return;
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        this.setIsolationHeaders(res, corsOrigin);
        res.statusCode = 405;
        res.end('Method not allowed');
        return;
      }

      // 1. Stock cache (runtime WASM + fixtures)
      if (pathname.startsWith('/stock-cache/')) {
        const rel = pathname.slice('/stock-cache/'.length);
        const target = path.join(this.opts.stockManager.baseDir, rel);
        if (!this.isSafeInside(this.opts.stockManager.baseDir, target)) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        this.serveFile(target, res, corsOrigin);
        return;
      }

      // 1b. WP3 Apps cached patched firmware, loader, and installed .wp2app slots
      if (this.opts.wp3AppsManager && pathname === '/wp3-apps/patched-app.bin') {
        this.serveFile(this.opts.wp3AppsManager.appPath, res, corsOrigin);
        return;
      }
      if (this.opts.wp3AppsManager && pathname === '/wp3-apps/patched-sdfs.bin') {
        this.serveFile(this.opts.wp3AppsManager.sdfsPath, res, corsOrigin);
        return;
      }
      if (this.opts.wp3AppsManager && pathname === '/wp3-apps/loader-wp3.wp2app') {
        this.serveFile(this.opts.wp3AppsManager.loaderPath, res, corsOrigin);
        return;
      }
      const slotMatch = this.opts.wp3AppsManager ? pathname.match(/^\/wp3-apps\/slot\/([0-7])\.pkg$/) : null;
      if (slotMatch && this.opts.wp3AppsManager) {
        try {
          const slotPath = this.opts.wp3AppsManager.getSlotFilePath(Number(slotMatch[1]));
          this.serveFile(slotPath, res, corsOrigin);
        } catch {
          this.setIsolationHeaders(res, corsOrigin);
          res.statusCode = 404;
          res.end('Slot package not found');
        }
        return;
      }

      // 1c. Sound Studio stock & active custom WP2ACT audio bank
      if (this.opts.soundManager && pathname === '/sound-studio/stock-audio.bin') {
        const p = this.opts.soundManager.getStockBankFilePath();
        if (!p) {
          this.setIsolationHeaders(res, corsOrigin);
          res.statusCode = 404;
          res.end('Stock audio bank not cached');
          return;
        }
        this.serveFile(p, res, corsOrigin);
        return;
      }
      if (this.opts.soundManager && pathname === '/sound-studio/active-stock-audio.bin') {
        const p = this.opts.soundManager.getActiveBankFilePath();
        if (!p) {
          this.setIsolationHeaders(res, corsOrigin);
          res.statusCode = 404;
          res.end('Active audio bank not available');
          return;
        }
        this.serveFile(p, res, corsOrigin);
        return;
      }

      // 2. Saved stock NOR/NAND snapshots
      const snapMatch = pathname.match(/^\/stock-snapshots\/(snap-[a-z0-9-]+)\/(nor\.bin|nand\.bin)$/i);
      if (snapMatch) {
        try {
          const paths = this.opts.stockManager.getSnapshotPaths(snapMatch[1]);
          this.serveFile(snapMatch[2] === 'nor.bin' ? paths.norPath : paths.nandPath, res, corsOrigin);
        } catch {
          this.setIsolationHeaders(res, corsOrigin);
          res.statusCode = 404;
          res.end('Snapshot not found');
        }
        return;
      }

      // 3. Upstream web helpers (speaker.mjs, boot-image.mjs)
      if (pathname.startsWith('/upstream-web/')) {
        const rel = pathname.slice('/upstream-web/'.length);
        const target = path.join(this.opts.upstreamWebDir, rel);
        if (!this.isSafeInside(this.opts.upstreamWebDir, target)) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        this.serveFile(target, res, corsOrigin);
        return;
      }

      // 4. Original TurnDot offline HTML preview (labelled visual preview)
      if (pathname === '/bundled-preview/TurnDot-0.6.0-preview.html') {
        const previewPath = path.join(this.opts.bundledAppsDir, 'TurnDot-0.6.0-preview.html');
        this.serveFile(previewPath, res, corsOrigin);
        return;
      }

      // 5. Built Vite renderer bundle (production / packaged app)
      const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const target = path.join(this.opts.rendererDistDir, rel);
      if (!this.isSafeInside(this.opts.rendererDistDir, target)) {
        res.statusCode = 403;
        res.end('Forbidden');
        return;
      }
      if (fs.existsSync(target) && fs.statSync(target).isFile()) {
        this.serveFile(target, res, corsOrigin);
      } else {
        this.serveFile(path.join(this.opts.rendererDistDir, 'index.html'), res, corsOrigin);
      }
    });

    const listenPort = Number(process.env.TURNDOT_ASSET_PORT || 0);
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(listenPort, '127.0.0.1', () => {
        const addr = this.server!.address();
        if (addr && typeof addr === 'object') {
          this.port = addr.port;
        }
        resolve();
      });
    });
    return this.baseUrl;
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve) => this.server!.close(() => resolve()));
    this.server = null;
  }
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LoopbackAssetServer } from '../electron/loopbackServer';
import { StockResourceManager } from '../electron/stockManager';

const tmpDirs: string[] = [];
let activeServer: LoopbackAssetServer | null = null;

function makeTempDir(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'turndot-http-test-'));
  tmpDirs.push(d);
  return d;
}

afterEach(async () => {
  if (activeServer) {
    await activeServer.stop();
    activeServer = null;
  }
  while (tmpDirs.length) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe('LoopbackAssetServer (COOP/COEP Isolation, WASM MIME & Offline Cache)', () => {
  it('serves WASM with application/wasm and COOP/COEP headers and blocks path traversal', async () => {
    const userDir = makeTempDir();
    const distDir = makeTempDir();
    const upstreamDir = makeTempDir();
    const appsDir = makeTempDir();

    fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><html><body>OK</body></html>');
    const stockMgr = new StockResourceManager(userDir);
    stockMgr.getStatus(); // creates dirs
    fs.writeFileSync(path.join(stockMgr.baseDir, 'runtime', 'qemu-system-arm.wasm'), Buffer.from([0x00, 0x61, 0x73, 0x6d]));

    activeServer = new LoopbackAssetServer({
      rendererDistDir: distDir,
      upstreamWebDir: upstreamDir,
      bundledAppsDir: appsDir,
      stockManager: stockMgr,
    });
    const base = await activeServer.start();
    expect(base.startsWith('http://127.0.0.1:')).toBe(true);

    const wasmRes = await fetch(`${base}/stock-cache/runtime/qemu-system-arm.wasm`);
    expect(wasmRes.status).toBe(200);
    expect(wasmRes.headers.get('content-type')).toBe('application/wasm');
    expect(wasmRes.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(wasmRes.headers.get('cross-origin-embedder-policy')).toBe('require-corp');
    expect(wasmRes.headers.get('cache-control')).toBe('no-store');

    const rootRes = await fetch(`${base}/`);
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers.get('cross-origin-opener-policy')).toBe('same-origin');

    // Path traversal attempt must fail safely
    const travRes = await fetch(`${base}/stock-cache/..%2f..%2fpackage.json`);
    expect([403, 404]).toContain(travRes.status);
  });
});

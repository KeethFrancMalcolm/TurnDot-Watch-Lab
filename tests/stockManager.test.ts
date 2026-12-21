import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { StockResourceManager, WP3_STOCK_FILES } from '../electron/stockManager';

const tmpDirs: string[] = [];

function makeTempDir(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'turndot-stock-test-'));
  tmpDirs.push(d);
  return d;
}

afterEach(() => {
  while (tmpDirs.length) {
    const d = tmpDirs.pop()!;
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('StockResourceManager (Offline Cache & Snapshot Safety)', () => {
  it('reports incomplete status on fresh userData dir and lists required WP3 files', () => {
    const mgr = new StockResourceManager(makeTempDir());
    const st = mgr.getStatus();
    expect(st.ready).toBe(false);
    expect(st.offlineCapable).toBe(false);
    expect(st.missingFiles.length).toBeGreaterThanOrEqual(8);
    expect(st.missingFiles).toContain('runtime/qemu-system-arm.wasm');
    expect(st.missingFiles).toContain('fixtures/nor.bin');
  });

  it('imports a valid local Watch 3 Pro folder and verifies offline readiness', async () => {
    const userDir = makeTempDir();
    const srcDir = makeTempDir();
    for (const spec of WP3_STOCK_FILES) {
      if (!spec.required) continue;
      const p = path.join(srcDir, spec.name);
      const size = spec.expectedSize ?? 256;
      fs.writeFileSync(p, Buffer.alloc(size, 0xaa));
    }

    const mgr = new StockResourceManager(userDir);
    const st = await mgr.importLocalFolder(srcDir);
    expect(st.ready).toBe(true);
    expect(st.offlineCapable).toBe(true);
    expect(st.missingFiles).toEqual([]);

    // Rejects wrong NOR size (e.g. accidental non-WP3 file)
    fs.writeFileSync(path.join(srcDir, 'nor.bin'), Buffer.alloc(128));
    await expect(mgr.importLocalFolder(srcDir)).rejects.toThrow(/expected 4194304 bytes/);
  });

  it('validates NOR/NAND snapshot dimensions before saving', async () => {
    const mgr = new StockResourceManager(makeTempDir());
    await expect(mgr.saveSnapshot('bad-nor', Buffer.alloc(10), Buffer.alloc(10))).rejects.toThrow(/Invalid Watch 3 Pro NOR size/);
    await expect(mgr.saveSnapshot('bad-nand', Buffer.alloc(0x400000), Buffer.alloc(10))).rejects.toThrow(/Invalid Watch 3 Pro NAND size/);
  });
});

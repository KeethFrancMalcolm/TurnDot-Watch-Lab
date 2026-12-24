import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  crc32,
  populateWp3AppVolume,
  validateWp3AppPackage,
} from '../src/emulator/wp3AppsStorage';
import {
  VirtualBleHciController,
  buildWeWearFrame,
  h4PacketSize,
  wewearDecrypt,
  wewearEncrypt,
} from '../src/emulator/virtualBleHci';

function createEmptyFat16Volume(): Uint8Array {
  // Minimal valid FAT16 geometry: 512 B/sector, 1 sector/cluster, 1 reserved, 2 FATs x 18 sectors,
  // 512 root entries (32 sectors), 4200 data clusters => 4269 total sectors (~2.18 MiB)
  const sector = 512;
  const reserved = 1;
  const fats = 2;
  const fatSectors = 18;
  const rootEntries = 512;
  const rootSectors = (rootEntries * 32) / sector;
  const dataClusters = 4200;
  const totalSectors = reserved + fats * fatSectors + rootSectors + dataClusters;
  const buf = new Uint8Array(totalSectors * sector);
  const dv = new DataView(buf.buffer);
  dv.setUint16(11, sector, true);
  buf[13] = 1; // sectors per cluster
  dv.setUint16(14, reserved, true);
  buf[16] = fats;
  dv.setUint16(17, rootEntries, true);
  dv.setUint16(19, totalSectors, true);
  dv.setUint16(22, fatSectors, true);
  dv.setUint16(510, 0xaa55, true);
  // FAT[0] & FAT[1] reserved entries
  const fat0 = reserved * sector;
  const fat1 = (reserved + fatSectors) * sector;
  dv.setUint16(fat0, 0xfff8, true);
  dv.setUint16(fat0 + 2, 0xffff, true);
  dv.setUint16(fat1, 0xfff8, true);
  dv.setUint16(fat1 + 2, 0xffff, true);
  return buf;
}

function makeFakeLoader(modelByte: number): Uint8Array {
  const image = new Uint8Array(128);
  image[0] = 0x70;
  image[1] = 0x47;
  const pkg = new Uint8Array(64 + image.length);
  const dv = new DataView(pkg.buffer);
  pkg.set(new TextEncoder().encode('WP2A'), 0);
  dv.setUint16(4, 1, true); // major=1
  pkg[6] = 1; // kind=1 (loader)
  pkg[7] = 3; // abi_minor=3
  pkg.set(new TextEncoder().encode('WP3Loader'), 8);
  dv.setUint32(32, 1, true); // version
  dv.setUint32(36, image.length, true);
  dv.setUint32(40, 0, true); // entry
  dv.setUint32(44, 0, true); // relocs
  pkg.set(image, 64);
  dv.setUint32(48, crc32(image), true);
  dv.setUint32(52, crc32(pkg.subarray(0, 52)), true);
  pkg[56] = modelByte;
  return pkg;
}

describe('Watch 3 Pro WP3 Apps storage & virtual BLE crypto', () => {
  it('validates the real TurnDot-0.6.0.wp2app package for Watch 3 Pro', () => {
    const pkgPath = path.resolve(__dirname, '..', 'TurnDot', 'release', 'TurnDot-0.6.0.wp2app');
    const bytes = new Uint8Array(fs.readFileSync(pkgPath));
    const parsed = validateWp3AppPackage(bytes, 0);
    expect(parsed.name).toBe('TurnDot');
    expect(parsed.version).toBe(600);
    expect(parsed.abiMinor).toBe(3);
    expect(parsed.imageSize).toBe(48648);
  });

  it('enforces Watch 3 Pro loader model byte (2) and rejects Watch Pro 2 loader (0)', () => {
    const wp3Loader = makeFakeLoader(2);
    expect(validateWp3AppPackage(wp3Loader, 1).loaderModelByte).toBe(2);

    const wp2Loader = makeFakeLoader(0);
    expect(() => validateWp3AppPackage(wp2Loader, 1)).toThrow(/non-WP3/i);
  });

  it('populates a clean FAT16 volume with /WP2APPS/{L.pkg, 0.pkg} intact', () => {
    const vol = createEmptyFat16Volume();
    const loader = makeFakeLoader(2);
    const turnDotPath = path.resolve(__dirname, '..', 'TurnDot', 'release', 'TurnDot-0.6.0.wp2app');
    const turnDot = new Uint8Array(fs.readFileSync(turnDotPath));

    const populated = populateWp3AppVolume(vol, [
      { name: 'L.pkg', bytes: loader },
      { name: '0.pkg', bytes: turnDot },
    ]);

    // Check WP2APPS directory entry in root
    const rootStart = (1 + 2 * 18) * 512;
    const dirName = new TextDecoder().decode(populated.subarray(rootStart, rootStart + 11));
    expect(dirName).toBe('WP2APPS    ');
    expect(populated[rootStart + 11]).toBe(0x10);

    // Re-running on already populated volume must fail cleanly
    expect(() =>
      populateWp3AppVolume(populated, [{ name: 'L.pkg', bytes: loader }])
    ).toThrow(/already exists/i);
  });

  it('seals and opens WeWear K-channel frames with AES-128-CBC + CRC32', async () => {
    const key = new Uint8Array(16);
    for (let i = 0; i < 16; i++) key[i] = (i * 17 + 3) & 0xff;
    const payload = new TextEncoder().encode('TD1|DRIVE|LEFT|450|m|19:05|Duplication Rd');

    const cipher = await wewearEncrypt(key, payload);
    expect(cipher.length % 16).toBe(0);
    const plain = await wewearDecrypt(key, cipher);
    expect(plain).toEqual(payload);

    const framed = await buildWeWearFrame(0xffff, 0x90a5, payload, key);
    expect(framed[0]).toBe(0xf5);
    expect((framed[3] << 8) | framed[4]).toBe(0xffff);
    expect((framed[9] << 8) | framed[10]).toBe(0x90a5);
    expect(framed.length).toBe(11 + cipher.length);
  });

  it('computes H4 packet lengths accurately for commands, ACL, and events', () => {
    expect(h4PacketSize(new Uint8Array([0x01, 0x03, 0x0c, 0x00]))).toBe(4);
    expect(h4PacketSize(new Uint8Array([0x04, 0x0e, 0x04, 0x01, 0x03, 0x0c, 0x00]))).toBe(7);
    expect(h4PacketSize(new Uint8Array([0x02, 0x40, 0x20, 0x07, 0x00]))).toBe(12);
    expect(h4PacketSize(new Uint8Array([0x99]))).toBe(-1);
  });

  it('VirtualBleHciController emits exact-length H4 Command Complete events without trailing bytes', () => {
    const statuses: string[] = [];
    const ctrl = new VirtualBleHciController({
      onStatus: (s) => statuses.push(s.state),
      onLog: () => {},
      onAppEvent: () => {},
    });
    class TestErrno extends Error {
      constructor(public errno: number) {
        super(`errno:${errno}`);
      }
    }
    const inOps = ctrl.createInDeviceOps(TestErrno);
    // Feed HCI Reset (0x0C03) from watch
    ctrl.onWatchH4Bytes(new Uint8Array([0x01, 0x03, 0x0c, 0x00]));
    expect(inOps.poll()).toBe(1);
    const out = new Uint8Array(64);
    const n = inOps.read({}, out, 0, 64);
    const pkt = out.subarray(0, n);
    expect(pkt[0]).toBe(0x04);
    expect(pkt[1]).toBe(0x0e);
    expect(h4PacketSize(pkt)).toBe(n); // Exact length — no stray trailing byte!
    expect(n).toBe(7);
    expect(statuses).toContain('hci_ready');
    ctrl.dispose();
  });
});

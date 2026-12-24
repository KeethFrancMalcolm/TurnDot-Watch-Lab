/**
 * Watch 3 Pro (D399 / jx402_08) WP3 Apps NAND FAT16 & NOR staging module.
 *
 * Derived directly from upstream fmctools/cmf-watch-utils
 * (commit d64b763f226ff96d052d0ef83112d7234d69f875, AGPL-3.0):
 *   - emulator/web/app-storage.mjs
 *   - emulator/web/boot-image.mjs
 *
 * Strictly enforces Watch 3 Pro (wp3) target verification and never substitutes
 * Watch Pro 2 loaders, firmware, or NAND layouts.
 */

const HEADER_BYTES = 0x200;
export const WP3_NOR_BYTES = 0x400000;
export const WP3_APP_OFFSET = 0x24000;
export const WP3_APP_MAX_BYTES = 0x34b000;
export const WP3_SDFS_OFFSET = 0x3d3000;
export const WP3_SDFS_MAX_BYTES = 0x10000;
export const WP3_NAND_PAGES = 131072;
export const WP3_NAND_PAGE_BYTES = 2112;
export const WP3_NAND_BYTES = WP3_NAND_PAGE_BYTES * WP3_NAND_PAGES;

const textDecoder = new TextDecoder();
const textEncoder = new TextEncoder();

function dataView(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function sum32(bytes: Uint8Array, start: number, end: number): number {
  const view = dataView(bytes);
  let sum = 0;
  for (let offset = start; offset < end; offset += 4) {
    sum = (sum + view.getUint32(offset, true)) >>> 0;
  }
  return sum;
}

function validateWidgetIcons(trailer: Uint8Array): void {
  if (trailer.length < 12) throw new Error('Widget icon trailer is truncated.');
  const view = dataView(trailer);
  const count = trailer[5];
  if (
    textDecoder.decode(trailer.subarray(0, 4)) !== 'WP2W' ||
    trailer[4] !== 1 ||
    count < 1 ||
    count > 16 ||
    trailer[6] !== 40 ||
    trailer[7] !== 0 ||
    trailer.length !== 12 + count * 40 * 40 * 3 ||
    crc32(trailer.subarray(12)) !== view.getUint32(8, true)
  ) {
    throw new Error('Invalid widget icon trailer.');
  }
}

export interface ValidatedWp2Package {
  kind: number;
  abiMinor: number;
  name: string;
  version: number;
  imageSize: number;
  entry: number;
  relocations: number;
  loaderModelByte: number;
  bytes: Uint8Array;
}

/**
 * Validates a `.wp2app` package for Watch 3 Pro (`model = 'wp3'`).
 * - `kind = 1` (App Loader): requires header byte 56 === 2 (WP3).
 * - `kind = 0` (App): validates WP2A header, CRC32, relocations, and optional WP2W trailer.
 */
export function validateWp3AppPackage(bytes: Uint8Array, kind: 0 | 1 = 0): ValidatedWp2Package {
  if (bytes.length < 64) throw new Error('App package is truncated.');
  const view = dataView(bytes);
  const size = view.getUint32(36, true);
  const entry = view.getUint32(40, true);
  const relocations = view.getUint32(44, true);
  const bodyEnd = 64 + size + relocations * 4;
  const expectedModelByte = kind === 1 ? 2 : 0;

  if (
    textDecoder.decode(bytes.subarray(0, 4)) !== 'WP2A' ||
    view.getUint16(4, true) !== 1 ||
    bytes[6] !== kind ||
    bytes[7] > 3 ||
    !size ||
    size > 131072 ||
    entry >= size ||
    relocations > Math.floor(size / 4) ||
    bytes.length < bodyEnd ||
    (kind !== 0 && bytes.length !== bodyEnd) ||
    bytes[56] !== expectedModelByte ||
    bytes.subarray(57, 64).some(Boolean) ||
    crc32(bytes.subarray(0, 52)) !== view.getUint32(52, true) ||
    crc32(bytes.subarray(64, bodyEnd)) !== view.getUint32(48, true)
  ) {
    throw new Error(
      kind === 1
        ? 'Invalid or non-WP3 App Loader package (Watch 3 Pro requires WP3 loader byte = 2).'
        : 'Invalid or corrupted .wp2app package.'
    );
  }

  let previous = -1;
  for (let index = 0; index < relocations; index++) {
    const offset = view.getUint32(64 + size + index * 4, true);
    if (offset <= previous || offset + 4 > size) {
      throw new Error('Invalid app relocation table.');
    }
    previous = offset;
  }
  if (bytes.length > bodyEnd) {
    validateWidgetIcons(bytes.subarray(bodyEnd));
  }

  // If app declares a WP2F feature record, verify Watch 3 Pro (bit 1 = 0x02) is supported
  if (kind === 0) {
    const image = bytes.subarray(64, 64 + size);
    const hasIcon =
      image.length >= 16 &&
      image[0] === 0x57 &&
      image[1] === 0x50 &&
      image[2] === 0x32 &&
      image[3] === 0x49; // WP2I or check WP2F anywhere in prefix
    const featOffset = hasIcon ? 12 + 96 * 96 * 3 : 0;
    for (const probe of [featOffset, 0, 12 + 96 * 96 * 3]) {
      if (
        probe + 6 <= image.length &&
        image[probe] === 0x57 &&
        image[probe + 1] === 0x50 &&
        image[probe + 2] === 0x32 &&
        image[probe + 3] === 0x46
      ) {
        const modelMask = image[probe + 5];
        if (modelMask !== 0 && (modelMask & 0x02) === 0) {
          throw new Error('This .wp2app declares Watch Pro 2 only and is incompatible with Watch 3 Pro.');
        }
        break;
      }
    }
  }

  const rawName = bytes.subarray(8, 32);
  const zeroIdx = rawName.indexOf(0);
  const name = textDecoder.decode(zeroIdx >= 0 ? rawName.subarray(0, zeroIdx) : rawName);

  return {
    kind,
    abiMinor: bytes[7],
    name,
    version: view.getUint32(32, true),
    imageSize: size,
    entry,
    relocations,
    loaderModelByte: bytes[56],
    bytes,
  };
}

/**
 * Validates a Watch 3 Pro ACTH application binary.
 */
export function validateWp3Application(bytes: Uint8Array): void {
  if (bytes.length < HEADER_BYTES + 8 || bytes.length > WP3_APP_MAX_BYTES) {
    throw new Error('Watch 3 Pro application size does not fit NOR partition.');
  }
  const view = dataView(bytes);
  const sp = view.getUint32(HEADER_BYTES, true);
  const reset = view.getUint32(HEADER_BYTES + 4, true);
  if (
    textDecoder.decode(bytes.subarray(0, 8)) !== 'ACTHHTCA' ||
    sp < 0x2ff00000 ||
    sp >= 0x30000000 ||
    !(reset & 1) ||
    reset < 0x10000200 ||
    reset >= 0x10000000 + bytes.length
  ) {
    throw new Error('Expected a valid Watch 3 Pro ACTH application with Cortex-M33 boot vectors.');
  }
}

/**
 * Preserves the Watch 3 Pro preview fixture's launcher/display hooks when staging
 * a compatible WP3 Apps patched firmware (1.0.1.77-wp3.2) onto stock NOR fixtures,
 * and recalculates the ACTH payload & header checksums.
 */
export function applyWp3AppsPreview(app: Uint8Array, stockNor: Uint8Array): Uint8Array {
  validateWp3Application(app);
  if (stockNor.length !== WP3_NOR_BYTES) {
    throw new Error(`Invalid Watch 3 Pro stock NOR size: ${stockNor.length}`);
  }
  const view = dataView(app);
  const end = HEADER_BYTES + view.getUint32(24, true);
  if (end > app.length || end < 0x155b4e || end % 4) {
    throw new Error('Invalid WP3 Apps patched firmware ACTH bounds.');
  }
  const result = app.slice();
  const fields = dataView(result);
  const patches: Array<[number, number[], number[]]> = [
    [0x45154, [0x10, 0xb5, 0x58, 0x20, 0x81, 0xf1, 0xb3, 0xfe], [0xdf, 0xf8, 0x00, 0xf0, 0x81, 0x7f, 0x00, 0x00]],
    [0x155b4a, [0x02, 0xfb, 0x00, 0xf4], [0x6f, 0xf0, 0x00, 0x04]],
  ];
  for (const [at, original, preview] of patches) {
    const appMatchesOriginal = original.every((v, i) => app[at + i] === v);
    const appAlreadyPatched = preview.every((v, i) => app[at + i] === v);
    const norMatchesPreview = preview.every((v, i) => stockNor[WP3_APP_OFFSET + at + i] === v);
    if (!norMatchesPreview) {
      throw new Error('Stock Watch 3 Pro NOR fixture does not carry expected preview hooks.');
    }
    if (!appMatchesOriginal && !appAlreadyPatched) {
      throw new Error('Patched WP3 firmware bytes at preview hook offsets do not match Watch 3 Pro 1.0.1.77.');
    }
    result.set(preview, at);
  }
  fields.setUint32(28, (0xffffffff - sum32(result, HEADER_BYTES, end)) >>> 0, true);
  fields.setUint32(32, 0, true);
  fields.setUint32(32, (0xffffffff - sum32(result, 0, HEADER_BYTES)) >>> 0, true);
  return result;
}

/**
 * Stages a patched Watch 3 Pro ACTH app (and optional companion SDFS) into a copy of NOR.
 */
export function stageWp3Nor(stockNor: Uint8Array, patchedApp: Uint8Array, patchedSdfs?: Uint8Array): Uint8Array {
  if (stockNor.length !== WP3_NOR_BYTES) {
    throw new Error(`Invalid Watch 3 Pro NOR size: ${stockNor.length}`);
  }
  const previewApp = applyWp3AppsPreview(patchedApp, stockNor);
  const nor = stockNor.slice();
  nor.fill(0xff, WP3_APP_OFFSET, WP3_APP_OFFSET + WP3_APP_MAX_BYTES);
  nor.set(previewApp, WP3_APP_OFFSET);
  if (patchedSdfs) {
    if (patchedSdfs.length === 0 || patchedSdfs.length > WP3_SDFS_MAX_BYTES) {
      throw new Error(`Invalid Watch 3 Pro SDFS size: ${patchedSdfs.length}`);
    }
    nor.fill(0xff, WP3_SDFS_OFFSET, WP3_SDFS_OFFSET + WP3_SDFS_MAX_BYTES);
    nor.set(patchedSdfs, WP3_SDFS_OFFSET);
  }
  return nor;
}

/**
 * Locates the Watch 3 Pro FAT16 udisk logical blocks (OOB logical tags 1760..2007, 248 blocks = 31 MiB)
 * inside a raw 264 MiB Watch 3 Pro NAND image.
 */
export function mapWp3AppVolume(nand: Uint8Array): number[] {
  const first = 1760;
  const end = first + 248;
  if (nand.length !== WP3_NAND_BYTES) {
    throw new Error(`Expected Watch 3 Pro raw NAND (${WP3_NAND_BYTES} bytes), got ${nand.length}.`);
  }
  const view = dataView(nand);
  const blocks = new Map<number, number>();
  for (let offset = 0; offset < nand.length; offset += WP3_NAND_PAGE_BYTES * 64) {
    const tag = offset + 2048;
    const marker = view.getUint32(tag, true);
    const logical = view.getUint16(tag + 6, true);
    if (((marker & 0xff00ffff) >>> 0) !== 0xff00ffff || view.getUint16(tag + 4, true) || logical < first || logical >= end) {
      continue;
    }
    if (blocks.has(logical)) throw new Error('Ambiguous Watch 3 Pro app-storage NAND mapping.');
    blocks.set(logical, offset);
  }
  const pages: number[] = [];
  for (let logical = first; logical < end; logical++) {
    const blockOff = blocks.get(logical);
    if (blockOff === undefined) {
      throw new Error('Watch 3 Pro NAND fixture is missing app-storage logical blocks.');
    }
    for (let page = 0; page < 64; page++) {
      const offset = blockOff + page * WP3_NAND_PAGE_BYTES;
      if (
        page &&
        (((view.getUint32(offset + 2048, true) & 0xff00ffff) >>> 0) !== 0x5500ffff ||
          view.getUint16(offset + 2052, true) !== page ||
          view.getUint16(offset + 2054, true) !== logical)
      ) {
        throw new Error('Unsupported Watch 3 Pro app-storage page mapping.');
      }
      pages.push(offset);
    }
  }
  return pages;
}

export interface StagedAppPackage {
  name: string; // 'L.pkg' or '0.pkg'..'7.pkg'
  bytes: Uint8Array;
}

/**
 * Populates a clean Watch 3 Pro FAT16 udisk volume with `/WP2APPS/{L.pkg, 0.pkg..7.pkg}`.
 */
export function populateWp3AppVolume(input: Uint8Array, packages: StagedAppPackage[]): Uint8Array {
  const bytes = input.slice();
  const data = dataView(bytes);
  if (bytes.length < 512 || data.getUint16(510, true) !== 0xaa55) {
    throw new Error('Invalid FAT volume boot sector.');
  }
  const sector = data.getUint16(11, true);
  const clusterSectors = bytes[13];
  const reserved = data.getUint16(14, true);
  const fats = bytes[16];
  const rootEntries = data.getUint16(17, true);
  const total = data.getUint16(19, true) || data.getUint32(32, true);
  const fatSectors = data.getUint16(22, true);

  if (
    sector !== 512 ||
    !clusterSectors ||
    (clusterSectors & (clusterSectors - 1)) !== 0 ||
    !reserved ||
    !fats ||
    fats > 2 ||
    !rootEntries ||
    !fatSectors ||
    total * sector !== bytes.length
  ) {
    throw new Error('Unsupported FAT16 geometry in Watch 3 Pro NAND.');
  }

  const rootStart = (reserved + fats * fatSectors) * sector;
  const firstData = rootStart + Math.ceil((rootEntries * 32) / sector) * sector;
  const clusterSize = clusterSectors * sector;
  const clusters = Math.floor((bytes.length - firstData) / clusterSize);
  if (clusters < 4085 || clusters >= 65525 || (clusters + 2) * 2 > fatSectors * sector) {
    throw new Error('Expected a FAT16 app-storage volume.');
  }

  const fatStart = reserved * sector;
  const fat = (index: number) => data.getUint16(fatStart + index * 2, true);
  const setFat = (index: number, value: number) => {
    for (let copy = 0; copy < fats; copy++) {
      data.setUint16(fatStart + copy * fatSectors * sector + index * 2, value, true);
    }
  };
  const clusterOffset = (index: number) => firstData + (index - 2) * clusterSize;

  const allocate = (size: number): number[] => {
    const needed = Math.max(1, Math.ceil(size / clusterSize));
    const chain: number[] = [];
    for (let i = 2; i < clusters + 2 && chain.length < needed; i++) {
      if (!fat(i)) chain.push(i);
    }
    if (chain.length !== needed) throw new Error('Not enough free Watch 3 Pro app storage.');
    chain.forEach((item, index) => {
      setFat(item, chain[index + 1] ?? 0xffff);
      bytes.fill(0, clusterOffset(item), clusterOffset(item) + clusterSize);
    });
    return chain;
  };

  const writeDirEntry = (offset: number, shortName: string, attributes: number, cluster: number, size: number) => {
    bytes.fill(0, offset, offset + 32);
    bytes.set(textEncoder.encode(shortName), offset);
    bytes[offset + 11] = attributes;
    data.setUint16(offset + 26, cluster, true);
    data.setUint32(offset + 28, size, true);
  };

  let rootSlot: number | undefined;
  for (let i = 0; i < rootEntries; i++) {
    const offset = rootStart + i * 32;
    if (textDecoder.decode(bytes.subarray(offset, offset + 11)) === 'WP2APPS    ') {
      throw new Error('WP2APPS directory already exists in NAND; start from clean stock NAND defaults.');
    }
    if (rootSlot === undefined && (bytes[offset] === 0 || bytes[offset] === 0xe5)) {
      rootSlot = offset;
    }
  }
  if (rootSlot === undefined) throw new Error('FAT16 root directory is full.');
  if (!packages.length || packages.length > 9) {
    throw new Error('Expected a WP3 App Loader and at most eight apps.');
  }

  const seenNames = new Set<string>();
  for (const pkg of packages) {
    if (!/^[L0-7]\.pkg$/.test(pkg.name) || seenNames.has(pkg.name) || !pkg.bytes.length) {
      throw new Error(`Invalid WP2APPS filename: ${pkg.name}`);
    }
    seenNames.add(pkg.name);
  }

  const directoryCluster = allocate(clusterSize)[0];
  writeDirEntry(rootSlot, 'WP2APPS    ', 0x10, directoryCluster, 0);
  const directoryOffset = clusterOffset(directoryCluster);
  writeDirEntry(directoryOffset, '.          ', 0x10, directoryCluster, 0);
  writeDirEntry(directoryOffset + 32, '..         ', 0x10, 0, 0);

  packages.forEach(({ name, bytes: payload }, index) => {
    const chain = allocate(payload.length);
    chain.forEach((cluster, part) => {
      bytes.set(payload.subarray(part * clusterSize, (part + 1) * clusterSize), clusterOffset(cluster));
    });
    writeDirEntry(directoryOffset + (index + 2) * 32, `${name[0]}       PKG`, 0x20, chain[0], payload.length);
  });

  return bytes;
}

/**
 * Installs validated WP3 App Loader (`L.pkg`) + apps (`0.pkg..7.pkg`) into a raw Watch 3 Pro NAND image in-place.
 */
export function installWp3AppFilesInPlace(nand: Uint8Array, packages: StagedAppPackage[]): void {
  const pages = mapWp3AppVolume(nand);
  const volume = new Uint8Array(pages.length * 2048);
  for (let index = 0; index < pages.length; index++) {
    const offset = pages[index];
    volume.set(nand.subarray(offset, offset + 2048), index * 2048);
  }
  const populated = populateWp3AppVolume(volume, packages);
  for (let index = 0; index < pages.length; index++) {
    const offset = pages[index];
    nand.set(populated.subarray(index * 2048, (index + 1) * 2048), offset);
  }
}

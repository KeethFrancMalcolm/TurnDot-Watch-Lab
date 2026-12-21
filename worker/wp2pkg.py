"""Standalone .wp2app package and 96x96 CF5 icon parser.

Derived from fmctools/cmf-watch-sdk (MIT License, Copyright (c) 2026 Egor Kolesnikov),
revision 9545666ffc720017b4baa66c7fb672df612a4de6.
"""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import struct
import zlib

HEADER = struct.Struct("<4sHBB24sIIIIII8s")
HEADER_CRC_SPAN = 0x34
HEADER_SIZE = HEADER.size
MAGIC = b"WP2A"
ABI = 1
KIND_APP = 0
KIND_LOADER = 1
KIND_SHELL = 2
KIND_WASM = 3
KIND_NAMES = {
    KIND_APP: "application",
    KIND_LOADER: "loader",
    KIND_SHELL: "shell",
    KIND_WASM: "wasm",
}
APP_SIZE = 0x20000
LOADER_SIZE = 0x20000
SHELL_SIZE = 0x400000
NAME_BYTES = 23
LOADER_MODELS = {"wp2": 0, "wp3": 2}
APP_MODELS = {"wp2": 1, "wp3": 2}
WIDGET, PAGE = 1, 2

ICON_DESC = struct.Struct("<4sBBHHHI")
ICON_MAGIC = b"WP2I"
ICON_VERSION = 1
ICON_CF_TRUE_COLOR_ALPHA = 5
ICON_SIDE = 96

TRAILER = struct.Struct("<4sBBBBI")
TRAILER_MAGIC = b"WP2W"
WIDGET_ICON_SIDE = 40
WIDGET_ICON_BYTES = WIDGET_ICON_SIDE * WIDGET_ICON_SIDE * 3
WIDGET_ICONS_MAX = 16


@dataclass(frozen=True)
class Package:
    kind: int
    abi: int
    abi_minor: int
    name: str
    version: int
    entry: int
    image: bytes
    relocs: tuple[int, ...]
    widget_icons: tuple[bytes, ...] = ()
    model: str = "wp2"


def parse_icon(image: bytes) -> tuple[int, int, bytes] | None:
    if image[:4] != ICON_MAGIC:
        return None
    if len(image) < ICON_DESC.size:
        raise ValueError("icon descriptor is truncated")
    _, version, cf, w, h, reserved, size = ICON_DESC.unpack_from(image)
    if (version, cf, reserved) != (ICON_VERSION, ICON_CF_TRUE_COLOR_ALPHA, 0):
        raise ValueError(f"unsupported icon (version {version}, cf {cf})")
    if (w, h) != (ICON_SIDE, ICON_SIDE) or size != w * h * 3:
        raise ValueError(f"icon must be {ICON_SIDE}x{ICON_SIDE} with {ICON_SIDE * ICON_SIDE * 3} pixel bytes")
    if ICON_DESC.size + size > len(image):
        raise ValueError("icon pixels run past the image")
    return w, h, image[ICON_DESC.size : ICON_DESC.size + size]


def icon_cf5_to_rgba(w: int, h: int, cf5: bytes) -> bytes:
    """Convert LVGL CF5 (RGB565 LE + A8) pixels to RGBA8888."""
    out = bytearray(w * h * 4)
    for i in range(w * h):
        rgb565, alpha = struct.unpack_from("<HB", cf5, i * 3)
        r = (rgb565 >> 11) & 31
        g = (rgb565 >> 5) & 63
        b = rgb565 & 31
        out[i * 4] = (r << 3) | (r >> 2)
        out[i * 4 + 1] = (g << 2) | (g >> 4)
        out[i * 4 + 2] = (b << 3) | (b >> 2)
        out[i * 4 + 3] = alpha
    return bytes(out)


def encode_png_rgba(w: int, h: int, rgba: bytes) -> bytes:
    """Minimal uncompressed-filter PNG encoder for RGBA8888 icons."""
    def chunk(tag: bytes, payload: bytes) -> bytes:
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)

    rows = bytearray()
    stride = w * 4
    for y in range(h):
        rows.append(0)
        rows.extend(rgba[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(rows), 6)) + chunk(b"IEND", b"")


def read_png_rgba(data: bytes) -> tuple[int, int, bytes]:
    """Decode 8-bit non-interlaced PNG (gray, RGB, RGBA) into (w, h, rgba)."""
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    pos, idat = 8, bytearray()
    w = h = 0
    color = None
    while pos < len(data):
        n, kind = struct.unpack_from(">I4s", data, pos)
        body = data[pos + 8 : pos + 8 + n]
        if kind == b"IHDR":
            w, h, depth, color, _, _, interlace = struct.unpack(">IIBBBBB", body)
            if depth != 8 or interlace != 0:
                raise ValueError("PNG must be 8-bit non-interlaced")
        elif kind == b"IDAT":
            idat.extend(body)
        pos += 12 + n
    if color not in (2, 6):
        raise ValueError(f"unsupported PNG color type {color}")
    channels = 3 if color == 2 else 4
    raw = zlib.decompress(bytes(idat))
    stride = w * channels
    out = bytearray()
    prev = bytearray(stride)
    for y in range(h):
        f = raw[y * (stride + 1)]
        line = bytearray(raw[y * (stride + 1) + 1 : (y + 1) * (stride + 1)])
        for i in range(stride):
            a = line[i - channels] if i >= channels else 0
            b = prev[i]
            c = prev[i - channels] if i >= channels else 0
            if f == 1:
                line[i] = (line[i] + a) & 0xFF
            elif f == 2:
                line[i] = (line[i] + b) & 0xFF
            elif f == 3:
                line[i] = (line[i] + (a + b) // 2) & 0xFF
            elif f == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 0xFF
            elif f != 0:
                raise ValueError(f"bad PNG filter {f}")
        out.extend(line)
        prev = line
    if color == 6:
        return w, h, bytes(out)
    rgba = bytearray(w * h * 4)
    for i in range(w * h):
        rgba[i * 4 : i * 4 + 3] = out[i * 3 : i * 3 + 3]
        rgba[i * 4 + 3] = 255
    return w, h, bytes(rgba)


def _declared(image: bytes, byte: int) -> int:
    at = 0
    if parse_icon(image) is not None:
        at = ICON_DESC.size + ICON_SIDE * ICON_SIDE * 3
    rec = image[at : at + 8]
    return rec[byte] if rec[:4] == b"WP2F" and len(rec) > byte else 0


def features(image: bytes) -> list[str]:
    flags = _declared(image, 4)
    return [name for bit, name in ((WIDGET, "widget"), (PAGE, "page")) if flags & bit]


def models(image: bytes) -> list[str]:
    bits = _declared(image, 5)
    return [name for name, bit in APP_MODELS.items() if not bits or bits & bit]


def parse_trailer(data: bytes) -> tuple[bytes, ...]:
    if len(data) < TRAILER.size:
        raise ValueError("widget icon trailer is truncated")
    magic, version, count, side, zero, crc = TRAILER.unpack_from(data)
    if (magic, version, side, zero) != (TRAILER_MAGIC, 1, WIDGET_ICON_SIDE, 0) or not 1 <= count <= WIDGET_ICONS_MAX:
        raise ValueError("bad widget icon trailer head")
    px = data[TRAILER.size :]
    if len(px) != count * WIDGET_ICON_BYTES:
        raise ValueError(f"widget icon trailer has {len(px)} pixel bytes for {count} icons")
    if (zlib.crc32(px) & 0xFFFFFFFF) != crc:
        raise ValueError("widget icon trailer CRC mismatch")
    return tuple(px[i : i + WIDGET_ICON_BYTES] for i in range(0, len(px), WIDGET_ICON_BYTES))


def parse(data: bytes) -> Package:
    if len(data) < HEADER_SIZE:
        raise ValueError("package is shorter than its 64-byte header")
    magic, abi, kind, abi_minor, raw_name, version, size, entry, count, crc, header_crc, reserved = HEADER.unpack_from(
        data
    )
    if magic != MAGIC:
        raise ValueError("not a WP2A application package")
    if (zlib.crc32(data[:HEADER_CRC_SPAN]) & 0xFFFFFFFF) != header_crc:
        raise ValueError("header CRC32 mismatch")
    if any(reserved[1:]) or reserved[0] not in LOADER_MODELS.values() or (reserved[0] and kind != KIND_LOADER):
        raise ValueError("reserved header bytes are not zero")
    if abi != ABI:
        raise ValueError(f"unsupported ABI major {abi}")
    end = HEADER_SIZE + size + 4 * count
    if len(data) < end or (len(data) > end and kind != KIND_APP):
        raise ValueError(
            f"header declares {size} image bytes and {count} relocations, package has {len(data) - HEADER_SIZE} bytes"
        )
    widget_icons = parse_trailer(data[end:]) if len(data) > end else ()
    body = data[HEADER_SIZE:end]
    if (zlib.crc32(body) & 0xFFFFFFFF) != crc:
        raise ValueError("image/relocation CRC32 mismatch")
    image = body[:size]
    relocs = struct.unpack(f"<{count}I", body[size:])
    encoded = raw_name.rstrip(b"\0")
    if not 1 <= len(encoded) <= NAME_BYTES:
        raise ValueError(f"invalid name length {len(encoded)}")
    name = encoded.decode("utf-8")
    if kind not in KIND_NAMES:
        raise ValueError(f"unknown package kind {kind}")
    limit = {KIND_APP: APP_SIZE, KIND_LOADER: LOADER_SIZE, KIND_SHELL: SHELL_SIZE, KIND_WASM: APP_SIZE}[kind]
    if len(image) > limit:
        raise ValueError(f"loaded image is {len(image)} bytes (limit {limit})")
    if not 0 <= entry < len(image):
        raise ValueError(f"entry {entry:#x} is outside the {len(image)}-byte image")
    previous = -1
    for off in relocs:
        if off <= previous or off + 4 > len(image):
            raise ValueError(f"relocation {off:#x} is out of order or outside image")
        previous = off
    if kind == KIND_APP:
        parse_icon(image)
    model = next(m for m, b in LOADER_MODELS.items() if b == reserved[0])
    return Package(kind, abi, abi_minor, name, version, entry, image, relocs, widget_icons, model)


def inspect_package(raw: bytes) -> dict:
    sha = hashlib.sha256(raw).hexdigest()
    issues: list[str] = []
    try:
        pkg = parse(raw)
    except Exception as exc:
        return {
            "valid": False,
            "compatible_wp3": False,
            "sha256": sha,
            "bytes": len(raw),
            "issues": [str(exc)],
        }
    target_models = models(pkg.image) if pkg.kind == KIND_APP else [pkg.model]
    if pkg.kind != KIND_APP:
        issues.append(f"Package kind is '{KIND_NAMES.get(pkg.kind, pkg.kind)}', expected 'application'")
    if "wp3" not in target_models:
        issues.append(f"Target models {target_models} do not include Watch 3 Pro ('wp3'). Never substitute WP2 binaries.")
    icon_b64 = None
    icon_dim = None
    try:
        ic = parse_icon(pkg.image)
        if ic is not None:
            w, h, cf5 = ic
            import base64
            png_bytes = encode_png_rgba(w, h, icon_cf5_to_rgba(w, h, cf5))
            icon_b64 = base64.b64encode(png_bytes).decode("ascii")
            icon_dim = f"{w}x{h}"
    except Exception as exc:
        issues.append(f"Icon decode error: {exc}")

    return {
        "valid": True,
        "compatible_wp3": pkg.kind == KIND_APP and "wp3" in target_models and len(issues) == 0,
        "name": pkg.name,
        "version": pkg.version,
        "kind": KIND_NAMES.get(pkg.kind, str(pkg.kind)),
        "abi": f"{pkg.abi}.{pkg.abi_minor}",
        "abi_major": pkg.abi,
        "abi_minor": pkg.abi_minor,
        "models": target_models,
        "features": features(pkg.image) if pkg.kind == KIND_APP else [],
        "entry": pkg.entry,
        "relocations": len(pkg.relocs),
        "bytes": len(raw),
        "loaded_bytes": len(pkg.image),
        "limit_bytes": APP_SIZE,
        "sha256": sha,
        "icon": icon_dim,
        "icon_png_b64": icon_b64,
        "issues": issues,
    }

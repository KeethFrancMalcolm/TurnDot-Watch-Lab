"""Generate crisp multi-resolution Windows .ico and PNG icon for TurnDot Watch Lab."""

from __future__ import annotations

import math
from pathlib import Path
import struct
import zlib

ROOT = Path(__file__).resolve().parents[1]
BUILD_DIR = ROOT / "build"


def encode_png(size: int, rgba: bytes) -> bytes:
    def chunk(tag: bytes, payload: bytes) -> bytes:
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)

    rows = bytearray()
    stride = size * 4
    for y in range(size):
        rows.append(0)
        rows.extend(rgba[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + chunk(b"IEND", b"")


def render_icon(size: int) -> bytes:
    buf = bytearray(size * size * 4)
    cx = (size - 1) / 2.0
    cy = (size - 1) / 2.0
    r_outer = size * 0.47
    r_bezel = size * 0.415
    r_screen = size * 0.375
    r_ring = size * 0.315

    def blend(idx: int, r: int, g: int, b: int, a: float) -> None:
        if a <= 0:
            return
        a = min(1.0, max(0.0, a))
        da = buf[idx + 3] / 255.0
        oa = a + da * (1.0 - a)
        if oa <= 0:
            return
        buf[idx] = int((r * a + buf[idx] * da * (1.0 - a)) / oa)
        buf[idx + 1] = int((g * a + buf[idx + 1] * da * (1.0 - a)) / oa)
        buf[idx + 2] = int((b * a + buf[idx + 2] * da * (1.0 - a)) / oa)
        buf[idx + 3] = int(oa * 255)

    for y in range(size):
        for x in range(size):
            dx = x - cx
            dy = y - cy
            d = math.hypot(dx, dy)
            idx = (y * size + x) * 4

            # Rounded dark graphite tile background
            rad_box = size * 0.22
            bx = max(0.0, abs(dx) - (size * 0.48 - rad_box))
            by = max(0.0, abs(dy) - (size * 0.48 - rad_box))
            bd = math.hypot(bx, by) - rad_box
            if bd < 1.0:
                aa = max(0.0, min(1.0, 1.0 - bd))
                blend(idx, 13, 14, 16, aa)

            # Metallic silver watch bezel
            if d < r_outer + 1.0:
                aa = max(0.0, min(1.0, r_outer + 0.5 - d))
                angle = math.atan2(dy, dx)
                shade = int(175 + 58 * math.cos(angle + 0.7))
                blend(idx, shade, shade + 2, min(255, shade + 5), aa)

            # Inner chamfer dark rim
            if d < r_bezel + 1.0:
                aa = max(0.0, min(1.0, r_bezel + 0.5 - d))
                blend(idx, 20, 22, 25, aa)

            # Pure black OLED watch screen
            if d < r_screen + 1.0:
                aa = max(0.0, min(1.0, r_screen + 0.5 - d))
                blend(idx, 5, 5, 7, aa)

    # Orange-red progress arc dots around screen perimeter (Nothing dot-matrix aesthetic)
    dot_r = max(1.1, size * 0.022)
    for k in range(20):
        ang = -math.pi * 0.75 + (k / 19.0) * (math.pi * 1.5)
        px = cx + math.cos(ang) * r_ring
        py = cy + math.sin(ang) * r_ring
        active = k < 14
        col = (255, 84, 46) if active else (58, 60, 66)
        x0 = max(0, int(px - dot_r - 2))
        x1 = min(size - 1, int(px + dot_r + 2))
        y0 = max(0, int(py - dot_r - 2))
        y1 = min(size - 1, int(py + dot_r + 2))
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                dd = math.hypot(x - px, y - py)
                if dd < dot_r + 1.0:
                    blend((y * size + x) * 4, col[0], col[1], col[2], max(0.0, min(1.0, dot_r + 0.5 - dd)))

    # Crisp TurnDot right-turn arrow in off-white (#F5F5F2) + accent dot (#FF542E)
    def draw_disc(px: float, py: float, rr: float, col: tuple[int, int, int]) -> None:
        x0 = max(0, int(px - rr - 2))
        x1 = min(size - 1, int(px + rr + 2))
        y0 = max(0, int(py - rr - 2))
        y1 = min(size - 1, int(py + rr + 2))
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                dd = math.hypot(x - px, y - py)
                if dd < rr + 1.0:
                    blend((y * size + x) * 4, col[0], col[1], col[2], max(0.0, min(1.0, rr + 0.5 - dd)))

    def draw_capsule(x1: float, y1: float, x2: float, y2: float, rr: float, col: tuple[int, int, int]) -> None:
        lx, ly = x2 - x1, y2 - y1
        l2 = lx * lx + ly * ly or 1.0
        minx = max(0, int(min(x1, x2) - rr - 2))
        maxx = min(size - 1, int(max(x1, x2) + rr + 2))
        miny = max(0, int(min(y1, y2) - rr - 2))
        maxy = min(size - 1, int(max(y1, y2) + rr + 2))
        for y in range(miny, maxy + 1):
            for x in range(minx, maxx + 1):
                t = max(0.0, min(1.0, ((x - x1) * lx + (y - y1) * ly) / l2))
                dd = math.hypot(x - (x1 + t * lx), y - (y1 + t * ly))
                if dd < rr + 1.0:
                    blend((y * size + x) * 4, col[0], col[1], col[2], max(0.0, min(1.0, rr + 0.5 - dd)))

    stroke = max(1.6, size * 0.045)
    white = (245, 245, 242)
    accent = (255, 84, 46)
    # Stem up then right
    draw_capsule(cx - size * 0.09, cy + size * 0.16, cx - size * 0.09, cy - size * 0.04, stroke, white)
    draw_capsule(cx - size * 0.09, cy - size * 0.04, cx + size * 0.13, cy - size * 0.04, stroke, white)
    # Chevron head pointing right
    draw_capsule(cx + size * 0.03, cy - size * 0.14, cx + size * 0.14, cy - size * 0.04, stroke, white)
    draw_capsule(cx + size * 0.03, cy + size * 0.06, cx + size * 0.14, cy - size * 0.04, stroke, white)
    # Signature Nothing/TurnDot accent dot
    draw_disc(cx + size * 0.08, cy + size * 0.15, max(1.5, size * 0.042), accent)

    return bytes(buf)


def build_ico(sizes: list[int], out_path: Path) -> None:
    pngs = [(s, encode_png(s, render_icon(s))) for s in sizes]
    header = struct.pack("<HHH", 0, 1, len(pngs))
    offset = 6 + 16 * len(pngs)
    entries = bytearray()
    payload = bytearray()
    for s, data in pngs:
        dim = 0 if s >= 256 else s
        entries.extend(struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(data), offset))
        payload.extend(data)
        offset += len(data)
    out_path.write_bytes(header + bytes(entries) + bytes(payload))


def main() -> None:
    BUILD_DIR.mkdir(parents=True, exist_ok=True)
    png_256 = encode_png(256, render_icon(256))
    (BUILD_DIR / "icon.png").write_bytes(png_256)
    build_ico([16, 24, 32, 48, 64, 128, 256], BUILD_DIR / "icon.ico")
    print(f"Generated {BUILD_DIR / 'icon.ico'} and {BUILD_DIR / 'icon.png'}")


if __name__ == "__main__":
    main()

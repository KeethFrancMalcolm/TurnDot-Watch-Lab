"""Regression tests for offline Watch 3 Pro AOTA firmware validation (worker/wp3_firmware.py)."""

from __future__ import annotations

import os
from pathlib import Path
import struct
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "worker"))

import wp3_firmware  # noqa: E402


class TestWp3FirmwareUnpacker(unittest.TestCase):
    def test_01_rejects_invalid_and_non_aota_payloads(self) -> None:
        with self.assertRaises(ValueError):
            wp3_firmware.unpack_wp3_firmware_bytes(b"NOT_AOTA" * 200)

        # Reject a WP2app binary passed into firmware unpacker (strict safety rule)
        turndot = (ROOT / "TurnDot" / "release" / "TurnDot-0.6.0.wp2app").read_bytes()
        with self.assertRaises(ValueError):
            wp3_firmware.unpack_wp3_firmware_bytes(turndot)

    def test_02_rejects_wrong_board_in_aota_header(self) -> None:
        hdr = bytearray(wp3_firmware.AOTA_HDR_SIZE)
        hdr[0:4] = b"AOTA"
        struct.pack_into("<I", hdr, 0x0C, 1)  # 1 entry
        struct.pack_into("<H", hdr, 0x12, 0x400)
        struct.pack_into("<II", hdr, 0x14, 0x400, wp3_firmware._crc32(b""))
        hdr[0x60 : 0x60 + 14] = b"jx402_01_3089c"  # Watch Pro 2 board — must be refused!
        struct.pack_into("<I", hdr, 4, wp3_firmware._crc32(hdr[8:]))
        with self.assertRaisesRegex(ValueError, "not Watch 3 Pro"):
            wp3_firmware.unpack_wp3_firmware_bytes(bytes(hdr))

    def test_03_validates_cached_wp3_patched_app_and_sdfs_if_present(self) -> None:
        appdata = os.environ.get("APPDATA")
        if not appdata:
            return
        cache_dir = Path(appdata) / "TurnDot Watch Lab" / "stock-cache" / "wp3-apps"
        app_path = cache_dir / "patched-app.bin"
        sdfs_path = cache_dir / "patched-sdfs.bin"
        if not (app_path.is_file() and sdfs_path.is_file()):
            return
        app = app_path.read_bytes()
        sdfs = sdfs_path.read_bytes()
        wp3_firmware._validate_wp3_app_and_sdfs(app, sdfs)
        self.assertIn(b"WP3S", app[0x2BC000:])


if __name__ == "__main__":
    unittest.main()

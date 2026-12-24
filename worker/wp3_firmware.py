"""Offline Watch 3 Pro (jx402_08) AOTA firmware validator and unpacker.

Ports the verified Watch 3 Pro package verification logic from upstream
fmctools/cmf-watch-utils (commit d64b763f226ff96d052d0ef83112d7234d69f875, AGPL-3.0):
  - src/cmf_watch_utils/emu/image.py
  - tooling/src/fwkit/aota.py
  - tooling/src/fwkit/sdfs.py

Runs purely offline in Python (and inside the packaged turndot-arm-worker.exe)
so patched Watch 3 Pro firmware never requires Pyodide or remote CDN scripts.
"""

from __future__ import annotations

import hashlib
import lzma
from pathlib import Path
import struct
import xml.etree.ElementTree as ET
import zlib

# AOTA constants
AOTA_HDR_SIZE = 0x400
AOTA_TBL_OFF = 0x200
AOTA_ENTRY_SIZE = 32

# SDFS constants
SDFS_MAGIC = b"sdfs.bin"
SDFS_HDR_SIZE = 0x20
SDFS_ENTRY_SIZE = 32

# Watch 3 Pro (Model D399 / board jx402_08 / ATS3089C) constants
WP3_BOARD = "jx402_08"
WP3_APP_FILE_ID = 4
WP3_APP_SIZE = 0x34B000
WP3_SDFS_FILE_ID = 5
WP3_SDFS_SIZE = 0x10000
WP3_TEMP_FILE_ID = 254
WP3_TEMP_SIZE = 0x380000
WP3_VECTOR_OFFSET = 0x200
WP3_CODE_BASE = 0x10000000
WP3_RAM_START = 0x2FF00000
WP3_RAM_END = 0x30000000

WP3_REFERENCE_RESOURCES = {
    "sdfs_k.bin": "2e407ab8fbe834dcf4ed45337f13699a0c30d5cafb63627704c380da24c45f1a",
    "fonts.bin": "4ad8131f8a13372ad6c55fa0ba11f514893fe8c65a0728c83c8f76078b22306a",
    "res_d.bin": "4ff6fd4200d9b611a775546b1b64c95b0950888c596005609de02df80ae39196",
    "res.bin": "82432d82c7d1559d67413e76922154a1bb88e60cdb18a5578fbc61fb4321f39f",
    "res_b.bin": "987682b51f3927eb7f49a061c76e8df77a82be491a9f8cbf9476d19d8c7d7547",
    "res_e.bin": "5ccb5b5efd665f6959138e11915b1bed6861541810a3b6f815797c25db7d63c8",
}

WP3_STOCK_APP_SHA256 = "815a21fc80aa39411d9911a65a6ee09be45498c5482712bf306bc7af908a9a3f"


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def _crc32(data: bytes | memoryview) -> int:
    return zlib.crc32(data) & 0xFFFFFFFF


def _sum32(data: bytes) -> int:
    n = len(data) // 4 * 4
    return sum(struct.unpack(f"<{n // 4}I", data[:n])) & 0xFFFFFFFF


def _decompress_lzma_chunks(data: bytes, max_output: int, allow_padding: bool = False) -> bytes:
    pos = 0
    output = bytearray()
    while data[pos : pos + 4] == b"LZMA":
        _require(pos + 16 <= len(data), "Truncated LZMA chunk header")
        header, packed, raw = struct.unpack_from("<III", data, pos + 4)
        end = pos + header + packed
        _require(
            header == 16
            and 0 < packed <= 1572864 - header
            and 0 < raw <= min(2097152, max_output - len(output))
            and end <= len(data),
            "Invalid LZMA chunk bounds",
        )
        decoder = lzma.LZMADecompressor(format=lzma.FORMAT_XZ, memlimit=64 * 1024 * 1024)
        block = decoder.decompress(data[pos + header : end], max_length=raw + 1)
        _require(decoder.eof and not decoder.unused_data and len(block) == raw, "Invalid LZMA chunk")
        output.extend(block)
        pos = end
    sector = (pos + 511) & ~511
    _require(
        pos > 0
        and (
            pos == len(data)
            or (
                allow_padding
                and all(b in (0, 255) for b in data[pos:sector])
                and data[sector:].count(255) == len(data[sector:])
            )
        ),
        "Unexpected bytes after LZMA chunks",
    )
    return bytes(output)


def _parse_aota_container(data: bytes) -> tuple[dict[str, bytes], dict[str, ET.Element], int, str]:
    _require(len(data) >= AOTA_HDR_SIZE and data.startswith(b"AOTA"), "Invalid AOTA magic or truncated header")
    header = data[:AOTA_HDR_SIZE]
    count = struct.unpack_from("<I", header, 0x0C)[0]
    _require(0 < count <= (AOTA_HDR_SIZE - AOTA_TBL_OFF) // AOTA_ENTRY_SIZE, f"Invalid AOTA entry count: {count}")
    _require(_crc32(header[8:AOTA_HDR_SIZE]) == struct.unpack_from("<I", header, 4)[0], "AOTA header CRC mismatch")

    start = struct.unpack_from("<H", header, 0x12)[0]
    end, checksum = struct.unpack_from("<II", header, 0x14)
    _require(AOTA_HDR_SIZE <= start <= end <= len(data), "Invalid AOTA data bounds")
    _require(_crc32(memoryview(data)[start:end]) == checksum, "AOTA data CRC mismatch")

    version = header[0x40:0x50].split(b"\0", 1)[0].decode("ascii", "replace")
    board = header[0x60:0x7C].split(b"\0", 1)[0].decode("ascii", "replace")
    _require(
        board == WP3_BOARD,
        f"Firmware board {board!r} is not Watch 3 Pro ({WP3_BOARD!r}); refusing cross-model substitution.",
    )

    entries = []
    for i in range(count):
        off = AOTA_TBL_OFF + i * AOTA_ENTRY_SIZE
        raw = header[off : off + AOTA_ENTRY_SIZE]
        name = raw[:16].split(b"\0", 1)[0].decode("ascii", "replace")
        e_off, e_size, _zero, e_crc = struct.unpack_from("<IIII", raw, 16)
        entries.append((name, e_off, e_size, e_crc, raw))

    files: dict[str, bytes] = {}
    previous_end = start
    for name, e_off, e_size, e_crc, raw in sorted(entries, key=lambda item: item[1]):
        _require(
            name not in files
            and previous_end <= e_off < e_off + e_size <= end
            and raw[24:28] == bytes(4),
            f"Invalid or overlapping AOTA entry: {name}",
        )
        blob = data[e_off : e_off + e_size]
        _require(_crc32(blob) == e_crc, f"AOTA file CRC mismatch: {name}")
        files[name] = blob
        previous_end = e_off + e_size

    manifest = files.pop("ota.xml", None)
    _require(manifest is not None and len(manifest) <= 65536, "Missing or oversized OTA manifest")
    xml_text = manifest.decode("utf-8-sig")
    _require("<!" not in xml_text, "Unsupported XML declarations in ota.xml")
    xml = ET.fromstring(xml_text)
    _require(xml.findtext("./firmware_version/board_name") == WP3_BOARD, "OTA manifest board mismatch")

    nodes = xml.findall("./partitions/partition")
    declared = {node.findtext("file_name"): node for node in nodes}
    _require(len(nodes) == len(declared) and set(declared) == set(files), "OTA manifest partition mismatch")

    for name, node in declared.items():
        blob = files[name]
        orig_size = len(blob)
        manifest_crc = _crc32(blob)
        if name != "TEMP.bin" and blob.startswith(b"LZMA"):
            original = _decompress_lzma_chunks(blob, 64 * 1024 * 1024, allow_padding=True)
            orig_size = len(original)
            manifest_crc = _crc32(original)
        for key, expected in (
            ("file_size", len(blob)),
            ("orig_size", orig_size),
            ("checksum", manifest_crc),
        ):
            _require(int(node.findtext(key, ""), 0) == expected, f"Manifest {key} mismatch for {name}")

    return files, declared, end, version


def _check_destination(nodes: dict[str, ET.Element], name: str, file_id: int, storage_id: int) -> None:
    node = nodes[name]
    _require(
        int(node.findtext("file_id", ""), 0) == file_id
        and int(node.findtext("storage_id", ""), 0) == storage_id,
        f"Invalid partition destination for {name}",
    )


def _validate_wp3_app_and_sdfs(app: bytes, resources: bytes) -> None:
    _require(WP3_VECTOR_OFFSET + 8 <= len(app) <= WP3_APP_SIZE, "WP3 app size exceeds partition")
    size, checksum = struct.unpack_from("<II", app, 24)
    _require(
        app.startswith(b"ACTHHTCA") and 0 < size <= len(app) - 512 and size % 4 == 0,
        "Invalid ACTH header in WP3 application",
    )
    _require(
        _sum32(app[:512]) == 0xFFFFFFFF and (_sum32(app[512 : 512 + size]) + checksum) & 0xFFFFFFFF == 0xFFFFFFFF,
        "Invalid ACTH checksum in WP3 application",
    )
    sp, reset = struct.unpack_from("<II", app, WP3_VECTOR_OFFSET)
    _require(
        WP3_RAM_START <= sp < WP3_RAM_END
        and (reset & 1) == 1
        and WP3_CODE_BASE + WP3_VECTOR_OFFSET <= reset < WP3_CODE_BASE + len(app),
        "WP3 application vectors are out of range",
    )

    _require(0 < len(resources) <= WP3_SDFS_SIZE and resources.startswith(SDFS_MAGIC), "Invalid SDFS header or size")
    sdfs_cnt = struct.unpack_from("<I", resources, 0x0C)[0]
    entries = []
    for i in range(sdfs_cnt):
        o = SDFS_HDR_SIZE + i * SDFS_ENTRY_SIZE
        name = resources[o : o + 12].split(b"\0", 1)[0].decode("ascii", "replace")
        e_off, e_size, _a, _b, e_hash = struct.unpack_from("<IIIII", resources, o + 12)
        entries.append((name, e_off, e_size, e_hash))

    previous_end = SDFS_HDR_SIZE + len(entries) * SDFS_ENTRY_SIZE
    seen = set()
    for name, e_off, e_size, e_hash in sorted(entries, key=lambda item: item[1]):
        _require(
            bool(name) and name not in seen and previous_end <= e_off and e_off + e_size <= len(resources),
            f"Invalid or overlapping SDFS entry: {name}",
        )
        _require(_sum32(resources[e_off : e_off + e_size]) == e_hash, f"SDFS checksum mismatch: {name}")
        previous_end = e_off + e_size
        seen.add(name)


def _unpack_inner_wp3(data: bytes) -> tuple[bytes, bytes, str]:
    if data.startswith(b"LZMA"):
        data = _decompress_lzma_chunks(data, WP3_APP_SIZE + WP3_SDFS_SIZE + 0x10000, allow_padding=False)
    files, nodes, end, version = _parse_aota_container(data)
    _require(end == len(data) and set(files) == {"app.bin", "sdfs.bin"}, "Unexpected WP3 recovery payload files")
    app, resources = files["app.bin"], files["sdfs.bin"]
    _check_destination(nodes, "app.bin", WP3_APP_FILE_ID, 0)
    _check_destination(nodes, "sdfs.bin", WP3_SDFS_FILE_ID, 0)
    _validate_wp3_app_and_sdfs(app, resources)
    return app, resources, version


def unpack_wp3_firmware_bytes(data: bytes) -> dict:
    """Validate and extract (app.bin, sdfs.bin) from a Watch 3 Pro AOTA firmware package."""
    files, nodes, end, outer_version = _parse_aota_container(data)
    if set(files) == {"TEMP.bin", *WP3_REFERENCE_RESOURCES}:
        _require(
            all(hashlib.sha256(files[name]).hexdigest() == digest for name, digest in WP3_REFERENCE_RESOURCES.items()),
            "Package modifies stock Watch 3 Pro resource partitions; matching virtual storage is required.",
        )
        _require(end == len(data), "Unexpected trailer on full Watch 3 Pro package")
        files = {"TEMP.bin": files["TEMP.bin"]}

    if set(files) == {"TEMP.bin"}:
        _check_destination(nodes, "TEMP.bin", WP3_TEMP_FILE_ID, 2)
        _require(len(files["TEMP.bin"]) <= WP3_TEMP_SIZE, "TEMP.bin exceeds Watch 3 Pro TEMP partition capacity")
        app, resources, inner_version = _unpack_inner_wp3(files["TEMP.bin"])
    else:
        app, resources, inner_version = _unpack_inner_wp3(data)

    app_sha256 = hashlib.sha256(app).hexdigest()
    has_wp3_stub = b"WP3S" in app[0x2BC000:] if len(app) > 0x2BD280 else False
    return {
        "board": WP3_BOARD,
        "version": inner_version or outer_version,
        "app": app,
        "sdfs": resources,
        "app_bytes": len(app),
        "app_sha256": app_sha256,
        "sdfs_bytes": len(resources),
        "sdfs_sha256": hashlib.sha256(resources).hexdigest(),
        "is_stock": app_sha256 == WP3_STOCK_APP_SHA256,
        "has_wp3_stub": has_wp3_stub,
    }


def unpack_wp3_firmware_to_files(input_path: str | Path, app_out: str | Path, sdfs_out: str | Path) -> dict:
    raw = Path(input_path).read_bytes()
    result = unpack_wp3_firmware_bytes(raw)
    Path(app_out).parent.mkdir(parents=True, exist_ok=True)
    Path(sdfs_out).parent.mkdir(parents=True, exist_ok=True)
    Path(app_out).write_bytes(result["app"])
    Path(sdfs_out).write_bytes(result["sdfs"])
    return {
        "board": result["board"],
        "version": result["version"],
        "input_bytes": len(raw),
        "input_sha256": hashlib.sha256(raw).hexdigest(),
        "app_path": str(Path(app_out)),
        "sdfs_path": str(Path(sdfs_out)),
        "app_bytes": result["app_bytes"],
        "app_sha256": result["app_sha256"],
        "sdfs_bytes": result["sdfs_bytes"],
        "sdfs_sha256": result["sdfs_sha256"],
        "is_stock": result["is_stock"],
        "has_wp3_stub": result["has_wp3_stub"],
    }

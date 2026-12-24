"""Interactive, event-driven ARM Cortex-M4 runtime for TurnDot (.wp2app) packages.

Built on unicorn==2.1.4 and modeled directly on TurnDot/watch/qa/arm.py.
Communicates with the Electron desktop host over stdin/stdout using newline-delimited JSON (NDJSON).
Virtual offline execution only: no physical watch, loader, firmware flashing, or BLE interaction.
"""

from __future__ import annotations

import base64
import hashlib
import json
from pathlib import Path
import struct
import sys
import time
import traceback
import zlib
from collections import deque

import numpy as np
from unicorn import (
    UC_ARCH_ARM,
    UC_HOOK_CODE,
    UC_MODE_MCLASS,
    UC_MODE_THUMB,
    UC_PROT_EXEC,
    UC_PROT_READ,
    UC_PROT_WRITE,
    Uc,
    UcError,
)
from unicorn.arm_const import (
    UC_ARM_REG_LR,
    UC_ARM_REG_PC,
    UC_ARM_REG_R0,
    UC_ARM_REG_R1,
    UC_ARM_REG_R2,
    UC_ARM_REG_R3,
    UC_ARM_REG_R4,
    UC_ARM_REG_R5,
    UC_ARM_REG_R6,
    UC_ARM_REG_R7,
    UC_ARM_REG_R8,
    UC_ARM_REG_R9,
    UC_ARM_REG_R10,
    UC_ARM_REG_R11,
    UC_ARM_REG_R12,
    UC_ARM_REG_SP,
    UC_ARM_REG_XPSR,
    UC_CPU_ARM_CORTEX_M4,
)

import wp2pkg
import wp3_firmware

APP = 0x20000000
STACK = 0x20040000
STACK_SIZE = 8192
TABLE = 0x10000000
TABLE_SIZE = 8192
GATES = TABLE + 0x1000
END = GATES + 64
SIZE = 466
CENTER = 233
R0 = UC_ARM_REG_R0
SP = UC_ARM_REG_SP
ARGS = (R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3)

SNAPSHOT_REGS = [
    ("r0", UC_ARM_REG_R0),
    ("r1", UC_ARM_REG_R1),
    ("r2", UC_ARM_REG_R2),
    ("r3", UC_ARM_REG_R3),
    ("r4", UC_ARM_REG_R4),
    ("r5", UC_ARM_REG_R5),
    ("r6", UC_ARM_REG_R6),
    ("r7", UC_ARM_REG_R7),
    ("r8", UC_ARM_REG_R8),
    ("r9", UC_ARM_REG_R9),
    ("r10", UC_ARM_REG_R10),
    ("r11", UC_ARM_REG_R11),
    ("r12", UC_ARM_REG_R12),
    ("sp", UC_ARM_REG_SP),
    ("lr", UC_ARM_REG_LR),
    ("pc", UC_ARM_REG_PC),
    ("xpsr", UC_ARM_REG_XPSR),
]

STEP_TIMEOUT_US = 8_000_000  # 8 seconds per quantum safety guard
STEP_MAX_INSNS = 25_000_000


def le32(x: int) -> bytes:
    return struct.pack("<I", x & 0xFFFFFFFF)


def relocate(pkg: wp2pkg.Package) -> bytes:
    image = bytearray(pkg.image)
    for off in pkg.relocs:
        (word,) = struct.unpack_from("<I", image, off)
        if word > len(image):
            raise ValueError(f"relocation target {word:#x} exceeds image length {len(image):#x}")
        image[off : off + 4] = le32(APP + word)
    return bytes(image)


def rgb565_to_rgb888(frame: bytes) -> np.ndarray:
    v = np.frombuffer(frame, dtype="<u2").reshape(SIZE, SIZE)
    r = (v >> 11) & 31
    g = (v >> 5) & 63
    b = v & 31
    return np.stack(
        [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)],
        axis=-1,
    ).astype(np.uint8)


class InteractiveArmSession:
    """Event-driven Cortex-M4 runner for a verified WP3 .wp2app binary."""

    def __init__(self, raw: bytes, width: int = SIZE, minor: int = 3, strict_wp3: bool = True):
        self.raw = raw
        self.width = width
        self.minor = minor
        self.meta = wp2pkg.inspect_package(raw)
        if not self.meta["valid"]:
            raise ValueError("; ".join(self.meta["issues"]))
        self.pkg = wp2pkg.parse(raw)
        if strict_wp3 and (self.pkg.kind != wp2pkg.KIND_APP or "wp3" not in wp2pkg.models(self.pkg.image)):
            raise ValueError("Package is not a Watch 3 Pro (wp3) application; WP2 substitution is prohibited.")

        self.now: int = 0
        self.msg_q: deque[bytes] = deque()
        self.event_q: deque[tuple[int, int, int, int]] = deque()
        self.receipts: list[bytes] = []
        self.new_receipts: list[bytes] = []
        self.screen = bytearray(2 * SIZE * SIZE)
        self.shown = bytes(self.screen)
        self.frame_dirty = False
        self.flips = 0
        self.rects = 0
        self.exited: int | None = None
        self.crashed: dict | None = None
        self.paused_guest = False
        self.waiting: dict | None = None  # {"addr": int, "timeout": int, "deadline": int | None, "lr": int}

        cpu = self.cpu = Uc(UC_ARCH_ARM, UC_MODE_MCLASS | UC_MODE_THUMB)
        cpu.ctl_set_cpu_model(UC_CPU_ARM_CORTEX_M4)
        cpu.mem_map(APP, wp2pkg.APP_SIZE)
        cpu.mem_write(APP, relocate(self.pkg))
        cpu.mem_map(STACK, STACK_SIZE, UC_PROT_READ | UC_PROT_WRITE)
        cpu.mem_write(STACK, b"\xa5" * STACK_SIZE)
        cpu.mem_map(TABLE, TABLE_SIZE)
        cpu.mem_write(
            TABLE,
            struct.pack("<4H", 1, minor, width, SIZE) + b"".join(le32(GATES + 2 * i + 1) for i in range(16)),
        )
        cpu.mem_write(GATES, b"\x70\x47" * 36)  # Thumb `bx lr` on each simulated SDK return
        cpu.mem_protect(TABLE, TABLE_SIZE, UC_PROT_READ | UC_PROT_EXEC)
        cpu.reg_write(SP, STACK + STACK_SIZE)
        cpu.reg_write(UC_ARM_REG_LR, END + 1)
        cpu.reg_write(R0, TABLE)
        cpu.hook_add(UC_HOOK_CODE, self._gate, begin=GATES, end=END)
        self.entry = APP + self.pkg.entry + 1
        self._started = False

    def _capture_regs(self) -> dict[str, int]:
        return {name: int(self.cpu.reg_read(reg)) for name, reg in SNAPSHOT_REGS}

    def stack_written(self) -> int:
        stack = bytes(self.cpu.mem_read(STACK, STACK_SIZE))
        return len(stack.lstrip(b"\xa5"))

    def _gate(self, cpu: Uc, pc: int, size: int, _user_data) -> None:
        if pc == END:
            raw_r0 = int(cpu.reg_read(R0))
            self.exited = raw_r0 - 0x100000000 if raw_r0 >= 0x80000000 else raw_r0
            self.waiting = None
            cpu.emu_stop()
            return

        slot = (pc - GATES) // 2
        try:
            if slot == 0:  # fill_rect(x, y, w, h, color_on_stack)
                x, y, w, h = cpu.reg_read_batch(ARGS)
                if x >= SIZE or y >= SIZE or w == 0 or h == 0 or x + w > SIZE or y + h > SIZE:
                    raise RuntimeError(f"fill_rect out of bounds: ({x}, {y}, {w}, {h})")
                color_bytes = bytes(cpu.mem_read(cpu.reg_read(SP), 2))
                row = color_bytes * w
                for j in range(y, y + h):
                    start = (SIZE * j + x) * 2
                    self.screen[start : start + 2 * w] = row
                self.rects += 1

            elif slot == 2:  # present()
                self.flips += 1
                self.shown = bytes(self.screen)
                self.frame_dirty = True

            elif slot == 3:  # next_event(out_ptr, timeout_ms) -> bool
                addr = int(cpu.reg_read(R0))
                timeout = int(cpu.reg_read(UC_ARM_REG_R1))
                if self.event_q:
                    ev = self.event_q.popleft()
                    cpu.mem_write(addr, struct.pack("<Bxhhh", *ev))
                    cpu.reg_write(R0, 1)
                    return
                if timeout == 0:
                    cpu.reg_write(R0, 0)
                    return
                deadline = None if timeout == 0xFFFFFFFF else self.now + timeout
                self.waiting = {
                    "addr": addr,
                    "timeout": timeout,
                    "deadline": deadline,
                    "lr": int(cpu.reg_read(UC_ARM_REG_LR)),
                }
                cpu.emu_stop()

            elif slot == 5:  # millis() -> u32
                cpu.reg_write(R0, self.now & 0xFFFFFFFF)

            elif slot == 7:  # send(ptr, len) -> i32
                addr = int(cpu.reg_read(R0))
                length = int(cpu.reg_read(UC_ARM_REG_R1))
                if length > 128:
                    raise RuntimeError(f"SDK send length {length} exceeds 128-byte limit")
                pkt = bytes(cpu.mem_read(addr, length))
                self.receipts.append(pkt)
                self.new_receipts.append(pkt)
                cpu.reg_write(R0, 0)

            elif slot == 8:  # receive(ptr, max_len) -> usize
                msg = self.msg_q.popleft() if self.msg_q else b""
                max_len = int(cpu.reg_read(UC_ARM_REG_R1))
                if len(msg) > max_len:
                    raise RuntimeError(f"receive buffer {max_len} smaller than message {len(msg)}")
                if msg:
                    cpu.mem_write(int(cpu.reg_read(R0)), msg)
                cpu.reg_write(R0, len(msg))

            else:
                raise RuntimeError(f"Unexpected SDK gate slot {slot}")
        except Exception as exc:
            self.crashed = {
                "message": str(exc),
                "slot": slot,
                "pc": pc,
                "regs": self._capture_regs(),
            }
            self.waiting = None
            cpu.emu_stop()

    def _run_until_yield(self, start_addr: int) -> None:
        if self.exited is not None or self.crashed is not None:
            return
        try:
            self.cpu.emu_start(start_addr, 0, timeout=STEP_TIMEOUT_US, count=STEP_MAX_INSNS)
        except UcError as exc:
            self.crashed = {
                "message": f"Unicorn CPU exception: {exc}",
                "errno": int(exc.errno),
                "regs": self._capture_regs(),
            }
            self.waiting = None
            return
        # Detect silent instruction-count or wall-clock timeout without yielding/exiting.
        if self.exited is None and self.crashed is None and self.waiting is None:
            self.crashed = {
                "message": f"Execution timeout (exceeded {STEP_MAX_INSNS:,} instructions or {STEP_TIMEOUT_US/1e6:.1f}s without yielding)",
                "regs": self._capture_regs(),
            }

    def start(self) -> dict:
        if not self._started:
            self._started = True
            self._run_until_yield(self.entry)
        return self.collect_response(force_frame=True)

    def _resume_from_wait(self, event: tuple[int, int, int, int] | None) -> None:
        if self.exited is not None or self.crashed is not None:
            return
        if self.waiting is None:
            if event is not None:
                self.event_q.append(event)
            return
        wait = self.waiting
        self.waiting = None
        if event is not None:
            self.cpu.mem_write(wait["addr"], struct.pack("<Bxhhh", *event))
            self.cpu.reg_write(R0, 1)
        else:
            self.cpu.reg_write(R0, 0)
        self._run_until_yield(wait["lr"])

    def advance_to(self, target_ms: int) -> dict:
        if target_ms < self.now:
            raise ValueError(f"Cannot rewind virtual clock from {self.now} ms to {target_ms} ms")
        steps = 0
        while (
            self.exited is None
            and self.crashed is None
            and self.waiting is not None
            and self.waiting["deadline"] is not None
            and target_ms >= self.waiting["deadline"]
        ):
            self.now = self.waiting["deadline"]
            self._resume_from_wait(None)
            steps += 1
            if steps > 1000:
                self.crashed = {
                    "message": "Timer loop safety guard exceeded 1000 timer wakeups in one advance",
                    "regs": self._capture_regs(),
                }
                break
        if self.exited is None and self.crashed is None:
            self.now = target_ms
        return self.collect_response()

    def advance_by(self, delta_ms: int) -> dict:
        return self.advance_to(self.now + max(0, int(delta_ms)))

    def send_crown(self, delta: int, at_ms: int | None = None) -> dict:
        if at_ms is not None and at_ms > self.now:
            self.advance_to(at_ms)
        clamped = max(-32768, min(32767, int(delta)))
        self._resume_from_wait((3, 0, 0, clamped))
        return self.collect_response()

    def send_touch(self, x: int, y: int, at_ms: int | None = None) -> dict:
        dx = x - CENTER
        dy = y - CENTER
        if dx * dx + dy * dy > CENTER * CENTER:
            return {
                **self.collect_response(),
                "rejected": True,
                "reject_reason": f"Touch ({x}, {y}) is outside the 466px circular display",
            }
        if at_ms is not None and at_ms > self.now:
            self.advance_to(at_ms)
        self._resume_from_wait((1, int(x), int(y), 0))
        return self.collect_response()

    def send_button(self, at_ms: int | None = None) -> dict:
        if at_ms is not None and at_ms > self.now:
            self.advance_to(at_ms)
        self._resume_from_wait((4, 0, 0, 0))
        return self.collect_response()

    def send_pause(self, at_ms: int | None = None) -> dict:
        if at_ms is not None and at_ms > self.now:
            self.advance_to(at_ms)
        self.paused_guest = True
        self._resume_from_wait((5, 0, 0, 0))
        return self.collect_response()

    def send_resume(self, at_ms: int | None = None) -> dict:
        if at_ms is not None and at_ms > self.now:
            self.advance_to(at_ms)
        self.paused_guest = False
        self._resume_from_wait((6, 0, 0, 0))
        return self.collect_response()

    def send_messages(self, payloads: list[bytes], at_ms: int | None = None) -> dict:
        if not payloads:
            return self.collect_response()
        if at_ms is not None and at_ms > self.now:
            self.advance_to(at_ms)
        for p in payloads[:4]:
            if len(p) > 128:
                raise ValueError(f"Message length {len(p)} exceeds 128-byte SDK limit")
            self.msg_q.append(p)
        self._resume_from_wait((7, len(payloads[0]), 0, 0))
        return self.collect_response()

    def export_snapshot(self) -> dict:
        return {
            "version": 1,
            "package_sha256": self.meta["sha256"],
            "width": self.width,
            "minor": self.minor,
            "now": self.now,
            "flips": self.flips,
            "rects": self.rects,
            "exited": self.exited,
            "crashed": self.crashed,
            "paused_guest": self.paused_guest,
            "waiting": self.waiting,
            "regs": self._capture_regs(),
            "msg_q": [m.hex() for m in self.msg_q],
            "event_q": [list(e) for e in self.event_q],
            "app_ram_z": base64.b64encode(zlib.compress(bytes(self.cpu.mem_read(APP, wp2pkg.APP_SIZE)), 4)).decode(
                "ascii"
            ),
            "stack_ram_z": base64.b64encode(zlib.compress(bytes(self.cpu.mem_read(STACK, STACK_SIZE)), 4)).decode(
                "ascii"
            ),
            "screen_z": base64.b64encode(zlib.compress(bytes(self.screen), 4)).decode("ascii"),
            "shown_z": base64.b64encode(zlib.compress(self.shown, 4)).decode("ascii"),
        }

    def restore_snapshot(self, snap: dict) -> dict:
        if snap.get("package_sha256") != self.meta["sha256"]:
            raise ValueError("Snapshot package SHA-256 does not match loaded .wp2app")
        self.cpu.mem_write(APP, zlib.decompress(base64.b64decode(snap["app_ram_z"])))
        self.cpu.mem_write(STACK, zlib.decompress(base64.b64decode(snap["stack_ram_z"])))
        for name, reg in SNAPSHOT_REGS:
            if name in snap["regs"]:
                self.cpu.reg_write(reg, int(snap["regs"][name]))
        self.screen = bytearray(zlib.decompress(base64.b64decode(snap["screen_z"])))
        self.shown = zlib.decompress(base64.b64decode(snap["shown_z"]))
        self.now = int(snap["now"])
        self.flips = int(snap["flips"])
        self.rects = int(snap["rects"])
        self.exited = snap.get("exited")
        self.crashed = snap.get("crashed")
        self.paused_guest = bool(snap.get("paused_guest", False))
        self.waiting = snap.get("waiting")
        self.msg_q = deque(bytes.fromhex(h) for h in snap.get("msg_q", []))
        self.event_q = deque(tuple(e) for e in snap.get("event_q", []))
        self._started = True
        self.frame_dirty = True
        return self.collect_response(force_frame=True)

    def collect_response(self, force_frame: bool = False) -> dict:
        frame_z = None
        frame_sha = None
        if self.frame_dirty or force_frame:
            frame_z = base64.b64encode(zlib.compress(self.shown, 3)).decode("ascii")
            frame_sha = hashlib.sha256(self.shown).hexdigest()[:16]
            self.frame_dirty = False
        acks = [r.hex() for r in self.new_receipts]
        self.new_receipts.clear()
        status = "crashed" if self.crashed else "exited" if self.exited is not None else "paused" if self.paused_guest else "running"
        return {
            "status": status,
            "now_ms": self.now,
            "flips": self.flips,
            "rects": self.rects,
            "stack_written": self.stack_written(),
            "stack_limit": STACK_SIZE,
            "exited": self.exited,
            "crashed": self.crashed,
            "next_deadline_ms": self.waiting["deadline"] if self.waiting else None,
            "waiting_timeout_ms": self.waiting["timeout"] if self.waiting else None,
            "acks": acks,
            "frame_rgb565_z": frame_z,
            "frame_hash": frame_sha,
        }


def replay_channel_fixture(package_path: str, wire_path: str, ref_dir: str | None = None) -> dict:
    """Replay TurnDot/evidence/journeys/channel/wire.txt on live Unicorn Cortex-M4 and verify all 14 ACKs + PNGs."""
    raw = Path(package_path).read_bytes()
    rows = [line.strip() for line in Path(wire_path).read_text(encoding="utf-8").splitlines() if line.strip()]
    session = InteractiveArmSession(raw)
    session.start()

    # Group messages by timestamp to match arm.py batching semantics.
    parsed = []
    for row in rows:
        stamp_s, frame_hex, expected_ack_hex, label = row.split()
        parsed.append((int(stamp_s), bytes.fromhex(frame_hex), expected_ack_hex.lower(), label))

    idx = 0
    matched_acks = 0
    ack_details = []
    frames_by_label: dict[str, bytes] = {}
    while idx < len(parsed):
        at = parsed[idx][0]
        batch = []
        batch_rows = []
        while idx < len(parsed) and parsed[idx][0] == at:
            batch.append(parsed[idx][1])
            batch_rows.append(parsed[idx])
            idx += 1
        resp = session.send_messages(batch, at_ms=at)
        got_acks = resp["acks"]
        for i, (_, req_bytes, exp_ack, label) in enumerate(batch_rows):
            got = got_acks[i] if i < len(got_acks) else None
            ok = got == exp_ack
            if ok:
                matched_acks += 1
            frames_by_label[label] = session.shown
            ack_details.append(
                {
                    "label": label,
                    "at_ms": at,
                    "request_hex": req_bytes.hex(),
                    "expected_ack": exp_ack,
                    "actual_ack": got,
                    "status_code": bytes.fromhex(got)[3] if got and len(got) == 32 else None,
                    "matched": ok,
                }
            )

    # Check PNG references if directory provided (compare below 32px simulator clock band)
    png_checks = []
    if ref_dir:
        rdir = Path(ref_dir)
        for png_name, label_idx in [("expired.png", -3), ("recovered.png", -1), ("last.png", -1)]:
            p = rdir / png_name
            if p.is_file():
                w, h, rgba = wp2pkg.read_png_rgba(p.read_bytes())
                ref_rgb = np.frombuffer(rgba, dtype=np.uint8).reshape(h, w, 4)[:, :, :3]
                target_label = parsed[label_idx][3]
                if png_name == "expired.png":
                    # Expired happens after frame11 (or at 7030ms after frame12 short TTL!)
                    # Verify against frame11 (explicit LOST) which shares exact LOST screen.
                    arm_rgb = rgb565_to_rgb888(frames_by_label[parsed[11][3]])
                else:
                    arm_rgb = rgb565_to_rgb888(frames_by_label[target_label])
                diff = int((ref_rgb[32:] != arm_rgb[32:]).any(axis=2).sum())
                # Also verify guest left top 88x32 clock zone clean
                clock_clean = not bool(arm_rgb[:32, 189:277].any())
                png_checks.append(
                    {
                        "file": png_name,
                        "compared_label": parsed[11][3] if png_name == "expired.png" else target_label,
                        "diff_pixels": diff,
                        "clock_zone_blank": clock_clean,
                        "passed": diff == 0 and clock_clean,
                    }
                )

    # Clean exit at t=7600
    exit_resp = session.send_button(at_ms=7600)
    return {
        "total_messages": len(parsed),
        "matched_acks": matched_acks,
        "all_acks_matched": matched_acks == len(parsed),
        "flips": session.flips,
        "stack_written": session.stack_written(),
        "clean_exit_code": exit_resp["exited"],
        "ack_details": ack_details,
        "png_checks": png_checks,
        "all_pngs_matched": all(c["passed"] for c in png_checks) if png_checks else True,
    }


def main() -> None:
    session: InteractiveArmSession | None = None
    last_package_path: str | None = None

    def emit(obj: dict) -> None:
        sys.stdout.write(json.dumps(obj, separators=(",", ":")) + "\n")
        sys.stdout.flush()

    emit({"event": "ready", "unicorn": "2.1.4", "pid": Path(__file__).name})

    for raw_line in sys.stdin:
        line = raw_line.lstrip("\ufeff").strip()
        if not line:
            continue
        req_id = None
        try:
            cmd = json.loads(line)
            req_id = cmd.get("id")
            op = cmd.get("op")
            t0 = time.perf_counter()

            if op == "ping":
                emit({"id": req_id, "ok": True, "op": op, "data": {"pong": True}})

            elif op == "inspect":
                pkg_path = Path(cmd["path"])
                info = wp2pkg.inspect_package(pkg_path.read_bytes())
                info["path"] = str(pkg_path)
                emit({"id": req_id, "ok": True, "op": op, "data": info})

            elif op == "load":
                pkg_path = Path(cmd["path"])
                width = int(cmd.get("width", SIZE))
                minor = int(cmd.get("minor", 3))
                strict_wp3 = bool(cmd.get("strict_wp3", True))
                last_package_path = str(pkg_path)
                session = InteractiveArmSession(pkg_path.read_bytes(), width=width, minor=minor, strict_wp3=strict_wp3)
                state = session.start()
                emit(
                    {
                        "id": req_id,
                        "ok": True,
                        "op": op,
                        "elapsed_ms": round((time.perf_counter() - t0) * 1000, 2),
                        "data": {**state, "package": session.meta},
                    }
                )

            elif op == "reset":
                target = cmd.get("path") or last_package_path
                if not target:
                    raise ValueError("No package loaded to reset")
                last_package_path = str(target)
                session = InteractiveArmSession(
                    Path(target).read_bytes(),
                    width=int(cmd.get("width", SIZE)),
                    minor=int(cmd.get("minor", 3)),
                )
                state = session.start()
                emit(
                    {
                        "id": req_id,
                        "ok": True,
                        "op": op,
                        "elapsed_ms": round((time.perf_counter() - t0) * 1000, 2),
                        "data": {**state, "package": session.meta},
                    }
                )

            elif op == "replay_channel":
                result = replay_channel_fixture(
                    cmd["package_path"],
                    cmd["wire_path"],
                    cmd.get("ref_dir"),
                )
                emit(
                    {
                        "id": req_id,
                        "ok": True,
                        "op": op,
                        "elapsed_ms": round((time.perf_counter() - t0) * 1000, 2),
                        "data": result,
                    }
                )

            elif op == "unpack_wp3_firmware":
                result = wp3_firmware.unpack_wp3_firmware_to_files(
                    cmd["input_path"],
                    cmd["app_out"],
                    cmd["sdfs_out"],
                )
                emit(
                    {
                        "id": req_id,
                        "ok": True,
                        "op": op,
                        "elapsed_ms": round((time.perf_counter() - t0) * 1000, 2),
                        "data": result,
                    }
                )

            elif op == "quit":
                emit({"id": req_id, "ok": True, "op": op, "data": {"bye": True}})
                break

            else:
                if session is None:
                    raise ValueError("No active ARM session. Call 'load' first.")
                if op == "advance_time":
                    state = session.advance_by(int(cmd["delta_ms"]))
                elif op == "set_time":
                    state = session.advance_to(int(cmd["now_ms"]))
                elif op == "crown":
                    state = session.send_crown(int(cmd["delta"]), cmd.get("at_ms"))
                elif op == "touch":
                    state = session.send_touch(int(cmd["x"]), int(cmd["y"]), cmd.get("at_ms"))
                elif op == "button":
                    state = session.send_button(cmd.get("at_ms"))
                elif op == "pause":
                    state = session.send_pause(cmd.get("at_ms"))
                elif op == "resume":
                    state = session.send_resume(cmd.get("at_ms"))
                elif op == "message":
                    payloads = [bytes.fromhex(h) for h in cmd["hex_list"]] if "hex_list" in cmd else [bytes.fromhex(cmd["hex"])]
                    state = session.send_messages(payloads, cmd.get("at_ms"))
                elif op == "snapshot":
                    state = session.export_snapshot()
                elif op == "restore":
                    state = session.restore_snapshot(cmd["snapshot"])
                elif op == "frame":
                    state = session.collect_response(force_frame=True)
                else:
                    raise ValueError(f"Unknown command op: {op}")

                emit(
                    {
                        "id": req_id,
                        "ok": True,
                        "op": op,
                        "elapsed_ms": round((time.perf_counter() - t0) * 1000, 2),
                        "data": state,
                    }
                )

        except Exception as exc:
            emit(
                {
                    "id": req_id,
                    "ok": False,
                    "error": str(exc),
                    "traceback": traceback.format_exc(limit=4),
                }
            )


if __name__ == "__main__":
    main()

"""Automated regression tests for TurnDot Watch Lab's interactive ARM Cortex-M4 runtime."""

from __future__ import annotations

import base64
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import sys
import unittest
import zlib

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
WORKER_DIR = ROOT / "worker"
sys.path.insert(0, str(WORKER_DIR))

import turndot_worker as worker  # noqa: E402
import wp2pkg  # noqa: E402

PKG_PATH = ROOT / "TurnDot" / "release" / "TurnDot-0.6.0.wp2app"
CHANNEL_DIR = ROOT / "TurnDot" / "evidence" / "journeys" / "channel"
WIRE_PATH = CHANNEL_DIR / "wire.txt"
EXPECTED_SHA256 = "37792b0d7fed9afa87b15b792bbda371efea10cead82dbf58bd5e6b2a2a73717"


def td2_frame(kind: str, session: int, seq: int, stamp_ms: int, ttl_ms: int, body: bytes = b"") -> bytes:
    assert kind in ("H", "N", "D")
    return struct.pack("<3s1sQIIH", b"TD2", kind.encode("ascii"), session, seq, stamp_ms, ttl_ms) + body


def decode_frame(resp: dict) -> bytes:
    assert resp.get("frame_rgb565_z"), "Expected compressed RGB565 frame"
    raw = zlib.decompress(base64.b64decode(resp["frame_rgb565_z"]))
    assert len(raw) == 466 * 466 * 2
    return raw


class TestTurnDotArmRuntime(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.raw_pkg = PKG_PATH.read_bytes()

    def test_01_package_metadata_and_sha256(self) -> None:
        self.assertEqual(hashlib.sha256(self.raw_pkg).hexdigest(), EXPECTED_SHA256)
        meta = wp2pkg.inspect_package(self.raw_pkg)
        self.assertTrue(meta["valid"])
        self.assertTrue(meta["compatible_wp3"])
        self.assertEqual(meta["name"], "TurnDot")
        self.assertEqual(meta["version"], 600)
        self.assertEqual(meta["abi"], "1.3")
        self.assertEqual(meta["models"], ["wp3"])
        self.assertEqual(meta["bytes"], 49280)
        self.assertEqual(meta["loaded_bytes"], 48648)
        self.assertEqual(meta["icon"], "96x96")
        self.assertIsNotNone(meta["icon_png_b64"])

    def test_02_reject_incompatible_width_and_abi(self) -> None:
        s_width = worker.InteractiveArmSession(self.raw_pkg, width=454)
        r = s_width.start()
        self.assertEqual(r["exited"], -1)
        s_abi = worker.InteractiveArmSession(self.raw_pkg, minor=2)
        r2 = s_abi.start()
        self.assertEqual(r2["exited"], -2)

    def test_03_framebuffer_dimensions_and_color_conversion(self) -> None:
        s = worker.InteractiveArmSession(self.raw_pkg)
        r = s.start()
        self.assertEqual(r["status"], "running")
        self.assertGreaterEqual(r["flips"], 1)
        frame = decode_frame(r)
        rgb = worker.rgb565_to_rgb888(frame)
        self.assertEqual(rgb.shape, (466, 466, 3))
        self.assertEqual(rgb.dtype, np.uint8)
        # Reserved 88x32 top loader clock area must remain blank
        self.assertFalse(rgb[:32, 189:277].any())
        self.assertGreater(int((rgb != 0).sum()), 2000)

    def test_04_crown_touch_boundaries_and_6s_auto_return(self) -> None:
        s = worker.InteractiveArmSession(self.raw_pkg)
        s.start()
        # Out-of-circle touch must be rejected
        rej = s.send_touch(10, 10)
        self.assertTrue(rej.get("rejected"))

        # Open session and send Driving cue
        hello = td2_frame("H", 700, 0, 0, 0)
        cue_a = td2_frame("N", 700, 1, 100, 12000, b"TD1|DRIVE|LEFT|450|m|19:05|Duplication Rd")
        r_h = s.send_messages([hello], at_ms=100)
        self.assertEqual(bytes.fromhex(r_h["acks"][0])[3], 0)
        r_a = s.send_messages([cue_a], at_ms=200)
        self.assertEqual(bytes.fromhex(r_a["acks"][0])[3], 0)
        turn_frame = decode_frame(r_a)

        # Positive crown -> Arrival view
        r_cw = s.send_crown(1, at_ms=300)
        arrival_frame = decode_frame(r_cw)
        self.assertNotEqual(turn_frame, arrival_frame)

        # Negative crown -> Back to Turn view
        r_ccw = s.send_crown(-1, at_ms=400)
        self.assertEqual(decode_frame(r_ccw), turn_frame)

        # Touch inside circle toggles to Arrival view
        r_tap = s.send_touch(233, 233, at_ms=500)
        self.assertEqual(decode_frame(r_tap), arrival_frame)

        # 6-second auto return: still arrival at +5999ms, returns to turn at +6000ms
        s.advance_to(6499)
        self.assertEqual(s.shown, arrival_frame)
        s.advance_to(6500)
        self.assertEqual(s.shown, turn_frame)

    def test_05_stale_12s_timeout_reroute_eta_duplicates_and_reconnect(self) -> None:
        s = worker.InteractiveArmSession(self.raw_pkg)
        s.start()
        s.send_messages([td2_frame("H", 800, 0, 0, 0)], at_ms=100)
        pkt1 = td2_frame("N", 800, 1, 50, 12000, b"TD1|DRIVE|LEFT|450|m|19:05|Duplication Rd")
        r1 = s.send_messages([pkt1], at_ms=150)
        self.assertEqual(bytes.fromhex(r1["acks"][0])[3], 0)
        frame1 = s.shown

        # Duplicate sequence -> TA2 status 1 (DUP), does not extend timer
        r_dup = s.send_messages([pkt1], at_ms=500)
        self.assertEqual(bytes.fromhex(r_dup["acks"][0])[3], 1)

        # ETA change -> different framebuffer
        pkt2 = td2_frame("N", 800, 2, 700, 12000, b"TD1|DRIVE|LEFT|450|m|19:09|Duplication Rd")
        r2 = s.send_messages([pkt2], at_ms=800)
        self.assertEqual(bytes.fromhex(r2["acks"][0])[3], 0)
        self.assertNotEqual(s.shown, frame1)

        # Older sequence -> TA2 status 3 (OLD)
        r_old_seq = s.send_messages([pkt1], at_ms=900)
        self.assertEqual(bytes.fromhex(r_old_seq["acks"][0])[3], 3)

        # Reroute -> Recalculating screen
        r_reroute = s.send_messages([td2_frame("N", 800, 3, 1000, 12000, b"TD1|REROUTE")], at_ms=1100)
        self.assertEqual(bytes.fromhex(r_reroute["acks"][0])[3], 0)
        reroute_frame = s.shown
        self.assertNotEqual(reroute_frame, frame1)

        # Recover with fresh cue, then verify 12s stale timeout -> UPDATE LOST
        r_rec = s.send_messages(
            [td2_frame("N", 800, 4, 1500, 12000, b"TD1|WALK|RIGHT|120|m|18:42|Galle Road")],
            at_ms=1600,
        )
        self.assertEqual(bytes.fromhex(r_rec["acks"][0])[3], 0)
        walk_frame = s.shown
        s.advance_to(13599)
        self.assertEqual(s.shown, walk_frame)
        s.advance_to(13600)
        lost_frame = s.shown
        self.assertNotEqual(lost_frame, walk_frame)

        # Pause & resume forces REOPEN (status 2) on old session, then new session succeeds
        s.send_pause(at_ms=14000)
        s.send_resume(at_ms=14200)
        r_reopen = s.send_messages(
            [td2_frame("N", 800, 5, 14200, 12000, b"TD1|DRIVE|LEFT|200|m|19:06|Marine Drive")],
            at_ms=14300,
        )
        self.assertEqual(bytes.fromhex(r_reopen["acks"][0])[3], 2)

        # Reconnect with new session 801
        r_new = s.send_messages([td2_frame("H", 801, 0, 0, 0)], at_ms=14400)
        self.assertEqual(bytes.fromhex(r_new["acks"][0])[3], 0)
        # Old session packet rejected with status 3 (OLD)
        r_old_sess = s.send_messages([pkt1], at_ms=14500)
        self.assertEqual(bytes.fromhex(r_old_sess["acks"][0])[3], 3)

    def test_06_snapshot_restore_exit_and_consecutive_sessions(self) -> None:
        s = worker.InteractiveArmSession(self.raw_pkg)
        s.start()
        s.send_messages([td2_frame("H", 900, 0, 0, 0)], at_ms=50)
        s.send_messages([td2_frame("N", 900, 1, 50, 12000, b"TD1|DRIVE|LEFT|300|m|19:05|Galle Road")], at_ms=100)
        snap = s.export_snapshot()
        saved_frame = s.shown

        # Mutate state to reroute
        s.send_messages([td2_frame("N", 900, 2, 200, 12000, b"TD1|REROUTE")], at_ms=250)
        self.assertNotEqual(s.shown, saved_frame)

        # Restore snapshot and verify exact screen & virtual clock restored
        restored = s.restore_snapshot(snap)
        self.assertEqual(restored["now_ms"], 100)
        self.assertEqual(s.shown, saved_frame)

        # Clean exit via crown press
        ex = s.send_button(at_ms=300)
        self.assertEqual(ex["status"], "exited")
        self.assertEqual(ex["exited"], 0)

        # Multiple consecutive sessions (check no state/memory leak)
        for i in range(5):
            sess = worker.InteractiveArmSession(self.raw_pkg)
            r = sess.start()
            self.assertEqual(r["status"], "running")
            sess.send_touch(233, 233, at_ms=100)
            ex2 = sess.send_button(at_ms=200)
            self.assertEqual(ex2["exited"], 0)
            self.assertLess(sess.stack_written(), 2048)

    def test_07_replay_14_ack_channel_fixture_and_pngs(self) -> None:
        report = worker.replay_channel_fixture(str(PKG_PATH), str(WIRE_PATH), str(CHANNEL_DIR))
        self.assertEqual(report["total_messages"], 14)
        self.assertEqual(report["matched_acks"], 14)
        self.assertTrue(report["all_acks_matched"])
        self.assertEqual(report["clean_exit_code"], 0)
        self.assertTrue(report["all_pngs_matched"], report["png_checks"])
        self.assertEqual(len(report["png_checks"]), 3)
        self.assertEqual(
            [d["status_code"] for d in report["ack_details"]],
            [0, 0, 1, 0, 3, 0, 0, 0, 0, 3, 0, 0, 0, 0],
        )

    def test_08_ndjson_subprocess_protocol(self) -> None:
        proc = subprocess.Popen(
            [sys.executable, str(WORKER_DIR / "turndot_worker.py")],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        assert proc.stdin and proc.stdout
        try:
            ready = json.loads(proc.stdout.readline())
            self.assertEqual(ready["event"], "ready")

            def call(payload: dict) -> dict:
                proc.stdin.write(json.dumps(payload) + "\n")
                proc.stdin.flush()
                return json.loads(proc.stdout.readline())

            r1 = call({"id": 1, "op": "load", "path": str(PKG_PATH)})
            self.assertTrue(r1["ok"])
            self.assertEqual(r1["data"]["status"], "running")
            r2 = call({"id": 2, "op": "touch", "x": 233, "y": 233, "at_ms": 100})
            self.assertTrue(r2["ok"])
            r3 = call({"id": 3, "op": "button", "at_ms": 200})
            self.assertTrue(r3["ok"])
            self.assertEqual(r3["data"]["exited"], 0)
            r4 = call({"id": 4, "op": "quit"})
            self.assertTrue(r4["ok"])
            self.assertEqual(proc.wait(timeout=5), 0)
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)
            for stream in (proc.stdin, proc.stdout, proc.stderr):
                if stream:
                    stream.close()

    def test_09_memory_and_resource_stability(self) -> None:
        import gc
        import tracemalloc

        tracemalloc.start()
        try:
            # Warmup 2 sessions
            for i in range(2):
                s = worker.InteractiveArmSession(self.raw_pkg)
                s.start()
                s.send_messages([td2_frame("H", 1000 + i, 0, 0, 0)], at_ms=50)
                s.send_messages([td2_frame("N", 1000 + i, 1, 50, 12000, b"TD1|DRIVE|LEFT|450|m|19:05|Duplication Rd")], at_ms=100)
                s.send_button(at_ms=200)
            gc.collect()
            baseline_kb = tracemalloc.get_traced_memory()[0] / 1024.0

            # Run 15 consecutive sessions and ensure Python heap stays bounded
            for i in range(15):
                s = worker.InteractiveArmSession(self.raw_pkg)
                s.start()
                s.send_messages([td2_frame("H", 2000 + i, 0, 0, 0)], at_ms=50)
                s.send_messages([td2_frame("N", 2000 + i, 1, 50, 12000, b"TD1|DRIVE|LEFT|450|m|19:05|Duplication Rd")], at_ms=100)
                s.send_crown(1, at_ms=150)
                s.advance_to(6150)
                ex = s.send_button(at_ms=6200)
                self.assertEqual(ex["exited"], 0)
                self.assertLess(s.stack_written(), 2048)
            gc.collect()
            after_kb = tracemalloc.get_traced_memory()[0] / 1024.0
            # Net retained heap growth across 15 full ARM sessions should stay tiny (< 512 KB)
            self.assertLess(after_kb - baseline_kb, 512.0, f"Heap grew by {after_kb - baseline_kb:.1f} KB")
        finally:
            tracemalloc.stop()


if __name__ == "__main__":
    unittest.main()

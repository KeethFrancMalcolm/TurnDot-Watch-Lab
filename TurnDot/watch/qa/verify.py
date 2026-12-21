"""Run the identical journeys in wp2-sim and an isolated ARM emulator.
Compare the app pixels, with no dependence on screenshots from hardware.
Run from the TurnDot project root, after bash tests/check.sh, watch/build.sh and watch/sdk-sim.sh.
"""

import json
import os
import struct
import subprocess
import zlib
from pathlib import Path

import numpy as np
from arm import Arm
from wp2apps import package

build = Path("build")
out = build / "journeys"
out.mkdir(exist_ok=True)
raw = (build / "TurnDot-0.6.0.wp2app").read_bytes()
subprocess.run(
    [
        "java",
        "-m",
        "jdk.compiler/com.sun.tools.javac.Main",
        "-encoding",
        "UTF-8",
        "-d",
        "build",
        "phone/src/lk/turndot/Cue.java",
        "tests/WatchFeed.java",
    ],
    check=True,
)
feed = (
    subprocess.check_output(["java", "-cp", "build", "lk.turndot.WatchFeed"])
    .decode()
    .splitlines()
)
assert feed[:2] == ["TD1|MAPS|HEAD NORTH|||21:04|", "TD1|MAPS|LEFT|300|m|21:22|Park St"]
sample = (build / "sample.txt").read_text().splitlines()
assert len(sample) == 31
pack = package.parse(raw)
assert package.models(pack.image) == ["wp3"] and pack.abi_minor == 3
Arm(raw, [], width=454).run(-1)
Arm(raw, [], minor=2).run(-2)


def png(path):
    # The SDK produces unfiltered 466x466 RGB8 PNG files.
    data = path.read_bytes()
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    pos = 8
    payload = bytearray()
    while pos < len(data):
        size, kind = struct.unpack_from(">I4s", data, pos)
        if kind == b"IDAT":
            payload += data[pos + 8 : pos + 8 + size]
        pos += size + 12
    rows = np.frombuffer(zlib.decompress(payload), np.uint8).reshape(466, 1 + 466 * 3)
    assert not rows[:, 0].any()
    return rows[:, 1:].reshape(466, 466, 3)


def pixels(data):
    b = np.frombuffer(data, dtype="<u2").reshape(466, 466)
    r, g, b = b >> 11, (b >> 5) & 63, b & 31
    return np.stack(
        [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)], axis=-1
    ).astype(np.uint8)


class Script:
    def __init__(self, name):
        self.name = name
        self.at = 0
        self.timeline = []
        self.commands = []
        self.paused = False
        self.wait(120)

    def wait(self, n):
        self.at += n
        self.commands.append(f"wait {n}")
        return self

    def event(self, k, arg=0):
        text = k
        if k == "m":
            text += " " + arg
            arg = arg.encode("ascii")
        if k == "c":
            text += f" {arg}"
        if k == "down":
            text += " 233 233"
        if k == "p":
            self.paused = not self.paused
            arg = 5 if self.paused else 6
        if k == "shot":
            text += " " + arg
        self.timeline.append((self.at, k, arg))
        self.commands.append(text)
        return self

    def shot(self, label):
        return self.wait(100).event("shot", label).wait(80)

    def cue(self, packet, label):
        return self.event("m", packet).shot(label)

    def run(self):
        self.event("b")
        folder = out / self.name
        folder.mkdir(exist_ok=True)
        script = folder / "events.txt"
        script.write_text("\n".join(self.commands) + "\n")
        subprocess.run(
            [
                "build/sim/turndot",
                "--headless",
                "--epoch",
                "1797849900",
                "--frames",
                folder,
                "--script",
                script,
                "--store",
                folder,
            ],
            env=dict(os.environ, TZ="UTC"),
            timeout=15,
            check=True,
        )
        log = [
            json.loads(line) for line in (folder / "log.jsonl").read_text().splitlines()
        ]
        end = next(i for i in log if i["ev"] == "end")
        assert end["reason"] == "exit" and end["code"] == 0, end
        assert not any(i["ev"] == "host_msg_refused" for i in log)
        arm = Arm(raw, self.timeline).run()
        assert end["shows"] == arm.flips, (self.name, end["shows"], arm.flips)
        for label, frame in arm.frames.items():
            a = pixels(frame)
            b = png(folder / (label + ".png"))
            # The simulator paints a loader clock on top. Compare every app pixel
            # outside its reserved 88x32 area, and insist that the app leaves it blank.
            assert not a[:32, 189:277].any(), label
            diff = (a != b).any(axis=2)
            diff[:32, 189:277] = False
            assert not diff.any(), (label, int(diff.sum()), np.argwhere(diff)[0])
            assert (a != 0).sum() > 2000
        print(
            self.name,
            arm.flips,
            "presentations,",
            len(arm.frames),
            "matched screens,",
            arm.stack_written,
            "stack bytes touched",
            flush=True,
        )
        results.append(
            {
                "test": self.name,
                "matching_screens": list(arm.frames),
                "presents": arm.flips,
                "max_stack_bytes_observed": arm.stack_written,
                "return_code": 0,
                "virtual_ms": self.at,
            }
        )
        return arm.frames


results = []
a = "TD1|DRIVE|LEFT|450|m|19:05|Duplication Rd"
b = "TD1|DRIVE|LEFT|225|m|19:06|Duplication Rd"
c = "TD1|DRIVE|RIGHT|100|m|19:06|Park St"
d = "TD1|DRIVE|LEFT|25|m|19:06|Duplication Rd"
v = Script("navigation").shot("home").cue(a, "left").event("c", 1).shot("eta")
v.cue(b, "new_eta").event("c", -1).shot("closer").event("c", 1).shot("eta_again")
v.cue(d, "near").event("c", 1).cue(c, "right").event("down").shot("tap").wait(
    6050
).shot("auto_return")
v.cue("TD1|REROUTE", "reroute").cue(a, "recovered").cue("TD1|STOP", "ended")
shots = v.run()
assert shots["left"] == shots["recovered"] and shots["right"] == shots["auto_return"]
assert shots["new_eta"] == shots["eta_again"] and shots["new_eta"] != shots["eta"]
assert len(set(shots.values())) == 10
loss = (
    Script("connection")
    .cue(a, "live")
    .wait(4500)
    .cue(a, "same")
    .wait(11500)
    .shot("still_fresh")
    .wait(450)
    .shot("timeout")
)
loss.event("c", 1).shot("no_revival").cue(c, "back").cue(
    "TD1|LOST", "explicit_loss"
).cue(b, "connected")
loss.event("p").wait(450).event("p").shot("after_resume").cue(a, "resumed").cue(
    "TD1|DRIVE|LEFT|300|m|39:99|Street", "bad"
)
loss.cue("TD1|WALK|FLY|80|m|16:20|Road", "invalid").event("m", b).event("m", a).cue(
    c, "latest"
)
x = loss.run()
assert x["live"] == x["same"] == x["still_fresh"] == x["resumed"] == shots["left"]
assert (
    x["timeout"] == x["no_revival"] == x["explicit_loss"] and x["timeout"] != x["live"]
)
assert x["after_resume"] != x["connected"] and x["bad"] == x["invalid"] != x["resumed"]
assert x["latest"] == x["back"] == shots["right"]
assert results[-1]["presents"] == 10
t = (
    Script("demo")
    .event("down")
    .shot("walk_demo")
    .wait(950)
    .shot("countdown")
    .event("c", 1)
    .shot("demo_eta")
)
z = t.cue(a, "override").wait(2700).shot("no_demo").run()
assert (
    z["walk_demo"] != z["countdown"] and z["override"] == z["no_demo"] == shots["left"]
)
f = Script("phone_parser")
for i, line in enumerate(feed):
    f.cue(line, f"parsed_{i:02d}")
parsed = f.run()
assert len(set(parsed.values())) == len(feed) and x["bad"] not in parsed.values()
t = Script("all_modes")
for i, line in enumerate(sample):
    t.cue(line, f"step_{i:02d}")
screens = t.run()
assert x["bad"] not in screens.values()
summary = {
    "version": "0.6.0",
    "model": "wp3",
    "sdk": "9545666ffc720017b4baa66c7fb672df612a4de6",
    "hardware_test": False,
    "radio_test": False,
    "firmware_test": False,
    "host": "community wp2-sim",
    "cpu": "Unicorn Cortex-M4, SDK calls simulated",
    "comparison": "All 466x466 RGB pixels except the simulator clock. The ARM output must leave its 88x32 area blank.",
    "incompatible_abi_rejected": True,
    "unexpected_screen_width_rejected": True,
    "matches": sum(len(r["matching_screens"]) for r in results),
    "runs": results,
}
(out / "report.json").write_text(json.dumps(summary, indent=2) + "\n")
print(summary["matches"], "screens matched in", len(results), "journeys")

"""The production TurnLink sends variable-timing frames to wp2-sim over localhost.
Compare each response and frame with the packaged ARM app and Android native renderer."""

from pathlib import Path
import os, json, socket, subprocess, time
import numpy as np
from arm64 import run as run_phone
from arm import Arm
from wp2apps import icon

out = Path("build/journeys/channel")
out.mkdir(parents=True, exist_ok=True)
src = Path("phone/src/lk/turndot")
subprocess.run(
    [
        "java",
        "-m",
        "jdk.compiler/com.sun.tools.javac.Main",
        "-encoding",
        "UTF-8",
        "-d",
        "build",
        *[src / (n + ".java") for n in ("TurnLink", "NativeFace", "Cue")],
        "tests/SessionTest.java",
    ],
    check=True,
)
with socket.socket() as reserved:
    reserved.bind(("127.0.0.1", 0))
    port = reserved.getsockname()[1]
args = [
    "build/sim/turndot",
    "--realtime",
    "--frames",
    out,
    "--store",
    out,
    "--tcp",
    str(port),
    "--epoch",
    "1797849900",
    "--until",
    "13000",
    "--do",
    "wait 7030; shot expired; wait 1120; shot recovered; wait 250; b",
]
proc = subprocess.Popen(args, env=dict(os.environ, TZ="UTC"), stdout=subprocess.DEVNULL)
try:
    time.sleep(0.2)
    subprocess.run(
        [
            "java",
            "-Djava.library.path=build/mobile/x86_64",
            "-cp",
            "build",
            "lk.turndot.SessionTest",
            str(port),
            out,
        ],
        timeout=11,
        check=True,
    )
    assert proc.wait(timeout=5) == 0
finally:
    if proc.poll() is None:
        proc.terminate()
        proc.wait(timeout=4)
timeline = []
receipts = []
labels = []
for row in (out / "wire.txt").read_text().splitlines():
    stamp, frame, receipt, label = row.split()
    timeline.extend(
        [(int(stamp), "m", bytes.fromhex(frame)), (int(stamp), "shot", label)]
    )
    receipts.append(bytes.fromhex(receipt))
    labels.append(label)
timeline.append((7600, "b", 0))
a = Arm(Path("build/TurnDot-0.6.0.wp2app").read_bytes(), timeline).run()
assert a.receipts == receipts
apk = Path("build/TurnDot-0.6.0.apk")
phone_frames = run_phone(apk, out) if apk.exists() else None


def rgb(frame):
    v = np.frombuffer(frame, dtype="<u2").reshape(466, 466)
    r, g, b = v >> 11, (v >> 5) & 63, v & 31
    return np.stack(
        [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)], axis=-1
    ).astype(np.uint8)


for name, frame in a.frames.items():
    ref = np.fromfile(out / (name + ".bgra"), dtype=np.uint8).reshape(466, 466, 4)
    assert (ref[:, :, 3] == 255).all() and (ref[:, :, 2::-1] == rgb(frame)).all(), name
    (out / (name + ".bgra")).unlink()
for name, index in [("expired", -3), ("recovered", -1)]:
    _, _, px = icon.read_png((out / (name + ".png")).read_bytes())
    panel = np.frombuffer(px, dtype=np.uint8).reshape(466, 466, 4)
    assert (panel[32:, :, :3] == rgb(a.frames[labels[index]])[32:]).all(), name
assert (
    a.frames[labels[1]] == a.frames[labels[2]]
    and a.frames[labels[3]] == a.frames[labels[4]]
)
assert a.frames[labels[8]] == a.frames[labels[9]]
# Results contain only synthetic sample messages.
meta = {
    "matched_apk_arm64_screens": phone_frames,
    "receipts": len(receipts),
    "results": [r[3] for r in receipts],
    "matched_jni_sdk_arm": True,
    "matched_jni_arm_screens": len(a.frames),
    "presentations_arm": a.flips,
    "stack_touched_bytes": a.stack_written,
    "link": "localhost, Java sender to SDK simulator, 2 socket sessions",
    "stale_source": True,
    "disconnect_recovery": True,
    "ble": False,
}
(out / "result.json").write_text(json.dumps(meta, indent=2) + "\n")
print(meta)

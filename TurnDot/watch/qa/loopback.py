"""Time a real localhost-only SDK session against simulated Maps notices.
Driver follows the SDK virtual test. All frames and notifications are test fixtures."""

import json
import os
import socket
import subprocess
import time
from pathlib import Path

from wp2apps import icon

build = Path("build")
out = build / "journeys" / "loopback"
out.mkdir(exist_ok=True)
for f in out.glob("*.png"):
    f.unlink()
feed = subprocess.check_output(
    ["java", "-cp", "build", "lk.turndot.WatchFeed"]
).splitlines()
events = [
    (feed[0], "phone_parser/parsed_00"),
    (feed[1], "phone_parser/parsed_01"),
    (feed[2], "phone_parser/parsed_02"),
    (feed[3], "phone_parser/parsed_03"),
    (b"TD1|REROUTE", "navigation/reroute"),
    (feed[6], "phone_parser/parsed_06"),
]
script = (
    "; ".join(f"wait 850; shot check_{i}" for i in range(len(events)))
    + "; wait 12300; shot stale; wait 150; b"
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
    "21000",
    "--do",
    script,
]
proc = subprocess.Popen(args, env=dict(os.environ, TZ="UTC"))
try:
    start = time.monotonic()
    while True:
        try:
            conn = socket.create_connection(("127.0.0.1", port), timeout=1)
            break
        except ConnectionRefusedError:
            if time.monotonic() - start > 0.55:
                raise
            time.sleep(0.01)
    with conn:
        for i, (msg, _) in enumerate(events):
            conn.sendall(msg.hex().encode("ascii") + b"\n")
            while not (out / f"check_{i}.png").exists():
                assert time.monotonic() - start < 8
                time.sleep(0.02)
    assert proc.wait(timeout=20) == 0
finally:
    if proc.poll() is None:
        proc.terminate()
        proc.wait(timeout=4)


def read(path):
    w, h, data = icon.read_png(path.read_bytes())
    assert w == h == 466
    return data[32 * 466 * 4 :]


def match(observed, target):
    assert read(out / (observed + ".png")) == read(out.parent / (target + ".png")), (
        observed
    )


for i, (_, target) in enumerate(events):
    match(f"check_{i}", target)
match("stale", "connection/timeout")
log = [json.loads(line) for line in (out / "log.jsonl").read_text().splitlines()]
assert [e["text"] for e in log if e["ev"] == "msg"] == [
    msg.decode("ascii") for msg, _ in events
]
assert any(e["ev"] == "end" and e["reason"] == "exit" and e["code"] == 0 for e in log)
print(
    "Passed. Six localhost messages and the timeout after transport loss matched the SDK screen references below the clock."
)

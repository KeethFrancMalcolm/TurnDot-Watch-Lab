#!/usr/bin/env bash
# Run from the project root with CMF_SDK set to the exact revision in README.md.
set -euo pipefail
cd "$(dirname "$0")/.."
export CMF_SDK="$(cd "${CMF_SDK:?community SDK directory}" && pwd)"
export PYTHONPATH="$CMF_SDK/src${PYTHONPATH:+:${PYTHONPATH}}"
export PYTHONDONTWRITEBYTECODE=1
mkdir -p build
bash tests/check.sh 2>&1 |tee build/core.log
bash phone/native/build.sh 2>&1 |tee build/native-build.log
java -m jdk.compiler/com.sun.tools.javac.Main -encoding UTF-8 -d build phone/src/lk/turndot/{Cue,TurnLink,NativeFace}.java tests/Smoke.java
java -Djava.library.path=build/mobile/x86_64 -cp build lk.turndot.Smoke 2>&1 |tee build/sender.log
bash watch/build.sh 2>&1 |tee build/arm-build.log
bash watch/sdk-sim.sh 2>&1 |tee build/sim-build.log
bash watch/preview/build.sh
python3 watch/qa/verify.py 2>&1 |tee build/matches.log
python3 watch/qa/loopback.py 2>&1 |tee build/loopback.log
python3 watch/qa/session.py 2>&1 |tee build/session.log
python3 watch/qa/preview.py 2>&1 |tee build/preview.log

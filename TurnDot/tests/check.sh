#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p build/frames
java -m jdk.compiler/com.sun.tools.javac.Main -encoding UTF-8 -d build phone/src/lk/turndot/Cue.java tests/CueTest.java
java -cp build lk.turndot.CueTest > build/sample.txt
rustc --edition=2024 --test watch/src/main.rs -o build/face-tests
build/face-tests
rustc --edition=2024 -O watch/src/main.rs -o build/preview
(cd build/frames; ../preview < ../sample.txt)

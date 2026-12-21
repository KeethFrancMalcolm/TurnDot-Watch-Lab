#!/usr/bin/env bash
# Linux x86_64. Jars and test platform configured in the adjacent README.
set -euo pipefail
cd "$(dirname "$0")/../.."
root="$PWD"
sdk="${ANDROID_HOME:-$HOME/Android/Sdk}"
platform="${PLATFORM:-$sdk/platforms/android-36/android.jar}"
deps="$(cd "${TD_TEST_JARS:?path to Robolectric dependencies}" && pwd)"
lib="$root/build/mobile/x86_64"
test -s "$lib/libturndot.so" || bash phone/native/build.sh
mkdir -p build/android/src/lk/turndot
dest="$(mktemp -d "$root/build/android/classes.XXXXXX")"
trap 'rm -rf "$dest"' EXIT
echo 'package lk.turndot; final class R {static class drawable {static int cue=1;}}' >build/android/src/lk/turndot/R.java
java -m jdk.compiler/com.sun.tools.javac.Main -encoding UTF-8 -proc:none -d "$dest" -cp "$platform:$(printf '%s:' "$deps"/*.jar)" build/android/src/lk/turndot/R.java phone/src/lk/turndot/*.java tests/android/*.java
cd build/android
java -Djava.library.path="$lib" -Drobolectric.offline=true -Drobolectric.dependency.dir="$deps" -cp "$dest:$deps/*" org.junit.runner.JUnitCore lk.turndot.DialTest lk.turndot.PanelTest lk.turndot.BleTest 2>&1 |tee junit.log

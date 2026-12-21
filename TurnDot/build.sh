#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk="${ANDROID_HOME:-$HOME/Android/Sdk}"
bt="${TOOLS:-$sdk/build-tools/36.0.0}"
jar="${PLATFORM:-$sdk/platforms/android-36/android.jar}"
compile(){ java -m jdk.compiler/com.sun.tools.javac.Main "$@"; }
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
mkdir -p "$out"/{gen,classes,dex} build
bash phone/native/build.sh
for abi in arm64-v8a armeabi-v7a x86 x86_64; do
    mkdir -p "$out/lib/$abi"
    cp "build/mobile/$abi/libturndot.so" "$out/lib/$abi/"
done
"$bt/aapt2" compile --dir phone/res -o "$out/res.zip"
"$bt/aapt2" link -o "$out/raw.apk" -I "$jar" --manifest phone/AndroidManifest.xml --java "$out/gen" "$out/res.zip"
compile -encoding UTF-8 -source 8 -target 8 -Xlint:-options -bootclasspath "$jar" -cp "$bt/core-lambda-stubs.jar" -d "$out/classes" $(find phone/src "$out/gen" -name '*.java')
"$bt/d8" --release --min-api 28 --lib "$jar" --output "$out/dex" $(find "$out/classes" -name '*.class')
(cd "$out/dex" && zip -q -0 ../raw.apk classes.dex)
(cd "$out" && zip -q -0 raw.apk lib/*/libturndot.so)
"$bt/zipalign" -f -P 16 4 "$out/raw.apk" "$out/aligned.apk"
key="${TURN_DOT_KEY:-$HOME/.android/turndot-test.jks}"
mkdir -p "$(dirname "$key")"
if [[ ! -e "$key" ]]; then
  (umask 077; keytool -genkeypair -keystore "$key" -storepass android -keypass android -alias turndot -keyalg RSA -keysize 3072 -validity 3650 -dname "CN=TurnDot Prototype")
fi
apk=build/TurnDot-0.6.0.apk
"$bt/apksigner" sign --ks "$key" --ks-pass pass:android --ks-key-alias turndot --out "$apk" "$out/aligned.apk"
"$bt/apksigner" verify --verbose --print-certs "$apk"
"$bt/zipalign" -c -P 16 4 "$apk"
"$bt/aapt" dump badging "$apk" | head -12 || true
sha256sum "$apk"

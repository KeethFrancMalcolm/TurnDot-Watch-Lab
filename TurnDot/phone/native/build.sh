#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/../.."
linker="$(rustc --print sysroot)/lib/rustlib/$(rustc -vV | sed -n 's/^host: //p')/bin/rust-lld"
mkdir -p build/mobile
printf '{global: Java_lk_turndot_NativeFace_process; local: *;};\n' > build/mobile/exports.txt
build_abi() {
  local target="$1" dir="build/mobile/$2"
  mkdir -p "$dir"
  local flags=(--target "$target" --edition=2024 -C opt-level=s -C codegen-units=1 -C embed-bitcode=yes -C panic=abort -C relocation-model=pic)
  rustc "${flags[@]}" --crate-type=rlib --crate-name=jni_sys phone/native/vendor/jni_sys.rs -o "$dir/libjni_sys.rlib"
  rustc "${flags[@]}" --crate-type=staticlib --crate-name=tdmobile -C lto=fat --extern jni_sys="$dir/libjni_sys.rlib" phone/native/mobile.rs -o "$dir/mobile.a"
  "$linker" -flavor gnu -shared --gc-sections -soname libturndot.so -z max-page-size=16384 -z relro -z now -z noexecstack -s --hash-style=both --version-script=build/mobile/exports.txt -u Java_lk_turndot_NativeFace_process "$dir/mobile.a" -o "$dir/libturndot.so"
  readelf --dyn-syms -W "$dir/libturndot.so" |grep -E 'UND|Java_lk'
}
build_abi aarch64-linux-android arm64-v8a
build_abi x86_64-linux-android x86_64
build_abi armv7-linux-androideabi armeabi-v7a
build_abi i686-linux-android x86

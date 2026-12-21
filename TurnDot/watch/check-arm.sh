#!/usr/bin/env bash
# Compile and link an ELF for static inspection. No pairing, installation or firmware operations.
set -eu
cd "$(dirname "$0")/.."
sdk="${CMF_SDK:?Set CMF_SDK to the path of a local fmctools/cmf-watch-sdk checkout}/sdk/cmf-wp2-app"
flags=(--edition=2024 --remap-path-prefix="$CMF_SDK=cmf-watch-sdk" --target thumbv7em-none-eabi -C panic=abort -C opt-level=s -C target-feature=+no-movt -C codegen-units=1 -C embed-bitcode=yes)
mkdir -p build
export WP2_ICON="$PWD/build/TurnDot.wp2icon"
PYTHONPATH="$CMF_SDK/src" python3 -m wp2apps.icon watch/icon.png "$WP2_ICON"
rustc "${flags[@]}" --crate-type rlib --crate-name cmf_wp2_app "$sdk/src/lib.rs" -o build/libcmf_wp2_app.rlib
rustc "${flags[@]}" -C lto=fat --extern cmf_wp2_app=build/libcmf_wp2_app.rlib -C link-arg="-T$sdk/app.ld" -C link-arg=--emit-relocs watch/src/main.rs -o build/turndot.elf

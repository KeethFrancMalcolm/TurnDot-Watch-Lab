#!/usr/bin/env bash
# SDK simulator, native host executable, no device operations.
set -euo pipefail
cd "$(dirname "$0")/.."
export CMF_SDK="$(cd "${CMF_SDK:?path to community cmf-watch-sdk}" && pwd)"
sdk="$CMF_SDK/sdk/cmf-wp2-app"
(cd "$CMF_SDK/sim" && cargo build -q --locked --release)
lib="$CMF_SDK/sim/target/release"
mkdir -p build/sim
flags=(--edition=2024 --cfg wp2_sim -C opt-level=2 -L "native=$lib" -C "link-arg=-Wl,-rpath,$lib")
rustc "${flags[@]}" --crate-type rlib --crate-name cmf_wp2_app "$sdk/src/lib.rs" -o build/sim/libcmf_wp2_app.rlib
rustc "${flags[@]}" --extern cmf_wp2_app=build/sim/libcmf_wp2_app.rlib watch/src/main.rs -o build/sim/turndot

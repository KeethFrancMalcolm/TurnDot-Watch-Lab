#!/usr/bin/env bash
# Produce a WP3-only application package for offline validation.
set -euo pipefail
cd "$(dirname "$0")/.."
export CMF_SDK="$(cd "${CMF_SDK:?path to community cmf-watch-sdk}" && pwd)"
export PYTHONPATH="$CMF_SDK/src${PYTHONPATH:+:${PYTHONPATH}}"
hashes="$PWD/SDK-SHA256.txt"
(cd "$CMF_SDK/sdk/cmf-wp2-app" && sha256sum -c "$hashes")
bash watch/check-arm.sh
copy="${OBJCOPY:-llvm-objcopy}"
if ! command -v "$copy" >/dev/null; then copy=rust-objcopy; fi
"$copy" -O binary --set-section-flags .data=alloc,load,contents build/turndot.elf build/turndot.bin
python3 watch/package.py

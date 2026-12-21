#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p build
rustc --edition=2024 --target wasm32-unknown-unknown --crate-type=cdylib -C panic=abort -C opt-level=s -C strip=symbols watch/preview/player.rs -o build/turn.wasm
python3 - <<'PY'
import base64
from pathlib import Path
src=Path('watch/preview/view.html').read_text()
wasm=base64.b64encode(Path('build/turn.wasm').read_bytes()).decode()
Path('build/TurnDot-0.6.0-preview.html').write_text(src.replace('WASM_HERE',wasm))
PY

# Third-Party Notices & Licensing

TurnDot Watch Lab respects the licenses, copyrights, and trademark boundaries of all upstream projects and third-party components.

---

## 1. Upstream Emulator — `fmctools/cmf-watch-utils`

- **Repository:** https://github.com/fmctools/cmf-watch-utils
- **Revision Inspected:** `d64b763f226ff96d052d0ef83112d7234d69f875` (verified against baseline `7660d625eff7f05484ae699574d20083fa4e3e3b` / `emulator-v0.1.0-preview.12`)
- **License:** GNU Affero General Public License v3.0 (**AGPL-3.0**)
- **Full License Text:** Preserved at `upstream/cmf-watch-utils/LICENSE`
- **Usage:** ATS3089C Watch 3 Pro QEMU hardware model, WebAssembly runtime interface, input/sensor protocol, speaker buffer pacing (`speaker.mjs`), and storage snapshot protocol. Because TurnDot Watch Lab integrates AGPL-3.0 upstream emulator code, this combined work respects AGPL-3.0 obligations and maintains clear separation between upstream sources (`upstream/`) and TurnDot Watch Lab's adapter/UI layer.

## 2. Community Smartwatch SDK — `fmctools/cmf-watch-sdk`

- **Repository:** https://github.com/fmctools/cmf-watch-sdk
- **Revision:** `9545666ffc720017b4baa66c7fb672df612a4de6`
- **License:** MIT License (Copyright (c) 2026 Egor Kolesnikov)
- **Full License Text:** Preserved at `upstream/cmf-watch-sdk/LICENSE` and `TurnDot/watch/CMF-SDK-LICENSE.txt`
- **Usage:** `.wp2app` package parsing, CRC validation, model compatibility checks, and 96×96 CF5 icon decoding (`wp2apps`).

## 3. Unicorn CPU Emulator Engine

- **Project:** https://www.unicorn-engine.org/ (`unicorn==2.1.4`)
- **License:** GNU General Public License v2.0 (GPL-2.0)
- **Usage:** Standalone ARM Cortex-M4 Thumb CPU emulation for executing compiled `.wp2app` binaries in Mode B.

## 4. QEMU / qemu-wasm

- **Project:** https://www.qemu.org/ and `ktock/qemu-wasm` (`0ef7b4e2814b231705d8371dd7997f5b72e70baf`)
- **License:** GNU General Public License v2.0 (GPL-2.0)
- **Usage:** Underlying ARM emulator compiled to WebAssembly by upstream CI for Mode A.

## 5. Desktop Application & UI Dependencies

- **Electron** — MIT License
- **React & React DOM** — MIT License
- **Vite & TypeScript** — MIT / Apache-2.0 License
- **Tailwind CSS** — MIT License
- **Three.js** — MIT License (optional 3D interactive watch inspection view)
- **Lucide Icons** — ISC License
- **NumPy** — BSD-3-Clause License
- **PyInstaller** — GPL-2.0 with Bootloader Exception

## 6. Proprietary Firmware & Artwork Notice

- **Nothing / CMF Trademarks:** "Nothing", "CMF", "CMF Watch 3 Pro", and "Nothing X" are trademarks of Nothing Technology Limited. TurnDot Watch Lab is an independent, unofficial development tool and is not affiliated with or endorsed by Nothing.
- **Firmware Exclusion:** Proprietary Nothing/CMF Watch 3 Pro stock firmware (`1.0.1.77`) images and vendor-owned Nothing X watch renders are **NOT** redistributed in this repository or in the packaged Windows installer/portable ZIP. Users acquire or import Watch 3 Pro stock firmware fixtures locally via the guided First-Run Setup Wizard for personal local emulation only.
- **Original Watch Hardware Model:** The 2D vector and interactive 3D silver/light-grey CMF Watch 3 Pro chassis rendered in TurnDot Watch Lab are original procedural vector/3D artwork created for this project.

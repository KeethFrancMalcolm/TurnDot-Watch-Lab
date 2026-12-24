import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const venvPython = path.join(root, 'worker', '.venv', 'Scripts', 'python.exe');
if (!fs.existsSync(venvPython)) {
  console.error(`Missing Python 3.11 venv at ${venvPython}. Run py -3.11 -m venv worker\\.venv first.`);
  process.exit(1);
}

const outDir = path.join(root, 'build-worker');
const workDir = path.join(root, 'worker', 'build');
fs.mkdirSync(outDir, { recursive: true });

// Locate unicorn's native DLL directory inside the venv so PyInstaller bundles unicorn.dll cleanly.
const unicornLibDir = execFileSync(
  venvPython,
  ['-c', 'import pathlib, unicorn; print(pathlib.Path(unicorn.__file__).parent / "lib")'],
  { encoding: 'utf8' }
).trim();

const args = [
  '-m',
  'PyInstaller',
  '--noconfirm',
  '--clean',
  '--onedir',
  '--console',
  '--name',
  'turndot-arm-worker',
  '--distpath',
  outDir,
  '--workpath',
  workDir,
  '--specpath',
  workDir,
  '--paths',
  path.join(root, 'worker'),
  '--add-binary',
  `${path.join(unicornLibDir, 'unicorn.dll')};unicorn/lib`,
  '--hidden-import',
  'unicorn.unicorn_py3.arch.arm',
  '--hidden-import',
  'unicorn.unicorn_py3.arch.types',
  '--hidden-import',
  'wp2pkg',
  '--hidden-import',
  'wp3_firmware',
  path.join(root, 'worker', 'turndot_worker.py'),
];

console.log('Building standalone TurnDot ARM Cortex-M4 worker via PyInstaller...');
execFileSync(venvPython, args, { stdio: 'inherit', cwd: root });

const workerExe = path.join(outDir, 'turndot-arm-worker', 'turndot-arm-worker.exe');
// PyInstaller's bootloader sets IMAGE_DLLCHARACTERISTICS_GUARD_CF (0x4000), which causes
// Windows Control Flow Guard to abort Unicorn 2.1.4's QEMU TCG JIT with 0xC0000409.
// Clear GUARD_CF to match official CPython's python.exe (0x8160) so Unicorn JIT runs cleanly.
execFileSync(
  venvPython,
  [
    '-c',
    `import os, pefile; p = ${JSON.stringify(workerExe)}; tmp = p + '.tmp'; pe = pefile.PE(p); pe.OPTIONAL_HEADER.DllCharacteristics &= ~0x4000; pe.OPTIONAL_HEADER.CheckSum = pe.generate_checksum(); pe.write(tmp); pe.close(); os.replace(tmp, p); print('Patched DllCharacteristics for Unicorn JIT:', hex(pefile.PE(p).OPTIONAL_HEADER.DllCharacteristics))`,
  ],
  { stdio: 'inherit', cwd: root }
);
console.log(`Worker bundled at ${workerExe}`);

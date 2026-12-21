import { spawn, execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
execFileSync(process.execPath, [path.join(root, 'scripts', 'build-electron.mjs')], { stdio: 'inherit', cwd: root });

const isWin = process.platform === 'win32';
const viteBin = path.join(root, 'node_modules', '.bin', isWin ? 'vite.cmd' : 'vite');
const electronBin = path.join(root, 'node_modules', '.bin', isWin ? 'electron.cmd' : 'electron');

const vite = spawn(viteBin, [], { cwd: root, stdio: 'inherit', shell: isWin });

setTimeout(() => {
  const electron = spawn(electronBin, ['.'], {
    cwd: root,
    stdio: 'inherit',
    shell: isWin,
    env: { ...process.env, TURNDOT_DEV_URL: 'http://127.0.0.1:5173', TURNDOT_ASSET_PORT: '18765' },
  });
  electron.on('exit', (code) => {
    vite.kill();
    process.exit(code ?? 0);
  });
}, 2200);

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workerExe = path.join(root, 'build-worker', 'turndot-arm-worker', 'turndot-arm-worker.exe');
const pkg = path.join(root, 'TurnDot', 'release', 'TurnDot-0.6.0.wp2app');
const wire = path.join(root, 'TurnDot', 'evidence', 'journeys', 'channel', 'wire.txt');
const refDir = path.join(root, 'TurnDot', 'evidence', 'journeys', 'channel');

const proc = spawn(workerExe, [], { stdio: ['pipe', 'pipe', 'pipe'] });
proc.stdout.setEncoding('utf8');
let buf = '';
let passed = false;

proc.stdout.on('data', (chunk) => {
  console.log('STDOUT CHUNK:', chunk.slice(0, 220));
  buf += chunk;
  const lines = buf.split('\n');
  buf = lines.pop() || '';
  for (const line of lines) {
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.event === 'ready') {
      proc.stdin.write(JSON.stringify({ id: 99, op: 'inspect', path: pkg }) + '\n');
    } else if (msg.id === 99) {
      console.log('INSPECT OK:', msg.ok, msg.data?.name, msg.data?.sha256);
      proc.stdin.write(JSON.stringify({ id: 1, op: 'replay_channel', package_path: pkg, wire_path: wire, ref_dir: refDir }) + '\n');
    } else if (msg.id === 1) {
      console.log(
        'STANDALONE WORKER EXE 14-ACK:',
        JSON.stringify({
          ok: msg.ok,
          total_messages: msg.data?.total_messages,
          matched_acks: msg.data?.matched_acks,
          all_acks_matched: msg.data?.all_acks_matched,
          all_pngs_matched: msg.data?.all_pngs_matched,
          clean_exit_code: msg.data?.clean_exit_code,
          stack_written: msg.data?.stack_written,
          elapsed_ms: msg.elapsed_ms,
          error: msg.error,
        })
      );
      passed = Boolean(msg.ok && msg.data?.all_acks_matched && msg.data?.all_pngs_matched && msg.data?.clean_exit_code === 0);
      proc.stdin.write(JSON.stringify({ id: 2, op: 'quit' }) + '\n');
    }
  }
});

proc.stderr.on('data', (d) => console.error('STDERR:', d.toString()));
proc.on('error', (err) => console.error('SPAWN ERR:', err));
proc.on('exit', (code, sig) => {
  console.log('WORKER EXIT:', { code, sig, passed, remainingBuf: buf });
  if (!passed || code !== 0) process.exit(1);
});

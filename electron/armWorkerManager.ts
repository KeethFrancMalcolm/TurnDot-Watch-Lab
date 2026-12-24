import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import type { ArmStateResponse, ChannelReplayReport, PackageMetadata } from '../shared/types';

interface PendingCall {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

const FRAME_PIXELS = 466 * 466;

export function rgb565ToRgba(rgb565: Buffer): Uint8Array {
  if (rgb565.byteLength !== FRAME_PIXELS * 2) {
    throw new Error(`Invalid RGB565 length: ${rgb565.byteLength}`);
  }
  const rgba = new Uint8Array(FRAME_PIXELS * 4);
  for (let i = 0; i < FRAME_PIXELS; i++) {
    const v = rgb565.readUInt16LE(i * 2);
    const r = (v >> 11) & 31;
    const g = (v >> 5) & 63;
    const b = v & 31;
    const o = i * 4;
    rgba[o] = (r << 3) | (r >> 2);
    rgba[o + 1] = (g << 2) | (g >> 4);
    rgba[o + 2] = (b << 3) | (b >> 2);
    rgba[o + 3] = 255;
  }
  return rgba;
}

export class ArmWorkerManager {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingCall>();
  private readyPromise: Promise<void> | null = null;
  private stderrTail: string[] = [];

  constructor(private readonly resolveWorkerCommand: () => { command: string; args: string[]; cwd: string }) {}

  getProcessInfo(): { active: boolean; pid: number | null } {
    const active = Boolean(this.proc && !this.proc.killed && this.proc.exitCode === null);
    return { active, pid: active && typeof this.proc?.pid === 'number' ? this.proc.pid : null };
  }

  private ensureRunning(): Promise<void> {
    if (this.proc && !this.proc.killed && this.readyPromise) {
      return this.readyPromise;
    }
    const { command, args, cwd } = this.resolveWorkerCommand();
    if (!fs.existsSync(command)) {
      return Promise.reject(new Error(`ARM worker executable not found: ${command}`));
    }

    this.stderrTail = [];
    this.proc = spawn(command, args, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    this.readyPromise = new Promise<void>((resolve, reject) => {
      const startTimer = setTimeout(() => {
        reject(new Error(`ARM worker timed out during startup. ${this.stderrTail.join(' ')}`));
      }, 15000);

      let settled = false;
      this.proc!.stderr.on('data', (chunk: Buffer) => {
        this.stderrTail.push(chunk.toString('utf8').trim());
        if (this.stderrTail.length > 10) this.stderrTail.shift();
      });

      this.rl = readline.createInterface({ input: this.proc!.stdout });
      this.rl.on('line', (line: string) => {
        if (!line.trim()) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }
        if (!settled && msg.event === 'ready') {
          settled = true;
          clearTimeout(startTimer);
          resolve();
          return;
        }
        const id = Number(msg.id);
        const call = this.pending.get(id);
        if (!call) return;
        this.pending.delete(id);
        clearTimeout(call.timer);
        if (msg.ok) {
          call.resolve(msg.data);
        } else {
          call.reject(new Error(String(msg.error || 'ARM worker error')));
        }
      });

      this.proc!.on('exit', (code, signal) => {
        const err = new Error(
          `ARM worker exited unexpectedly (code=${code}, signal=${signal}). ${this.stderrTail.join(' ')}`
        );
        if (!settled) {
          settled = true;
          clearTimeout(startTimer);
          reject(err);
        }
        for (const call of this.pending.values()) {
          clearTimeout(call.timer);
          call.reject(err);
        }
        this.pending.clear();
        this.proc = null;
        this.rl = null;
        this.readyPromise = null;
      });
    });

    return this.readyPromise;
  }

  private async request<T>(payload: Record<string, unknown>, timeoutMs = 15000): Promise<T> {
    await this.ensureRunning();
    if (!this.proc || !this.proc.stdin.writable) {
      throw new Error('ARM worker stdin is not writable');
    }
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`ARM worker command '${String(payload.op)}' timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      });
      this.proc!.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
    });
  }

  private hydrateFrame(resp: ArmStateResponse): ArmStateResponse {
    if (resp.frame_rgb565_z) {
      const rgb565 = zlib.inflateSync(Buffer.from(resp.frame_rgb565_z, 'base64'));
      resp.frame_rgba = rgb565ToRgba(rgb565);
      resp.frame_rgb565_z = null;
    }
    return resp;
  }

  async inspectPackage(pkgPath: string): Promise<PackageMetadata> {
    return this.request<PackageMetadata>({ op: 'inspect', path: path.resolve(pkgPath) });
  }

  async load(pkgPath: string, width = 466, minor = 3): Promise<ArmStateResponse> {
    const resp = await this.request<ArmStateResponse>({
      op: 'load',
      path: path.resolve(pkgPath),
      width,
      minor,
    });
    return this.hydrateFrame(resp);
  }

  async reset(pkgPath?: string): Promise<ArmStateResponse> {
    const resp = await this.request<ArmStateResponse>({
      op: 'reset',
      ...(pkgPath ? { path: path.resolve(pkgPath) } : {}),
    });
    return this.hydrateFrame(resp);
  }

  async advanceTime(deltaMs: number): Promise<ArmStateResponse> {
    const resp = await this.request<ArmStateResponse>({ op: 'advance_time', delta_ms: Math.max(0, Math.round(deltaMs)) });
    return this.hydrateFrame(resp);
  }

  async setTime(nowMs: number): Promise<ArmStateResponse> {
    const resp = await this.request<ArmStateResponse>({ op: 'set_time', now_ms: Math.max(0, Math.round(nowMs)) });
    return this.hydrateFrame(resp);
  }

  async crown(delta: number, atMs?: number): Promise<ArmStateResponse> {
    const resp = await this.request<ArmStateResponse>({
      op: 'crown',
      delta: Math.round(delta),
      ...(atMs !== undefined ? { at_ms: Math.round(atMs) } : {}),
    });
    return this.hydrateFrame(resp);
  }

  async touch(x: number, y: number, atMs?: number): Promise<ArmStateResponse> {
    const resp = await this.request<ArmStateResponse>({
      op: 'touch',
      x: Math.round(x),
      y: Math.round(y),
      ...(atMs !== undefined ? { at_ms: Math.round(atMs) } : {}),
    });
    return this.hydrateFrame(resp);
  }

  async button(atMs?: number): Promise<ArmStateResponse> {
    const resp = await this.request<ArmStateResponse>({
      op: 'button',
      ...(atMs !== undefined ? { at_ms: Math.round(atMs) } : {}),
    });
    return this.hydrateFrame(resp);
  }

  async pause(atMs?: number): Promise<ArmStateResponse> {
    const resp = await this.request<ArmStateResponse>({
      op: 'pause',
      ...(atMs !== undefined ? { at_ms: Math.round(atMs) } : {}),
    });
    return this.hydrateFrame(resp);
  }

  async resume(atMs?: number): Promise<ArmStateResponse> {
    const resp = await this.request<ArmStateResponse>({
      op: 'resume',
      ...(atMs !== undefined ? { at_ms: Math.round(atMs) } : {}),
    });
    return this.hydrateFrame(resp);
  }

  async sendMessage(hex: string, atMs?: number): Promise<ArmStateResponse> {
    const resp = await this.request<ArmStateResponse>({
      op: 'message',
      hex,
      ...(atMs !== undefined ? { at_ms: Math.round(atMs) } : {}),
    });
    return this.hydrateFrame(resp);
  }

  async exportSnapshot(): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>({ op: 'snapshot' });
  }

  async restoreSnapshot(snapshot: Record<string, unknown>): Promise<ArmStateResponse> {
    const resp = await this.request<ArmStateResponse>({ op: 'restore', snapshot });
    return this.hydrateFrame(resp);
  }

  async replayChannelFixture(packagePath: string, wirePath: string, refDir?: string): Promise<ChannelReplayReport> {
    return this.request<ChannelReplayReport>(
      {
        op: 'replay_channel',
        package_path: path.resolve(packagePath),
        wire_path: path.resolve(wirePath),
        ref_dir: refDir ? path.resolve(refDir) : undefined,
      },
      30000
    );
  }

  async unpackWp3Firmware(
    inputPath: string,
    appOutPath: string,
    sdfsOutPath: string
  ): Promise<{
    board: string;
    version: string;
    input_bytes: number;
    input_sha256: string;
    app_path: string;
    sdfs_path: string;
    app_bytes: number;
    app_sha256: string;
    sdfs_bytes: number;
    sdfs_sha256: string;
    is_stock: boolean;
    has_wp3_stub: boolean;
  }> {
    return this.request(
      {
        op: 'unpack_wp3_firmware',
        input_path: path.resolve(inputPath),
        app_out: path.resolve(appOutPath),
        sdfs_out: path.resolve(sdfsOutPath),
      },
      60000
    );
  }

  async dispose(): Promise<void> {
    if (!this.proc) return;
    try {
      await this.request({ op: 'quit' }, 2000);
    } catch {
      this.proc?.kill();
    }
    this.proc = null;
    this.rl = null;
    this.readyPromise = null;
  }
}

/**
 * Virtual BLE HCI H4 Controller + GATT Central + WeWear/WP3 Stub Client.
 *
 * Connects directly to upstream QEMU's `-chardev pipe,id=wp2-hci,path=/watch/hci`
 * inside Emscripten MEMFS (no netsimd, no physical Bluetooth hardware, 100% local & virtual).
 *
 * Implements:
 * - ATS3089C BLE Controller HCI H4 command handling (matching emulator/hw/wp2_bt.h)
 * - Virtual LE peripheral connection injection (LE Connection Complete 0x3E/0x01)
 * - L2CAP CID 0x0004 (ATT) & CID 0x0005 (LE Signaling) framing + credit accounting
 * - GATT characteristic & CCCD discovery for WeWear (FFF1/FFF2/FFE2) and AT Shell (77D4FF01/02)
 * - Virtual synthetic pairing secret (AT GETSECRET / AT SETSECRET on virtual NOR)
 * - Stock WeWear bind handshake + WP3 stub Channel Key K (AES-128-CBC + CRC32)
 * - Genuine WP3 App Data Channel (0xFFFF / 0x90A5 MSG, 0x90A7 PING, 0xB0A6 EVENT)
 */

import { crc32 } from './wp3AppsStorage';

const WEWEAR_IV = new Uint8Array([
  0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x56, 0x57, 0x60, 0x61, 0x62, 0x63, 0x64, 0x65, 0x66, 0x5a,
]);

const UUID_SHELL_W = '77d4ff01-2fe2-2334-0d35-9ccd078f529c';
const UUID_SHELL_N = '77d4ff02-2fe2-2334-0d35-9ccd078f529c';
const UUID_CMD_W = '0000fff2-0000-1000-8000-00805f9b34fb';
const UUID_CMD_N = '0000fff1-0000-1000-8000-00805f9b34fb';
const UUID_DATA_N = '02f00000-0000-0000-0000-00000000ffe2';

const SYSTEM_C1 = 0xffff;
const OP_STUB_INFO = 0x90a0;
const OP_MSG = 0x90a5;
const OP_PING = 0x90a7;
const OP_STUB_EVENT = 0xb0a6;
const OP_PING_REPLY = OP_PING | 0xa000;
const OP_MSG_REPLY = OP_MSG | 0xa000;
const OP_INFO_REPLY = OP_STUB_INFO | 0xa000;

const PHONE_BIND_PAYLOAD = new Uint8Array([
  0xa5, 0x43, 0x4d, 0x46, 0x20, 0x57, 0x61, 0x74, 0x63, 0x68, 0x20, 0x50, 0x72, 0x6f, 0x20, 0x32,
]);

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export type VirtualBleLinkState =
  | 'idle'
  | 'hci_ready'
  | 'advertising'
  | 'connecting'
  | 'discovering'
  | 'handshaking'
  | 'connected'
  | 'error';

export interface VirtualBleStatus {
  state: VirtualBleLinkState;
  message: string;
  connected: boolean;
  channelReady: boolean;
  keyMode: 'none' | 'k' | 'stock';
  runningSlot: number; // 0xFF = none
  appFlags: number; // bit 0 = ABI 1.1+ app, bit 1 = paused
  stubVersion: number | null;
  modelId: number | null;
  txFrames: number;
  rxEvents: number;
}

export interface VirtualBleCallbacks {
  onStatus: (status: VirtualBleStatus) => void;
  onLog: (level: 'info' | 'warn' | 'error' | 'success', message: string, detail?: string) => void;
  onAppEvent: (ev: { seq: number; slot: number; data: Uint8Array }) => void;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function parseUuidLE(data: Uint8Array): string {
  const rev = Array.from(data).reverse();
  const hex = rev.map((b) => b.toString(16).padStart(2, '0')).join('');
  if (hex.length === 4) {
    return `0000${hex}-0000-1000-8000-00805f9b34fb`;
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return new Uint8Array(digest);
}

export async function wewearEncrypt(keyBytes: Uint8Array, plain: Uint8Array): Promise<Uint8Array> {
  const keyCopy = new Uint8Array(16);
  keyCopy.set(keyBytes.subarray(0, 16));
  const key = await crypto.subtle.importKey('raw', keyCopy.buffer, { name: 'AES-CBC' }, false, ['encrypt']);
  const body = new Uint8Array(plain.length + 4);
  body.set(plain, 0);
  new DataView(body.buffer).setUint32(plain.length, crc32(plain), true);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-CBC', iv: WEWEAR_IV }, key, body.buffer);
  return new Uint8Array(cipher);
}

export async function wewearDecrypt(keyBytes: Uint8Array, cipher: Uint8Array): Promise<Uint8Array> {
  if (!cipher.length || cipher.length % 16 !== 0) {
    throw new Error('Ciphertext length is not a multiple of 16 bytes');
  }
  const keyCopy = new Uint8Array(16);
  keyCopy.set(keyBytes.subarray(0, 16));
  const cipherCopy = new Uint8Array(cipher.byteLength);
  cipherCopy.set(cipher);
  const key = await crypto.subtle.importKey('raw', keyCopy.buffer, { name: 'AES-CBC' }, false, ['decrypt']);
  const plainWithCrc = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-CBC', iv: WEWEAR_IV }, key, cipherCopy.buffer)
  );
  if (plainWithCrc.length < 4) throw new Error('Decrypted body too short');
  const payload = plainWithCrc.subarray(0, plainWithCrc.length - 4);
  const expectedCrc = new DataView(
    plainWithCrc.buffer,
    plainWithCrc.byteOffset + payload.length,
    4
  ).getUint32(0, true);
  if (crc32(payload) !== expectedCrc) {
    throw new Error('WeWear payload CRC mismatch');
  }
  return payload;
}

export async function buildWeWearFrame(
  c1: number,
  c2: number,
  payload: Uint8Array,
  keyBytes: Uint8Array | null
): Promise<Uint8Array> {
  let body: Uint8Array;
  if (keyBytes) {
    body = await wewearEncrypt(keyBytes, payload);
  } else {
    body = new Uint8Array(payload.length + 4);
    body.set(payload, 0);
    new DataView(body.buffer).setUint32(payload.length, crc32(payload), true);
  }
  const out = new Uint8Array(11 + body.length);
  const dv = new DataView(out.buffer);
  out[0] = 0xf5;
  dv.setUint16(1, body.length, false);
  dv.setUint16(3, c1, false);
  dv.setUint16(5, 1, false);
  dv.setUint16(7, 1, false);
  dv.setUint16(9, c2, false);
  out.set(body, 11);
  return out;
}

class WeWearParser {
  private buf: Uint8Array = new Uint8Array(0);

  feed(chunk: Uint8Array): Array<{ c1: number; c2: number; body: Uint8Array }> {
    this.buf = concatBytes(this.buf, chunk);
    const out: Array<{ c1: number; c2: number; body: Uint8Array }> = [];
    while (true) {
      const start = this.buf.indexOf(0xf5);
      if (start < 0) {
        this.buf = new Uint8Array(0);
        break;
      }
      if (start > 0) this.buf = this.buf.subarray(start);
      if (this.buf.length < 11) break;
      const dv = new DataView(this.buf.buffer, this.buf.byteOffset, this.buf.byteLength);
      const length = dv.getUint16(1, false);
      const c1 = dv.getUint16(3, false);
      const c2 = dv.getUint16(9, false);
      // Plain reply 0x0048 declares length including CRC but omits CRC on wire
      const size = c1 === SYSTEM_C1 && c2 === 0x0048 ? Math.max(0, length - 4) : length;
      if (this.buf.length < 11 + size) break;
      out.push({
        c1,
        c2,
        body: this.buf.slice(11, 11 + size),
      });
      this.buf = this.buf.subarray(11 + size);
    }
    return out;
  }
}

class AsyncQueue<T> {
  private items: T[] = [];
  private waiters: Array<{ resolve: (v: T) => void; reject: (e: Error) => void; timer?: ReturnType<typeof setTimeout> }> =
    [];
  private closedError: Error | null = null;

  push(item: T): void {
    if (this.closedError) return;
    const w = this.waiters.shift();
    if (w) {
      if (w.timer) clearTimeout(w.timer);
      w.resolve(item);
      return;
    }
    if (this.items.length < 256) {
      this.items.push(item);
    }
  }

  get(timeoutMs = 8000): Promise<T> {
    if (this.items.length > 0) {
      return Promise.resolve(this.items.shift()!);
    }
    if (this.closedError) {
      return Promise.reject(this.closedError);
    }
    return new Promise<T>((resolve, reject) => {
      const entry: { resolve: (v: T) => void; reject: (e: Error) => void; timer?: ReturnType<typeof setTimeout> } = {
        resolve,
        reject,
      };
      entry.timer = setTimeout(() => {
        const idx = this.waiters.indexOf(entry);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error(`Virtual BLE queue timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.waiters.push(entry);
    });
  }

  drain(): void {
    this.items = [];
  }

  close(reason = 'Virtual BLE link closed'): void {
    this.closedError = new Error(reason);
    while (this.waiters.length) {
      const w = this.waiters.shift()!;
      if (w.timer) clearTimeout(w.timer);
      w.reject(this.closedError);
    }
  }
}

/**
 * Computes expected H4 packet byte length, or 0 if incomplete header, or -1 if invalid type.
 */
export function h4PacketSize(buf: Uint8Array): number {
  if (buf.length === 0) return 0;
  const kind = buf[0];
  if (kind === 1 || kind === 3) {
    return buf.length >= 4 ? 4 + buf[3] : 0;
  }
  if (kind === 2) {
    return buf.length >= 5 ? 5 + (buf[3] | (buf[4] << 8)) : 0;
  }
  if (kind === 4) {
    return buf.length >= 3 ? 3 + buf[2] : 0;
  }
  if (kind === 5) {
    return buf.length >= 5 ? 5 + ((buf[3] | (buf[4] << 8)) & 0x3fff) : 0;
  }
  return -1;
}

export class VirtualBleHciController {
  private disposed = false;
  private rxToWatch: number[] = []; // bytes waiting for QEMU to read from /watch/hci.in
  private txFromWatch: Uint8Array = new Uint8Array(0); // bytes received from QEMU /watch/hci.out

  private readonly bdAddr = new Uint8Array([0x01, 0x00, 0x99, 0x30, 0x46, 0x02]);
  private readonly connHandle = 0x0040;
  private advertising = false;
  private leConnected = false;
  private connectScheduled = false;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private pingInFlight = false;

  // L2CAP reassembly from watch -> host
  private l2capPending: Uint8Array = new Uint8Array(0);
  private l2capExpected = 0;
  private l2capCid = 0;

  // GATT state
  private attResponses = new AsyncQueue<Uint8Array>();
  private notifyHandlers = new Map<number, (payload: Uint8Array) => void>();
  private chars = new Map<string, { valueHandle: number; endHandle: number }>();

  // WeWear & WP3 Stub state
  private parser = new WeWearParser();
  private shellQueue = new AsyncQueue<Uint8Array>();
  private frameQueue = new AsyncQueue<{ c1: number; c2: number; body: Uint8Array }>();
  private pingQueue = new AsyncQueue<{ c1: number; c2: number; body: Uint8Array }>();
  private activeKey: Uint8Array | null = null;
  private channelKeyK: Uint8Array | null = null;
  private stockSessionKey: Uint8Array | null = null;
  private sendChain: Promise<void> = Promise.resolve();

  private status: VirtualBleStatus = {
    state: 'idle',
    message: 'Virtual BLE HCI standby',
    connected: false,
    channelReady: false,
    keyMode: 'none',
    runningSlot: 0xff,
    appFlags: 0,
    stubVersion: null,
    modelId: null,
    txFrames: 0,
    rxEvents: 0,
  };

  constructor(private readonly cb: VirtualBleCallbacks) {}

  getStatus(): VirtualBleStatus {
    return { ...this.status };
  }

  private emitStatus(patch: Partial<VirtualBleStatus>): void {
    this.status = { ...this.status, ...patch };
    this.cb.onStatus({ ...this.status });
  }

  /**
   * Queues raw H4 bytes for QEMU to read from `/watch/hci.in`.
   */
  enqueueToWatch(packet: Uint8Array): void {
    if (this.disposed) return;
    for (let i = 0; i < packet.length; i++) {
      this.rxToWatch.push(packet[i]);
    }
  }

  /**
   * Emscripten FS stream_ops for `/watch/hci.in` (QEMU reads Host -> Watch H4 packets).
   */
  createInDeviceOps(ErrnoErrorCtor: new (errno: number) => Error) {
    return {
      open: (stream: { seekable?: boolean }) => {
        stream.seekable = false;
      },
      poll: () => (this.rxToWatch.length > 0 ? 1 : 0), // POLLIN = 1
      read: (_stream: unknown, buffer: Uint8Array, offset: number, length: number) => {
        if (this.rxToWatch.length === 0) {
          throw new ErrnoErrorCtor(6); // EAGAIN = 6 in Emscripten WASM errno table
        }
        const n = Math.min(length, this.rxToWatch.length);
        for (let i = 0; i < n; i++) {
          buffer[offset + i] = this.rxToWatch[i];
        }
        this.rxToWatch.splice(0, n);
        return n;
      },
      write: (_stream: unknown, _buffer: Uint8Array, _offset: number, length: number) => length,
      llseek: () => {
        throw new ErrnoErrorCtor(70); // ESPIPE
      },
    };
  }

  /**
   * Emscripten FS stream_ops for `/watch/hci.out` (QEMU writes Watch -> Host H4 packets).
   */
  createOutDeviceOps(ErrnoErrorCtor: new (errno: number) => Error) {
    return {
      open: (stream: { seekable?: boolean }) => {
        stream.seekable = false;
      },
      poll: () => 4, // POLLOUT = 4
      read: () => {
        throw new ErrnoErrorCtor(6);
      },
      write: (_stream: unknown, buffer: Uint8Array, offset: number, length: number) => {
        if (length > 0 && !this.disposed) {
          const chunk = buffer.slice(offset, offset + length);
          this.onWatchH4Bytes(chunk);
        }
        return length;
      },
      llseek: () => {
        throw new ErrnoErrorCtor(70);
      },
    };
  }

  /**
   * Feeds raw H4 bytes emitted by Watch QEMU's `wp2_bt_send_h4`.
   */
  onWatchH4Bytes(chunk: Uint8Array): void {
    this.txFromWatch = concatBytes(this.txFromWatch, chunk);
    while (this.txFromWatch.length > 0) {
      const sz = h4PacketSize(this.txFromWatch);
      if (sz < 0) {
        this.cb.onLog('warn', `Virtual BLE dropped unknown H4 byte 0x${this.txFromWatch[0].toString(16)}`);
        this.txFromWatch = this.txFromWatch.subarray(1);
        continue;
      }
      if (sz === 0 || this.txFromWatch.length < sz) break;
      const pkt = this.txFromWatch.slice(0, sz);
      this.txFromWatch = this.txFromWatch.subarray(sz);
      this.handleWatchH4Packet(pkt);
    }
  }

  private sendCommandComplete(opcode: number, result: Uint8Array): void {
    const ev = new Uint8Array(6 + result.length);
    ev[0] = 0x04;
    ev[1] = 0x0e;
    ev[2] = 3 + result.length;
    ev[3] = 1; // Num_HCI_Command_Packets
    ev[4] = opcode & 0xff;
    ev[5] = (opcode >> 8) & 0xff;
    ev.set(result, 6);
    this.enqueueToWatch(ev);
  }

  private sendCommandStatus(opcode: number, status = 0): void {
    const ev = new Uint8Array([0x04, 0x0f, 0x04, status, 0x01, opcode & 0xff, (opcode >> 8) & 0xff]);
    this.enqueueToWatch(ev);
  }

  private sendNumCompletedPackets(handle: number, count = 1): void {
    const ev = new Uint8Array([
      0x04,
      0x13,
      0x05,
      0x01,
      handle & 0xff,
      (handle >> 8) & 0xff,
      count & 0xff,
      (count >> 8) & 0xff,
    ]);
    this.enqueueToWatch(ev);
  }

  private handleWatchH4Packet(pkt: Uint8Array): void {
    const kind = pkt[0];
    if (kind === 1) {
      const opcode = pkt[1] | (pkt[2] << 8);
      const paramLen = pkt[3];
      const params = pkt.subarray(4, 4 + paramLen);
      this.handleHciCommand(opcode, params);
      return;
    }
    if (kind === 2) {
      const handleFlags = pkt[1] | (pkt[2] << 8);
      const handle = handleFlags & 0x0fff;
      const pb = (handleFlags >> 12) & 0x03;
      const aclPayload = pkt.subarray(5);
      this.sendNumCompletedPackets(handle, 1);
      if (handle !== this.connHandle) return;
      if (pb === 0x01) {
        this.l2capPending = concatBytes(this.l2capPending, aclPayload);
      } else {
        if (aclPayload.length < 4) return;
        this.l2capExpected = aclPayload[0] | (aclPayload[1] << 8);
        this.l2capCid = aclPayload[2] | (aclPayload[3] << 8);
        this.l2capPending = aclPayload.slice(4);
      }
      if (this.l2capExpected > 0 && this.l2capPending.length >= this.l2capExpected) {
        const body = this.l2capPending.slice(0, this.l2capExpected);
        const cid = this.l2capCid;
        this.l2capPending = new Uint8Array(0);
        this.l2capExpected = 0;
        this.handleL2cap(cid, body);
      }
    }
  }

  private handleHciCommand(opcode: number, params: Uint8Array): void {
    switch (opcode) {
      case 0x0c03: // Reset
        this.advertising = false;
        this.leConnected = false;
        this.connectScheduled = false;
        if (this.status.state === 'idle') {
          this.emitStatus({ state: 'hci_ready', message: 'Watch 3 Pro Zephyr BLE controller initialized' });
          this.cb.onLog('info', 'Virtual BLE HCI link initialized with Watch 3 Pro Zephyr BLE stack');
        }
        this.sendCommandComplete(opcode, new Uint8Array([0]));
        return;

      case 0x0c01: // Set Event Mask
      case 0x2001: // LE Set Event Mask
      case 0x0c56: // Write Simple Pairing Mode
      case 0x0c45: // Write Inquiry Mode
      case 0x0c2f: // Write Synchronous Flow Control
      case 0x0c13: // Write Local Name
      case 0x0c52: // Write Extended Inquiry Response
      case 0x080f: // Write Default Link Policy
      case 0x0c18: // Write Page Timeout
      case 0x0c6d: // Write LE Host Support
      case 0x0c24: // Write Class of Device
      case 0x2005: // LE Set Random Address
      case 0x2006: // LE Set Advertising Parameters
      case 0x2008: // LE Set Advertising Data
      case 0x2009: // LE Set Scan Response Data
        this.sendCommandComplete(opcode, new Uint8Array([0]));
        return;

      case 0x1001: {
        // Read Local Version Info (Core 5.0)
        const r = new Uint8Array(9);
        r[1] = 9;
        r[4] = 9;
        r[5] = 0xff;
        r[6] = 0xff;
        this.sendCommandComplete(opcode, r);
        return;
      }

      case 0x1002: {
        // Read Local Supported Commands
        const r = new Uint8Array(65);
        r[1 + 0] = 0x20; // Disconnect
        r[1 + 5] = 0xc0; // Event mask, Reset
        r[1 + 14] = 0x3c; // Local info queries
        r[1 + 15] = 0x02; // Read BD_ADDR
        r[1 + 25] = 0xf7; // LE masks, buffers, features, random addr, adv
        r[1 + 26] = 0x07; // LE adv enable
        r[1 + 27] = 0x80; // LE Rand
        r[1 + 28] = 0x08; // LE Supported States
        this.sendCommandComplete(opcode, r);
        return;
      }

      case 0x1003: {
        // Read Local Supported Features
        const r = new Uint8Array(9);
        r[5] = 0x40; // LE supported (Controller)
        this.sendCommandComplete(opcode, r);
        return;
      }

      case 0x1005: {
        // Read Buffer Size
        const r = new Uint8Array(8);
        const dv = new DataView(r.buffer);
        dv.setUint16(1, 251, true);
        dv.setUint16(4, 8, true);
        this.sendCommandComplete(opcode, r);
        return;
      }

      case 0x1009: {
        // Read BD_ADDR
        const r = new Uint8Array(7);
        r.set(this.bdAddr, 1);
        this.sendCommandComplete(opcode, r);
        return;
      }

      case 0x2002: {
        // LE Read Buffer Size
        const r = new Uint8Array(4);
        const dv = new DataView(r.buffer);
        dv.setUint16(1, 251, true);
        r[3] = 8;
        this.sendCommandComplete(opcode, r);
        return;
      }

      case 0x2003: // LE Read Local Supported Features
      case 0x201c: // LE Read Supported States
        this.sendCommandComplete(opcode, new Uint8Array(9));
        return;

      case 0x2007: // LE Read Advertising Tx Power
      case 0x200f: // LE Read Filter Accept List Size
        this.sendCommandComplete(opcode, new Uint8Array(2));
        return;

      case 0x2018: {
        // LE Rand
        const r = new Uint8Array(9);
        crypto.getRandomValues(r.subarray(1));
        this.sendCommandComplete(opcode, r);
        return;
      }

      case 0x200a: {
        // LE Set Advertising Enable
        const enable = params.length >= 1 && params[0] === 1;
        this.advertising = enable;
        this.sendCommandComplete(opcode, new Uint8Array([0]));
        if (enable && !this.leConnected && !this.connectScheduled) {
          this.connectScheduled = true;
          this.emitStatus({
            state: 'advertising',
            message: 'Watch 3 Pro advertising BLE GATT; connecting Virtual Phone Companion...',
          });
          this.connectTimer = setTimeout(() => {
            if (!this.disposed && !this.leConnected) {
              void this.establishVirtualLink();
            }
          }, 900);
        }
        return;
      }

      case 0x2016: {
        // LE Read Remote Used Features
        const h = params.length >= 2 ? params[0] | (params[1] << 8) : this.connHandle;
        this.sendCommandStatus(opcode, 0);
        const meta = new Uint8Array(15);
        meta[0] = 0x04;
        meta[1] = 0x3e;
        meta[2] = 12;
        meta[3] = 0x04; // LE Read Remote Features Complete
        meta[4] = 0x00;
        meta[5] = h & 0xff;
        meta[6] = (h >> 8) & 0xff;
        this.enqueueToWatch(meta);
        return;
      }

      case 0x041d: {
        // Read Remote Version Info
        const h = params.length >= 2 ? params[0] | (params[1] << 8) : this.connHandle;
        this.sendCommandStatus(opcode, 0);
        this.enqueueToWatch(
          new Uint8Array([0x04, 0x0c, 0x08, 0x00, h & 0xff, (h >> 8) & 0xff, 0x09, 0xff, 0xff, 0x00, 0x00])
        );
        return;
      }

      case 0x2013: {
        // LE Connection Update
        const h = params.length >= 2 ? params[0] | (params[1] << 8) : this.connHandle;
        this.sendCommandStatus(opcode, 0);
        this.enqueueToWatch(
          new Uint8Array([
            0x04,
            0x3e,
            10,
            0x03, // LE Connection Update Complete
            0x00,
            h & 0xff,
            (h >> 8) & 0xff,
            0x18,
            0x00,
            0x00,
            0x00,
            0xc8,
            0x00,
          ])
        );
        return;
      }

      case 0x0406: {
        // Disconnect
        const h = params.length >= 2 ? params[0] | (params[1] << 8) : this.connHandle;
        this.leConnected = false;
        this.sendCommandStatus(opcode, 0);
        this.enqueueToWatch(new Uint8Array([0x04, 0x05, 0x04, 0x00, h & 0xff, (h >> 8) & 0xff, 0x16]));
        return;
      }

      default:
        // Safe fallback: unknown command status (matching wp2_bt.h)
        this.sendCommandComplete(opcode, new Uint8Array([0x01]));
        return;
    }
  }

  private sendL2cap(cid: number, payload: Uint8Array): void {
    const l2cap = new Uint8Array(4 + payload.length);
    const dv = new DataView(l2cap.buffer);
    dv.setUint16(0, payload.length, true);
    dv.setUint16(2, cid, true);
    l2cap.set(payload, 4);

    const maxFrag = 240;
    for (let off = 0; off < l2cap.length; off += maxFrag) {
      const part = l2cap.subarray(off, Math.min(l2cap.length, off + maxFrag));
      const pb = off === 0 ? 0x02 : 0x01; // First automatically flushable / continuing
      const hf = (this.connHandle & 0x0fff) | (pb << 12);
      const acl = new Uint8Array(5 + part.length);
      acl[0] = 0x02;
      acl[1] = hf & 0xff;
      acl[2] = (hf >> 8) & 0xff;
      acl[3] = part.length & 0xff;
      acl[4] = (part.length >> 8) & 0xff;
      acl.set(part, 5);
      this.enqueueToWatch(acl);
    }
  }

  private sendAtt(payload: Uint8Array): void {
    this.sendL2cap(0x0004, payload);
  }

  private handleL2cap(cid: number, body: Uint8Array): void {
    if (cid === 0x0005 && body.length >= 4) {
      // LE Signaling: accept Connection Parameter Update Request (0x12)
      if (body[0] === 0x12) {
        const id = body[1];
        this.sendL2cap(0x0005, new Uint8Array([0x13, id, 0x02, 0x00, 0x00, 0x00]));
      }
      return;
    }
    if (cid !== 0x0004 || body.length === 0) return;

    const op = body[0];
    if (op === 0x1b || op === 0x1d) {
      // Handle Value Notification / Indication
      if (body.length >= 3) {
        const handle = body[1] | (body[2] << 8);
        const value = body.slice(3);
        const cb = this.notifyHandlers.get(handle);
        if (cb) cb(value);
        if (op === 0x1d) {
          this.sendAtt(new Uint8Array([0x1e])); // Handle Value Confirmation
        }
      }
      return;
    }
    if (op === 0x02) {
      // Exchange MTU Request from Watch
      this.sendAtt(new Uint8Array([0x03, 0xf7, 0x00]));
      return;
    }
    this.attResponses.push(body);
  }

  private async attRequest(req: Uint8Array, expectedOp: number, timeoutMs = 12000): Promise<Uint8Array | null> {
    this.sendAtt(req);
    const reply = await this.attResponses.get(timeoutMs);
    if (reply[0] === 0x01 && reply[reply.length - 1] === 0x0a && (expectedOp === 0x05 || expectedOp === 0x09)) {
      return null; // Attribute Not Found (end of discovery)
    }
    if (reply[0] !== expectedOp) {
      throw new Error(`ATT 0x${req[0].toString(16)} failed with 0x${bytesToHex(reply)}`);
    }
    return reply;
  }

  private async discoverGatt(): Promise<void> {
    await this.attRequest(new Uint8Array([0x02, 0xf7, 0x00]), 0x03);
    let start = 1;
    const decls: Array<{ decl: number; value: number; uuid: string }> = [];
    while (start <= 0xffff) {
      const req = new Uint8Array(7);
      const dv = new DataView(req.buffer);
      req[0] = 0x08; // Read By Type Request
      dv.setUint16(1, start, true);
      dv.setUint16(3, 0xffff, true);
      dv.setUint16(5, 0x2803, true); // Characteristic Declaration
      const res = await this.attRequest(req, 0x09);
      if (!res) break;
      const entrySize = res[1];
      const rdv = new DataView(res.buffer, res.byteOffset, res.byteLength);
      for (let off = 2; off + entrySize <= res.length; off += entrySize) {
        const decl = rdv.getUint16(off, true);
        const value = rdv.getUint16(off + 3, true);
        const uuid = parseUuidLE(res.subarray(off + 5, off + entrySize));
        decls.push({ decl, value, uuid });
        start = decl + 1;
      }
      if (entrySize === 0) break;
    }
    this.chars.clear();
    for (let i = 0; i < decls.length; i++) {
      const endHandle = i + 1 < decls.length ? decls[i + 1].decl - 1 : 0xffff;
      this.chars.set(decls[i].uuid, { valueHandle: decls[i].value, endHandle });
    }
  }

  private async subscribeChar(uuid: string, handler: (data: Uint8Array) => void): Promise<void> {
    const info = this.chars.get(uuid);
    if (!info) throw new Error(`GATT characteristic ${uuid} not found on Watch 3 Pro`);
    let start = info.valueHandle + 1;
    while (start <= info.endHandle) {
      const req = new Uint8Array(5);
      const dv = new DataView(req.buffer);
      req[0] = 0x04; // Find Information Request
      dv.setUint16(1, start, true);
      dv.setUint16(3, info.endHandle, true);
      const res = await this.attRequest(req, 0x05);
      if (!res) break;
      const format = res[1];
      const entrySize = format === 1 ? 4 : 18;
      const rdv = new DataView(res.buffer, res.byteOffset, res.byteLength);
      for (let off = 2; off + entrySize <= res.length; off += entrySize) {
        const handle = rdv.getUint16(off, true);
        if (format === 1 && res[off + 2] === 0x02 && res[off + 3] === 0x29) {
          this.notifyHandlers.set(info.valueHandle, handler);
          const writeReq = new Uint8Array([0x12, handle & 0xff, (handle >> 8) & 0xff, 0x01, 0x00]);
          await this.attRequest(writeReq, 0x13);
          return;
        }
        start = handle + 1;
      }
    }
    throw new Error(`CCCD (0x2902) not found for ${uuid}`);
  }

  private async writeChar(uuid: string, value: Uint8Array, withResponse = false): Promise<void> {
    const info = this.chars.get(uuid);
    if (!info) throw new Error(`GATT characteristic ${uuid} not found`);
    const pkt = new Uint8Array(3 + value.length);
    pkt[0] = withResponse ? 0x12 : 0x52;
    pkt[1] = info.valueHandle & 0xff;
    pkt[2] = (info.valueHandle >> 8) & 0xff;
    pkt.set(value, 3);
    if (withResponse) {
      await this.attRequest(pkt, 0x13);
    } else {
      this.sendAtt(pkt);
    }
  }

  private async sendAtCommand(command: string, timeoutMs = 8000): Promise<string> {
    this.shellQueue.drain();
    await this.writeChar(UUID_SHELL_W, textEncoder.encode(`${command}\r\n`), true);
    let reply = '';
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const left = Math.max(500, deadline - Date.now());
      const chunk = await this.shellQueue.get(left);
      reply += textDecoder.decode(chunk);
      if (reply.includes('OK') || reply.includes('ERROR') || reply.includes('FAIL')) {
        return reply.trim();
      }
    }
    throw new Error(`AT command '${command}' timed out (partial: ${reply})`);
  }

  private routeWeWearFrame(frame: { c1: number; c2: number; body: Uint8Array }): void {
    if (frame.c1 === SYSTEM_C1 && frame.c2 === OP_PING_REPLY) {
      this.pingQueue.push(frame);
      return;
    }
    if (frame.c1 === SYSTEM_C1 && frame.c2 === OP_STUB_EVENT) {
      void this.handleStubEvent(frame.body);
      return;
    }
    this.frameQueue.push(frame);
  }

  private async handleStubEvent(cipherBody: Uint8Array): Promise<void> {
    const candidateKeys = [this.activeKey, this.channelKeyK, this.stockSessionKey].filter(
      (k): k is Uint8Array => Boolean(k)
    );
    for (const key of candidateKeys) {
      try {
        const plain = await wewearDecrypt(key, cipherBody);
        if (plain.length >= 3) {
          const seq = plain[0];
          const slot = plain[1];
          const data = plain.slice(2);
          this.emitStatus({ rxEvents: this.status.rxEvents + 1 });
          this.cb.onAppEvent({ seq, slot, data });
          return;
        }
      } catch {
        // try next key
      }
    }
  }

  private async exchangeRaw(
    c2: number,
    payload: Uint8Array,
    expectC2: number,
    key: Uint8Array | null,
    timeoutMs = 8000
  ): Promise<Uint8Array> {
    const framed = await buildWeWearFrame(SYSTEM_C1, c2, payload, key);
    await this.writeChar(UUID_CMD_W, framed, false);
    const q = expectC2 === OP_PING_REPLY ? this.pingQueue : this.frameQueue;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const item = await q.get(Math.max(500, deadline - Date.now()));
      if (item.c1 === SYSTEM_C1 && item.c2 === expectC2) {
        return item.body;
      }
    }
    throw new Error(`Timed out waiting for WeWear reply 0x${expectC2.toString(16)}`);
  }

  private async encryptedRequest(
    c2: number,
    payload: Uint8Array,
    expectC2: number,
    key: Uint8Array,
    timeoutMs = 8000
  ): Promise<Uint8Array> {
    const framed = await buildWeWearFrame(SYSTEM_C1, c2, payload, key);
    await this.writeChar(UUID_CMD_W, framed, false);
    const q = expectC2 === OP_PING_REPLY ? this.pingQueue : this.frameQueue;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const item = await q.get(Math.max(500, deadline - Date.now()));
      if (item.c1 === SYSTEM_C1 && item.c2 === expectC2) {
        try {
          return await wewearDecrypt(key, item.body);
        } catch {
          // frame sealed with another key
        }
      }
    }
    throw new Error(`Timed out waiting for encrypted reply 0x${expectC2.toString(16)}`);
  }

  private async establishVirtualLink(): Promise<void> {
    if (this.disposed) return;
    try {
      this.emitStatus({
        state: 'connecting',
        message: 'Injecting virtual BLE LE Connection Complete into Watch 3 Pro...',
      });
      this.leConnected = true;
      this.advertising = false;

      // HCI LE Meta Event 0x3E, Subevent 0x01 (LE Connection Complete), role=Peripheral(1)
      const connEvt = new Uint8Array([
        0x04,
        0x3e,
        19,
        0x01, // subevent: LE Connection Complete
        0x00, // status: Success
        this.connHandle & 0xff,
        (this.connHandle >> 8) & 0xff,
        0x01, // role: Peripheral
        0x01, // peer addr type: Random
        0x21,
        0x43,
        0x65,
        0x87,
        0xa9,
        0xc0, // synthetic virtual phone address
        0x18,
        0x00, // conn interval = 30 ms
        0x00,
        0x00, // latency = 0
        0xc8,
        0x00, // supervision timeout = 2000 ms
        0x00, // clock accuracy
      ]);
      this.enqueueToWatch(connEvt);

      await new Promise((r) => setTimeout(r, 350));
      if (this.disposed) return;

      this.emitStatus({
        state: 'discovering',
        message: 'Discovering Watch 3 Pro GATT characteristics (WeWear FFF1/FFF2 & AT Shell)...',
      });
      await this.discoverGatt();

      await this.subscribeChar(UUID_CMD_N, (chunk) => {
        for (const f of this.parser.feed(chunk)) {
          this.routeWeWearFrame(f);
        }
      });
      await this.subscribeChar(UUID_SHELL_N, (chunk) => {
        this.shellQueue.push(chunk);
      });
      if (this.chars.has(UUID_DATA_N)) {
        await this.subscribeChar(UUID_DATA_N, () => {});
      }

      // Let stock firmware recognize all three subscriptions ("phone ready")
      await new Promise((r) => setTimeout(r, 650));
      if (this.disposed) return;

      this.emitStatus({
        state: 'handshaking',
        message: 'Reading/provisioning synthetic virtual pairing secret on Watch 3 Pro NOR...',
      });

      let secretHex = '';
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const reply = await this.sendAtCommand('AT GETSECRET', 5000);
          const m = reply.match(/GETSECRET:([0-9a-fA-F]{32}),OK/);
          if (m) {
            secretHex = m[1].toLowerCase();
            break;
          }
          // Provision a synthetic 16-byte virtual secret (strictly emulator NOR)
          const rand = new Uint8Array(16);
          crypto.getRandomValues(rand);
          const candidate = bytesToHex(rand);
          const setReply = await this.sendAtCommand(`AT SETSECRET ${candidate}`, 5000);
          if (setReply.includes('SETSECRET,OK')) {
            const verify = await this.sendAtCommand('AT GETSECRET', 5000);
            const vm = verify.match(/GETSECRET:([0-9a-fA-F]{32}),OK/);
            if (vm) {
              secretHex = vm[1].toLowerCase();
              this.cb.onLog('info', 'Provisioned synthetic virtual pairing secret in Watch 3 Pro virtual NOR');
              break;
            }
          }
        } catch {
          await new Promise((r) => setTimeout(r, 500));
        }
      }

      if (!secretHex) {
        this.emitStatus({
          state: 'connected',
          connected: true,
          channelReady: false,
          message: 'Virtual BLE connected (stock firmware without WP3 Apps pairing secret)',
        });
        return;
      }

      this.channelKeyK = hexToBytes(secretHex);

      // Step 1: Test WP3 stub directly over K channel (zero popups!)
      let stubVersion: number | null = null;
      let modelId: number | null = null;
      let kAlive = false;
      try {
        const infoReply = await this.encryptedRequest(
          OP_STUB_INFO,
          new Uint8Array([0xfe]),
          OP_INFO_REPLY,
          this.channelKeyK,
          4000
        );
        if (infoReply.length >= 7 && infoReply[0] === 0) {
          stubVersion = new DataView(infoReply.buffer, infoReply.byteOffset, infoReply.byteLength).getUint32(1, true);
          modelId = infoReply[6];
          kAlive = true;
        }
      } catch {
        kAlive = false;
      }

      // Step 2: Establish a real stock session key ONCE so Watch's `session_word()` is non-zero
      // (required by wp3-stub `host_listens()` to emit unsolicited `EVENT` 0xB0A6 receipts for TA2 ACKs!)
      try {
        await this.performStockBind(this.channelKeyK);
        if (!kAlive && this.stockSessionKey) {
          const infoReply = await this.encryptedRequest(
            OP_STUB_INFO,
            new Uint8Array([0xfe]),
            OP_INFO_REPLY,
            this.stockSessionKey,
            4000
          );
          if (infoReply.length >= 7 && infoReply[0] === 0) {
            stubVersion = new DataView(infoReply.buffer, infoReply.byteOffset, infoReply.byteLength).getUint32(1, true);
            modelId = infoReply[6];
          }
        }
      } catch (bindErr) {
        this.cb.onLog(
          'warn',
          `Virtual stock bind step skipped/deferred (${bindErr instanceof Error ? bindErr.message : String(bindErr)}); using K channel`
        );
      }

      // Prefer K channel (so wp3_kick delivers unsolicited TA2 receipts immediately without polling!)
      this.activeKey = kAlive ? this.channelKeyK : this.stockSessionKey || this.channelKeyK;
      const keyMode: 'k' | 'stock' = this.activeKey === this.channelKeyK ? 'k' : 'stock';

      if (stubVersion !== null) {
        // Register our K host with one initial PING so stub starts delivering unsolicited EVENTs
        const pingState = await this.pingStub();
        this.emitStatus({
          state: 'connected',
          connected: true,
          channelReady: true,
          keyMode,
          stubVersion,
          modelId,
          runningSlot: pingState?.runningSlot ?? 0xff,
          appFlags: pingState?.appFlags ?? 0,
          message: `Virtual BLE + WP3 Stub v${stubVersion} (model=${modelId ?? 2}) ready via ${keyMode.toUpperCase()} channel`,
        });
        this.cb.onLog(
          'success',
          `Virtual BLE connected to Watch 3 Pro WP3 Stub v${stubVersion} (${keyMode.toUpperCase()} channel ready)`
        );
        this.startStatusPolling();
      } else {
        this.emitStatus({
          state: 'connected',
          connected: true,
          channelReady: false,
          keyMode: 'none',
          message: 'Virtual BLE connected (Stock Watch 3 Pro firmware — no WP3 Apps stub detected)',
        });
        this.cb.onLog('info', 'Virtual BLE connected to Watch 3 Pro stock firmware (no WP3S Apps stub present)');
      }
    } catch (err) {
      if (this.disposed) return;
      const msg = err instanceof Error ? err.message : String(err);
      this.emitStatus({
        state: 'error',
        connected: false,
        channelReady: false,
        message: `Virtual BLE link failed: ${msg}`,
      });
      this.cb.onLog('warn', `Virtual BLE link error: ${msg}`);
    }
  }

  private async performStockBind(secretBytes: Uint8Array): Promise<void> {
    this.frameQueue.drain();
    const rnd1 = new Uint8Array(16);
    crypto.getRandomValues(rnd1);
    const challenge = concatBytes(rnd1, await sha256(concatBytes(rnd1, secretBytes)));
    const reply = await this.exchangeRaw(0x8047, challenge, 0x0048, null, 6000);
    if (reply.length < 48) throw new Error('Short 0x0048 pairing challenge reply');
    const rnd2 = reply.subarray(0, 16);
    const expectedHash = await sha256(concatBytes(rnd2, secretBytes));
    for (let i = 0; i < 32; i++) {
      if (reply[16 + i] !== expectedHash[i]) throw new Error('Watch failed pairing challenge digest');
    }
    const authKey = (await sha256(concatBytes(rnd1, rnd2, secretBytes))).subarray(0, 16);
    // First 0x8049 opens stock bind handshake; second 0x8049 completes immediately
    const f1 = await buildWeWearFrame(SYSTEM_C1, 0x8049, PHONE_BIND_PAYLOAD, authKey);
    await this.writeChar(UUID_CMD_W, f1, false);
    try {
      await this.encryptedRequest(0x8049, PHONE_BIND_PAYLOAD, 0x0049, authKey, 2500);
    } catch {
      await this.encryptedRequest(0x8049, PHONE_BIND_PAYLOAD, 0x0049, authKey, 5000);
    }
    const nonce = await this.encryptedRequest(0x804b, new Uint8Array([0xa5]), 0x004c, authKey, 6000);
    const sessKey = (await sha256(concatBytes(nonce.subarray(0, 16), authKey))).subarray(0, 16);
    await this.encryptedRequest(0x804d, new Uint8Array([0xa5]), 0x0004, sessKey, 6000);
    this.stockSessionKey = sessKey;
  }

  private startStatusPolling(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => {
      if (this.disposed || !this.status.channelReady || this.pingInFlight) return;
      this.pingInFlight = true;
      void this.pingStub()
        .catch(() => {})
        .finally(() => {
          this.pingInFlight = false;
        });
    }, 1000);
  }

  async pingStub(): Promise<{ runningSlot: number; appFlags: number } | null> {
    if (this.disposed || !this.activeKey) return null;
    const reply = await this.encryptedRequest(OP_PING, new Uint8Array([0]), OP_PING_REPLY, this.activeKey, 4000);
    if (reply.length >= 3 && reply[0] === 0) {
      const runningSlot = reply[1];
      const appFlags = reply[2];
      if (runningSlot !== this.status.runningSlot || appFlags !== this.status.appFlags) {
        this.emitStatus({ runningSlot, appFlags });
      }
      return { runningSlot, appFlags };
    }
    return null;
  }

  /**
   * Sends a genuine ABI 1.1+ app message (`c1=0xFFFF, c2=0x90A5`) through the watch's
   * Zephyr BLE GATT stack -> WP3 stub (`wp3-stub/src/ble.rs`) -> `StubRam.inbox` -> TurnDot `api.recv()`.
   */
  sendAppMessage(payload: Uint8Array, slot = 0xff): Promise<{ ok: boolean; statusCode: number; statusName: string }> {
    const run = async (): Promise<{ ok: boolean; statusCode: number; statusName: string }> => {
      if (this.disposed || !this.activeKey || !this.status.channelReady) {
        return { ok: false, statusCode: -1, statusName: 'NOT_CONNECTED' };
      }
      if (payload.length < 1 || payload.length > 128) {
        throw new Error(`WP3 app message must be 1..128 bytes (got ${payload.length})`);
      }
      const wire = new Uint8Array(1 + payload.length);
      wire[0] = slot & 0xff;
      wire.set(payload, 1);

      const statusNames: Record<number, string> = {
        0: 'OK',
        1: 'NO_APP',
        2: 'BAD_REQUEST',
        3: 'INVALID',
        4: 'FULL',
        5: 'PAUSED',
        6: 'BUSY',
        7: 'IO',
      };

      const deadline = Date.now() + 6000;
      let delayMs = 40;
      while (!this.disposed && Date.now() < deadline) {
        const reply = await this.encryptedRequest(OP_MSG, wire, OP_MSG_REPLY, this.activeKey, 4000);
        const code = reply.length > 0 ? reply[0] : 0xff;
        const name = statusNames[code] ?? `STATUS_${code}`;
        if (code === 0) {
          this.emitStatus({ txFrames: this.status.txFrames + 1 });
          return { ok: true, statusCode: 0, statusName: 'OK' };
        }
        if (code === 4 || code === 5) {
          // FULL or PAUSED: retry gently like upstream channel.py
          await new Promise((r) => setTimeout(r, delayMs));
          delayMs = Math.min(delayMs * 2, 300);
          continue;
        }
        return { ok: false, statusCode: code, statusName: name };
      }
      return { ok: false, statusCode: 4, statusName: 'TIMEOUT' };
    };

    const next = this.sendChain.then(run, run);
    this.sendChain = next.then(
      () => {},
      () => {}
    );
    return next;
  }

  dispose(): void {
    this.disposed = true;
    if (this.connectTimer) clearTimeout(this.connectTimer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.connectTimer = null;
    this.pollTimer = null;
    this.attResponses.close('Virtual BLE controller stopped');
    this.shellQueue.close('Virtual BLE controller stopped');
    this.frameQueue.close('Virtual BLE controller stopped');
    this.pingQueue.close('Virtual BLE controller stopped');
    this.rxToWatch = [];
    this.txFromWatch = new Uint8Array(0);
    this.emitStatus({
      state: 'idle',
      connected: false,
      channelReady: false,
      runningSlot: 0xff,
      appFlags: 0,
      message: 'Virtual BLE HCI stopped',
    });
  }
}

/**
 * Authoritative TurnDot v2 Wire Protocol & Virtual Phone TurnLink Engine.
 * Mirrors TurnDot/PROTOCOL.md, TurnDot/watch/src/wire.rs, and TurnDot/phone/src/lk/turndot/TurnLink.java.
 * Strictly virtual local communication — never touches physical Bluetooth/GATT.
 */

export const TD2_HEADER_BYTES = 22;
export const TD2_MAX_BYTES = 128;
export const TD2_MAX_BODY_BYTES = TD2_MAX_BYTES - TD2_HEADER_BYTES; // 106 bytes
export const TA2_BYTES = 16;
export const HEARTBEAT_MS = 4000;
export const LEASE_MS = 12000;
export const SOURCE_LIMIT_MS = 75000;

export const ACK_OK = 0;
export const ACK_DUP = 1;
export const ACK_REOPEN = 2;
export const ACK_OLD = 3;
export const ACK_LATE = 4;
export const ACK_INVALID = 5;

export const ACK_LABELS: Record<number, string> = {
  0: 'ACCEPTED',
  1: 'DUPLICATE',
  2: 'REOPEN',
  3: 'OLD_SESSION_OR_SEQ',
  4: 'LATE_OR_EXPIRED',
  5: 'MALFORMED',
};

export type TravelMode = 'DRIVE' | 'WALK' | 'TRANSIT' | 'MAPS' | 'DEMO';

export interface NavigationCue {
  mode: TravelMode;
  action: string;
  amount: string;
  unit: '' | 'm' | 'km' | 'mi' | 'ft' | 'stop' | 'stops';
  eta: string; // HH:MM or --:--
  road: string;
}

export interface DecodedAck {
  valid: boolean;
  code: number;
  label: string;
  session: bigint;
  seq: number;
  hex: string;
}

export interface NetworkFaultConfig {
  enabled: boolean;
  latencyMs: number;
  dropPacketRate: number; // 0..1
  dropNextPacket: boolean;
  duplicatePacket: boolean;
  outOfOrderNext: boolean;
  disconnected: boolean;
  dropAck: boolean;
  reconnectDelayMs: number;
}

export const DEFAULT_FAULT_CONFIG: NetworkFaultConfig = {
  enabled: false,
  latencyMs: 0,
  dropPacketRate: 0,
  dropNextPacket: false,
  duplicatePacket: false,
  outOfOrderNext: false,
  disconnected: false,
  dropAck: false,
  reconnectDelayMs: 0,
};

export function sanitizeAscii(input: string, maxLen: number): string {
  return input
    .replace(/[^\x20-\x7E]|\|/g, '?')
    .trim()
    .slice(0, maxLen)
    .trimEnd();
}

export function formatTd1Cue(cue: NavigationCue): string {
  const mode = sanitizeAscii(cue.mode.toUpperCase(), 8) || 'MAPS';
  const action = sanitizeAscii(cue.action.toUpperCase(), 20) || 'STRAIGHT';
  const amount = action === 'ARRIVED' ? '' : sanitizeAscii(cue.amount, 8);
  const unit = amount ? sanitizeAscii(cue.unit, 6) : '';
  const etaRaw = sanitizeAscii(cue.eta, 5);
  const eta = /^\d{2}:\d{2}$/.test(etaRaw) ? etaRaw : '--:--';
  const road = sanitizeAscii(cue.road, 19);
  return `TD1|${mode}|${action}|${amount}|${unit}|${eta}|${road}`;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length % 2 !== 0) throw new Error('Invalid hex string length');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function encodeTd2Frame(
  kind: 'H' | 'N' | 'D',
  session: bigint,
  seq: number,
  stampMs: number,
  ttlMs: number,
  bodyAscii = ''
): Uint8Array {
  const body = new TextEncoder().encode(bodyAscii);
  if (kind === 'H') {
    if (body.length !== 0 || seq !== 0 || stampMs !== 0 || ttlMs !== 0) {
      throw new Error('TD2H handshake must have empty body, seq=0, stamp=0, ttl=0');
    }
  }
  if (body.length > TD2_MAX_BODY_BYTES) {
    throw new Error(`TD2 body length ${body.length} exceeds ${TD2_MAX_BODY_BYTES}-byte limit`);
  }
  if (ttlMs < 0 || ttlMs > LEASE_MS) {
    throw new Error(`TD2 validity ${ttlMs} ms outside 0..${LEASE_MS} ms`);
  }
  if (stampMs < 0 || stampMs > 0x7fffffff) {
    throw new Error(`TD2 timestamp ${stampMs} ms out of range`);
  }

  const buf = new Uint8Array(TD2_HEADER_BYTES + body.length);
  const view = new DataView(buf.buffer);
  buf[0] = 0x54; // 'T'
  buf[1] = 0x44; // 'D'
  buf[2] = 0x32; // '2'
  buf[3] = kind.charCodeAt(0);
  view.setBigUint64(4, session, true);
  view.setUint32(12, seq >>> 0, true);
  view.setUint32(16, stampMs >>> 0, true);
  view.setUint16(20, ttlMs & 0xffff, true);
  buf.set(body, TD2_HEADER_BYTES);
  return buf;
}

export function decodeTa2Ack(hexOrBytes: string | Uint8Array): DecodedAck {
  const bytes = typeof hexOrBytes === 'string' ? hexToBytes(hexOrBytes) : hexOrBytes;
  const hex = bytesToHex(bytes);
  if (bytes.length !== TA2_BYTES || bytes[0] !== 0x54 || bytes[1] !== 0x41 || bytes[2] !== 0x32) {
    return { valid: false, code: -1, label: 'CORRUPT', session: 0n, seq: 0, hex };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const code = bytes[3];
  const session = view.getBigUint64(4, true);
  const seq = view.getUint32(12, true);
  return {
    valid: code <= ACK_INVALID,
    code,
    label: ACK_LABELS[code] || `UNKNOWN(${code})`,
    session,
    seq,
    hex,
  };
}

export function matchAckToRequest(req: Uint8Array, ack: Uint8Array | null): number {
  if (!ack || ack.length !== TA2_BYTES || ack[0] !== 0x54 || ack[1] !== 0x41 || ack[2] !== 0x32) {
    return -1;
  }
  for (let i = 4; i < 16; i++) {
    if (ack[i] !== req[i]) return -1;
  }
  return ack[3] <= ACK_INVALID ? ack[3] : -1;
}

export interface TurnLinkStats {
  connected: boolean;
  session: bigint;
  sequence: number;
  originMs: number;
  sent: number;
  accepted: number;
  misses: number;
  duplicates: number;
  rejected: number;
  reopens: number;
  lastAckMs: number;
  nextTryMs: number;
  renewMs: number;
}

export interface WireExchangeEvent {
  direction: 'tx' | 'rx' | 'drop';
  kind: 'TD2H' | 'TD2N' | 'TD2D' | 'TA2';
  session: string;
  seq: number;
  stampMs?: number;
  ttlMs?: number;
  body?: string;
  ackCode?: number;
  ackLabel?: string;
  hex: string;
  note?: string;
}

export type FrameSender = (
  packetHex: string,
  atMs: number,
  meta: { kind: 'TD2H' | 'TD2N' | 'TD2D'; session: bigint; seq: number; stampMs: number; ttlMs: number; body: string }
) => Promise<string | null>;

/**
 * Stateful latest-only virtual phone companion link mirroring TurnDot's TurnLink.java.
 */
export class TurnLinkController {
  session: bigint;
  originMs = 0;
  sequence = 0;
  connected = false;
  nextTryMs = 0;
  renewMs = 0;
  lastAckMs = 0;
  sent = 0;
  accepted = 0;
  misses = 0;
  duplicates = 0;
  rejected = 0;
  reopens = 0;

  private lastPayload: string | null = null;
  private lastDemo = false;
  private failures = 0;

  constructor(seedSession = 600n) {
    this.session = seedSession > 0n ? seedSession : 1n;
  }

  reset(seedSession?: bigint): void {
    if (seedSession !== undefined && seedSession > 0n) this.session = seedSession;
    this.connected = false;
    this.originMs = 0;
    this.sequence = 0;
    this.nextTryMs = 0;
    this.renewMs = 0;
    this.lastAckMs = 0;
    this.sent = 0;
    this.accepted = 0;
    this.misses = 0;
    this.duplicates = 0;
    this.rejected = 0;
    this.reopens = 0;
    this.lastPayload = null;
    this.lastDemo = false;
    this.failures = 0;
  }

  disconnect(): void {
    this.connected = false;
    this.renewMs = 0;
    this.nextTryMs = 0;
    this.lastPayload = null;
    this.failures = 0;
  }

  getStats(): TurnLinkStats {
    return {
      connected: this.connected,
      session: this.session,
      sequence: this.sequence,
      originMs: this.originMs,
      sent: this.sent,
      accepted: this.accepted,
      misses: this.misses,
      duplicates: this.duplicates,
      rejected: this.rejected,
      reopens: this.reopens,
      lastAckMs: this.lastAckMs,
      nextTryMs: this.nextTryMs,
      renewMs: this.renewMs,
    };
  }

  private async transmit(
    sender: FrameSender,
    kind: 'TD2H' | 'TD2N' | 'TD2D',
    packet: Uint8Array,
    nowMs: number,
    meta: { session: bigint; seq: number; stampMs: number; ttlMs: number; body: string }
  ): Promise<number> {
    this.sent++;
    const ackHex = await sender(bytesToHex(packet), nowMs, { kind, ...meta });
    const ackBytes = ackHex ? hexToBytes(ackHex) : null;
    const rc = matchAckToRequest(packet, ackBytes);
    if (rc === ACK_OK || rc === ACK_DUP) {
      this.lastAckMs = nowMs;
      this.accepted++;
      if (rc === ACK_DUP) this.duplicates++;
      this.failures = 0;
      this.nextTryMs = 0;
    } else if (rc < 0) {
      this.misses++;
      if (++this.failures >= 2) this.connected = false;
      this.nextTryMs = nowMs + Math.min(4000, 500 << Math.min(3, this.failures - 1));
    } else {
      this.rejected++;
      this.connected = false;
      this.nextTryMs = nowMs + 500;
    }
    return rc;
  }

  async open(sender: FrameSender, nowMs: number): Promise<boolean> {
    if (this.originMs !== 0 || this.sent !== 0) this.reopens++;
    this.session += 1n;
    this.originMs = nowMs;
    this.sequence = 0;
    this.lastPayload = null;
    const pkt = encodeTd2Frame('H', this.session, 0, 0, 0, '');
    const rc = await this.transmit(sender, 'TD2H', pkt, nowMs, {
      session: this.session,
      seq: 0,
      stampMs: 0,
      ttlMs: 0,
      body: '',
    });
    this.connected = rc === ACK_OK || rc === ACK_DUP;
    return this.connected;
  }

  async update(
    sender: FrameSender,
    nowMs: number,
    rawPayload: string,
    observedAtMs: number,
    demo = false,
    forceSend = false
  ): Promise<{ sent: boolean; ackCode: number | null }> {
    if (!forceSend && nowMs < this.nextTryMs) {
      return { sent: false, ackCode: null };
    }
    if (!this.connected || nowMs - this.originMs > 3600000) {
      const ok = await this.open(sender, nowMs);
      if (!ok) return { sent: true, ackCode: -1 };
    }

    let payload = rawPayload;
    const isControl =
      payload === 'TD1|WAIT' ||
      payload === 'TD1|LOST' ||
      payload === 'TD1|REROUTE' ||
      payload === 'TD1|STOP' ||
      payload === 'TD1|CHECK';

    let lease = LEASE_MS;
    if (!isControl && !demo) {
      const age = nowMs - observedAtMs;
      if (age < 0 || age >= SOURCE_LIMIT_MS) {
        payload = 'TD1|LOST';
      } else {
        lease = Math.min(LEASE_MS, SOURCE_LIMIT_MS - age);
      }
    }
    if (new TextEncoder().encode(payload).length > TD2_MAX_BODY_BYTES) {
      payload = 'TD1|CHECK';
    }

    const changed = demo !== this.lastDemo || payload !== this.lastPayload;
    if (!forceSend && !changed && nowMs < this.renewMs && this.failures === 0) {
      return { sent: false, ackCode: null };
    }

    this.sequence += 1;
    const stampMs = Math.max(0, nowMs - this.originMs);
    const kind = demo ? 'D' : 'N';
    const pkt = encodeTd2Frame(kind, this.session, this.sequence, stampMs, lease, payload);
    const rc = await this.transmit(sender, demo ? 'TD2D' : 'TD2N', pkt, nowMs, {
      session: this.session,
      seq: this.sequence,
      stampMs,
      ttlMs: lease,
      body: payload,
    });
    if (rc === ACK_OK || rc === ACK_DUP) {
      this.lastPayload = payload;
      this.lastDemo = demo;
      this.renewMs = nowMs + Math.min(HEARTBEAT_MS, lease);
    }
    return { sent: true, ackCode: rc };
  }
}

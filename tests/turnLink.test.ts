import { describe, expect, it } from 'vitest';
import {
  ACK_DUP,
  ACK_OK,
  ACK_OLD,
  ACK_REOPEN,
  TD2_HEADER_BYTES,
  TurnLinkController,
  bytesToHex,
  decodeTa2Ack,
  encodeTd2Frame,
  formatTd1Cue,
  hexToBytes,
  matchAckToRequest,
} from '../src/protocol/turnLink';

function makeAck(reqHex: string, code: number): string {
  const req = hexToBytes(reqHex);
  const ack = new Uint8Array(16);
  ack[0] = 0x54; // T
  ack[1] = 0x41; // A
  ack[2] = 0x32; // 2
  ack[3] = code;
  ack.set(req.subarray(4, 16), 4);
  return bytesToHex(ack);
}

describe('TurnDot v2 Wire Protocol & TurnLinkController', () => {
  it('encodes TD2H handshake and TD2N updates with exact little-endian 22-byte header', () => {
    const h = encodeTd2Frame('H', 601n, 0, 0, 0);
    expect(h.byteLength).toBe(TD2_HEADER_BYTES);
    expect(bytesToHex(h)).toBe('54443248590200000000000000000000000000000000');

    const body = 'TD1|DRIVE|LEFT|300|m|21:22|Park St';
    const n = encodeTd2Frame('N', 601n, 1, 0, 12000, body);
    expect(bytesToHex(n)).toBe(
      '5444324e59020000000000000100000000000000e02e5444317c44524956457c4c4546547c3330307c6d7c32313a32327c5061726b205374'
    );
  });

  it('rejects oversized body (>106 bytes) and out-of-range TTL (>12000 ms)', () => {
    expect(() => encodeTd2Frame('N', 1n, 1, 0, 12000, 'A'.repeat(107))).toThrow();
    expect(() => encodeTd2Frame('N', 1n, 1, 0, 12001, 'TD1|WAIT')).toThrow();
    expect(() => encodeTd2Frame('H', 1n, 1, 0, 0, '')).toThrow();
  });

  it('decodes and matches TA2 receipts faithfully', () => {
    const req = encodeTd2Frame('N', 601n, 4, 1559, 12000, 'TD1|WALK|RIGHT|25|m|21:23|Flower Road');
    const ackHex = makeAck(bytesToHex(req), ACK_OK);
    const decoded = decodeTa2Ack(ackHex);
    expect(decoded.valid).toBe(true);
    expect(decoded.code).toBe(ACK_OK);
    expect(decoded.session).toBe(601n);
    expect(decoded.seq).toBe(4);
    expect(matchAckToRequest(req, hexToBytes(ackHex))).toBe(ACK_OK);
  });

  it('sanitizes TD1 road labels to 19 ASCII bytes and validates ARRIVED empty amount', () => {
    const td1 = formatTd1Cue({
      mode: 'DRIVE',
      action: 'LEFT',
      amount: '450',
      unit: 'm',
      eta: '19:05',
      road: 'Duplication Road | Colombo 03 Long Name',
    });
    expect(td1).toBe('TD1|DRIVE|LEFT|450|m|19:05|Duplication Road ?');

    const arr = formatTd1Cue({
      mode: 'WALK',
      action: 'ARRIVED',
      amount: '10',
      unit: 'm',
      eta: '18:45',
      road: 'Flower Road',
    });
    expect(arr).toBe('TD1|WALK|ARRIVED|||18:45|Flower Road');
  });

  it('handles handshake, 4s heartbeat, 2-miss disconnect, automatic session reopen, and 75s source expiry', async () => {
    const link = new TurnLinkController(600n);
    const sentFrames: string[] = [];
    let drop = false;

    const sender = async (hex: string) => {
      sentFrames.push(hex);
      if (drop) return null;
      return makeAck(hex, ACK_OK);
    };

    // Initial update opens session 601 + sends seq 1
    const r1 = await link.update(sender, 150, 'TD1|DRIVE|LEFT|450|m|19:05|Duplication Rd', 150, false, false);
    expect(r1.ackCode).toBe(ACK_OK);
    expect(link.connected).toBe(true);
    expect(link.session).toBe(601n);
    expect(link.sequence).toBe(1);
    expect(sentFrames.length).toBe(2);

    // Unchanged update within 4s heartbeat is suppressed
    const rSkip = await link.update(sender, 1000, 'TD1|DRIVE|LEFT|450|m|19:05|Duplication Rd', 150, false, false);
    expect(rSkip.sent).toBe(false);

    // After 4s heartbeat (t=4200), repeats unchanged cue
    const rBeat = await link.update(sender, 4200, 'TD1|DRIVE|LEFT|450|m|19:05|Duplication Rd', 150, false, false);
    expect(rBeat.sent).toBe(true);
    expect(link.sequence).toBe(2);

    // Two dropped sends trigger disconnect
    drop = true;
    await link.update(sender, 4500, 'TD1|DRIVE|RIGHT|100|m|19:06|Park St', 4500, false, false);
    expect(link.misses).toBe(1);
    expect(link.connected).toBe(true);
    await link.update(sender, 5100, 'TD1|DRIVE|RIGHT|50|m|19:06|Park St', 5100, false, false);
    expect(link.misses).toBe(2);
    expect(link.connected).toBe(false);

    // Restore link -> automatic reconnect reopens session 602!
    drop = false;
    await link.update(sender, 6500, 'TD1|TRANSIT|GET OFF AT|1|stop|18:57|Fort Station', 6500, false, false);
    expect(link.connected).toBe(true);
    expect(link.session).toBe(602n);
    expect(link.reopens).toBe(1);

    // Source older than 75,000 ms is automatically downgraded to TD1|LOST
    const sentBodies: string[] = [];
    await link.update(
      async (hex, _at, meta) => {
        sentBodies.push(meta.body);
        return makeAck(hex, ACK_OK);
      },
      90000,
      'TD1|DRIVE|LEFT|450|m|19:05|Duplication Rd',
      10000, // 80s old > 75s limit
      false,
      true
    );
    expect(sentBodies[sentBodies.length - 1]).toBe('TD1|LOST');

    // Duplicate & Reopen/Old accounting
    const dupSender = async (hex: string) => makeAck(hex, ACK_DUP);
    await link.update(dupSender, 91000, 'TD1|WAIT', 91000, false, true);
    expect(link.duplicates).toBe(1);

    const rejectSender = async (hex: string) => makeAck(hex, ACK_REOPEN);
    await link.update(rejectSender, 92000, 'TD1|STOP', 92000, false, true);
    expect(link.rejected).toBe(1);
    expect(link.connected).toBe(false);
    expect(ACK_OLD).toBe(3);
  });
});

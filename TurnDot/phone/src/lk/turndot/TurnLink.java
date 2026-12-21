package lk.turndot;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Small, latest-only sender. A receipt confirms acceptance by the peer, not the physical panel. */
final class TurnLink {
  interface Transport {
    // Return a matching receipt, or null if none was received.
    byte[] exchange(byte[] frame, long now);
  }

  static final long HEARTBEAT = 4000, LEASE = 12000, SOURCE_LIMIT = 75000;
  static final int OK = 0, DUP = 1, REOPEN = 2, OLD = 3, LATE = 4, INVALID = 5;
  static final int HEADER = 22;
  static final byte[] WAIT = command("WAIT"),
      LOST = command("LOST"),
      REROUTE = command("REROUTE"),
      STOP = command("STOP"),
      CHECK = command("CHECK");

  static byte[] command(String name) {
    return ("TD1|" + name).getBytes(StandardCharsets.US_ASCII);
  }

  final Transport transport;
  long session, origin, nextTry, renew, lastAck;
  int sequence, sent, accepted, reopens, misses, duplicates, rejected;
  private boolean connected, lastDemo;
  private byte[] last;
  private int failures;

  TurnLink(Transport transport, long seed) {
    this.transport = transport;
    this.session = Math.max(1, seed);
  }

  void startSession() {
    disconnect();
    sent = accepted = misses = duplicates = rejected = reopens = 0;
    origin = lastAck = 0;
  }

  void disconnect() {
    connected = false;
    renew = nextTry = 0;
    last = null;
    failures = 0;
  }

  boolean connected() {
    return connected;
  }

  static byte[] frame(long id, int seq, long age, int lease, boolean demo, byte[] payload) {
    if (payload.length > 128 - HEADER
        || age < 0
        || age > Integer.MAX_VALUE
        || lease < 0
        || lease > LEASE) throw new IllegalArgumentException("Frame outside supported range");
    return ByteBuffer.allocate(HEADER + payload.length)
        .order(ByteOrder.LITTLE_ENDIAN)
        .put((byte) 'T')
        .put((byte) 'D')
        .put((byte) '2')
        .put((byte) (seq == 0 ? 'H' : demo ? 'D' : 'N'))
        .putLong(id)
        .putInt(seq)
        .putInt((int) age)
        .putShort((short) lease)
        .put(payload)
        .array();
  }

  static int result(byte[] request, byte[] response) {
    if (response == null
        || response.length != 16
        || response[0] != 'T'
        || response[1] != 'A'
        || response[2] != '2') return -1;
    for (int i = 4; i < 16; i++) if (response[i] != request[i]) return -1;
    int status = response[3] & 255;
    return status <= INVALID ? status : -1;
  }

  private int send(byte[] packet, long now) {
    sent++;
    int rc = result(packet, transport.exchange(packet, now));
    if (rc == OK || rc == DUP) {
      lastAck = now;
      accepted++;
      if (rc == DUP) duplicates++;
      failures = 0;
      nextTry = 0;
    } else if (rc < 0) {
      misses++;
      // Every retry uses the latest observation. No obsolete turn is queued.
      if (++failures >= 2) connected = false;
      nextTry = now + Math.min(4000, 500L << Math.min(3, failures - 1));
    } else {
      rejected++;
      connected = false;
      nextTry = now + 500;
    }
    return rc;
  }

  private boolean open(long now) {
    if (session == Long.MAX_VALUE) return false;
    if (origin != 0 || sent != 0) reopens++;
    origin = now;
    sequence = 0;
    last = null;
    int rc = send(frame(++session, 0, 0, 0, false, new byte[0]), now);
    connected = rc == OK || rc == DUP;
    return connected;
  }

  void update(long now, byte[] payload, long observed, boolean demo) {
    if (now < nextTry) return;
    if (!connected || now - origin > 3600000 || sequence == Integer.MAX_VALUE) {
      if (!open(now)) return;
    }
    long age = now - observed;
    // Control states are safe to repeat. Never extend the source timestamp on a recheck.
    boolean cue =
        payload != WAIT
            && payload != LOST
            && payload != REROUTE
            && payload != STOP
            && payload != CHECK;
    int lease = (int) LEASE;
    if (cue && !demo) {
      if (age < 0 || age >= SOURCE_LIMIT) payload = LOST;
      else lease = (int) Math.min(LEASE, SOURCE_LIMIT - age);
    }
    if (payload.length > 128 - HEADER) payload = CHECK;
    boolean changed = demo != lastDemo || !Arrays.equals(last, payload);
    if (!changed && now < renew && failures == 0) return;
    byte[] packet = frame(session, ++sequence, now - origin, lease, demo, payload);
    int rc = send(packet, now);
    if (rc == OK || rc == DUP) {
      last = payload.clone();
      lastDemo = demo;
      renew = now + Math.min(HEARTBEAT, lease);
    }
  }
}

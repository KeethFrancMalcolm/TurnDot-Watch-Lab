package lk.turndot;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.*;

// Sender fault cases against the actual shared Rust library.
class Smoke {
  static void verify(boolean ok, String message) {
    if (!ok) throw new AssertionError(message);
  }

  static final class Peer implements TurnLink.Transport {
    NativeFace n = new NativeFace();
    int mode = 0;
    byte[] last;
    long delay = 0;

    public byte[] exchange(byte[] frame, long now) {
      last = frame;
      byte[] response = n.exchange(frame, now + delay);
      if (mode == 1) return null;
      if (mode == 2) response[4] ^= 1;
      return response;
    }

    String body() {
      return new String(last, 22, last.length - 22, StandardCharsets.US_ASCII);
    }

    int ttl() {
      return ByteBuffer.wrap(last).order(ByteOrder.LITTLE_ENDIAN).getShort(20) & 0xffff;
    }
  }

  public static void main(String[] args) {
    Peer p = new Peer();
    NativeFace n = p.n;
    verify(n.running, "Library not loaded");
    n.reset(0);
    TurnLink s = new TurnLink(p, 1);
    byte[] a = Cue.parse("Turn left in 300 m", "Arrive at 9:00 PM").packet();
    byte[] b = Cue.parse("Turn right in 120 m").packet();
    byte[] c = Cue.parse("Ride 3 stops to Fort Station").packet();
    s.update(1, a, 1, false);
    verify(s.accepted == 2 && n.changed, "receipt");
    n.tap(30);
    verify(n.details, "No details");
    s.update(200, a, 1, false);
    verify(s.sent == 2, "unchanged");
    s.update(4001, a, 1, false);
    verify(s.sent == 3 && p.ttl() == 12000, "heartbeat");
    p.mode = 1;
    s.update(4100, b, 4050, false);
    verify(s.misses == 1, "missing reply");
    s.update(4200, a, 4200, false);
    verify(s.sent == 4, "retry too early");
    p.mode = 2;
    s.update(4600, c, 4600, false);
    verify(s.misses == 2 && !s.connected(), "wrong id accepted");
    p.mode = 0;
    s.update(5600, c, 4600, false);
    verify(
        s.reopens == 1 && s.connected() && p.body().contains("RIDE"), "latest only after reopen");
    s.update(80000, b, 5500, false);
    verify(p.ttl() == 500 && p.body().contains("RIGHT"), "near source limit");
    s.update(80500, b, 5500, false);
    verify(p.body().equals("TD1|LOST"), "source expired");
    s.update(80600, a, 86000, false);
    verify(p.body().equals("TD1|LOST"), "future timestamps");
    p.delay = 2100;
    s.update(80800, c, 80800, false);
    verify(!s.connected() && s.rejected == 1, "excessive delay");
    p.delay = 0;
    s.update(83000, b, 83000, false);
    verify(s.connected() && p.body().contains("RIGHT"), "late recovery");
    s.update(84000, new byte[170], 84000, false);
    verify(p.body().equals("TD1|CHECK"), "oversize");
    s.startSession();
    verify(s.sent == 0 && s.accepted == 0 && s.misses == 0 && !s.connected(), "fresh stats");
    System.out.println(
        "JNI sender checks passed. Covered missing, mismatched and late replies, freshness, limits"
            + " and session reset.");
  }
}

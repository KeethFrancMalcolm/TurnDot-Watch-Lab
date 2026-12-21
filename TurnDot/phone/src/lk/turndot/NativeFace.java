package lk.turndot;

import java.nio.ByteBuffer;

/**
 * In-process watch endpoint. The private buffer holds request, receipt and little-endian ARGB
 * colors.
 */
final class NativeFace implements TurnLink.Transport {
  static final int WIDTH = 466, OFFSET = 256;
  static final boolean AVAILABLE;

  static {
    boolean ok;
    try {
      System.loadLibrary("turndot");
      ok = true;
    } catch (LinkageError | SecurityException e) {
      ok = false;
    }
    AVAILABLE = ok;
  }

  private static native int process(ByteBuffer data, int kind, int now, int length);

  private final ByteBuffer data = ByteBuffer.allocateDirect(OFFSET + 4 * WIDTH * WIDTH);
  boolean running = AVAILABLE, changed, details;
  long dropUntil;
  int redraws;

  int event(int kind, long now, int len) {
    if (!running) return -1;
    int flags;
    try {
      flags = process(data, kind, (int) now, len);
    } catch (LinkageError e) {
      flags = -1;
    }
    if (flags < 0) {
      running = false;
      return -1;
    }
    if ((flags & 1) != 0) {
      changed = true;
      redraws++;
    }
    details = (flags & 2) != 0;
    return flags;
  }

  void reset(long now) {
    dropUntil = 0;
    event(0, now, 0);
  }

  void tap(long now) {
    event(1, now, 0);
  }

  void tick(long now) {
    event(9, now, 0);
  }

  ByteBuffer pixels() {
    changed = false;
    data.position(OFFSET);
    return data.slice();
  }

  @Override
  public byte[] exchange(byte[] frame, long now) {
    if (!running || frame.length > 128 || now < dropUntil) return null;
    data.position(0);
    data.put(frame);
    int flags = event(7, now, frame.length);
    data.position(0);
    for (int i = 0; i < frame.length; i++) data.put((byte) 0);
    if (flags < 0 || (flags & 4) == 0) return null;
    byte[] ack = new byte[16];
    data.position(128);
    data.get(ack);
    return ack;
  }
}

package lk.turndot;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;

// Test-only loopback endpoint. Never packaged in the Android application.
public final class SessionTest implements TurnLink.Transport, AutoCloseable {
  private final int port;
  private final Path folder;
  private final NativeFace nativePeer = new NativeFace();
  private final long start = System.nanoTime();
  private final List<String> log = new ArrayList<>();
  private Socket socket;
  private BufferedReader from;
  private PrintWriter to;
  private byte[] prior, first;
  private int count;
  private boolean closed;

  SessionTest(int port, Path dir) throws IOException {
    this.port = port;
    folder = dir;
    nativePeer.reset(0);
    check(nativePeer.running, "Native library");
    connect();
  }

  private void connect() throws IOException {
    socket = new Socket(InetAddress.getByName("127.0.0.1"), port);
    socket.setSoTimeout(1500);
    from =
        new BufferedReader(
            new InputStreamReader(socket.getInputStream(), StandardCharsets.US_ASCII));
    to =
        new PrintWriter(
            new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.US_ASCII), true);
    closed = false;
  }

  public void close() throws IOException {
    socket.close();
    closed = true;
  }

  static void check(boolean b, String what) {
    if (!b) throw new AssertionError(what);
  }

  static String hex(byte[] data) {
    return HexFormat.of().formatHex(data);
  }

  long now() {
    return TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
  }

  void waitFor(long at) throws InterruptedException {
    Thread.sleep(Math.max(0, at - now()));
  }

  @Override
  public byte[] exchange(byte[] frame, long instant) {
    if (closed) return null;
    try {
      if (count == 1) first = frame.clone();
      byte[] local = nativePeer.exchange(frame, instant);
      to.println(hex(frame));
      String result = from.readLine();
      check(result != null, "SDK closed without a receipt");
      byte[] ack = HexFormat.of().parseHex(result);
      check(Arrays.equals(ack, local), "SDK and Rust JNI acknowledgements differ");
      check(TurnLink.result(frame, ack) >= 0, "Unmatched receipt");
      String label = String.format(Locale.ROOT, "frame%02d", count++);
      log.add(instant + " " + hex(frame) + " " + hex(ack) + " " + label);
      byte[] pixels = new byte[466 * 466 * 4];
      nativePeer.pixels().get(pixels);
      Files.write(folder.resolve(label + ".bgra"), pixels);
      prior = frame;
      return ack;
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  void run() throws Exception {
    TurnLink sender = new TurnLink(this, 600);
    Cue left = Cue.parse("Driving", "300 m", "Turn left onto Park St", "Arrive 9:22 PM");
    Cue near = Cue.parse("Driving · Turn left in 80 m", "ETA 21:23");
    Cue next = Cue.parse("Walking", "25 m · Turn right onto Flower Road", "Arrive 9:23 PM");
    Cue bus = Cue.parse("Get off at Fort Station", "18:57 ETA");
    check(
        left.mode.equals("DRIVE") && next.mode.equals("WALK") && bus.mode.equals("TRANSIT"),
        "explicit modes");
    waitFor(150);
    long started = now();
    sender.update(started, left.packet(), started, false);
    check(sender.accepted == 2, "handshake and first cue");
    waitFor(360);
    sender.update(now(), left.packet(), 150, false);
    check(sender.sent == 2, "unchanged cue should not redraw");
    waitFor(550);
    check(TurnLink.result(first, exchange(first, now())) == TurnLink.DUP, "retry");
    waitFor(860);
    sender.update(now(), near.packet(), 850, false);
    waitFor(1140);
    check(TurnLink.result(first, exchange(first, now())) == TurnLink.OLD, "older sequence");
    waitFor(1380);
    sender.update(now(), TurnLink.REROUTE, 1350, false);
    waitFor(1710);
    sender.update(now(), next.packet(), 1690, false);
    waitFor(2020);
    close();
    sender.update(now(), left.packet(), 1990, false);
    waitFor(2710);
    sender.update(now(), near.packet(), 2680, false);
    check(sender.misses == 2 && !sender.connected(), "failed channel");
    waitFor(4100);
    connect();
    sender.update(now(), bus.packet(), 4090, false);
    check(sender.connected() && sender.reopens == 1, "session recovery");
    waitFor(4400);
    check(TurnLink.result(first, exchange(first, now())) == TurnLink.OLD, "old session");
    waitFor(4700);
    sender.update(now(), TurnLink.STOP, 4670, false);
    waitFor(5000);
    sender.update(now(), left.packet(), now() - 75500, false);
    check(
        new String(prior, 22, prior.length - 22, StandardCharsets.US_ASCII).equals("TD1|LOST"),
        "stale source");
    waitFor(5300);
    sender.update(now(), left.packet(), now() - 73900, false);
    waitFor(6600);
    nativePeer.tick(now());
    check(nativePeer.changed, "near-expiry cue cleared");
    waitFor(6950);
    sender.update(now(), next.packet(), 6900, false);
    check(sender.rejected == 0 && sender.sent == sender.accepted + sender.misses, "count mismatch");
    Files.write(folder.resolve("wire.txt"), log);
    System.out.println(
        "Matched "
            + count
            + " receipts across Java, SDK and Android JNI. Two unavailable sends, one automatic"
            + " reconnect.");
  }

  public static void main(String[] args) throws Exception {
    try (SessionTest test = new SessionTest(Integer.parseInt(args[0]), Path.of(args[1]))) {
      test.run();
    }
  }
}

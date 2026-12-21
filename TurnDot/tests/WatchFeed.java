package lk.turndot;

import java.nio.charset.StandardCharsets;

// Exercise the existing phone parser on synthetic notification fields. No BLE or device access.
public final class WatchFeed {
  static void feed(String... fields) {
    Cue cue = Cue.parse(fields);
    if (cue == null) throw new AssertionError("unreadable fixture");
    System.out.println(new String(cue.packet(), StandardCharsets.US_ASCII));
  }

  public static void main(String[] args) {
    feed("Head north", "Arrive 9:04 PM");
    feed("300 m", "Turn left onto Park St", "Arrive 9:22 PM");
    feed("In 90 m, turn left onto Park St", "Arrive 9:23 PM");
    feed("25 m · Turn right onto Flower Road", "Arrive 9:23 PM");
    feed("Make a U-turn in 150 m", "Arrive 9:24 PM");
    feed("Board Bus to Fort", "18:57 ETA");
    feed("Get off at Fort Station", "18:57 ETA");
    feed("Take the 2nd exit", "75 m");
    feed("Keep left in 0.2 km", "18:57 ETA");
    feed("Head northwest on Main Road");
  }
}

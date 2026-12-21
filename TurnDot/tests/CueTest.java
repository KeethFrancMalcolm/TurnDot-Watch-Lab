package lk.turndot;

import java.nio.charset.StandardCharsets;

class CueTest {
  static int checks;

  static void eq(Object expected, Object actual) {
    if (!java.util.Objects.equals(expected, actual))
      throw new AssertionError("Expected " + expected + ", got " + actual);
    checks++;
  }

  public static void main(String[] args) {
    Cue a = Cue.parse("120 m · Turn right onto Galle Road", "5 min · 1 km · 6:42 pm ETA");
    eq("RIGHT", a.action);
    eq("Galle Road", a.road);
    eq("18:42", a.eta);
    eq("120", a.amount);
    eq("TD1|MAPS|RIGHT|120|m|18:42|Galle Road", new String(a.packet(), StandardCharsets.US_ASCII));
    eq("300", Cue.bucket(a));
    a = Cue.parse("Turn left onto Flower Road", "90 m", "ETA 07:21");
    eq("LEFT", a.action);
    eq("100", Cue.bucket(a));
    eq("07:21", a.eta);
    eq("00:12", Cue.eta("12:12 am ETA"));
    eq("12:45", Cue.eta("ETA 12:45 PM"));
    eq("--:--", Cue.eta("ETA 26:40"));
    eq("TRANSIT", Cue.parse("Get off at Fort").mode);
    eq("KEEP RIGHT", Cue.parse("1.2 km – Keep right").action);
    eq("STRAIGHT", Cue.parse("Go straight on Queen's Road").action);
    eq("ROUNDABOUT", Cue.parse("At the roundabout, take the 2nd exit").action);
    eq(null, Cue.parse("500 m", "Duplication Road"));
    eq(null, Cue.parse("Recalculating", "Turn left onto A2"));
    eq(null, Cue.parse("Turn right onto A2", "GPS signal lost"));
    eq(null, Cue.parse("3 min · 1.2 km · 18:35 ETA"));
    eq(null, Cue.parse("You have arrived"));
    eq(null, Cue.parse("", ""));
    eq("LEFT", Cue.parse("In 25 m, turn left onto Galle Road, then turn right").action);
    eq("EXIT", Cue.parse("Take the 2nd exit").action.split(" ")[1]);
    eq(null, Cue.parse("Turntable road"));
    eq("U-TURN", Cue.parse("Make a U-turn").action);

    eq("DRIVE", Cue.parse("Driving · Turn left in 80 m").mode);
    eq("WALK", Cue.parse("Walking", "Go straight").mode);
    eq("TRANSIT", Cue.parse("Public transport", "Continue on Park St").mode);
    eq("MAPS", Cue.parse("Driving", "Walking", "Turn right").mode);
    eq("MAPS", Cue.parse("Turn left onto Walking Lane").mode);
    eq(true, Cue.reroute(new String[] {"Finding the best route"}));
    eq(false, Cue.reroute(new String[] {"Turn left"}));
    Cue ride = Cue.parse("Ride for 3 stops to Fort Station · 5 min", "ETA 18:56");
    eq(
        "TD1|TRANSIT|RIDE|3|stops|18:56|Fort Station",
        new String(ride.packet(), StandardCharsets.US_ASCII));
    eq("stops:3", Cue.bucket(ride));
    eq("1", Cue.parse("Get off in 1 stop").amount);
    eq("Fort", Cue.parse("Get off at Fort in 2 stops").road);
    eq("stop", Cue.parse("Alight in 1 stop").unit);
    eq(null, Cue.parse("Ride 2 min"));
    eq(null, Cue.parse("3 stops remaining"));
    eq(null, Cue.parse("Ride 4 stops", "Recalculating"));
    Cue screenshot = Cue.parse("Head north", "Arrive 9:04 PM");
    eq("HEAD NORTH", screenshot.title());
    eq("ETA 21:04", screenshot.body());
    eq("N", Cue.compass(screenshot.action));
    eq("21:04", Cue.parse("Head north", "Arrive\u00A09:04\u202FPM").eta);
    eq("21:04", Cue.parse("\u200eHead north", "Arrive at 9:04 p.m.").eta);
    eq("00:01", Cue.eta("Arriving at 12:01 AM"));
    eq("21:04", Cue.eta("Arrival time 21:04"));
    eq("HEAD NORTH", Cue.parse("Head north · Arrive 9:04 PM").title());
    eq("NW", Cue.compass(Cue.parse("Head north-west on Main Road").action));
    eq("Park St", Cue.parse("Head southeast on Park St").road);
    eq("NE", Cue.compass(Cue.parse("Head north east").action));
    eq("SE", Cue.compass(Cue.parse("Head SE").action));
    eq("LEFT  300 m", Cue.parse("300 m", "Turn left onto Park St").title());
    eq("Hyde Park Corner", Cue.parse("Turn left onto Hyde Park Corner").road);
    eq("LEFT  80 m", Cue.parse("Turn left in 80 m").title());
    eq("Park St", Cue.parse("Turn left onto Park St in 80 m").road);
    eq("LEFT  100 m", Cue.parse("Turn left • 100 m").title());
    eq("100", Cue.parse("Turn left in 100 m", "5.2 km · 8 min · Arrive 9:04 PM").amount);
    eq("", Cue.parse("Head north", "2 km · 5 min · Arrive 9:04 PM").amount);
    eq("LEFT  50 m", Cue.parse("50 m - Turn left onto Park St", "Arrive 9:04 PM").title());
    eq("CONTINUE", Cue.parse("Continue on High Street").action);
    eq("MERGE", Cue.parse("Merge onto A2").action);
    eq("U-TURN", Cue.parse("Make a U‑turn").action);
    eq(null, Cue.parse("Head office", "Arrive 9:04 PM"));
    eq(null, Cue.parse("Arrive 9:04 PM"));
    eq(null, Cue.parse("Head north", "GPS signal lost"));
    eq(null, Cue.parse("Turn left", "Navigation paused"));
    eq(null, Cue.parse("Continue browsing"));
    eq(null, Cue.parse("Head northbound"));
    System.out.println(new String(screenshot.packet(), StandardCharsets.US_ASCII));
    for (int m = 0; m < 3; m++) {
      for (int s = 0; s <= 3; s++) {
        for (int i = 0; i < 16; i++) {
          Cue c = Cue.demo(m, s, i);
          eq(true, c.packet().length <= 128);
          if (i % 4 == 0 && (i == 0 || c.unit.equals("m")))
            System.out.println(new String(c.packet(), StandardCharsets.US_ASCII));
        }
      }
    }
    System.err.println(checks + " checks passed.");
  }
}

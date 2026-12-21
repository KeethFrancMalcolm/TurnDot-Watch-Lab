package lk.turndot;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.*;

final class Cue {
  final String mode, action, amount, unit, road, eta;

  Cue(String mode, String action, String amount, String unit, String road, String eta) {
    this.mode = mode;
    this.action = action;
    this.amount = amount;
    this.unit = unit;
    this.road = road;
    this.eta = eta;
  }

  private static final String RANGE =
      "(\\d{1,4}(?:[.,]\\d{1,2})?)\\s*(km|mi|ft|metres?|meters?|miles?|m)\\b";
  private static final String SEP = "[\\s·•:–—,|-]*";
  private static final String CLOCK = "(\\d{1,2}:[0-5]\\d)\\s*([ap]\\.?m\\.?)?";
  private static final Pattern TIME =
      Pattern.compile(
          "(?i)\\b(?:(?:ETA|arriv(?:e|ing|al)(?: time)?(?: at)?)\\s*:?\\s*"
              + CLOCK
              + "|"
              + CLOCK
              + "\\s*ETA\\b)");
  private static final Pattern DIST_ONLY = Pattern.compile("(?i)^(?:in |after )?" + RANGE + "$");
  private static final Pattern END_DISTANCE =
      Pattern.compile("(?i)^(.*?)\\s+(?:in\\s+|[·•|—–-]\\s*)" + RANGE + "$");
  private static final Pattern UNSAFE =
      Pattern.compile(
          "(?i)\\b(?:rerouting|recalculating|searching for gps|gps signal lost|finding (?:the"
              + " )?best route|finding a faster route|navigation paused|you(?:'ve| have)"
              + " arrived)\\b");
  private static final String COMPASS =
      "(?:north|south)(?:[ -]?(?:east|west))?|east|west|n[ew]?|s[ew]?|e|w";
  private static final Pattern STEP =
      Pattern.compile(
          "(?i)^(?:(?:in |after )?"
              + RANGE
              + SEP
              + ")?"
              + "(head (?:"
              + COMPASS
              + ")|turn (?:slightly |slight |sharp )?(?:right|left)|keep"
              + " (?:right|left)|(?:slight|sharp|bear) (?:left|right)|continue straight|go"
              + " straight|continue onto|continue on|continue toward(?:s)?|make a"
              + " u-turn|u-turn|take (?:the )?\\d+(?:st|nd|rd|th) exit|at the roundabout|enter the"
              + " roundabout|take the ramp|merge onto|board|alight at|get off at)\\b(.*)$");

  static String clean(String s) {
    if (s == null) return "";
    return s.replaceAll("[\\p{Cf}]", "")
        .replaceAll("[\\s\\p{Z}]+", " ")
        .replace('\u2011', '-')
        .replace('\u2010', '-')
        .trim();
  }

  static String eta(String s) {
    Matcher m = TIME.matcher(clean(s));
    if (!m.find()) return "--:--";
    String tm = m.group(1) != null ? m.group(1) : m.group(3),
        ap = m.group(1) != null ? m.group(2) : m.group(4);
    int h = Integer.parseInt(tm.split(":")[0]);
    if (ap != null) {
      if (h < 1 || h > 12) return "--:--";
      h = h % 12 + (Character.toLowerCase(ap.charAt(0)) == 'p' ? 12 : 0);
    }
    return h > 23 ? "--:--" : String.format(Locale.US, "%02d%s", h, tm.substring(tm.indexOf(':')));
  }

  static String compass(String a) {
    if (!a.startsWith("HEAD ")) return "";
    return a.substring(5)
        .replace(" ", "")
        .replace("-", "")
        .replace("NORTH", "N")
        .replace("SOUTH", "S")
        .replace("WEST", "W")
        .replace("EAST", "E");
  }

  static String unitOf(String s) {
    String u = s.toLowerCase(Locale.ROOT);
    return u.startsWith("met") ? "m" : u.startsWith("mil") ? "mi" : u;
  }

  private static final Pattern TRAVEL =
      Pattern.compile(
          "(?i)^(walking|driving|transit|public transport)(?: directions|"
              + " navigation)?(?:$|\\s*[:·•|–—-]\\s*(.*)$)");

  private static final Pattern STOPS =
      Pattern.compile(
          "(?i)^(?:ride (?:for )?([1-9][0-9]?) stops?(?: (?:to|until) (.+?))?"
              + "|(get off|alight) (?:at (.+?) )?in ([1-9][0-9]?) stops?)"
              + "(?:\\s*[·•|]\\s*.*)?$");

  static boolean reroute(String[] fields) {
    for (String field : fields)
      if (clean(field)
          .matches(
              "(?i).*\\b(?:rerouting|recalculating|finding a faster route|finding (?:the )?best"
                  + " route)\\b.*")) return true;
    return false;
  }

  // Accept explicit manoeuvres only. Do not infer a turn from a street, icon or trip total.
  static Cue parse(String... fields) {
    String[] a = new String[fields.length];
    String separate = "", separateUnit = "";
    boolean ambiguous = false;
    String travel = null;
    boolean conflict = false;
    for (int i = 0; i < a.length; i++) {
      a[i] = clean(fields[i]);
      Matcher mode = TRAVEL.matcher(a[i]);
      if (mode.matches()) {
        String current =
            mode.group(1).equalsIgnoreCase("walking")
                ? "WALK"
                : mode.group(1).equalsIgnoreCase("driving") ? "DRIVE" : "TRANSIT";
        if (travel != null && !travel.equals(current)) conflict = true;
        travel = current;
        if (mode.group(2) != null) a[i] = mode.group(2).trim();
      }
      Matcher dm = DIST_ONLY.matcher(a[i]);
      if (dm.matches()) {
        if (!separate.isEmpty()
            && (!separate.equals(dm.group(1)) || !unitOf(separateUnit).equals(unitOf(dm.group(2)))))
          ambiguous = true;
        separate = dm.group(1);
        separateUnit = dm.group(2);
      }
    }
    String all = String.join(" | ", a);
    if (UNSAFE.matcher(all).find()) return null;
    String time = eta(all);
    for (String s : a) {
      Matcher stops = STOPS.matcher(s);
      if (stops.matches()) {
        boolean ride = stops.group(1) != null;
        String count = stops.group(ride ? 1 : 5);
        String name = stops.group(ride ? 2 : 4);
        return new Cue(
            "TRANSIT",
            ride ? "RIDE" : "GET OFF AT",
            count,
            "1".equals(count) ? "stop" : "stops",
            name == null ? "Check transit details" : name,
            time);
      }
      Matcher m = STEP.matcher(s);
      if (!m.matches()) continue;
      String verb = m.group(3).toUpperCase(Locale.ROOT);
      String dist = m.group(1), unit = m.group(2);
      String tail =
          m.group(4)
              .trim()
              .split("(?i),?\\s*\\bthen\\b|\\s+(?:ETA|arrive|arriving|arrival)\\s+\\d", 2)[0]
              .trim();
      if (dist == null) {
        Matcher dm = END_DISTANCE.matcher(" " + tail);
        if (dm.matches()) {
          tail = dm.group(1).trim();
          dist = dm.group(2);
          unit = dm.group(3);
        } else if (!ambiguous) {
          dist = separate;
          unit = separateUnit;
        }
      }
      String road =
          tail.split("(?i)[·•|]|\\s+\\d+\\s+(?:min|hr)\\b", 2)[0]
              .trim()
              .replaceFirst("(?i)^[: ,–—-]*((onto|on|towards?|into)\\s+)?", "")
              .trim();
      if (verb.startsWith("TURN ")) verb = verb.substring(5);
      verb = verb.replace("SLIGHTLY ", "SLIGHT ").replace("MAKE A ", "");
      if (verb.startsWith("HEAD "))
        verb = "HEAD " + verb.substring(5).replace("-", "").replace(" ", "");
      if (verb.startsWith("CONTINUE ") && !verb.equals("CONTINUE STRAIGHT")) {
        if (verb.startsWith("CONTINUE TOWARD")) road = "Toward " + road;
        verb = "CONTINUE";
      }
      if (verb.equals("MERGE ONTO")) verb = "MERGE";
      if (verb.equals("TAKE THE RAMP")) verb = "TAKE RAMP";
      if (verb.endsWith("THE ROUNDABOUT")) verb = "ROUNDABOUT";
      if (verb.matches("TAKE (THE )?\\d+.*")) verb = verb.replaceFirst("^TAKE (THE )?", "");
      if (verb.equals("GO STRAIGHT") || verb.equals("CONTINUE STRAIGHT")) verb = "STRAIGHT";
      boolean bus =
          verb.startsWith("BOARD") || verb.startsWith("ALIGHT") || verb.startsWith("GET OFF");
      if (road.isEmpty())
        road = bus ? "Check transit details" : verb.startsWith("HEAD ") ? "" : "Check Maps";
      return new Cue(
          bus ? "TRANSIT" : conflict || travel == null ? "MAPS" : travel,
          verb,
          dist.replace(',', '.'),
          unitOf(unit),
          road,
          time);
    }
    return null;
  }

  static String cut(String s, int n) {
    return s.codePointCount(0, s.length()) <= n
        ? s
        : s.substring(0, s.offsetByCodePoints(0, n - 1)) + "…";
  }

  String title() {
    return action + (amount.isEmpty() ? "" : "  " + amount + " " + unit);
  }

  String body() {
    String line = cut(road, 42);
    if (eta.equals("--:--")) return line.isEmpty() ? "Follow Maps" : line;
    return (line.isEmpty() ? "" : line + " · ") + "ETA " + eta;
  }

  static String ascii(String s, int n) {
    String t = s.replaceAll("[^ -~]|\\|", "?");
    return t.substring(0, Math.min(n, t.length()));
  }

  // The same record goes to the local watch runtime and the SDK simulation tests.
  byte[] packet() {
    return String.join(
            "|",
            "TD1",
            ascii(mode, 8),
            ascii(action, 20),
            ascii(amount, 8),
            ascii(unit, 6),
            ascii(eta, 5),
            ascii(road, 19))
        .getBytes(StandardCharsets.US_ASCII);
  }

  static final Cue[][] SAMPLES = {
    {
      new Cue("WALK", "RIGHT", "120", "m", "Galle Road", "18:42"),
      new Cue("WALK", "STRAIGHT", "85", "m", "Continue ahead", "18:42"),
      new Cue("WALK", "LEFT", "40", "m", "Flower Road", "18:43")
    },
    {
      new Cue("TRANSIT", "BOARD", "", "", "Bus to Fort", "18:56"),
      new Cue("TRANSIT", "RIDE", "3", "stops", "Fort Station", "18:56"),
      new Cue("TRANSIT", "GET OFF AT", "1", "stop", "Fort Station", "18:57")
    },
    {
      new Cue("DRIVE", "LEFT", "450", "m", "Duplication Rd", "19:05"),
      new Cue("DRIVE", "KEEP RIGHT", "300", "m", "Keep right", "19:06"),
      new Cue("DRIVE", "STRAIGHT", "180", "m", "Continue ahead", "19:06")
    }
  };

  static Cue demo(int mode, int step, int frame) {
    if (step >= 3) return new Cue("DEMO", "ARRIVED", "", "", "Trip complete", SAMPLES[mode][2].eta);
    Cue c = SAMPLES[mode][step];
    if (!c.unit.equals("m")) return c;
    return new Cue(
        c.mode,
        c.action,
        String.valueOf(
            Math.max(5, 5 * (int) Math.ceil(Integer.parseInt(c.amount) * (16 - frame) / 80.0))),
        "m",
        c.road,
        c.eta);
  }

  static String bucket(Cue c) {
    if (c.unit.equals("stop") || c.unit.equals("stops")) return "stops:" + c.amount;
    if (c.amount.isEmpty() || !(c.unit.equals("m") || c.unit.equals("km"))) return c.unit;
    double d = Double.parseDouble(c.amount) * (c.unit.equals("km") ? 1000 : 1);
    return d <= 30 ? "near" : d <= 100 ? "100" : d <= 300 ? "300" : "far";
  }
}

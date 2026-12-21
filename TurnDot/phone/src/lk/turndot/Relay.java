package lk.turndot;

import android.app.*;
import android.content.*;
import android.os.*;
import android.service.notification.*;
import java.util.*;

public class Relay extends NotificationListenerService {
  static final String MAPS = "com.google.android.apps.maps", CHANNEL = "turns1";
  static final int LIVE = 41, TEST = 42;
  static final long LIFE = TurnLink.SOURCE_LIMIT;
  static byte[] control = TurnLink.WAIT;
  static long latestPostTime;
  static Relay instance;
  static Cue current;
  static String key, last;
  static long updated;
  private static final Handler timer = new Handler(Looper.getMainLooper());
  private static final Runnable timeout =
      () -> {
        if (instance != null) clear(instance);
      };
  static boolean unrecognized;
  static boolean sentWithEta;
  static int seen, parsed, posted, repeats, failed, rechecks;
  static long lastEvent, lastPost;
  static String lastMiss = "";

  static String age(long at) {
    if (at == 0) return "none yet";
    long seconds = Math.max(0, (SystemClock.elapsedRealtime() - at) / 1000);
    return seconds < 60 ? seconds + " s ago" : (seconds / 60) + " min ago";
  }

  static void recover(Context c) {
    if (!enabled(c) || !allowed(c)) return;
    if (instance == null) {
      try {
        requestRebind(new ComponentName(c, Relay.class));
      } catch (SecurityException ignored) {
      }
    } else instance.inspect();
  }

  static NotificationManager manager(Context c) {
    return c.getSystemService(NotificationManager.class);
  }

  static boolean allowed(Context c) {
    return manager(c).isNotificationListenerAccessGranted(new ComponentName(c, Relay.class));
  }

  static boolean enabled(Context c) {
    return c.getSharedPreferences("settings", MODE_PRIVATE).getBoolean("relay", false);
  }

  static void enable(Context c, boolean on) {
    c.getSharedPreferences("settings", MODE_PRIVATE).edit().putBoolean("relay", on).apply();
    clear(c);
    seen = parsed = posted = repeats = failed = rechecks = 0;
    lastEvent = lastPost = 0;
    lastMiss = "";
    if (on) {
      manager(c).cancel(TEST);
      recover(c);
    }
  }

  static void channel(Context c) {
    NotificationChannel n =
        new NotificationChannel(
            CHANNEL, "Directions and watch tests", NotificationManager.IMPORTANCE_HIGH);
    n.setDescription("Short, watch-friendly Google Maps instructions and marked test messages.");
    n.enableVibration(true);
    manager(c).createNotificationChannel(n);
  }

  static boolean canPost(Context c) {
    NotificationChannel n = manager(c).getNotificationChannel(CHANNEL);
    return manager(c).areNotificationsEnabled()
        && n != null
        && n.getImportance() != NotificationManager.IMPORTANCE_NONE;
  }

  static boolean post(Context c, Cue cue, boolean test) {
    if (!canPost(c)) return false;
    PendingIntent pi =
        PendingIntent.getActivity(
            c,
            0,
            new Intent(c, Home.class),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    Notification n =
        new Notification.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.cue)
            .setColor(0xffff552b)
            .setContentIntent(pi)
            .setContentTitle(test ? "TEST • TurnDot" : cue.title())
            .setContentText(test ? "Sample only · " + cue.title() + " · " + cue.road : cue.body())
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
            .setTimeoutAfter(
                test ? 20000 : Math.max(1, LIFE - (SystemClock.elapsedRealtime() - updated)))
            .build();
    try {
      manager(c).notify(test ? TEST : LIVE, n);
      return true;
    } catch (SecurityException e) {
      return false;
    }
  }

  static void clear(Context c) {
    timer.removeCallbacks(timeout);
    control = TurnLink.WAIT;
    latestPostTime = 0;
    key = null;
    current = null;
    last = null;
    updated = 0;
    unrecognized = false;
    manager(c).cancel(LIVE);
  }

  static void expire(Context c) {
    if (key != null
        && (SystemClock.elapsedRealtime() - updated > LIFE || !enabled(c) || !allowed(c))) clear(c);
  }

  @Override
  public void onListenerConnected() {
    instance = this;
    channel(this);
    clear(this);
    if (enabled(this)) inspect();
  }

  @Override
  public void onListenerDisconnected() {
    instance = null;
    clear(this);
    control = TurnLink.LOST;
    Context app = getApplicationContext();
    timer.postDelayed(
        () -> {
          if (instance == null) recover(app);
        },
        2000);
  }

  @Override
  public void onDestroy() {
    if (instance == this) {
      instance = null;
      clear(this);
    }
    super.onDestroy();
  }

  void inspect() {
    try {
      StatusBarNotification[] all = getActiveNotifications();
      StatusBarNotification latest = null;
      if (all != null)
        for (StatusBarNotification s : all) {
          if (s == null || !MAPS.equals(s.getPackageName()) || !candidate(s)) continue;
          long age = System.currentTimeMillis() - s.getPostTime();
          if (age >= 0 && age < LIFE && (latest == null || s.getPostTime() > latest.getPostTime()))
            latest = s;
        }
      if (latest != null) {
        long age = Math.max(0, System.currentTimeMillis() - latest.getPostTime());
        if (age < LIFE) {
          rechecks++;
          read(latest, age);
        }
      } else clear(this);
    } catch (SecurityException ignored) {
      clear(this);
    }
  }

  @Override
  public void onNotificationRemoved(StatusBarNotification s) {
    if (s != null
        && MAPS.equals(s.getPackageName())
        && Objects.equals(key, s.getKey())
        && s.getPostTime() >= latestPostTime) {
      clear(this);
      control = TurnLink.STOP;
    }
  }

  static String get(Bundle b, String name) {
    CharSequence v = b.getCharSequence(name);
    return v == null ? "" : v.toString();
  }

  @Override
  public void onNotificationPosted(StatusBarNotification s) {
    if (s == null || !MAPS.equals(s.getPackageName()) || !enabled(this)) return;
    if (!candidate(s)) {
      if (Objects.equals(key, s.getKey())) clear(this);
      return;
    }
    long elapsed = System.currentTimeMillis() - s.getPostTime();
    if (elapsed < 0 || elapsed >= LIFE) {
      if (Objects.equals(key, s.getKey()) && s.getPostTime() >= latestPostTime) {
        clear(this);
        control = TurnLink.LOST;
      }
      return;
    }
    read(s, elapsed);
  }

  boolean candidate(StatusBarNotification s) {
    Notification n = s.getNotification();
    return n != null
        && (s.isOngoing() || Notification.CATEGORY_NAVIGATION.equals(n.category))
        && (n.flags & Notification.FLAG_GROUP_SUMMARY) == 0;
  }

  static void add(List<String> fields, StringBuilder shapes, String name, CharSequence value) {
    if (value == null || value.length() == 0) return;
    String text = value.subSequence(0, Math.min(value.length(), 1024)).toString();
    fields.add(text);
    if (shapes.length() < 110) shapes.append(name).append(" ").append(text.length()).append("  ");
  }

  void read(StatusBarNotification s, long elapsed) {
    if (elapsed < 0 || elapsed >= LIFE || s.getPostTime() < latestPostTime) return;
    if (key != null && key.equals(s.getKey()) && s.getPostTime() == latestPostTime) {
      elapsed = Math.max(elapsed, SystemClock.elapsedRealtime() - updated);
      if (elapsed >= LIFE) {
        clear(this);
        control = TurnLink.LOST;
        return;
      }
    }
    Notification n = s.getNotification();
    Bundle b = n.extras;
    ArrayList<String> fields = new ArrayList<>();
    StringBuilder shapes = new StringBuilder();
    if (b != null) {
      add(fields, shapes, "title", get(b, Notification.EXTRA_TITLE));
      add(fields, shapes, "text", get(b, Notification.EXTRA_TEXT));
      add(fields, shapes, "expanded", get(b, Notification.EXTRA_BIG_TEXT));
      add(fields, shapes, "subtitle", get(b, Notification.EXTRA_SUB_TEXT));
      add(fields, shapes, "big title", get(b, Notification.EXTRA_TITLE_BIG));
      add(fields, shapes, "info", get(b, Notification.EXTRA_INFO_TEXT));
      add(fields, shapes, "summary", get(b, Notification.EXTRA_SUMMARY_TEXT));
      CharSequence[] lines = b.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
      if (lines != null)
        for (int i = 0; i < Math.min(lines.length, 8); i++) add(fields, shapes, "line", lines[i]);
    }
    if (Build.VERSION.SDK_INT >= 36) add(fields, shapes, "chip", n.getShortCriticalText());
    String[] values = fields.toArray(new String[0]);
    Cue cue = Cue.parse(values);
    lastEvent = SystemClock.elapsedRealtime() - elapsed;
    seen++;
    if (cue == null) {
      if (key == null || s.getKey().equals(key)) {
        clear(this);
        control = Cue.reroute(values) ? TurnLink.REROUTE : TurnLink.CHECK;
        latestPostTime = s.getPostTime();
        unrecognized = true;
        key = s.getKey();
        updated = lastEvent;
        timer.postDelayed(timeout, LIFE - elapsed);
        lastMiss = shapes.length() == 0 ? "No text fields" : shapes.toString().trim();
      }
      return;
    }
    if (SystemClock.elapsedRealtime() - updated > LIFE) last = null;
    latestPostTime = s.getPostTime();
    control = TurnLink.WAIT;
    parsed++;
    current = cue;
    unrecognized = false;
    updated = lastEvent;
    key = s.getKey();
    timer.removeCallbacks(timeout);
    timer.postDelayed(timeout, LIFE - elapsed);
    String signature = key + "|" + cue.action + "|" + cue.road + "|" + Cue.bucket(cue);
    if (signature.equals(last) && (cue.eta.equals("--:--") || sentWithEta)) {
      repeats++;
    } else if (post(this, cue, false)) {
      last = signature;
      lastPost = SystemClock.elapsedRealtime();
      posted++;
      sentWithEta = !cue.eta.equals("--:--");
    } else failed++;
  }
}

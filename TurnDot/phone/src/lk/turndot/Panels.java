package lk.turndot;

import android.app.Dialog;
import android.content.Intent;
import android.graphics.*;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.provider.Settings;
import android.view.*;
import android.widget.*;

/** In-app panels. System permission prompts remain under Android's control. */
final class Panels {
  private final Home h;
  private Dialog active;
  private Runnable update;
  private static final int SURFACE = 0xff151516, ROW = 0xff242425;
  private static final int V = LinearLayout.VERTICAL, H = LinearLayout.HORIZONTAL;

  Panels(Home host) {
    h = host;
  }

  void dismiss() {
    if (active != null) active.dismiss();
  }

  private int dp(int n) {
    return h.dp(n);
  }

  private void add(LinearLayout group, View item, int gap) {
    h.put(group, item, -2, gap, false);
  }

  private TextView text(String s, int size, int color) {
    return h.label(s, size, color, false);
  }

  private boolean narrow() {
    return h.getResources().getConfiguration().screenWidthDp < 345
        || h.getResources().getConfiguration().fontScale > 1.25f;
  }

  private LinearLayout panel(String title, String tag) {
    dismiss();
    Dialog d = new Dialog(h, android.R.style.Theme_Material_NoActionBar);
    active = d;
    Window w = d.getWindow();
    w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
    w.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
    w.setDimAmount(.58f);
    w.setStatusBarColor(Color.TRANSPARENT);
    w.setNavigationBarColor(Color.TRANSPARENT);
    FrameLayout root = new FrameLayout(h);
    root.setPadding(dp(9), dp(12), dp(9), dp(9));
    root.setOnClickListener(v -> d.dismiss());
    root.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
    if (Build.VERSION.SDK_INT >= 30) {
      w.setDecorFitsSystemWindows(false);
      root.setOnApplyWindowInsetsListener(
          (v, i) -> {
            Insets z =
                i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            v.setPadding(z.left + dp(9), z.top + dp(10), z.right + dp(9), z.bottom + dp(9));
            return i;
          });
    }
    ScrollView scroll = new ScrollView(h);
    scroll.setBackground(h.shape(SURFACE, 30));
    scroll.setClipToOutline(true);
    scroll.setClickable(true);
    scroll.setVerticalScrollBarEnabled(false);
    scroll.setOverScrollMode(View.OVER_SCROLL_IF_CONTENT_SCROLLS);
    scroll.setAccessibilityPaneTitle(title);
    int width = h.getResources().getConfiguration().screenWidthDp > 580 ? dp(536) : -1;
    root.addView(
        scroll,
        new FrameLayout.LayoutParams(width, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL));
    LinearLayout content = h.box(V);
    content.setGravity(Gravity.TOP | Gravity.CENTER_HORIZONTAL);
    content.setPadding(dp(19), dp(21), dp(19), dp(18));
    scroll.addView(content, new FrameLayout.LayoutParams(-1, -2));
    TextView brand = h.label("●  TURN·DOT   /   " + tag, 12, h.hot, true);
    brand.setLetterSpacing(.055f);
    add(content, brand, 0);
    TextView heading = text(title, 26, h.ink);
    heading.setLetterSpacing(-.035f);
    heading.setAccessibilityHeading(true);
    add(content, heading, 8);
    d.setTitle(title);
    d.setContentView(root);
    d.setOnDismissListener(
        x -> {
          if (checkWindow == d) stopCheck();
          if (active == d) {
            active = null;
            update = null;
          }
        });
    d.show();
    w.setLayout(-1, -1);
    return content;
  }

  private TextView action(String label, int color, Runnable task) {
    Dialog d = active;
    return h.button(
        label,
        color,
        v -> {
          d.dismiss();
          if (task != null) task.run();
        });
  }

  private void buttons(LinearLayout parent, TextView secondary, TextView primary) {
    boolean stack = narrow();
    LinearLayout actions = h.box(stack ? V : H);
    h.put(actions, secondary, -2, 0, !stack);
    h.put(actions, primary, -2, stack ? 8 : 0, !stack);
    add(parent, actions, 18);
  }

  private WatchCheck run;
  private Dialog checkWindow;
  private GattReport previous;

  private final class Progress implements WatchCheck.Ui {
    final Dialog dialog;
    final TextView stage;

    Progress(Dialog dialog, TextView stage) {
      this.dialog = dialog;
      this.stage = stage;
    }

    public void progress(String message) {
      if (dialog.isShowing()) stage.setText(message);
    }

    public void done(GattReport result) {
      if (dialog != checkWindow || !dialog.isShowing() || h.isFinishing() || h.isDestroyed())
        return;
      run = null;
      checkWindow = null;
      previous = result;
      report(result);
    }
  }

  void stopCheck() {
    if (run != null) run.cancel();
    run = null;
    Dialog d = checkWindow;
    checkWindow = null;
    if (d != null) d.dismiss();
  }

  void bluetooth() {
    LinearLayout p = panel("Bluetooth check", "WATCH");
    add(
        p,
        text(
            "Keep Nothing X connected and your watch nearby. Select your watch to check which"
                + " services Android can see.",
            15,
            h.ink),
        14);
    add(p, text("Read-only • Up to 20 seconds", 14, h.hot), 16);
    add(
        p,
        text(
            "TurnDot uses Nearby devices to list paired or connected devices. It won’t scan, read"
                + " sensor values or change watch settings.",
            14,
            h.dim),
        6);
    if (previous != null) add(p, action("Last report", h.card, () -> report(previous)), 15);
    buttons(
        p,
        action("Close", h.card, null),
        action(
            WatchCheck.allowed(h) ? "Select watch" : "Allow access",
            h.hot,
            () -> {
              if (WatchCheck.allowed(h)) picker();
              else
                h.requestPermissions(
                    new String[] {android.Manifest.permission.BLUETOOTH_CONNECT},
                    WatchCheck.REQUEST);
            }));
  }

  void bluetoothPermission(boolean granted) {
    if (granted) {
      picker();
      return;
    }
    LinearLayout p = panel("Access is off", "BLUETOOTH");
    add(
        p,
        text(
            "The Bluetooth check needs Nearby devices. Turn-by-turn notification forwarding still"
                + " works without it.",
            15,
            h.ink),
        14);
    buttons(
        p,
        action("Close", h.card, null),
        action(
            "App settings",
            h.hot,
            () ->
                h.open(
                    new Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        android.net.Uri.parse("package:" + h.getPackageName())))));
  }

  void picker() {
    android.bluetooth.BluetoothManager manager =
        h.getSystemService(android.bluetooth.BluetoothManager.class);
    if (manager == null || manager.getAdapter() == null) {
      problem("This phone has no Bluetooth adapter.");
      return;
    }
    java.util.List<WatchCheck.Choice> choices;
    try {
      if (!manager.getAdapter().isEnabled()) {
        problem("Turn Bluetooth on, then reconnect the watch in Nothing X.");
        return;
      }
      choices = WatchCheck.choices(manager);
    } catch (SecurityException e) {
      bluetoothPermission(false);
      return;
    } catch (RuntimeException e) {
      problem("Android couldn’t list devices. Check Bluetooth and try again.");
      return;
    }
    if (choices.isEmpty()) {
      problem(
          "No available watches. Open Nothing X, confirm the watch is connected, then return"
              + " here.");
      return;
    }
    LinearLayout p = panel("Select your watch", "BLUETOOTH");
    add(
        p,
        text(
            "Choose your CMF Watch 3 Pro. If two entries match, use the connected one. Skip any"
                + " device you don’t recognize.",
            15,
            h.dim),
        12);
    for (WatchCheck.Choice choice : choices) {
      String label = choice.name + "\n" + (choice.connected ? "Connected · BLE" : "Paired");
      add(p, action(label, h.card, () -> confirm(choice)), 10);
    }
    buttons(p, action("Cancel", h.card, null), action("Refresh list", h.hot, this::picker));
  }

  private void problem(String message) {
    LinearLayout p = panel("Watch unavailable", "BLUETOOTH");
    add(p, text(message, 15, h.ink), 14);
    buttons(p, action("Close", h.card, null), action("Try again", h.hot, this::picker));
  }

  private void confirm(WatchCheck.Choice choice) {
    LinearLayout p = panel("Check this watch?", "BLUETOOTH");
    add(p, text(choice.name, 19, h.ink), 13);
    add(
        p,
        text(
            "Keep this panel open. TurnDot will briefly open its own Bluetooth connection, list"
                + " services and close it. If Android asks to pair, cancel that prompt.",
            15,
            h.dim),
        12);
    buttons(
        p,
        action("Back", h.card, this::picker),
        action("Run check", h.hot, () -> startCheck(new WatchCheck.AndroidLink(h, choice.target))));
  }

  void startCheck(WatchCheck.Link link) {
    stopCheck();
    LinearLayout p = panel("Bluetooth check", "WATCH");
    TextView stage = text("Connecting to watch…", 17, h.ink);
    stage.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    add(p, stage, 16);
    add(p, text("Keep the watch nearby. This takes up to 20 seconds.", 14, h.dim), 8);
    add(p, action("Cancel check", h.card, this::stopCheck), 18);
    checkWindow = active;
    run = new WatchCheck(link, new Progress(active, stage));
    run.start();
  }

  private void report(GattReport r) {
    boolean ok = r.result == GattReport.Result.OK;
    LinearLayout p = panel(r.result.title, "BLUETOOTH");
    if (ok) {
      LinearLayout stats = h.box(H);
      stats.setPadding(dp(8), dp(15), dp(8), dp(14));
      stats.setBackground(h.shape(ROW, 20));
      String[] names = {"Services", "Characteristics"};
      for (int i = 0; i < 2; i++) {
        LinearLayout col = h.box(V);
        Digits value = new Digits(h, i == 0 ? h.hot : h.ink, names[i]);
        value.set(i == 0 ? r.services : r.attributes);
        h.put(col, value, 32, 0, false);
        TextView label = text(names[i], 13, h.dim);
        label.setGravity(Gravity.CENTER);
        add(col, label, 7);
        h.put(stats, col, -2, 0, true);
      }
      add(p, stats, 16);
    } else {
      String reason =
          r.result == GattReport.Result.PERMISSION
              ? "Check Nearby devices permission."
              : "Confirm the connection in Nothing X. Keep the watch awake and try again.";
      add(
          p,
          text("Stage  ·  " + r.phase + (r.code < 0 ? "" : "    /    Status " + r.code), 14, h.hot),
          12);
      add(p, text(reason, 15, h.ink), 10);
    }
    LinearLayout state = h.box(V);
    line(state, "BLE before").setText(r.before);
    line(state, "BLE after").setText(r.after);
    add(p, state, 17);
    add(
        p,
        text(
            "Check Nothing X again. Android reports the phone’s connection, but cannot identify"
                + " which app holds it.",
            14,
            h.dim),
        14);
    add(
        p,
        text(
            "The report lists Bluetooth capabilities and status. It leaves out names, addresses,"
                + " navigation and sensor data.",
            14,
            h.dim),
        10);
    TextView raw = h.label(r.body, 12, h.ink, true);
    raw.setTextIsSelectable(true);
    raw.setVisibility(View.GONE);
    add(
        p,
        h.button(
            "View report  +",
            h.card,
            v -> {
              boolean show = raw.getVisibility() != View.VISIBLE;
              raw.setVisibility(show ? View.VISIBLE : View.GONE);
              ((TextView) v).setText(show ? "Hide report  −" : "View report  +");
            }),
        14);
    buttons(
        p,
        action("Done", h.card, null),
        h.button(
            "Copy report",
            h.hot,
            v -> {
              try {
                android.content.ClipboardManager cm =
                    h.getSystemService(android.content.ClipboardManager.class);
                cm.setPrimaryClip(
                    android.content.ClipData.newPlainText("TurnDot Bluetooth", r.body));
                ((TextView) v).setText("Copied");
              } catch (RuntimeException ex) {
                h.tip("Open View report to select the text.");
              }
            }));
    if (!ok) add(p, action("Try again", h.card, this::bluetooth), 9);
    add(p, raw, 12);
  }

  void setup() {
    LinearLayout p = panel("Watch setup", "WATCH");
    add(
        p,
        text(
            "In Nothing X, turn on watch notifications for TurnDot. Send a test and check your"
                + " wrist.",
            15,
            h.dim),
        12);
    add(p, action("Send a test notification", h.hot, h::test), 19);
    add(p, action("Bluetooth check", h.card, this::bluetooth), 9);
    add(
        p,
        action(
            "Phone alert settings",
            h.card,
            () ->
                h.open(
                    new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, h.getPackageName()))),
        9);
    add(p, action("Notification access", h.card, h::settings), 9);
    add(p, action("How it works", h.card, this::guide), 9);
    add(p, action("Close", h.ink, null), 17);
  }

  private void guide() {
    LinearLayout p = panel("Connect your watch", "GUIDE");
    String[] steps = {
      "Pair your watch in Nothing X. Allow TurnDot in the watch’s app notifications.",
      "Send a test. Check the phone first, then look for the same test on your watch.",
      "Start live directions and begin a route in Maps. Keep using Maps for guidance. TurnDot can"
          + " only relay directions it can read."
    };
    for (int i = 0; i < steps.length; i++) {
      add(p, h.label("0" + (i + 1), 13, h.hot, true), 17);
      add(p, text(steps[i], 15, h.ink), 5);
    }
    buttons(p, action("Back", h.card, this::setup), action("Done", h.hot, null));
  }

  void disclosure() {
    LinearLayout p = panel("Notification access", "PRIVACY");
    add(p, text("Android can give TurnDot access to notifications from all apps.", 17, h.ink), 16);
    add(
        p,
        text(
            "TurnDot checks the sender first. While live directions are on, it reads only potential"
                + " navigation updates from Google Maps. The current instruction stays in memory."
                + " The app has no internet permission.",
            15,
            h.dim),
        12);
    add(
        p,
        text(
            "Directions may appear in phone and watch notification history. To continue, enable"
                + " TurnDot in Settings, then return and tap Start live directions. The simulator"
                + " works without access.",
            15,
            h.dim),
        12);
    buttons(p, action("Cancel", h.card, null), action("Open settings", h.hot, h::settings));
  }

  private TextView line(LinearLayout parent, String label) {
    LinearLayout row = h.box(H);
    h.put(row, text(label, 14, h.dim), -2, 0, true);
    TextView value = h.label("", 14, h.ink, true);
    value.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
    h.put(row, value, -2, 0, true);
    add(parent, row, parent.getChildCount() == 0 ? 0 : 13);
    return value;
  }

  void details() {
    LinearLayout p = panel("Connection details", "SESSION");
    TextView status = text("", 14, h.dim);
    add(p, status, 6);
    LinearLayout stats = h.box(H);
    stats.setBackground(h.shape(ROW, 20));
    stats.setPadding(dp(5), dp(15), dp(5), dp(14));
    String[] names = {"Checks", "Parsed", "Posted"};
    Digits[] values = new Digits[3];
    for (int i = 0; i < 3; i++) {
      LinearLayout col = h.box(V);
      values[i] = new Digits(h, i == 2 ? h.hot : h.ink, names[i]);
      h.put(col, values[i], 34, 0, false);
      TextView label = text(names[i], 12, h.dim);
      label.setGravity(Gravity.CENTER);
      label.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
      add(col, label, 7);
      h.put(stats, col, -2, 0, true);
    }
    add(p, stats, 19);
    LinearLayout times = h.box(V);
    TextView latest = line(times, "Last Maps update"), alert = line(times, "Last phone alert");
    add(p, times, 19);
    TextView note =
        text(
            "Posted counts alerts sent to your phone. Check your watch to confirm delivery.",
            13,
            h.dim);
    add(p, note, 14);
    LinearLayout more = h.box(V);
    more.setVisibility(View.GONE);
    TextView expanded =
        h.button(
            "Show breakdown  +",
            h.card,
            v -> {
              boolean show = more.getVisibility() != View.VISIBLE;
              more.setVisibility(show ? View.VISIBLE : View.GONE);
              ((TextView) v).setText(show ? "Hide breakdown  −" : "Show breakdown  +");
            });
    add(p, expanded, 15);
    TextView rechecks = line(more, "Rechecks"),
        unknown = line(more, "No clear instruction"),
        repeat = line(more, "Repeats skipped"),
        blocked = line(more, "Failed posts");
    TextView localTitle = h.label("PHONE PREVIEW", 12, h.hot, true);
    add(more, localTitle, 18);
    TextView receipts = line(more, "Accepted locally"),
        missed = line(more, "Missing replies"),
        painted = line(more, "Frames drawn");
    add(
        more,
        text(
            "Local replies come from the watch code running on this phone. Only a wrist check"
                + " confirms Nothing X delivery.",
            13,
            h.dim),
        8);
    TextView fields = text("", 13, h.dim);
    add(more, fields, 12);
    add(
        more,
        text(
            "Checks include rechecks. A Maps update can contain only a status or an icon. Several"
                + " checks can refer to the same turn.",
            13,
            h.dim),
        9);
    add(p, more, 15);
    TextView refresh =
        h.button(
            "Refresh",
            h.hot,
            v -> {
              Relay.recover(h);
              h.render();
              tick();
              TextView t = (TextView) v;
              t.setText(Relay.instance == null ? "Reconnecting" : "Checked");
              t.postDelayed(() -> t.setText("Refresh"), 1100);
            });
    buttons(p, action("Close", h.card, null), refresh);
    update =
        () -> {
          String connection = Relay.instance == null ? "Listener offline" : "Listener connected";
          status.setText(
              connection + (Relay.canPost(h) ? "    ·    Alerts on" : "    ·    Alerts off"));
          values[0].set(Relay.seen);
          values[1].set(Relay.parsed);
          values[2].set(Relay.posted);
          latest.setText(Relay.age(Relay.lastEvent));
          alert.setText(Relay.age(Relay.lastPost));
          rechecks.setText(String.valueOf(Relay.rechecks));
          unknown.setText(String.valueOf(Relay.seen - Relay.parsed));
          repeat.setText(String.valueOf(Relay.repeats));
          blocked.setText(String.valueOf(Relay.failed));
          receipts.setText(h.local.engine.running ? String.valueOf(h.local.link.accepted) : "Off");
          missed.setText(String.valueOf(h.local.link.misses));
          painted.setText(String.valueOf(h.local.engine.redraws));
          fields.setVisibility(Relay.lastMiss.isEmpty() ? View.GONE : View.VISIBLE);
          fields.setText("Last unreadable update (characters)\n" + Relay.lastMiss);
        };
    tick();
  }

  void tick() {
    if (active != null && active.isShowing() && update != null) update.run();
  }

  // Draw numbers independently of font substitutions. Each entire value is one TalkBack node.
  static final class Digits extends View {
    static final int[][] FONT = {
      {62, 65, 65, 65, 62},
      {0, 66, 127, 64, 0},
      {98, 81, 73, 73, 70},
      {34, 65, 73, 73, 54},
      {24, 20, 18, 127, 16},
      {39, 69, 69, 69, 57},
      {62, 73, 73, 73, 50},
      {1, 113, 9, 5, 3},
      {54, 73, 73, 73, 54},
      {38, 73, 73, 73, 62}
    };
    final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    final String name;
    String value = "";

    Digits(Home h, int color, String name) {
      super(h);
      paint.setColor(color);
      this.name = name;
      setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
    }

    void set(int n) {
      String next = Integer.toString(n);
      if (!value.equals(next)) {
        value = next;
        setContentDescription(name + ", " + value);
        invalidate();
      }
    }

    protected void onDraw(Canvas c) {
      if (value.isEmpty()) return;
      float units = value.length() * 6 - 1;
      float pitch = Math.min(getHeight() / 7f, (getWidth() - 4) / units);
      float x = (getWidth() - (units - 1) * pitch) / 2f, y = getHeight() / 2f - 3 * pitch;
      for (int i = 0; i < value.length(); i++) {
        int[] glyph = FONT[value.charAt(i) - '0'];
        for (int col = 0; col < 5; col++)
          for (int row = 0; row < 7; row++)
            if ((glyph[col] & (1 << row)) != 0)
              c.drawCircle(x + (i * 6 + col) * pitch, y + row * pitch, .417f * pitch, paint);
      }
    }
  }
}

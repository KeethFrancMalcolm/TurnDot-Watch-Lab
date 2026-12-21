package lk.turndot;

import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.widget.*;

public class Home extends Activity {
  final int bg = 0xff101112, ink = 0xfff5f5f1, dim = 0xffb7b9bc, card = 0xff232526, hot = Dial.HOT;
  int mode, step, frame;
  boolean running, live, demo;
  TextView preview, toolsButton, detail;
  TextView status, help, bridge, start, next, access;
  TextView[] tabs = new TextView[3];
  LinearLayout body, timeline, modes;
  Dial dial;
  ImageView watchSample;
  final WatchPreview local = new WatchPreview();
  LinearLayout simulation;
  TextView reroute, interrupt;
  boolean foreground;

  void clearTest() {
    running = false;
    local.startSimulation();
  }

  Handler handler = new Handler(Looper.getMainLooper());

  int dp(int d) {
    return Math.round(d * getResources().getDisplayMetrics().density);
  }

  GradientDrawable shape(int color, int rad) {
    GradientDrawable d = new GradientDrawable();
    d.setColor(color);
    d.setCornerRadius(dp(rad));
    return d;
  }

  LinearLayout box(int orientation) {
    LinearLayout v = new LinearLayout(this);
    v.setGravity(Gravity.CENTER);
    v.setOrientation(orientation);
    return v;
  }

  void put(LinearLayout row, View v, int h, int gap, boolean share) {
    LinearLayout.LayoutParams lp =
        new LinearLayout.LayoutParams(share ? 0 : -1, h < 0 ? h : dp(h), share ? 1 : 0);
    if (share && row.getChildCount() > 0) lp.leftMargin = dp(7);
    lp.topMargin = dp(gap);
    row.addView(v, lp);
  }

  void add(View v, int gap) {
    put(body, v, -2, gap, false);
  }

  TextView label(String text, int size, int color, boolean mono) {
    TextView t = new TextView(this);
    t.setText(text);
    t.setTextSize(size);
    t.setTextColor(color);
    if (mono) t.setTypeface(Typeface.MONOSPACE);
    t.setIncludeFontPadding(false);
    t.setGravity(Gravity.CENTER_VERTICAL);
    t.setLineSpacing(dp(2), 1f);
    return t;
  }

  TextView button(String title, int color, View.OnClickListener l) {
    TextView t = label(title, 15, color == card ? ink : bg, false);
    t.setGravity(Gravity.CENTER);
    t.setMinHeight(dp(49));
    t.setPadding(dp(6), dp(10), dp(6), dp(10));
    t.setBackground(shape(color, 30));
    t.setOnClickListener(l);
    t.setFocusable(true);
    t.setAccessibilityDelegate(
        new View.AccessibilityDelegate() {
          @Override
          public void onInitializeAccessibilityNodeInfo(
              View v, android.view.accessibility.AccessibilityNodeInfo i) {
            super.onInitializeAccessibilityNodeInfo(v, i);
            i.setClassName(Button.class.getName());
          }
        });
    t.setOnTouchListener(
        (v, e) -> {
          v.setAlpha(e.getActionMasked() == MotionEvent.ACTION_DOWN ? .66f : 1);
          return false;
        });
    return t;
  }

  void tip(String s) {
    Toast.makeText(this, s, Toast.LENGTH_LONG).show();
  }

  @Override
  public void onCreate(Bundle b) {
    super.onCreate(b);
    Relay.channel(this);
    live = Relay.enabled(this) && Relay.allowed(this);
    if (!live && Relay.enabled(this)) Relay.enable(this, false);
    ScrollView scroll = new ScrollView(this);
    scroll.setBackgroundColor(bg);
    scroll.setFillViewport(true);
    body = box(LinearLayout.VERTICAL);
    body.setPadding(dp(20), dp(20), dp(20), dp(36));
    scroll.addView(body, new ScrollView.LayoutParams(-1, -2));
    if (Build.VERSION.SDK_INT >= 30) {
      getWindow().setDecorFitsSystemWindows(false);
      scroll.setOnApplyWindowInsetsListener(
          (v, i) -> {
            Insets z =
                i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            v.setPadding(z.left, z.top, z.right, z.bottom);
            return i;
          });
    }
    setContentView(scroll);
    LinearLayout header = box(LinearLayout.HORIZONTAL);
    TextView brand = label("TURN·DOT", 26, ink, true);
    brand.setLetterSpacing(.06f);
    status = label("", 12, hot, true);
    status.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
    put(header, brand, -2, 0, true);
    header.addView(status);
    add(header, 0);
    modes = box(LinearLayout.HORIZONTAL);
    String[] names = {"Walking", "Transit", "Driving"};
    for (int i = 0; i < 3; i++) {
      int j = i;
      tabs[i] =
          button(
              names[i],
              card,
              v -> {
                clearTest();
                mode = j;
                step = frame = 0;
                running = false;
                render();
              });
      put(modes, tabs[i], -2, 0, true);
    }
    add(modes, 20);
    dial = new Dial(this);
    int size =
        Math.min(
            308,
            Math.round(
                    getResources().getDisplayMetrics().widthPixels
                        / getResources().getDisplayMetrics().density)
                - 44);
    put(body, dial, Math.max(210, size), 17, false);
    watchSample =
        new ImageView(this) {
          final Path crop = new Path();

          @Override
          protected void onSizeChanged(int w, int h, int oldW, int oldH) {
            super.onSizeChanged(w, h, oldW, oldH);
            crop.reset();
            crop.addCircle(w * .5f, h * .5f, Math.min(w, h) * .5f, Path.Direction.CW);
          }

          @Override
          protected void onDraw(Canvas c) {
            int saved = c.save();
            c.clipPath(crop);
            super.onDraw(c);
            c.restoreToCount(saved);
          }
        };
    watchSample.setScaleType(ImageView.ScaleType.FIT_CENTER);
    watchSample.setFocusable(true);
    watchSample.setOnClickListener(
        v -> {
          local.engine.tap(SystemClock.elapsedRealtime());
          render();
        });
    watchSample.setVisibility(View.GONE);
    put(body, watchSample, Math.max(210, size), 17, false);
    help = label("", 13, dim, false);
    help.setGravity(Gravity.CENTER);
    add(help, 13);
    timeline = box(LinearLayout.HORIZONTAL);
    start =
        button(
            "Play demo",
            ink,
            v -> {
              if (step >= 3) step = frame = 0;
              running = !running;
              render();
            });
    next =
        button(
            "Next step",
            card,
            v -> {
              local.recovering = false;
              step = (step + 1) % 4;
              frame = 0;
              if (step == 3) running = false;
              render();
            });
    put(timeline, start, -2, 0, true);
    put(timeline, next, -2, 0, true);
    add(timeline, 15);
    simulation = box(LinearLayout.HORIZONTAL);
    reroute =
        button(
            "Reroute",
            card,
            v -> {
              running = false;
              local.recovering = false;
              local.routeEnd = SystemClock.elapsedRealtime() + 1800;
              render();
            });
    interrupt =
        button(
            "Test reconnect",
            card,
            v -> {
              running = false;
              local.interrupt(SystemClock.elapsedRealtime());
              render();
            });
    put(simulation, reroute, -2, 0, true);
    put(simulation, interrupt, -2, 0, true);
    add(simulation, 9);
    bridge = label("", 15, ink, false);
    bridge.setGravity(Gravity.CENTER);
    add(bridge, 12);
    access = button("", hot, v -> toggle());
    add(access, 18);
    LinearLayout tools = box(LinearLayout.HORIZONTAL);
    put(tools, button("Open Maps", card, v -> maps()), -2, 0, true);
    toolsButton = button("Watch setup", card, v -> watchSetup());
    put(tools, toolsButton, -2, 0, true);
    add(tools, 9);
    preview =
        button(
            "Try demo",
            card,
            v -> {
              clearTest();
              demo = !demo;
              running = false;
              frame = step = 0;
              render();
            });
    add(preview, 9);
    detail = button("Connection details", card, v -> diagnostics());
    add(detail, 9);
    TextView footer =
        label("0.6.0    /    ON DEVICE    /    USE MAPS AS YOUR GUIDE", 11, dim, true);
    footer.setGravity(Gravity.CENTER);
    add(footer, 20);
    render();
  }

  final Panels panels = new Panels(this);

  void watchSetup() {
    panels.setup();
  }

  void diagnostics() {
    panels.details();
  }

  @Override
  protected void onStop() {
    panels.stopCheck();
    super.onStop();
  }

  @Override
  protected void onDestroy() {
    local.clear(watchSample);
    panels.dismiss();
    super.onDestroy();
  }

  void open(Intent i) {
    try {
      startActivity(i);
    } catch (Exception e) {
      tip("Open this option manually in Android Settings.");
    }
  }

  void maps() {
    Intent i = getPackageManager().getLaunchIntentForPackage(Relay.MAPS);
    if (i == null) i = new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0")).setPackage(Relay.MAPS);
    open(i);
  }

  void settings() {
    open(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
  }

  boolean permission(int request) {
    if (Build.VERSION.SDK_INT >= 33
        && checkSelfPermission("android.permission.POST_NOTIFICATIONS")
            != PackageManager.PERMISSION_GRANTED) {
      requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, request);
      return false;
    }
    if (!Relay.canPost(this)) {
      tip("Enable TurnDot alerts in Alert settings first.");
      return false;
    }
    return true;
  }

  @Override
  public void onRequestPermissionsResult(int code, String[] p, int[] g) {
    super.onRequestPermissionsResult(code, p, g);
    if (code == WatchCheck.REQUEST) {
      panels.bluetoothPermission(g.length > 0 && g[0] == PackageManager.PERMISSION_GRANTED);
      return;
    }
    if (g.length > 0 && g[0] == PackageManager.PERMISSION_GRANTED) {
      if (code == 10) test();
      else toggle();
    } else tip("Notifications are off. You can still try the demo.");
  }

  void test() {
    if (live && Relay.current != null) {
      tip("Stop live directions before testing during navigation.");
      return;
    }
    if (permission(10))
      tip(
          Relay.post(this, Cue.demo(mode, step, frame), true)
              ? "Test posted on phone. Check your watch."
              : "No alert posted. Check notification settings.");
  }

  void toggle() {
    if (live) {
      Relay.enable(this, false);
      live = false;
      step = frame = 0;
      render();
      return;
    }
    if (!permission(11)) return;
    if (!Relay.allowed(this)) {
      panels.disclosure();
      return;
    }
    clearTest();
    demo = false;
    live = true;
    Relay.enable(this, true);
    render();
  }

  void render() {
    if (live && !Relay.allowed(this)) {
      live = false;
      Relay.enable(this, false);
    }
    status.setText(
        live ? (Relay.instance == null ? "CONNECTING" : "●  LIVE") : demo ? "DEMO" : "OFF");
    timeline.setVisibility(demo ? View.VISIBLE : View.GONE);
    modes.setVisibility(demo ? View.VISIBLE : View.GONE);
    preview.setVisibility(live ? View.GONE : View.VISIBLE);
    detail.setVisibility(live ? View.VISIBLE : View.GONE);
    preview.setText(demo ? "Close demo" : "Try the simulator");
    long now = SystemClock.elapsedRealtime();
    local.updateTimer(now);
    if (local.routeEnd > 0 && now >= local.routeEnd) {
      local.routeEnd = 0;
      step = (step + 1) % 3;
      frame = 0;
    }
    boolean blocked = local.dropEnd != 0 || local.routeEnd != 0;
    if (live) Relay.expire(this);
    Cue active =
        demo
            ? (local.routeEnd == 0 ? Cue.demo(mode, step, frame) : null)
            : live ? Relay.current : null;
    byte[] control = demo ? TurnLink.REROUTE : Relay.control;
    boolean nativeView =
        foreground
            && (live || demo)
            && local.show(watchSample, demo, active, control, demo ? now : Relay.updated, now);
    if (!nativeView) {
      local.clear(watchSample);
      dial.setVisibility(View.VISIBLE);
      dial.update(active, demo ? (step == 3 ? 1 : (step + .18f + frame / 20f) / 3) : -1);
    } else dial.setVisibility(View.GONE);
    simulation.setVisibility(demo && nativeView ? View.VISIBLE : View.GONE);
    for (TextView t : new TextView[] {start, next, reroute, interrupt}) {
      boolean enabled = !blocked || (t == interrupt && local.dropEnd != 0);
      t.setEnabled(enabled);
      t.setAlpha(enabled ? 1f : .42f);
    }
    interrupt.setText(local.dropEnd != 0 ? "Reconnect now" : "Test reconnect");
    if (demo) {
      for (int i = 0; i < 3; i++) {
        tabs[i].setBackground(shape(i == mode ? hot : card, 26));
        tabs[i].setTextColor(i == mode ? bg : ink);
        tabs[i].setSelected(i == mode);
      }
      help.setText(
          local.dropEnd != 0
              ? "Simulated outage  ·  Retry in " + ((local.dropEnd - now + 999) / 1000) + " s"
              : local.routeEnd != 0
                  ? "Rerouting  ·  Previous turn cleared"
                  : local.recovering && local.link.connected()
                      ? "Reconnected  ·  Latest sample received"
                      : step == 3
                          ? "Simulation complete"
                          : "Step "
                              + (step + 1)
                              + " of 3  ·  "
                              + (nativeView
                                  ? (local.engine.details ? "Tap for turn" : "Tap for arrival")
                                  : "Phone preview"));
      start.setText(running ? "Pause" : step == 3 ? "Replay" : frame > 0 ? "Resume" : "Run trip");
      next.setText(step == 3 ? "Restart" : "Next step");
    } else {
      help.setText(
          !live
              ? "Google Maps  ·  Nothing X"
              : Relay.current != null
                  ? "Maps updated "
                      + Relay.age(Relay.updated)
                      + (nativeView
                          ? (local.engine.details
                              ? "   ·   Tap for turn"
                              : "   ·   Tap for arrival")
                          : "")
                  : Relay.control == TurnLink.REROUTE
                      ? "Maps is updating your route"
                      : Relay.unrecognized
                          ? "Maps received  ·  " + Relay.age(Relay.lastEvent)
                          : "Google Maps  ·  Waiting for guidance");
    }
    access.setText(
        live
            ? "Stop live directions"
            : Relay.allowed(this) ? "Start live directions" : "Set up live directions");
    bridge.setText(
        demo
            ? local.dropEnd != 0
                ? "The last arrow clears after 12 seconds without a new message."
                : nativeView
                    ? "Phone simulation only. No alerts go to your watch."
                    : "Using the Android preview. The watch renderer is unavailable."
            : !live
                ? "Get turn alerts on your watch while Google Maps guides you."
                : !Relay.canPost(this)
                    ? "Phone alerts are blocked. Open Watch setup."
                    : Relay.instance == null
                        ? "Waiting for Android. Try Refresh in Connection details."
                        : !nativeView
                            ? "Using the Android preview. Watch alerts still go through Nothing X."
                            : Relay.unrecognized
                                ? "Use Maps for this step. TurnDot will retry on the next update."
                                : Relay.current == null
                                    ? "Start a route in Maps. Directions stay on until stopped."
                                    : "Live phone preview. Your watch gets turn alerts through"
                                        + " Nothing X.");
  }

  final Runnable ticker =
      new Runnable() {
        public void run() {
          if (running && !live) {
            local.recovering = false;
            if (++frame >= 16) {
              step++;
              frame = 0;
              if (step >= 3) running = false;
            }
            render();
          } else if (live || demo) render();
          panels.tick();
          handler.postDelayed(this, live ? 1000 : 500);
        }
      };

  @Override
  protected void onResume() {
    super.onResume();
    foreground = true;
    if (live && Relay.instance == null) Relay.recover(this);
    render();
    handler.postDelayed(ticker, 500);
  }

  @Override
  protected void onPause() {
    foreground = false;
    local.clear(watchSample);
    super.onPause();
    handler.removeCallbacks(ticker);
  }
}

package lk.turndot;

import static org.junit.Assert.*;

import android.app.*;
import android.content.ComponentName;
import android.graphics.*;
import android.os.*;
import android.service.notification.StatusBarNotification;
import android.view.View;
import java.io.*;
import java.time.Duration;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.annotation.*;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 35, qualifiers = "w411dp-h890dp-xxhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class DialTest {
  static void snap(Home app, String name) throws Exception {
    View v = app.getWindow().getDecorView();
    int w = v.getResources().getDisplayMetrics().widthPixels,
        h = v.getResources().getDisplayMetrics().heightPixels;
    v.measure(
        View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
        View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY));
    v.layout(0, 0, w, h);
    Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
    v.draw(new Canvas(b));
    try (FileOutputStream f = new FileOutputStream(name + ".png")) {
      b.compress(Bitmap.CompressFormat.PNG, 100, f);
    }
  }

  static void advance(int ms) {
    Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms));
  }

  static StatusBarNotification fixture(
      String pkg, long age, String title, String line, String eta) {
    Notification n = new Notification();
    n.category = Notification.CATEGORY_NAVIGATION;
    n.flags |= Notification.FLAG_ONGOING_EVENT;
    n.extras.putCharSequence(Notification.EXTRA_TITLE, title);
    n.extras.putCharSequence(Notification.EXTRA_TEXT, line);
    n.extras.putCharSequence(Notification.EXTRA_SUB_TEXT, eta);
    return new StatusBarNotification(
        pkg,
        pkg,
        138,
        null,
        10000,
        20,
        0,
        n,
        android.os.Process.myUserHandle(),
        System.currentTimeMillis() - age);
  }

  @Test
  public void interactiveSimulator() throws Exception {
    var controller = Robolectric.buildActivity(Home.class);
    controller.get().setTheme(android.R.style.Theme_Material_NoActionBar);
    controller.setup();
    Home app = controller.get();
    assertTrue(app.local.engine.running);
    app.preview.performClick();
    assertTrue(app.demo);
    for (int m = 0; m < 3; m++) {
      app.tabs[m].performClick();
      for (int step = 0; step < 4; step++) {
        assertEquals(View.GONE, app.dial.getVisibility());
        assertEquals(View.VISIBLE, app.watchSample.getVisibility());
        assertNotNull(app.watchSample.getDrawable());
        assertTrue(app.local.link.connected());
        app.next.performClick();
      }
    }
    app.tabs[2].performClick();
    var bitmap =
        ((android.graphics.drawable.BitmapDrawable) app.watchSample.getDrawable()).getBitmap();
    int[] pixels = new int[466 * 466];
    bitmap.getPixels(pixels, 0, 466, 0, 0, 466, 466);
    assertTrue(
        java.util.Arrays.stream(pixels)
                .filter(v -> Color.red(v) > 220 && Color.blue(v) < 80)
                .count()
            > 120);
    snap(app, "demo60");
    app.watchSample.performClick();
    assertTrue(app.local.engine.details);
    app.reroute.performClick();
    assertFalse(app.local.engine.details);
    assertFalse(app.next.isEnabled());
    advance(2100);
    app.render();
    assertEquals(1, app.step);
    assertTrue(app.next.isEnabled());
    int redraws = app.local.engine.redraws;
    app.interrupt.performClick();
    advance(12100);
    app.render();
    assertFalse(app.local.link.connected());
    assertTrue(app.local.engine.redraws > redraws);
    assertTrue(app.local.link.misses >= 2);
    advance(2050);
    app.render();
    assertTrue(app.local.link.connected());
    assertTrue(app.local.recovering);
    assertTrue(app.local.link.reopens > 0);
    app.interrupt.performClick();
    app.interrupt.performClick();
    assertTrue(app.local.link.connected());
    app.start.performClick();
    advance(600);
    assertTrue(app.frame > 0);
    controller.pause();
    assertNull(app.watchSample.getDrawable());
    controller.resume();
    assertTrue(app.local.link.connected());
    app.preview.performClick();
    assertFalse(app.demo);
    assertEquals(View.VISIBLE, app.dial.getVisibility());
    assertEquals(View.GONE, app.watchSample.getVisibility());
    assertEquals(0, Relay.manager(app).getActiveNotifications().length);
    controller.pause().stop().destroy();
  }

  @Test
  public void mapsRelayAndLocalPreview() throws Exception {
    var control = Robolectric.buildActivity(Home.class);
    control.get().setTheme(android.R.style.Theme_Material_NoActionBar);
    control.setup();
    Home app = control.get();
    var service = Robolectric.buildService(Relay.class).create();
    Relay r = service.get();
    var notifications = Shadows.shadowOf(Relay.manager(app));
    notifications.setNotificationListenerAccessGranted(new ComponentName(app, Relay.class), true);
    r.onListenerConnected();
    app.getSharedPreferences("settings", 0).edit().putBoolean("relay", true).commit();
    app.live = true;
    r.onNotificationPosted(fixture("unrelated", 0, "Head north", "", "Arrive 9:22 PM"));
    assertNull(Relay.current);
    r.onNotificationPosted(fixture(Relay.MAPS, 0, "Head north", "", "Arrive 9:22 PM"));
    app.render();
    assertTrue(app.live);
    assertEquals("21:22", Relay.current.eta);
    assertEquals("MAPS", Relay.current.mode);
    assertEquals(1, Relay.posted);
    assertNotNull(notifications.getNotification(Relay.LIVE));
    assertEquals(2, app.local.link.accepted);
    advance(100);
    var turn =
        fixture(Relay.MAPS, 0, "Driving · 300 m", "Turn left onto Park St", "Arrive 9:23 PM");
    r.onNotificationPosted(turn);
    app.render();
    assertEquals("DRIVE", Relay.current.mode);
    assertEquals(2, Relay.posted);
    assertTrue(app.watchSample.getContentDescription().toString().contains("300 m"));
    snap(app, "live60");
    int replies = app.local.link.accepted;
    long first = Relay.updated;
    advance(100);
    r.read(turn, 0);
    assertEquals(first, Relay.updated);
    r.onNotificationPosted(
        fixture(Relay.MAPS, 0, "Driving · 270 m", "Turn left onto Park St", "Arrive 9:24 PM"));
    r.onNotificationRemoved(turn);
    app.render();
    assertEquals("270", Relay.current.amount);
    assertEquals(2, Relay.posted);
    assertTrue(app.local.link.accepted > replies);
    assertTrue(app.watchSample.getContentDescription().toString().contains("21:24"));
    r.onNotificationPosted(fixture(Relay.MAPS, 0, "Rerouting…", "", ""));
    app.render();
    assertSame(TurnLink.REROUTE, Relay.control);
    assertNull(Relay.current);
    assertNull(notifications.getNotification(Relay.LIVE));
    r.onNotificationPosted(fixture(Relay.MAPS, 0, "Route text unavailable", "", ""));
    assertSame(TurnLink.CHECK, Relay.control);
    r.onNotificationPosted(
        fixture(Relay.MAPS, 0, "Walking", "Turn right onto Flower Road", "Arrive 9:24 PM"));
    assertEquals("WALK", Relay.current.mode);
    r.onNotificationPosted(fixture(Relay.MAPS, 0, "Get off at Fort Station", "", "18:57 ETA"));
    assertEquals("TRANSIT", Relay.current.mode);
    r.onListenerDisconnected();
    assertNull(Relay.current);
    assertSame(TurnLink.LOST, Relay.control);
    Relay.enable(app, false);
    r.onListenerConnected();
    app.getSharedPreferences("settings", 0).edit().putBoolean("relay", true).commit();
    r.onNotificationPosted(fixture(Relay.MAPS, 76000, "Head north", "", "Arrive 9:22 PM"));
    assertNull(Relay.current);
    r.onNotificationPosted(fixture(Relay.MAPS, 74000, "Head west", "", "Arrive 9:22 PM"));
    app.render();
    assertNotNull(Relay.current);
    advance(1250);
    assertNull(Relay.current);
    assertNull(notifications.getNotification(Relay.LIVE));
    Relay.enable(app, false);
    service.destroy();
    control.pause().stop().destroy();
  }
}

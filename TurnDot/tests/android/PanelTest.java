package lk.turndot;

import static org.junit.Assert.*;

import android.app.Dialog;
import android.graphics.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.annotation.*;
import org.robolectric.shadows.ShadowDialog;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 35, qualifiers = "w411dp-h890dp-xxhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class PanelTest {
  View find(View v, String label) {
    if (v instanceof TextView && ((TextView) v).getText().toString().startsWith(label)) return v;
    if (v instanceof ViewGroup) {
      ViewGroup g = (ViewGroup) v;
      for (int i = 0; i < g.getChildCount(); i++) {
        View r = find(g.getChildAt(i), label);
        if (r != null) return r;
      }
    }
    return null;
  }

  View snap(Dialog d, String name) throws Exception {
    View v = d.getWindow().getDecorView();
    int w = v.getResources().getDisplayMetrics().widthPixels,
        h = v.getResources().getDisplayMetrics().heightPixels;
    v.measure(
        View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
        View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY));
    v.layout(0, 0, w, h);
    Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(b);
    c.drawColor(0xff070809);
    v.draw(c);
    if (name.equals("session")) {
      View panel = (View) find(v, "Connection details").getParent().getParent();
      int pad = 27;
      Bitmap sheet =
          Bitmap.createBitmap(
              panel.getWidth() + 2 * pad, panel.getHeight() + 2 * pad, Bitmap.Config.ARGB_8888);
      Canvas canvas = new Canvas(sheet);
      canvas.drawColor(0xff070809);
      canvas.translate(pad, pad);
      panel.draw(canvas);
      try (FileOutputStream out = new FileOutputStream("oldsession.png")) {
        sheet.compress(Bitmap.CompressFormat.PNG, 100, out);
      }
    }
    try (FileOutputStream f = new FileOutputStream(name + ".png")) {
      b.compress(Bitmap.CompressFormat.PNG, 100, f);
    }
    return v;
  }

  @Test
  @Config(qualifiers = "w320dp-h600dp-xhdpi")
  public void compact() throws Exception {
    exercise("small-");
  }

  @Test
  public void check() throws Exception {
    exercise("");
  }

  private void exercise(String prefix) throws Exception {
    Home app = Robolectric.buildActivity(Home.class).setup().get();
    Relay.instance = new Relay();
    android.os.SystemClock.sleep(60000);
    Relay.lastEvent = android.os.SystemClock.elapsedRealtime() - 46000;
    Relay.lastPost = android.os.SystemClock.elapsedRealtime() - 48000;
    Relay.seen = 116;
    Relay.parsed = 39;
    Relay.posted = 30;
    Relay.repeats = 9;
    Relay.lastMiss = "title 20";
    app.diagnostics();
    Dialog d = ShadowDialog.getLatestDialog();
    assertTrue(d.isShowing());
    View v = snap(d, prefix + "session");
    Relay.posted = 31;
    app.panels.tick();
    assertEquals(31, Relay.posted);
    Relay.posted = 30;
    app.panels.tick();
    find(v, "Show breakdown").performClick();
    snap(d, prefix + "more");
    assertTrue(find(v, "No clear instruction").isShown());
    Relay.instance = null;
    find(v, "Refresh").performClick();
    assertTrue(d.isShowing());
    find(v, "Close").performClick();
    assertFalse(d.isShowing());
    app.watchSetup();
    d = ShadowDialog.getLatestDialog();
    v = snap(d, prefix + "setup");
    find(v, "How it works").performClick();
    d = ShadowDialog.getLatestDialog();
    v = snap(d, prefix + "guide");
    find(v, "Done").performClick();
    assertFalse(d.isShowing());
    app.panels.disclosure();
    d = ShadowDialog.getLatestDialog();
    v = snap(d, prefix + "privacy");
    find(v, "Cancel").performClick();
    assertFalse(d.isShowing());
  }
}

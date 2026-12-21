package lk.turndot;

import android.graphics.Bitmap;
import android.os.SystemClock;
import android.view.View;
import android.widget.ImageView;

/** Foreground only. Navigation alerts are handled independently in Relay. */
final class WatchPreview {
  final NativeFace engine = new NativeFace();
  final TurnLink link = new TurnLink(engine, System.currentTimeMillis() * 1000L);
  private Bitmap canvas;
  private int[] colors;
  private boolean open;
  private int mode;
  long dropEnd, routeEnd;
  boolean recovering;

  void clear(ImageView image) {
    if (open && engine.running) engine.reset(SystemClock.elapsedRealtime());
    open = false;
    link.disconnect();
    dropEnd = routeEnd = 0;
    recovering = false;
    image.setImageDrawable(null);
    if (canvas != null) canvas.eraseColor(0xff000000);
    if (colors != null) java.util.Arrays.fill(colors, 0);
    image.setContentDescription(null);
    image.setVisibility(View.GONE);
  }

  void startSimulation() {
    dropEnd = routeEnd = 0;
    recovering = false;
    engine.dropUntil = 0;
    engine.redraws = 0;
    link.startSession();
  }

  void interrupt(long now) {
    if (dropEnd != 0) {
      engine.dropUntil = dropEnd = 0;
      link.disconnect();
      recovering = true;
    } else {
      dropEnd = now + 14000;
      engine.dropUntil = dropEnd;
      routeEnd = 0;
      link.disconnect();
      recovering = false;
    }
  }

  void updateTimer(long now) {
    if (dropEnd != 0 && now >= dropEnd) interrupt(now);
  }

  boolean show(ImageView image, boolean demo, Cue cue, byte[] control, long observed, long now) {
    if (!engine.running) return false;
    int target = demo ? 1 : 2;
    if (!open || mode != target) {
      link.disconnect();
      mode = target;
      open = true;
      engine.reset(now);
      dropEnd = routeEnd = 0;
      recovering = false;
    }
    byte[] body = cue == null ? control : cue.packet();
    link.update(now, body, observed, demo);
    engine.tick(now);
    if (!engine.running) return false;
    if (engine.changed) {
      if (canvas == null) canvas = Bitmap.createBitmap(466, 466, Bitmap.Config.ARGB_8888);
      if (colors == null) colors = new int[466 * 466];
      // Use public ARGB color ints rather than depending on Skia's native channel order.
      engine.pixels().order(java.nio.ByteOrder.LITTLE_ENDIAN).asIntBuffer().get(colors);
      canvas.setPixels(colors, 0, 466, 0, 0, 466, 466);
      image.setImageBitmap(canvas);
      image.invalidate();
    }
    image.setVisibility(View.VISIBLE);
    image.setContentDescription(
        dropEnd != 0
            ? "Simulated link interrupted"
            : cue == null
                ? "Check phone for directions"
                : (demo ? "Sample journey. " : "Phone preview. ")
                    + cue.title()
                    + " "
                    + cue.body()
                    + ". Tap to switch view.");
    image.setClickable(cue != null && dropEnd == 0);
    return true;
  }
}

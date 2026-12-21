package lk.turndot;

import android.content.Context;
import android.graphics.*;
import android.view.View;

final class Dial extends View {
  final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
  static final int WHITE = 0xfff8f8f5, GREY = 0xffb3b4b7, HOT = 0xffff582f;
  Cue cue;
  float progress;

  Dial(Context c) {
    super(c);
    setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
  }

  void update(Cue c, float fraction) {
    cue = c;
    progress = fraction;
    setContentDescription(
        c == null ? "Waiting for navigation" : c.mode + " " + c.title() + " " + c.body());
    invalidate();
  }

  void label(Canvas c, String s, int y, float size, int color, Typeface type, int width) {
    p.setColor(color);
    p.setTypeface(type);
    p.setTextSize(size);
    p.setTextAlign(Paint.Align.CENTER);
    if (p.measureText(s) > width) p.setTextSize(size * width / p.measureText(s));
    c.drawText(s, 233, y, p);
  }

  void line(Canvas c, float x, float y, float a, float b) {
    c.drawLine(x, y, a, b, p);
  }

  void glyph(Canvas c, String a) {
    c.save();
    c.translate(233, 165);
    p.setColor(WHITE);
    p.setStyle(Paint.Style.STROKE);
    p.setStrokeWidth(18);
    p.setStrokeJoin(Paint.Join.ROUND);
    p.setStrokeCap(Paint.Cap.ROUND);
    if (a.startsWith("HEAD ")) {
      p.setStrokeWidth(5);
      c.drawCircle(0, 0, 57, p);
      p.setStyle(Paint.Style.FILL);
      p.setTextAlign(Paint.Align.CENTER);
      p.setTextSize(53);
      p.setTypeface(Typeface.MONOSPACE);
      c.drawText(Cue.compass(a), 0, 18, p);
      p.setColor(HOT);
      c.drawCircle(0, -57, 8, p);
    } else if (a.equals("CONTINUE") || a.equals("TAKE RAMP") || a.equals("MERGE")) {
      p.setStrokeWidth(9);
      line(c, -30, -48, -30, 48);
      line(c, 30, -48, 30, 48);
      line(c, 0, -45, 0, -28);
      line(c, 0, -8, 0, 8);
      line(c, 0, 28, 0, 45);
    } else if (a.equals("LEFT") || a.equals("RIGHT")) {
      if (a.startsWith("HEAD ")) {
        p.setStrokeWidth(5);
        c.drawCircle(0, 0, 57, p);
        p.setStyle(Paint.Style.FILL);
        p.setTextAlign(Paint.Align.CENTER);
        p.setTextSize(53);
        p.setTypeface(Typeface.MONOSPACE);
        c.drawText(Cue.compass(a), 0, 18, p);
        p.setColor(HOT);
        c.drawCircle(0, -57, 8, p);
      } else if (a.equals("CONTINUE") || a.equals("TAKE RAMP") || a.equals("MERGE")) {
        p.setStrokeWidth(9);
        line(c, -30, -48, -30, 48);
        line(c, 30, -48, 30, 48);
        line(c, 0, -45, 0, -28);
        line(c, 0, -8, 0, 8);
        line(c, 0, 28, 0, 45);
      } else if (a.equals("LEFT")) c.scale(-1, 1);
      Path path = new Path();
      path.moveTo(-49, 53);
      path.lineTo(-49, -5);
      path.quadTo(-49, -27, -26, -27);
      path.lineTo(53, -27);
      c.drawPath(path, p);
      line(c, 22, -58, 54, -27);
      line(c, 22, 4, 54, -27);
    } else if (a.equals("STRAIGHT")
        || a.startsWith("KEEP")
        || a.startsWith("SLIGHT")
        || a.startsWith("BEAR")) {
      if (!a.equals("STRAIGHT")) c.rotate(a.endsWith("LEFT") ? -45 : 45);
      line(c, 0, 55, 0, -54);
      line(c, -42, -12, 0, -54);
      line(c, 42, -12, 0, -54);
    } else if (a.equals("U-TURN")) {
      Path path = new Path();
      path.moveTo(42, 50);
      path.lineTo(42, -9);
      path.cubicTo(42, -70, -42, -70, -42, -9);
      path.lineTo(-42, 38);
      c.drawPath(path, p);
      line(c, -69, 12, -42, 39);
      line(c, -15, 12, -42, 39);
    } else if (a.equals("ARRIVED")) {
      line(c, -50, 0, -14, 35);
      line(c, -14, 35, 51, -34);
    } else if (a.equals("BOARD")
        || a.equals("RIDE")
        || a.startsWith("GET OFF")
        || a.startsWith("ALIGHT")) {
      p.setStrokeWidth(11);
      c.drawRoundRect(-46, -53, 46, 43, 15, 15, p);
      line(c, -45, 4, 45, 4);
      line(c, -30, 50, -30, 56);
      line(c, 30, 50, 30, 56);
      c.drawPoint(-26, 24, p);
      c.drawPoint(26, 24, p);
      line(c, -15, -33, 15, -33);
    } else {
      p.setStrokeWidth(11);
      c.drawCircle(0, 0, 48, p);
      line(c, 0, -23, 0, 3);
      c.drawPoint(0, 23, p);
    }
    c.restore();
    p.setStyle(Paint.Style.FILL);
  }

  @Override
  protected void onDraw(Canvas c) {
    super.onDraw(c);
    float scale = Math.min(getWidth(), getHeight()) / 466f;
    c.translate((getWidth() - 466 * scale) / 2, (getHeight() - 466 * scale) / 2);
    c.scale(scale, scale);
    p.setShader(
        new LinearGradient(
            40,
            20,
            415,
            470,
            new int[] {0xff7e8184, 0xfff7f6f2, 0xffa6a6a8, 0xff47484b, 0xffc7c8ca},
            null,
            Shader.TileMode.CLAMP));
    c.drawCircle(233, 233, 232, p);
    p.setShader(null);
    p.setColor(Color.BLACK);
    c.drawCircle(233, 233, 224, p);
    for (int i = 0; i < 84; i++) {
      double a = i * Math.PI / 42;
      boolean on = progress >= 0 && i < progress * 84;
      p.setColor(on ? HOT : 0xff303133);
      c.drawCircle(
          233 + 209 * (float) Math.sin(a), 233 - 209 * (float) Math.cos(a), on ? 3.6f : 2.9f, p);
    }
    if (cue == null) {
      label(c, "TURN.DOT", 135, 24, HOT, Typeface.MONOSPACE, 250);
      label(
          c,
          Relay.unrecognized ? "Check Maps" : Relay.enabled(getContext()) ? "Waiting" : "Ready",
          234,
          49,
          WHITE,
          Typeface.DEFAULT_BOLD,
          355);
      label(
          c,
          Relay.unrecognized
              ? "No clear direction in text"
              : Relay.enabled(getContext())
                  ? "Start navigation in Maps"
                  : "Turn on live directions",
          289,
          23,
          GREY,
          Typeface.DEFAULT,
          335);
      return;
    }
    String a = cue.action;
    label(
        c,
        cue.amount.isEmpty() ? cue.mode : cue.mode + " / " + a,
        78,
        21,
        HOT,
        Typeface.MONOSPACE,
        246);
    glyph(c, a);
    String s = cue.amount.isEmpty() ? a : cue.amount + " " + cue.unit;
    label(c, s, 310, 86, WHITE, Typeface.DEFAULT_BOLD, 345);
    label(c, Cue.cut(cue.road, 21), 355, 30, WHITE, Typeface.DEFAULT, 308);
    if (!cue.eta.equals("--:--"))
      label(c, "ETA " + cue.eta, 397, 24, GREY, Typeface.MONOSPACE, 214);
  }
}

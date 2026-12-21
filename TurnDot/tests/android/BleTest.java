package lk.turndot;

import static org.junit.Assert.*;

import android.app.Dialog;
import android.bluetooth.*;
import android.content.*;
import android.os.Looper;
import android.view.*;
import android.widget.*;
import java.time.Duration;
import java.util.*;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.annotation.*;
import org.robolectric.shadows.ShadowDialog;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 35, qualifiers = "w411dp-h890dp-xxhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class BleTest {
  static void advance(int ms) {
    Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms));
  }

  static UUID uuid(String id) {
    return UUID.fromString("0000" + id + "-0000-1000-8000-00805f9b34fb");
  }

  static class Fake implements WatchCheck.Link, WatchCheck.Ui {
    WatchCheck run = new WatchCheck(this, this);
    int closes, opens, sent, discovered;
    GattReport report;
    boolean reject, empty, denied, fail;

    public String systemStatus() {
      return "connected";
    }

    public boolean open(WatchCheck check) {
      run = check;
      opens++;
      if (denied) throw new SecurityException("secret 01:02:03:04:05:06");
      return !reject;
    }

    public boolean discover() {
      discovered++;
      return !fail;
    }

    public List<BluetoothGattService> services() {
      BluetoothGattService s = new BluetoothGattService(uuid("180f"), 0);
      BluetoothGattCharacteristic c = new BluetoothGattCharacteristic(uuid("2a19"), 18, 1);
      c.setValue("PRIVATE_TEST_VALUE");
      c.addDescriptor(new BluetoothGattDescriptor(uuid("2902"), 1));
      s.addCharacteristic(c);
      return empty ? Collections.emptyList() : Collections.singletonList(s);
    }

    public void close() {
      closes++;
    }

    public void progress(String text) {}

    public void done(GattReport r) {
      report = r;
      sent++;
    }

    void check(GattReport.Result expected) {
      advance(700);
      assertEquals(1, closes);
      assertEquals(1, sent);
      assertEquals(expected, report.result);
    }
  }

  @Test
  public void success() {
    Fake f = new Fake();
    f.run.start();
    f.run.start();
    f.run.connection(0, 2);
    f.run.connection(0, 2);
    f.run.discovered(0);
    f.run.discovered(0);
    advance(21000);
    f.check(GattReport.Result.OK);
    assertEquals(1, f.opens);
    assertEquals(1, f.discovered);
    assertTrue(f.report.body.contains("0x180F"));
    assertTrue(f.report.body.contains("[read,notify]"));
    assertTrue(f.report.body.contains("0x2902"));
    assertFalse(f.report.body.contains("PRIVATE_TEST_VALUE"));
    assertEquals(1, f.report.notify);
    assertEquals(0, f.report.write);
  }

  @Test
  public void userCancels() {
    Fake f = new Fake();
    f.run.start();
    f.run.cancel();
    f.run.cancel();
    f.run.connection(0, 2);
    advance(21000);
    assertEquals(1, f.closes);
    assertEquals(0, f.discovered);
    assertEquals(0, f.sent);
  }

  @Test
  public void timeout() {
    Fake f = new Fake();
    f.run.start();
    advance(20100);
    f.run.connection(0, 2);
    f.check(GattReport.Result.TIMEOUT);
  }

  @Test
  public void denied() {
    Fake f = new Fake();
    f.denied = true;
    f.run.start();
    f.check(GattReport.Result.PERMISSION);
    assertFalse(f.report.body.contains("secret"));
    assertFalse(f.report.body.contains("01:02:03:04:05:06"));
  }

  @Test
  public void openFailed() {
    Fake f = new Fake();
    f.reject = true;
    f.run.start();
    f.check(GattReport.Result.REJECTED);
  }

  @Test
  public void disconnected() {
    Fake f = new Fake();
    f.run.start();
    f.run.connection(133, 0);
    f.check(GattReport.Result.DISCONNECTED);
    assertEquals(133, f.report.code);
  }

  @Test
  public void noServices() {
    Fake f = new Fake();
    f.empty = true;
    f.run.start();
    f.run.connection(0, 2);
    f.run.discovered(0);
    f.check(GattReport.Result.EMPTY);
  }

  @Test
  public void serviceFailed() {
    Fake f = new Fake();
    f.fail = true;
    f.run.start();
    f.run.connection(0, 2);
    f.check(GattReport.Result.DISCOVERY);
  }

  @Test
  public void bounded() {
    Fake f = new Fake();
    f.run.start();
    advance(19000);
    f.run.connection(0, 2);
    advance(1100);
    f.check(GattReport.Result.TIMEOUT);
    assertEquals("discovery", f.report.phase);
  }

  @Test
  public void cancelFromDialog() throws Exception {
    Home app = Robolectric.buildActivity(Home.class).setup().get();
    Fake fake = new Fake();
    app.panels.startCheck(fake);
    Dialog d = ShadowDialog.getLatestDialog();
    d.dismiss();
    advance(100);
    assertEquals(1, fake.closes);
  }

  @Test
  public void select() {
    Home h = Robolectric.buildActivity(Home.class).setup().get();
    BluetoothAdapter adapter = h.getSystemService(BluetoothManager.class).getAdapter();
    BluetoothDevice d = adapter.getRemoteDevice("01:02:03:04:05:06");
    Shadows.shadowOf(d).setName("CMF Watch 3 Pro");
    WatchCheck.Choice choice = new WatchCheck.Choice(d, true);
    assertTrue(choice.likely());
    assertEquals("CMF Watch 3 Pro", choice.name);
  }

  @Test
  public void pickAndBack() throws Exception {
    Home h = Robolectric.buildActivity(Home.class).setup().get();
    BluetoothManager manager = h.getSystemService(BluetoothManager.class);
    BluetoothAdapter a = manager.getAdapter();
    BluetoothDevice d = a.getRemoteDevice("01:02:03:04:05:06");
    Shadows.shadowOf(d).setName("CMF Watch 3 Pro");
    Shadows.shadowOf(d).setType(BluetoothDevice.DEVICE_TYPE_LE);
    Shadows.shadowOf(a).setEnabled(true);
    Shadows.shadowOf(a).setBondedDevices(Collections.singleton(d));
    assertEquals(1, WatchCheck.choices(manager).size());
    h.panels.picker();
    PanelTest t = new PanelTest();
    View v = t.snap(ShadowDialog.getLatestDialog(), "picker");
    t.find(v, "CMF Watch 3 Pro").performClick();
    v = t.snap(ShadowDialog.getLatestDialog(), "confirm");
    assertNotNull(t.find(v, "Run check"));
    t.find(v, "Back").performClick();
    v = t.snap(ShadowDialog.getLatestDialog(), "back");
    assertNotNull(t.find(v, "Select your watch"));
  }

  @Test
  public void ui() throws Exception {
    exercise("");
  }

  @Test
  @Config(qualifiers = "w320dp-h600dp-xhdpi")
  public void compact() throws Exception {
    exercise("small-");
  }

  void exercise(String prefix) throws Exception {
    Home h = Robolectric.buildActivity(Home.class).setup().get();
    PanelTest tools = new PanelTest();
    h.watchSetup();
    Dialog d = ShadowDialog.getLatestDialog();
    View v = tools.snap(d, prefix + "setup30");
    tools.find(v, "Bluetooth check").performClick();
    d = ShadowDialog.getLatestDialog();
    v = tools.snap(d, prefix + "btintro");
    assertNotNull(tools.find(v, "Read-only"));
    d.dismiss();
    advance(40);
    h.panels.bluetoothPermission(false);
    d = ShadowDialog.getLatestDialog();
    assertNotNull(tools.find(tools.snap(d, prefix + "btaccess"), "Access is off"));
    d.dismiss();
    advance(40);
    Fake fake = new Fake();
    h.panels.startCheck(fake);
    fake.run.connection(0, 2);
    fake.run.discovered(0);
    advance(750);
    d = ShadowDialog.getLatestDialog();
    v = tools.snap(d, prefix + "btresult");
    assertNotNull(tools.find(v, "Check complete"));
    tools.find(v, "Copy report").performClick();
    String clip =
        h.getSystemService(ClipboardManager.class)
            .getPrimaryClip()
            .getItemAt(0)
            .getText()
            .toString();
    assertTrue(clip.contains("0x180F"));
    assertFalse(clip.contains("PRIVATE_TEST_VALUE"));
    tools.find(v, "View report").performClick();
    tools.snap(d, prefix + "btraw");
    tools.find(v, "Done").performClick();
    advance(100);
    h.panels.startCheck(new Fake());
    advance(21000);
    d = ShadowDialog.getLatestDialog();
    assertNotNull(tools.find(tools.snap(d, prefix + "bttimeout"), "Check timed out"));
  }
}

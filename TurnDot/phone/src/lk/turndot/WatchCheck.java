package lk.turndot;

import static lk.turndot.GattReport.Result;

import android.Manifest;
import android.bluetooth.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.*;
import java.util.*;

/** One foreground transaction, on an explicitly selected existing device. */
final class WatchCheck {
  static final int REQUEST = 63;
  static final long LIMIT = 20_000;

  static boolean allowed(Context c) {
    return Build.VERSION.SDK_INT < 31
        || c.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT)
            == PackageManager.PERMISSION_GRANTED;
  }

  static class Choice {
    final BluetoothDevice target;
    final String name;
    final boolean connected;

    Choice(BluetoothDevice d, boolean connected) {
      this.target = d;
      this.connected = connected;
      String raw = d.getName();
      name = raw == null || raw.trim().isEmpty() ? "Unnamed device" : Cue.cut(Cue.clean(raw), 42);
    }

    boolean likely() {
      String a = name.toLowerCase(Locale.ROOT);
      return a.contains("cmf") || a.contains("d399") || a.contains("watch 3 pro");
    }
  }

  static List<Choice> choices(BluetoothManager manager) {
    BluetoothAdapter adapter = manager.getAdapter();
    Set<BluetoothDevice> connected =
        new LinkedHashSet<>(manager.getConnectedDevices(BluetoothProfile.GATT));
    Set<BluetoothDevice> all = new LinkedHashSet<>(connected);
    all.addAll(adapter.getBondedDevices());
    List<Choice> choices = new ArrayList<>();
    for (BluetoothDevice d : all) {
      if (!connected.contains(d) && d.getType() == BluetoothDevice.DEVICE_TYPE_CLASSIC) continue;
      choices.add(new Choice(d, connected.contains(d)));
    }
    Collections.sort(
        choices,
        Comparator.comparingInt((Choice d) -> (d.likely() ? 0 : 2) + (d.connected ? 0 : 1))
            .thenComparing(d -> d.name));
    return choices;
  }

  interface Link {
    String systemStatus();

    boolean open(WatchCheck run);

    boolean discover();

    List<BluetoothGattService> services();

    void close();
  }

  static final class AndroidLink implements Link {
    final Context app;
    final BluetoothDevice device;
    BluetoothGatt client;

    AndroidLink(Context context, BluetoothDevice d) {
      app = context.getApplicationContext();
      device = d;
    }

    public String systemStatus() {
      BluetoothManager manager = app.getSystemService(BluetoothManager.class);
      return manager.getConnectedDevices(BluetoothProfile.GATT).contains(device)
          ? "connected"
          : "not listed";
    }

    public boolean open(WatchCheck run) {
      client =
          device.connectGatt(
              app,
              false,
              new BluetoothGattCallback() {
                @Override
                public void onConnectionStateChange(BluetoothGatt g, int status, int state) {
                  run.main.post(
                      () -> {
                        if (g == client) run.connection(status, state);
                      });
                }

                @Override
                public void onServicesDiscovered(BluetoothGatt g, int status) {
                  run.main.post(
                      () -> {
                        if (g == client) run.discovered(status);
                      });
                }
              },
              BluetoothDevice.TRANSPORT_LE);
      return client != null;
    }

    public boolean discover() {
      return client.discoverServices();
    }

    public List<BluetoothGattService> services() {
      return client.getServices();
    }

    public void close() {
      BluetoothGatt g = client;
      client = null;
      // Release this client only. Never request a system-wide disconnection.
      if (g != null) g.close();
    }
  }

  interface Ui {
    void progress(String message);

    void done(GattReport result);
  }

  private final Handler main = new Handler(Looper.getMainLooper());
  private final Runnable timeout = () -> end(Result.TIMEOUT, -1);
  private final Link link;
  private final Ui ui;
  private String before = "unknown", phase = "connect";
  private boolean started, finished;

  WatchCheck(Link link, Ui ui) {
    this.link = link;
    this.ui = ui;
  }

  void start() {
    if (started || finished) return;
    started = true;
    main.postDelayed(timeout, LIMIT);
    try {
      before = link.systemStatus();
      if (!link.open(this)) end(Result.REJECTED, -1);
    } catch (SecurityException e) {
      end(Result.PERMISSION, -1);
    } catch (RuntimeException e) {
      end(Result.REJECTED, -1);
    }
  }

  void connection(int code, int state) {
    if (finished) return;
    if (code != BluetoothGatt.GATT_SUCCESS || state == BluetoothProfile.STATE_DISCONNECTED) {
      end(Result.DISCONNECTED, code);
      return;
    }
    if (state != BluetoothProfile.STATE_CONNECTED || !"connect".equals(phase)) return;
    phase = "discovery";
    ui.progress("Checking watch services…");
    try {
      if (!link.discover()) end(Result.DISCOVERY, -1);
    } catch (SecurityException e) {
      end(Result.PERMISSION, -1);
    } catch (RuntimeException e) {
      end(Result.DISCOVERY, -1);
    }
  }

  void discovered(int code) {
    if (finished || !"discovery".equals(phase)) return;
    end(code == BluetoothGatt.GATT_SUCCESS ? Result.OK : Result.DISCOVERY, code);
  }

  void cancel() {
    if (finished) return;
    finished = true;
    main.removeCallbacks(timeout);
    release();
  }

  private void release() {
    try {
      link.close();
    } catch (RuntimeException ignored) {
    }
  }

  private void end(Result result, int code) {
    if (finished) return;
    finished = true;
    main.removeCallbacks(timeout);
    List<BluetoothGattService> services = Collections.emptyList();
    try {
      if (result == Result.OK) {
        services = new ArrayList<>(link.services());
        if (services.isEmpty()) result = Result.EMPTY;
      }
    } catch (SecurityException e) {
      result = Result.PERMISSION;
    } catch (RuntimeException e) {
      result = Result.DISCOVERY;
    } finally {
      release();
    }
    final List<BluetoothGattService> data = services;
    final Result outcome = result;
    // Give Android a moment to refresh system-level GATT state after close.
    main.postDelayed(
        () -> {
          String after = "unknown";
          try {
            after = link.systemStatus();
          } catch (RuntimeException ignored) {
          }
          ui.done(new GattReport(outcome, phase, code, before, after, data));
        },
        600);
  }
}

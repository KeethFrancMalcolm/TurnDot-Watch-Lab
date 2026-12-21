package lk.turndot;

import android.bluetooth.*;
import android.os.Build;
import java.util.*;

/** Only service metadata and outcome codes cross this boundary. */
final class GattReport {
  enum Result {
    OK("Check complete"),
    EMPTY("No services returned"),
    CANCELLED("Check cancelled"),
    TIMEOUT("Check timed out"),
    DISCONNECTED("Connection ended"),
    REJECTED("Couldn’t connect"),
    DISCOVERY("Discovery failed"),
    PERMISSION("Bluetooth access lost");
    final String title;

    Result(String title) {
      this.title = title;
    }
  }

  final Result result;
  final String before, after, phase;
  final int code;
  final int services, attributes, notify, write;
  final String body;

  static String flags(int bits) {
    StringBuilder s = new StringBuilder();
    String[] names = {
      "broadcast",
      "read",
      "write-no-response",
      "write",
      "notify",
      "indicate",
      "signed-write",
      "extended"
    };
    for (int i = 0; i < names.length; i++)
      if ((bits & (1 << i)) != 0) {
        if (s.length() > 0) s.append(",");
        s.append(names[i]);
      }
    return s.length() == 0 ? "none" : s.toString();
  }

  static String uid(UUID id) {
    String s = id.toString();
    if (s.startsWith("0000") && s.endsWith("-0000-1000-8000-00805f9b34fb"))
      return "0x" + s.substring(4, 8).toUpperCase(Locale.ROOT);
    return s;
  }

  static String service(UUID id) {
    String s = uid(id);
    switch (s) {
      case "0x1800":
        return s + " Generic Access";
      case "0x1801":
        return s + " Generic Attribute";
      case "0x180A":
        return s + " Device Information";
      case "0x180F":
        return s + " Battery";
      case "0x180D":
        return s + " Heart Rate";
      case "0x1812":
        return s + " HID";
      case "0x1819":
        return s + " Location and Navigation";
      default:
        return s;
    }
  }

  GattReport(
      Result r,
      String phase,
      int code,
      String before,
      String after,
      List<BluetoothGattService> list) {
    result = r;
    this.phase = phase;
    this.code = code;
    this.before = before;
    this.after = after;
    services = list.size();
    StringBuilder b = new StringBuilder();
    int count = 0, tx = 0, rx = 0;
    for (BluetoothGattService svc : list) {
      b.append("\nS ")
          .append(service(svc.getUuid()))
          .append(svc.getType() == 0 ? " primary" : " secondary")
          .append("\n");
      for (BluetoothGattCharacteristic c : svc.getCharacteristics()) {
        count++;
        int p = c.getProperties();
        if ((p & 0x30) != 0) rx++;
        if ((p & 0x4c) != 0) tx++;
        b.append("  C ").append(uid(c.getUuid())).append(" [").append(flags(p)).append("]\n");
        for (BluetoothGattDescriptor d : c.getDescriptors())
          b.append("    D ").append(uid(d.getUuid())).append("\n");
      }
    }
    attributes = count;
    notify = rx;
    write = tx;
    body =
        "TurnDot 0.6.0 / BLE service check\nAndroid API "
            + Build.VERSION.SDK_INT
            + "\nOutcome "
            + r.name()
            + " / "
            + phase
            + (code < 0 ? "" : " / GATT " + code)
            + "\nSystem GATT before "
            + before
            + " / after "
            + after
            + "\nServices "
            + services
            + " / characteristics "
            + count
            + "\nNotify or indicate "
            + rx
            + " / write properties "
            + tx
            + "\nDiscovery only. No values read, writes or subscriptions.\n"
            + "S service / C characteristic / D descriptor\n"
            + b.toString();
  }
}

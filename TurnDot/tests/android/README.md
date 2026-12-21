# Android simulations

Run on an x86-64 Linux host with Java 21 and the Android 36 compile platform. First run the root build.sh to produce the JNI library. Supply a directory of Robolectric 4.14.1 and JUnit 4.13.2 dependencies in TD_TEST_JARS. The file dependencies.sha256 lists the exact jars used. It includes instrumented Android 14 and 15, native graphics, and classes.jar extracted from AndroidX Test monitor and espresso-idling-resource AARs with the extension .aar.jar.

From the TurnDot directory run

    bash tests/android/run.sh

The script generates an isolated test R class and uses the offline resolver. Outputs are under build/android/. It exercises Android activities and a notification listener using synthetic data. No SDK jar or test mock is packaged in the APK.

DialTest covers the on-device renderer, accent color, scene changes, reconnect and foreground lifecycle. Injected notification fixtures cover all travel modes, heading with ETA, stale data, repeated updates, old removals and cancellation. PanelTest checks the main and compact layouts. BleTest uses fake links and simulated Bluetooth devices. It cannot establish real device compatibility. Screenshots show simulated data only.

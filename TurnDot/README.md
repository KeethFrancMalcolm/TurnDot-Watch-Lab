# TurnDot 0.6.0 · Live directions

21 December 2026 · Android prototype and offline watch development kit

**Install only TurnDot-0.6.0.apk on the phone.** The phone now runs the watch renderer from the same Rust sources as the community watch build. The watch continues to receive text alerts through Nothing X. Its installed software controls the alert layout, vibration and screen timeout.

## On your Pixel

1. Install the separately supplied APK over TurnDot 0.4.0. Keep your existing installation and settings. The package and signing certificate match. If Android reports a signing conflict, stop and check the installed build before removing anything.
2. With live directions off, tap **Try the simulator** and choose Walking, Transit or Driving. Tap the dial to alternate between the turn and arrival views. Run a trip, step through it or try **Reroute**. Demo playback creates no navigation notifications.
3. With an arrow showing, tap **Test reconnect** and wait. The app pauses the trip and drops local messages for 14 seconds. The old arrow disappears after at most 12 seconds from the last accepted update. The latest instruction returns automatically, or you can choose **Reconnect now**. This test leaves Bluetooth alone.
4. Close the demo. In **Watch setup**, send a test if needed. Confirm TurnDot is enabled for watch notifications in Nothing X. Enable Android notification access and posting if prompted, then start live directions and start a route in Google Maps.
5. Return to TurnDot to see the live phone preview. The foreground preview refreshes about once per second. A tap shows arrival time when present. The watch still gets normal notifications while you use Maps. Use Maps as your primary guide. Start with a short walk and check the display while stopped.
6. **Connection details → Show breakdown** separates Maps parsing and phone alert counts from local replies and frames. A reply means the local watch code processed a message. It cannot confirm delivery to your wrist. If a step is missing, compare the Maps banner, phone preview and wrist alert while stationary. Keep personal locations out of shared screenshots.

## What changes on a real route

The listener processes readable English text from Google Maps navigation notifications. Explicit mode labels can select walking, transit or driving. A turn with no clear mode uses MAPS. Transit examples include “Board”, “Get off at”, “Alight in 1 stop” and “Ride 3 stops to Fort Station”. Actual stop counts, ETA and distance depend on the notification. There is no route guessing, AI service, location tracking or interpolation between live updates. The animated countdown uses sample data only.

The preview shows changed distances or arrival times even when the phone suppresses another wrist alert for the same turn and distance band. Incomplete or rerouting messages clear the old cue. An expired or removed notification clears the current phone alert. A watch or phone notification history can still contain earlier text.

The preview runs in the foreground. A separate Android notification listener handles alerts. Existing permissions carry over. There is no Internet permission, Shizuku dependency, media session or background audio. Android notification access is broad. The listener filters by the Google Maps package before reading text. Data stays in memory apart from Android and watch notification handling. Turn off the relay or revoke notification access to stop processing. The optional Bluetooth service check only discovers service metadata. Navigation never writes to watch characteristics.

## Watch installation findings

The physical target is the CMF Watch 3 Pro D399 on firmware 1.0.1.77. Nothing's [album dial guide](https://support.nothing.tech/hc/en-us/articles/37232995259153-How-do-I-customise-the-watch-face) describes selecting a background and style and downloading the result. I found no documented live data channel or app installation method in that feature. Music controls remain unused.

The [community app guide](https://github.com/fmctools/cmf-watch-sdk/blob/main/docs/app-guide.md) reports a drawing example, crown events and buttons on physical Watch 3 Pro hardware with a separate loader. Its phone messaging evidence is from emulation. The [public catalog](https://fmc.tools/firmware) lists stock 1.0.1.77 for download, and the [community update notes](https://github.com/fmctools/cmf-watch-sdk/blob/main/docs/ota.md) describe a WP3 image without the app loader. I found no verified install and recovery path for this stock unit. A detected writable Bluetooth property alone does not identify an app channel.

**Keep the stock firmware.** The WP3-only file in release/ is a simulator test artifact. The SDK uses the .wp2app extension for both models. Do not flash it, rename it as a dial or send it through Nothing X. No installer, updater, firmware image or loader is included. The next hardware milestone needs a verified, model-specific app installation and recovery method and a physical two-way message test. It requires a separate decision before any changes to a watch.

## What was verified

| Test | Result |
| --- | --- |
| Android package | Signed APK v3, lk.turndot, version code 7, same signer and permissions as 0.4.0. Four native ABIs and 16 KiB alignment checked. |
| Java and Rust | 262 parser and fixture checks, 12 Rust unit tests and a sender fault test passed. |
| Android simulation | 18 tests passed on simulated Android APIs. Synthetic Maps notices exercised parsing, local rendering, alerts, duplicate suppression, listener loss, rerouting and expiry. |
| Two-way session | The phone sender received 14 matching replies through a localhost SDK test, including replay responses. Two unavailable sends triggered one automatic reconnect. |
| CPU checks | For the same 14 messages, the APK's ARM64 renderer, the x86-64 JNI renderer and the packaged Cortex-M4 app agreed on replies and every displayed pixel after conversion from RGB565. |
| Watch simulation | 72 screen comparisons across five journeys matched outside the SDK clock area. The emulator rejected an incompatible ABI and screen width. A further six-message localhost run checked loss of updates. |
| Offline browser demo | Chromium tested all routes, touch and crown controls, reconnect, reroute, compact layouts and offline operation. |

All navigation tests used synthetic fields and scenarios. CPU tests simulate the platform callbacks. No physical Pixel, radio link, loader, stock firmware or real route was tested for this release. Nothing X forwarding on earlier builds was confirmed by the user's wrist photos. Lock screen behaviour, battery usage, timing, Maps field availability and watch delivery still need real-device checks.

## Package contents

- phone/ contains the Android listener, controls, sender and Rust JNI adapter.
- watch/src/ contains the renderer, receiver and trip state shared with Android. PROTOCOL.md describes messages and deadlines.
- release/ contains the offline watch package, metadata, an offline HTML sample and a GIF from the simulator. Open the HTML in a WebAssembly-capable browser for a sample trip. Its inputs use the older standalone format. It does not connect to a phone.
- evidence/ contains test output, simulated screenshots and synthetic messages. The local replies appear in journeys/channel/. The two PNGs in android/ use Android framework test data.
- SHA256SUMS lists the packaged outputs and the separately supplied APK. No signing key is included.

## Reproduce the build

Use Linux x86-64, Bash, JDK 21, Python 3.12, Rust and Cargo 1.88.0, binutils, zip, Android SDK platform 36 and build tools 36.0.0. Set ANDROID_HOME for your SDK. The following commands run from the TurnDot directory.

    rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
    bash tests/check.sh
    bash build.sh

The build writes a private local test key under ~/.android if none exists. A locally rebuilt APK has a different signing identity from the supplied build. Test on a separate profile or device with no prior TurnDot installation. The build scripts contain no production signing secrets. The native bindings adapt jni-sys 0.3.0 for no_std, core::ffi and Rust 2024. Both upstream licenses are in phone/native/vendor/.

For watch tests, check out [fmctools/cmf-watch-sdk](https://github.com/fmctools/cmf-watch-sdk) at revision 9545666ffc720017b4baa66c7fb672df612a4de6. Set CMF_SDK to its absolute path. Install the simulator build dependencies and LLVM objcopy, and use an isolated Python environment for the test packages.

    rustup target add thumbv7em-none-eabi wasm32-unknown-unknown
    python3 -m pip install -r watch/qa/requirements.txt
    python3 -m playwright install chromium
    bash watch/test-all.sh
    bash watch/summary-gif.sh

The optional GIF requires ImageMagick 7. TD_CHROME can point to a local Chromium executable. The suite uses localhost sockets and takes several seconds of actual clock time. Build the APK first to include ARM64 replay. The SDK build checks source hashes in SDK-SHA256.txt. The recorded Rust warnings concern the SDK's unsafe block and the unstable no-movt target feature. See tests/android/README.md to run Android simulations. The community SDK license is in watch/CMF-SDK-LICENSE.txt.

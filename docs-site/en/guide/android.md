# Android Preview

The WebSpeak Android app packages the Vue client together with a lightweight local Node.js gateway inside a Capacitor shell. On launch, it starts a loopback-only gateway on `127.0.0.1:3040` and opens it in the WebView without exposing any LAN listener.

::: warning Preview Status (Sideload Only)
[GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) includes **debug-signed APKs** for `arm64-v8a`, `armeabi-v7a` and `x86_64`. They are intended for manual sideload testing, not Google Play distribution.
:::

## Startup failure or silence after joining? {#startup}

On an Android 15 `x86_64` emulator, the gateway bundled with the `v0.3.7` APK failed at startup with `Invalid property name in character class`. This observation is specific to that emulator. If the connection form never appears, try the HTTPS site in your browser. If you can join but hear nothing, [test capture and playback](/en/guide/join-a-call#test).

## Scope & Current Limitations

| Area | Details |
| --- | --- |
| **Local gateway scope** | Serves the join page, public configuration, skins, join-ticket endpoint and voice WebSocket bridge. `/admin` and server-side skin management are disabled |
| **Voice transport & codec** | Gateway WebRTC voice is disabled; uses the compatibility voice path with the JavaScript/WASM `opusscript` codec instead of native `@discordjs/opus` |
| **Embedded Node.js runtime** | Bundles `Node.js 18.20.4`. The TeamSpeak SDK specifies `Node.js 22.12+`. Connectivity and two-way audio still need separate checks on physical devices. |
| **Screen sharing** | Tested Android WebView builds do not expose `getDisplayMedia`; native `MediaProjection` integration is not yet implemented |
| **Background calling** | A persistent Android foreground audio service and real-device background two-way voice have not yet been implemented or verified |

::: tip Recommended Mobile Experience Today
If you already host a WebSpeak gateway over HTTPS, opening your gateway URL directly in a mobile browser (Chrome, Edge or Safari) provides full WebRTC audio, lock-screen calling improvements, screen-share viewing and the responsive mobile workspace.
:::

## Building Debug APKs on Windows

::: warning Use a Short Checkout Path
Clone the repository to a short path such as `C:\src\webspeak`. Deeply nested directories can trigger CMake/Ninja 250-character object path limits on Windows.
:::

Ensure **Node.js 22.12+**, **Android Studio (JDK + Android SDK)** and native build tools are installed:

```powershell
# 1. Install root, web and mobile dependencies, then sync Capacitor
npm ci --ignore-scripts --no-audit --no-fund
npm rebuild @discordjs/opus --foreground-scripts --no-audit --no-fund
npm --prefix web ci --no-audit --no-fund
npm --prefix mobile ci --no-audit --no-fund
npm run android:sync

# 2. Build per-ABI debug APKs with Gradle
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
Set-Location web\android
.\gradlew.bat assembleDebug
```

Gradle outputs APKs to `web/android/app/build/outputs/apk/debug/`:

- `arm64-v8a` for most modern Android phones
- `armeabi-v7a` for legacy 32-bit devices
- `x86_64` for Android emulators

See [mobile/README.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/mobile/README.md) in the repository for complete build notes.

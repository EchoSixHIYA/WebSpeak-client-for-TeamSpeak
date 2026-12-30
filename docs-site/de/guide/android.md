# Android-Vorschau

Die WebSpeak-Android-App bündelt den Vue-Client gemeinsam mit einem schlanken lokalen Node.js-Gateway in einer Capacitor-Shell. Beim Start fährt sie ein reines Loopback-Gateway auf `127.0.0.1:3040` hoch und öffnet es in der WebView, ohne einen Port im lokalen Netzwerk freizugeben.

::: warning Vorschaustatus (Nur per Sideload)
Unter [GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) stehen **debug-signierte APKs** für `arm64-v8a`, `armeabi-v7a` und `x86_64` bereit. Sie sind für manuelle Sideload-Tests gedacht, nicht für die Verteilung über Google Play.
:::

## Startfehler oder kein Ton nach dem Beitritt? {#startup}

Auf einem Android-15-Emulator mit `x86_64` scheiterte der Start des Gateways der APK `v0.3.7` mit `Invalid property name in character class`. Diese Beobachtung gilt nur für diesen Emulator. Erscheint das Anmeldeformular nicht, öffne die HTTPS-Seite im Browser. Fehlt nach dem Beitritt der Ton, [teste Aufnahme und Wiedergabe](/de/guide/join-a-call#test).

## Funktionsumfang & aktuelle Einschränkungen

| Bereich | Details |
| --- | --- |
| **Umfang des lokalen Gateways** | Stellt Beitrittsseite, öffentliche Konfiguration, Skins, Join-Ticket-Endpunkt und Sprach-WebSocket-Bridge bereit. `/admin` und serverseitige Skin-Verwaltung sind deaktiviert |
| **Sprachtransport & Codec** | Gateway-WebRTC-Sprache ist deaktiviert; nutzt den kompatiblen Sprachpfad mit dem JavaScript/WASM-Codec `opusscript` statt nativem `@discordjs/opus` |
| **Eingebettete Node.js-Laufzeit** | Enthält `Node.js 18.20.4`. Das TeamSpeak-SDK verlangt `Node.js 22.12+`. Verbindung und Ton in beide Richtungen müssen auf echten Geräten separat getestet werden. |
| **Bildschirmfreigabe** | Getestete Android-WebView-Builds stellen kein `getDisplayMedia` bereit; eine native `MediaProjection`-Integration ist noch nicht implementiert |
| **Hintergrundgespräche** | Ein dauerhafter Android-Foreground-Audio-Service und echte Zwei-Wege-Sprache im Hintergrund auf Geräten sind noch nicht implementiert oder geprüft |

::: tip Aktuell empfohlene mobile Nutzung
Wenn bereits ein WebSpeak-Gateway über HTTPS betrieben wird, bietet das direkte Öffnen der Gateway-URL in einem mobilen Browser (Chrome, Edge oder Safari) volle WebRTC-Sprache, optimierte Gespräche bei gesperrtem Bildschirm, Anzeige von Bildschirmfreigaben und den responsiven mobilen Arbeitsbereich.
:::

## Debug-APKs unter Windows bauen

::: warning Kurzen Checkout-Pfad verwenden
Das Repository in einen kurzen Pfad wie `C:\src\webspeak` klonen. Tief verschachtelte Verzeichnisse können unter Windows die 250-Zeichen-Objektpfadgrenze von CMake/Ninja auslösen.
:::

Sicherstellen, dass **Node.js 22.12+**, **Android Studio (JDK + Android SDK)** und native Build-Werkzeuge installiert sind:

```powershell
# 1. Abhängigkeiten für Root, Web und Mobile installieren, dann Capacitor synchronisieren
npm ci --ignore-scripts --no-audit --no-fund
npm rebuild @discordjs/opus --foreground-scripts --no-audit --no-fund
npm --prefix web ci --no-audit --no-fund
npm --prefix mobile ci --no-audit --no-fund
npm run android:sync

# 2. ABI-spezifische Debug-APKs mit Gradle bauen
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
Set-Location web\android
.\gradlew.bat assembleDebug
```

Gradle legt die APKs unter `web/android/app/build/outputs/apk/debug/` ab:

- `arm64-v8a` für die meisten modernen Android-Smartphones
- `armeabi-v7a` für ältere 32-Bit-Geräte
- `x86_64` für Android-Emulatoren

Vollständige Build-Hinweise stehen in [mobile/README.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/mobile/README.md) im Repository.

# Anrufe im Hintergrund und bei gesperrtem Bildschirm

Bildschirmsperre, App-Wechsel und minimierte Fenster können die Mikrofonaufnahme beeinflussen. Prüfe das Verhalten auf deinem Gerät und exportiere bei Bedarf die Diagnosedaten.

[EXPERIMENTAL_BACKGROUND_CALLS.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/EXPERIMENTAL_BACKGROUND_CALLS.md)

Seit `v0.3.4` automatisch ohne eigenen Schalter aktiv (das alte `backgroundCallEnabled` wird ignoriert). Erfordert **WebRTC**; kompatibles WebSocket-Audio stützt sich auf JavaScript und Web Audio und kann keine mobile Hintergrundaufnahme garantieren.

## Mobile Browser, PWAs & native Shells {#_1-mobile-browser-pwas-native-shells}

Gilt für mobile Browser, PWAs, Capacitor / Android WebView sowie `127.0.0.1:3040`-Loopback-Shells:

- **Vordergrund**: Führt die gewählte Rauschunterdrückung (Browser / RNNoise / GTCRN), AGC, Eingangsverstärkung, VOX und Begleitmischung aus.
- **Hintergrund / Sperrbildschirm**: Schaltet den aktiven WebRTC-Sender per `RTCRtpSender.replaceTrack` nahtlos auf die rohe `getUserMedia`-Mikrofonspur um und umgeht damit pausierte Web-Audio-Graphen.
- **Rückkehr in den Vordergrund**: Wartet, bis der Verarbeitungs-`AudioContext` wieder läuft, bevor zurückgeschaltet wird; schlägt die Wiederaufnahme fehl, bleibt die Rohspur aktiv, statt Audio abzuschneiden. Veraltete Resume-Callbacks können einen neueren Hintergrundzustand nicht überschreiben.
- **Integrität von Stummschaltung & Berechtigungen**: Manuelle Stummschaltung und `0 %` Eingangslautstärke unterdrücken auch die Rohspur. Übergänge fordern niemals neue Berechtigungen an, heben niemals die Stummschaltung auf und bauen den WebRTC-Peer nicht neu auf.
- **Kein automatisches TeamSpeak-„Abwesend“**: Hält die Sitzung im Hintergrund online, damit TeamSpeak keine Sprachpakete verwirft (explizites manuelles „Abwesend“ bleibt erhalten).
- **Entkoppelte Wiedergabe**: Eingehende Sprache läuft über natives `<audio srcObject>`, ohne auf die Wiederherstellung des Aufnahme-`AudioContext` zu warten.

## Minimierte Desktop-Browser (`v0.3.5+`) {#_2-minimierte-desktop-browser-v0-3-5}

Desktop-Browser (Windows-/macOS-/Linux-Desktop-User-Agents) **behalten die vollständige Vordergrund-Verarbeitungskette bei**, wenn sie minimiert sind oder in ausgeblendeten Tabs liegen (Rauschunterdrückung, AGC, Eingangsverstärkung, Pegelanzeige und VOX bleiben ohne `replaceTrack`-Hin-und-Her aktiv):

- **Messgrundlage**: Automatisierte Windows-Tests auf Chrome 158 und Edge 158 über 58 s im Hintergrund bestätigten einen 1:1-Fortschritt der `AudioContext`-Uhr, exakt `Sekunden × 48000` GTCRN-Worklet-Frames und kontinuierlich steigende ausgehende RTP-Pakete – der Audio-Render-Thread wird von Main-Thread-Timer-Drosselung nicht beeinflusst. macOS- und Linux-Desktops nutzen dieselbe Implementierung.
- **Ausfallsichere Plattformerkennung**: Rein clientseitig; Shell-Marker haben oberste Priorität, gefolgt von UA / `maxTouchPoints` (iPadOS-Desktop-UA wird als mobil eingestuft). Fehlende oder unbekannte Signale fallen auf den sichereren mobilen Rohspurpfad zurück.
- **Vordergrund-Gesundheitsprüfung & Degradierung pro Gespräch**: Vergleicht bei Rückkehr in den Vordergrund RTP- und Aufnahmebasiswerte; nur eindeutige Stillstände (stehende `AudioContext`-Uhr oder beendete verarbeitete Spur) stufen das laufende Gespräch mit einem einmaligen Hinweis auf die Rohspur herab (nur im Arbeitsspeicher, nach Neuladen zurückgesetzt).
- **Begleitton beim Minimieren beibehalten (nur Desktop, standardmäßig aus)**: Im ausgeschalteten Zustand pausiert die Übertragung von Begleitton im Hintergrund, während Aufnahme- und Mixerknoten erhalten bleiben und bei Rückkehr fortsetzen; eingeschaltet läuft der Begleitton auch minimiert weiter.

## System-Mediensteuerung & Lebenszyklus {#_3-system-mediensteuerung-lebenszyklus}

- Deklariert vor der Mikrofonanforderung nach Möglichkeit `Audio Session` als `play-and-record` und synchronisiert den Aktivzustand des Mikrofons.
- Mit `Media Session`-Steuerungen: **Pause** schaltet sowohl Mikrofon als auch Wiedergabe stumm; **Play** stellt nur die Wiedergabe wieder her (Aufheben der Mikrofon-Stummschaltung erfordert eine ausdrückliche Aktion); **Stop / Auflegen** trennt die Verbindung und gibt die Aufnahme frei.
- `replaceTrack`-Aufrufe werden auf den jeweils jüngsten Sichtbarkeitswunsch serialisiert; Trennung oder Wechsel der Aufnahmequelle verwerfen veraltete Aufträge.
- **Keine Keep-Alive-Tricks**: WebSpeak spielt niemals stille Audio-Schleifen ab, täuscht keine Wiedergabe vor, pollt nicht zum Neueröffnen des Mikrofons und hebt nie automatisch die Stummschaltung auf, um OS-Energiesparmechanismen zu umgehen. Android-Vorschau-APKs enthalten noch keinen nativen Foreground-Audio-Service und erfordern weiterhin eigenständige Sperrbildschirm-Tests.

## Diagnoseexport & Tests auf realen Geräten {#_4-diagnoseexport-tests-auf-realen-geraten}

Beim Reproduzieren von Aussetzern bei Hintergrundaufnahmen oder Entsperrproblemen:

1. In den Vordergrund zurückkehren, **ohne die Seite neu zu laden oder den Raum zu verlassen**.
2. In der oberen Leiste **Sprachstatus** öffnen und **Audio- & Hintergrundgesprächs-Diagnose exportieren** anklicken.
3. Der Export enthält ausschließlich Telemetrie aus dem Arbeitsspeicher (Spurzustand, Sichtbarkeits-Lebenszyklus, Media-Session-Aktionen, `call.input`-Routenwechsel, `teamspeak.away.request`, RTP- und Aufnahme-Energiezähler): 2 Minuten hochfrequente Messwerte und 20 Minuten Lebenszyklusereignisse (max. `240` Einträge), **niemals Tonaufnahmen oder Chattexte**.

Tests auf realen Geräten sollten einen zweiten unabhängigen TeamSpeak-Client verwenden, um bidirektionale Sprache im Vordergrund, beim App-Wechsel sowie nach `1 / 5 / 15 Minuten` Sperrbildschirm zu prüfen – ebenso Stummschaltung, `0 %` Eingang, Bluetooth-Wechsel, eingehende Telefonate, Entzug von Berechtigungen und die Freigabe des Mikrofons beim Trennen.

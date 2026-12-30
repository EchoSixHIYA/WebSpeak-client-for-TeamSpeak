# Bildschirm mit Ton teilen

## Im selben Kanal ausprobieren {#share}

1. Öffne den Raum am Computer über HTTPS. Wähle in den Freigabeeinstellungen auf deiner Mitgliederkarte die Qualität und starte die Freigabe.
2. Wähle im Browser einen Tab, ein Fenster oder einen Bildschirm. Aktiviere vor der Bestätigung die Tonfreigabe. Fehlt diese Option, probiere einen Browser-Tab mit Audiounterstützung.
3. Bitte jemanden im selben Kanal, deinen Livestream zu öffnen und die **Freigabelautstärke** anzupassen. Ist nur deine Stimme zu hören, prüft diesen Regler und die gewählte Quelle.

Beim Wechsel des Tabs oder Verlassen des Vollbilds kann der Stream weiterlaufen. **Ansicht verlassen** trennt die Verbindung.

## Videowege zwischen Browsern {#routes}

Die ersten beiden Zuschauer werden bevorzugt direkt verbunden. Danach sucht das Gateway einen geeigneten Helfer. Ist keiner verfügbar, versucht es weiterhin eine Direktverbindung. **Zwei ist der Schwellenwert für die Helfersuche, keine Obergrenze für Direktverbindungen.** Native TeamSpeak-6-Streams werden separat ausgehandelt.

```mermaid
flowchart TD
  Pub["Sender"] -->|P2P| V1["Direkter Zuschauer"]
  V1 -->|Relay| V2["Zuschauer über Relay"]
  Pub -.->|"Peer-Verbindung scheitert"| SFU["WebSpeak SFU"]
  SFU -.-> V3["Weitere Zuschauer"]
```

::: info Trennung der Transportwege
- Die Bildschirmfreigabe baut **eigene WebRTC-Peer-Verbindungen** getrennt von der Sprache auf – funktionierendes Sprach-WebRTC garantiert daher keine direkte Bildschirmverbindung.
- Bei direktem P2P und Zuschauer-Relay übernimmt das Gateway lediglich Authentifizierung, Freigabestatus im Raum und SDP/ICE-Signalisierung, ohne Videobilder zu verarbeiten.
- Erst das **Gateway-SFU-Fallback** leitet Bildschirmmedien über den WebSpeak-Server und verbraucht ausgehende Serverbandbreite.
:::

## Aufnahmequalität, Codecs & automatische Skalierung

Aufnahmeoptionen direkt im Freigabedialog festlegen:

- **Standardprofil**: Fordert **`1080p @ 60 FPS`** mit Fokus auf flüssige Bewegung und adaptiver Videobitrate an.
- **Auflösungsstufen**: Originalgröße, `720p`, `1080p`, `1440p` und `4K`.
- **Bevorzugter Codec**: `Automatisch`, `H.264`, `VP8` oder `AV1`. Native **TeamSpeak-6**-Empfänger bevorzugen `VP8` für höchste Kompatibilität.
- **System- / Tab-Audio**: Bei der Fenster- oder Tab-Auswahl im Browser das Kontrollkästchen zur Audiofreigabe aktivieren (Standardlimit `128 kbit/s`).
- Der Player zeigt Route, Bildrate und Zuschauerzahl. Prüfe die Route, wenn du Stimmen hörst, aber kein Bild siehst.
- **Automatische Herunterskalierung**: Zeigen zwei aufeinanderfolgende Encoding-Fenster von je ca. 2 Sekunden eine Überlastung, stuft die laufende Freigabe höchstens einmal herunter (`60 → 30 FPS`, oder bei geringerer Bildrate die Auflösung), ohne eine neue Fensterauswahl anzufordern oder gespeicherte Vorgaben zu verändern.

## Zuschauer-Relay (Standardmäßig aktiv)

Damit der Upload des Senders in vollen Kanälen nicht überlastet wird, ist das **Zuschauer-Relay ab `v0.3.7` standardmäßig eingeschaltet**:

- Sobald ein direkter Zuschauer Bild empfängt, steht er automatisch als Helfer zur Verfügung. Bestehen zwei direkte Verbindungen, können weitere Zuschauer den Stream über ein Zuschauer-Relay beziehen.
- Jeder weiterleitende Zuschauer nutzt seinen Upload für **bis zu 2 weitere Zuschauer** im selben Kanal.
- **Nur ein Hop**: Weitergeleitete Zuschauer geben das Signal nicht erneut weiter.
- **Nutzerkontrolle**: Die **Schaltfläche mit dem Personensymbol** im Player zeigt, wie viele Peers gerade versorgt werden, und schaltet das Relay jederzeit aus oder ein; der Browser merkt sich die Auswahl. Trennt ein Relay oder schaltet sich ab, wechseln betroffene Zuschauer automatisch auf andere verfügbare Wege.

## Automatisches Gateway-SFU-Fallback

Ist WebRTC auf dem Gateway mit erreichbarem Medienpfad (öffentliche Medienadresse oder TURN) aktiv, **springt das Gateway-SFU-Fallback automatisch ein**, sobald Peer-Verbindungen scheitern:

- **Kapazität**: Nimmt eine `VP8 / Opus`-Freigabe entgegen und verteilt sie an **bis zu 8 Empfänger**, bei einer prozessweiten Obergrenze von **24 SFU-Endpunkten** (Sender + Empfänger).
- **Bandbreite & Sichtbarkeit**: Bei aktivem SFU-Fallback verarbeitet das Gateway den weitergeleiteten Medienstrom und beansprucht ausgehende Serverbandbreite.
- **Abschalten**: `WEBSPEAK_SCREEN_SFU=0` setzen und das Gateway neu starten, um das SFU-Fallback unabhängig zu deaktivieren, während direktes P2P und externes TURN unverändert aktiv bleiben.

## Externe ICE- / TURN-Server für die Bildschirmfreigabe

Standardmäßig nutzt die Bildschirmfreigabe den öffentlichen STUN-Dienst von TeamSpeak zur Ermittlung öffentlicher Kandidaten (STUN leitet keine Medien weiter). Um eigene externe TURN-Server statt des Gateway-SFU-Fallbacks bereitzustellen, `WEBSPEAK_SCREEN_SHARE_ICE_SERVERS` vor dem Start von WebSpeak als JSON-Array setzen:

```json
[
  {"urls": "stun:turn.teamspeak.com:3478"},
  {
    "urls": "turns:turn.example.com:5349",
    "username": "<username>",
    "credential": "<credential>"
  }
]
```

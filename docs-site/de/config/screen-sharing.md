# Bildschirmfreigabe, Zuschauer-Relay & SFU

WebSpeak unterstützt die Freigabe von Bildschirm und Fenster-Audio sowohl **zwischen Browsern** als auch **mit nativen TeamSpeak-6-Clients**. Ab `v0.3.7` bietet die Bildschirmfreigabe automatische Qualitätsanpassung, ein standardmäßig aktives Zuschauer-Relay sowie automatisches Gateway-SFU-Fallback.

## Dreistufige Verteilungsarchitektur

```mermaid
flowchart TD
  Pub["Sender (Browser / Natives TS6)"] -->|"1. Direktes P2P zuerst (bis zu 2 direkte Zuschauer)"| V1["Direkte Zuschauer A / B"]
  V1 -->|"2. Automatisches Zuschauer-Relay (versorgt jeweils bis zu 2 Peers)"| V2["Weitere Zuschauer C / D / E / F"]
  Pub -.->|"3. Automatisches Fallback bei fehlgeschlagenen Peer-Pfaden"| SFU["WebSpeak-Gateway-SFU (bis zu 8 Empfänger)"]
  SFU -.-> V3["Zuschauer in eingeschränkten Netzen"]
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
- **Live-Telemetrie & Vollbild**: Der Player zeigt den aktiven Übertragungsweg (Direkt / Relay / SFU), aktuelle FPS und Zuschauerzahl an, unterstützt Vollbild und gibt Decoder automatisch frei, sobald der Player ausgeblendet oder weggewechselt wird.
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

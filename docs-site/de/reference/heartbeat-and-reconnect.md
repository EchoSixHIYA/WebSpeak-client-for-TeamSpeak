# Heartbeats, Zeitlimits und Wiederverbindung

Bei kurzen WebSocket-Ausfällen kann WebRTC weiterhin Audio übertragen. Heartbeats, Medienaktivität und Statuscodes zeigen, wann das Gateway eine Sitzung hält und wann der Browser die Verbindung neu aufbaut.

[HEARTBEAT_AND_RECONNECT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/HEARTBEAT_AND_RECONNECT.md)

## Drei Liveness-Schichten

| Schicht | Signal | Zuständig | Erkannter Ausfall |
| --- | --- | --- | --- |
| **Protokoll** | WebSocket `ping` / `pong` alle `30 s` | Gateway (`voice-bridge.ts`) | Tote TCP-Verbindung oder abgebrochener Reverse-Proxy-Pfad |
| **Anwendung** | Browser-`clientPing` alle `20 s`, beantwortet mit `commandCompleted` | Browser + Gateway | Zwischenstation verschluckt `pong`, während Datenframes weiterhin ankommen |
| **Medien** | WebRTC-RTP-Zähler & Zeitstempel des kompatiblen PCM-Ingress | Medienpfad | Belegt, dass das Gespräch weiterhin aktiv Audio austauscht |

Ein fehlendes `pong` allein beendet eine Sitzung nicht mehr: kürzliche eingehende Frames oder aktiver Medien-Uplink halten die Sitzung in der Kulanzzeit am Leben.

## Heartbeat- & Kulanzrichtlinie im Gateway

- `HEARTBEAT_INTERVAL_MS = 30_000`, `MAX_MISSED_HEARTBEATS = 2`: Die erste Timeout-Auswertung erfolgt nach drei Ticks (~`90 s` seit dem letzten eingehenden Frame).
- `HEARTBEAT_UPLINK_GRACE_MS = 15_000`: Medien- oder WebSocket-Uplink innerhalb der letzten `15 s` zählt als aktiv und überbrückt ICE-Rebinds, Encoder-Aussetzer sowie Stille mit spärlichem RTP.
- **Keine Gesamtobergrenze der Kulanzzeit**: Solange Medien-Uplink innerhalb des `15 s`-Fensters bleibt, verbleibt die Sitzung in der Kulanzzeit – unabhängig davon, wie lange die Steuerebene still bleibt. Sobald der Uplink selbst für `> 15 s` ausbleibt, beendet das Gateway die Sitzung mit `heartbeat-timeout`.
- `MAX_HEARTBEAT_GRACE_MS = 180_000`: Jeder positive Wert aktiviert die Kulanzzeit; `0` stellt die alte Regel „zwei verpasste Pings, dann Trennung“ wieder her.
- Jede eingehende WebSocket-Nachricht (Audioframe, Befehl, `clientPing`) oder jedes `pong` setzt `missedHeartbeats`, `isAlive` und den Kulanzmarker zurück.
- Das Uplink-Alter verwendet den neueren Wert aus `audio.ingressLastAt` und `webrtcIngressRtpLastAt` (bzw. ohne WebRTC nur den Kompatibilitäts-Ingress).
- Die Kulanzzeit umgeht niemals die Zugangsgrenze von `100` Sitzungen oder Identitäts-Leases; beim Abbau werden stets beide freigegeben.

## Close-Code-Klassifikation & Backoff im Browser

Verantwortet durch `web/src/voice/gateway-reconnect.ts`:

| Trennsignal / Code | Aktion | Verhalten im Browser |
| --- | --- | --- |
| Grund `teamSpeak-kicked`, `teamSpeak-connect-failed`, `admin-terminated`, `session-replaced` | **terminal** | Keine automatische Wiederverbindung; Fehler und manuelle Wiederholung bleiben sichtbar |
| `1008`, `4001`, `4002`, `4003`, `4004`, `4006` | **terminal** | Keine automatische Wiederverbindung; setzt nach einer aufgebauten Sitzung `reconnectFailed = true` |
| `4005` (Identität bereits aktiv) | **identity-in-use** | Bis zu **3 Versuche** im Abstand von ~`2,5 s`, danach endgültig |
| `1000` ohne endgültigen Grund, `1005`, `1006`, `1011`, `1015` | **reconnect** | Begrenztes Backoff unter Beibehaltung von Server, Kanal und Nickname |
| Jeder andere nicht-terminale Code (inkl. nicht zugeordneter `4xxx`) | **reconnect** | Begrenztes Backoff; endet als terminal, sobald das Budget erschöpft ist |
| Bewusstes `disconnect()` | **none** | Handler werden vor dem Schließen entfernt; niemals Wiederverbindung |

### Backoff-Zeitplan & Fehler bei Beitritts-Tickets

- **Zeitplan**: `1 s → 2 s → 4 s → 8 s → 15 s` Obergrenze, mit `±20 %` Jitter **vor** dem Deckeln (sodass `15 s` eine harte Obergrenze bleibt), bis zu **10 Versuche**. Ein erfolgreiches `connected` setzt das Budget zurück.
- **Fehler bei der Ticket-Anforderung**:
  - Transportfehler werden automatisch wiederholt: `REQUEST_FAILED`, `REQUEST_TIMEOUT`, `VOICE_GATEWAY_UNAVAILABLE`, `CONNECTION_FAILED`.
  - Richtlinien- und Konfigurationsablehnungen enden sofort und zeigen manuelle Wiederholung: `ORIGIN_REJECTED`, `NOT_INITIALIZED`, `RATE_LIMITED`, `INVITE_INVALID`, `TARGET_NOT_ALLOWED`, `HOST_NOT_FOUND`, `INVALID_NICKNAME` usw.
  - Unterbrochene Einladungssitzungen verlangen einen manuellen Neuversuch mit der ursprünglichen Einladung (Einmal-Tickets werden niemals automatisch erneut gesendet).

## Wiederherstellung im Vordergrund (`visibilitychange` / `pageshow`)

Vordergrund-Probes im verbundenen Zustand sind auf höchstens einen pro `3 s` entprellt; das Ausblenden der Seite macht ältere Probes ungültig:

1. **Ausgeblendet / `pagehide`**: Sendet nach bestem Bemühen `clientPing { visibility: "hidden" }`, damit Gateway-Logs die Seitensichtbarkeit festhalten.
2. **Sichtbar während Backoff**: Löst den anstehenden Neuversuch sofort aus (sofern Budget vorhanden); erholt sich TeamSpeak bereits über einen offenen Socket, wird dieser geprüft und das Gateway beendet die Wiederherstellung.
3. **Sichtbar, verbunden, Socket nicht `OPEN`**: Erzwingt sofortige Wiederverbindung.
4. **Sichtbar, verbunden, Socket `OPEN`**: Sendet `clientPing { visibility: "visible" }` mit **`4 s` Frist**; bei Timeout erzwingt der Browser eine Wiederverbindung, um vom Betriebssystem eingefrorene halboffene Sockets zu bereinigen.

## Diagnose & Gateway-Protokolle

- **Client-Trace-Ereignisse**: `gateway.socket` (`connecting`/`open`/`closed`), `gateway.close`, `gateway.connection.failed`, `gateway.reconnect` (`scheduled`/`attempting`/`restored`/`failed`/`forced`), `gateway.probe` (`sent`/`ok`/`timeout`), `teamspeak.session`, `teamspeak.reconnect`.
- **Gateway-Logfelder**: `WebSocket heartbeat missed`, `heartbeat grace`, `heartbeat timed out`, `WebSocket closed`, `Client session torn down` — protokollieren `uplinkAgeMs`, `graceMs`, `missedHeartbeats`, `clientVisibility`, `transport`, `lastClientActivityAt`, `ingressLastAt`, `webrtcIngressRtpLastAt`, `webrtcIngressRtpMaxGapMs`.

```bash
docker logs webspeak-webspeak-1 2>&1 | grep -E "heartbeat grace|heartbeat timed out|Client session torn down"
```

Typische Abfolge von Kulanzzeit bis Timeout:

```text
WebSocket heartbeat missed         uplinkAgeMs=412     clientVisibility="hidden"
WebSocket heartbeat grace: media uplink active  uplinkAgeMs=8  graceMs=0
WebSocket heartbeat timed out      uplinkAgeMs=64000  graceMs=240000  graceExpired=false
Client session torn down  reason=heartbeat-timeout  uplinkAgeMs=64004
```

## Fokussierte Prüfreihen

```bash
node --import tsx --test src/shared/client-commands.test.ts src/server/voice-bridge.integration.test.ts
node --import tsx --test src/server/voice-bridge.test.ts
node --import tsx --test web/src/voice/gateway-reconnect.test.ts
node --import tsx --test web/test/voice-session.test.mjs
```

Manuelle Prüfungen: 3–5 Minuten in einem Vollbildspiel bleiben (`heartbeat grace` erwartet, kein Reconnect); Pings für `> 180 s` blockieren, während gesprochen wird (bleibt offen), dann Uplink für `> 15 s` stoppen (trennt einmalig und verbindet in ~`1 s` neu); reguläres Verlassen oder Admin-Kick darf niemals automatisch wiederverbinden.

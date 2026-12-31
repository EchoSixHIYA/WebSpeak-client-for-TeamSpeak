# Cloudflare Tunnel und coturn prüfen

Prüfe Website, WebSocket und WebRTC nach der Einrichtung von Cloudflare Tunnel getrennt. Falls die Direktverbindung scheitert, vergleiche die coturn-Protokolle mit dem ausgewählten ICE-Kandidatenpaar im Browser.

[CLOUDFLARE_TUNNEL_VOICE.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/CLOUDFLARE_TUNNEL_VOICE.md)

## Grundprinzipien & Kompatibilitätsmatrix

- **Direktes UDP zuerst**: Browser senden WebRTC-Pakete direkt an die öffentliche IP des Gateways über `40000–40099/UDP`. Der Web-Hostname bedient HTTPS/WSS über Cloudflare Tunnel und darf niemals als ICE-Medienadresse verwendet werden.
- **TURN nur als Fallback**: `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all` beibehalten; `turn:` / `turns:` greift nur dann, wenn Mobilfunkanbieter oder Firewalls direktes UDP blockieren.
- **Einheitliches adaptives Audio**: Der Standard `WEBSPEAK_VOICE_PROFILE=auto` wählt sowohl bei direktem als auch bei getunneltem Ingress konsequent `adaptive`; `legacy` bleibt strikt als explizite Rollback-Option erhalten.

| Ingress / Bereitstellung | Web & Signalisierung | WebRTC-Medienpfad | Standardprofil | TURN benötigt |
| --- | --- | --- | --- | --- |
| `direct-dns` | Domain-A/AAAA direkt auf Gateway-HTTPS/WSS | Browser → Gateway-UDP `40000–40099` | `adaptive` | Nein |
| `direct-dns` + expliziter öffentlicher Medien-Host | Wie oben | Bevorzugt explizite öffentliche IP/Domain | `adaptive` | Nein |
| `cloudflare-tunnel` + explizite öffentliche IP | Cloudflare-Tunnel-Origin | Browser → öffentliche Gateway-IP per UDP; CF trägt nur Signalisierung | `adaptive` | Nein |
| `cloudflare-tunnel` + kein Medien-Host | Cloudflare-Tunnel-Origin | Kein direkter Pfad; dedizierter Kompatibilitäts-WebSocket für Audio | `adaptive` | Ja (falls WebRTC gewünscht) |
| `auto` | Abhängig vom Ingress | Deaktiviert Host-Fallback, wenn vertrauenswürdiger Proxy `cf-*`-Header sendet; sonst Host-Ableitung erlaubt | `adaptive` | Ja, wenn getunnelt ohne Medien-Host |
| Mobilfunk / UDP blockiert | Beliebig | TURN-Relay-Fallback | `adaptive` | Ja |

## Ingress-Regeln in der Verwaltungskonsole {#_1-ingress-regeln-in-der-verwaltungskonsole}

Den **Ingress-Modus** (`voiceIngressMode`) unter **Administration → Server → Netzwerk** sowie Sprach-/TURN-Feineinstellungen unter **Administration → Server → Sprache** konfigurieren. **Gespeicherte, nicht leere Konsolenwerte haben Vorrang vor Umgebungsvariablen** und gelten ohne Neustart für neue Verbindungen:

- **`cloudflare-tunnel`**: Wird unabhängig von Headern immer als getunnelt behandelt; verhindert, dass der Cloudflare-Edge-`Host` als Medienkandidat dient. Warnt, wenn sowohl `webRtcPublicHost` als auch TURN leer sind.
- **`direct-dns`**: Ignoriert von Proxys gesetzte Header `cf-ray`, `cf-connecting-ip` und `cdn-loop` und erlaubt bei leerem `webRtcPublicHost` die Ableitung aus `Origin` / `X-Forwarded-Host` / `Host`.
- **`auto` (Standard)**: Erkennt Cloudflare nur, wenn ein direkter Proxy aus `WEBSPEAK_TRUSTED_PROXIES` (standardmäßig Loopback) `cf-ray`, `cf-connecting-ip` oder `cdn-loop` mit `cloudflare` sendet. Vertrauenswürdige Proxys ohne `X-Forwarded-For` / `X-Real-IP` fallen auf `CF-Connecting-IP` zurück; nicht vertrauenswürdige Client-Header werden stets ignoriert.

## Bereitstellungshinweise für cloudflared & coturn {#_2-bereitstellungshinweise-fur-cloudflared-coturn}

### Einrichtung von cloudflared

1. Im Cloudflare-Dashboard einen Tunnel erstellen, `deploy/cloudflared/config.yml.example` nach `config.yml` kopieren und `service` auf `http://127.0.0.1:3040` setzen.
2. `cloudflared tunnel --config config.yml run` auf dem Host ausführen (oder `deploy/cloudflared/docker-compose.yml` im Host-Modus unter Linux).
3. Verbindet sich `cloudflared` von einer Nicht-Loopback-Adresse, dessen IP/CIDR in `WEBSPEAK_TRUSTED_PROXIES` aufnehmen.

### Einrichtung von coturn als Fallback

Mit `deploy/coturn/`:

```bash
cp .env.example .env
openssl rand -hex 32   # dasselbe Geheimnis in TURN_SECRET und WEBSPEAK_TURN_REST_SECRET eintragen
docker compose --env-file .env up -d
```

- `TURN_EXTERNAL_IP` auf die öffentliche IPv4 des Hosts setzen (oder `PUBLIC/PRIVATE` hinter 1:1-NAT, z. B. `203.0.113.10/10.0.0.5`).
- `3478/UDP+TCP` (`turn:`) und `49160–49200/UDP` (Relay-Bereich – **niemals mit WebSpeaks `40000–40099/UDP` überschneiden**) freigeben. TLS-Zertifikate und `5349/TCP` nur bei Nutzung von `turns:` ergänzen.
- **Reine öffentliche IP + Tunnel**: Die Webdomain ausschließlich auf Cloudflare Tunnel zeigen lassen; reine IP `40000–40099/UDP` für direktes WebRTC sowie unverschlüsseltes `turn:<IP>:3478?transport=udp` / `?transport=tcp` (oder Port `443/TCP`, falls 3478/TCP blockiert ist) verwenden – ganz ohne DNS oder Zertifikat für Medien.
- Die Compose-Vorlage sperrt Loopback-, private und Link-Local-Peer-Bereiche zum Schutz vor Missbrauch; liegt das Gateway selbst auf einer privaten IP, gezielt `--allowed-peer-ip` ergänzen.
- Aus dem `werift`-Quellcode verifiziert: `parseIceServers` leitet `turns:` auch bei `iceUseTcp: false` über `TlsTransport` (Zertifikate und Erreichbarkeit im Zielnetz prüfen).

## Vollständige Sprach-Umgebungsvariablen {#_3-vollstandige-sprach-umgebungsvariablen}

| Variable | Standard | Zweck |
| --- | --- | --- |
| `WEBSPEAK_VOICE_INGRESS_MODE` | `auto` | `auto` / `direct-dns` / `cloudflare-tunnel` (Konsole überschreibt) |
| `WEBSPEAK_VOICE_PROFILE` | `auto` | `auto` (einheitliches `adaptive`), `adaptive` oder explizites Rollback `legacy` |
| `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY` | `all` | Browser-ICE-Richtlinie; `all` beibehalten für direktes UDP zuerst (`relay` nur bei nachweislich blockiertem UDP) |
| `WEBSPEAK_VOICE_GATEWAY_ICE_TRANSPORT_POLICY` | `all` | Gateway-`werift`-Richtlinie; nur auf `relay` stellen, wenn das Gateway selbst hinter restriktivem NAT liegt |
| `WEBSPEAK_VOICE_ICE_SERVERS` | Leer | Statisches JSON-Array oder kommagetrennte STUN-URLs (max. 8) |
| `WEBSPEAK_TURN_REST_URLS` | Leer | Kommagetrennte coturn-Endpunkte `turn:` / `turns:` (max. 8) |
| `WEBSPEAK_TURN_REST_SECRET` | Leer | Gemeinsames `static-auth-secret` passend zu coturn (mindestens 16 Zeichen) |
| `WEBSPEAK_TURN_REST_TTL_SECONDS` | `21600` | Gültigkeitsdauer temporärer HMAC-SHA1-Zugangsdaten (`300–86400` s) |
| `WEBSPEAK_VOICE_OPUS_WS` | `1` | Erlaubt WebCodecs-Uplink mit 24 kbit/s Opus + FEC im `adaptive`-Modus; `0` erzwingt PCM |
| `WEBSPEAK_VOICE_JITTER_MAX_MS` | `300` | Obergrenze des adaptiven Jitter-Puffers (`80–500 ms`) |
| `WEBSPEAK_VOICE_FRAME_MS` | `20` | Tick-Größe (`20` oder `40` ms) nur für älteres v3-Batch-Fallback (v4 ist fest auf 20 ms) |
| `WEBSPEAK_VOICE_AUTO_RELAY_RETRY` | `1` | Auf `0` setzen, um den automatischen TURN-`relay-only`-Neuversuch nach UDP-Fehlschlag zu deaktivieren |
| `WEBSPEAK_ASSUME_CLOUDFLARE` | Leer | Alter Alias: `1` entspricht `WEBSPEAK_VOICE_INGRESS_MODE=cloudflare-tunnel` |

## Adaptive Kompatibilitätstransporte (v4 / v3 / v2 / legacy) {#_4-adaptive-kompatibilitatstransporte-v4-v3-v2-legacy}

Wenn WebRTC nicht verfügbar ist oder noch ausgehandelt wird, öffnet der adaptive Modus einen dedizierten Kompatibilitäts-Audio-Socket `/ws/compat-audio`:

- **Dedizierter Socket & Liveness**: Authentifiziert über ein kurzlebiges Einmal-Ticket aus dem Steuer-WebSocket; wird sofort geschlossen, sobald WebRTC übernimmt, um doppeltes Audio auszuschließen. Verbindet sich mit exponentiellem Backoff samt Jitter neu (`1s → 2s → 4s → 8s`, gedeckelt bei `10s`; endgültige Codes `4003/4004/4009` stoppen Versuche) und nutzt `25s`-Heartbeats + `10s`-Pong-Timeout (Neuaufbau erst nach zwei aufeinanderfolgenden verpassten Pongs).
- **v4-Einzelframe-Downlink (Standard)**: Über `audioCaps` (`downlinkVersion: 4`) ausgehandelt; sendet `[codec:u8][clientId:u16be][opus]`-Frames über `/ws/compat-audio`. Der `AudioWorklet`-Renderer verwaltet FIFOs je Sprecher (`48 ms` Startpuffer, `180–300 ms` begrenzter Rückstau) mit Host-seitiger Opus-Dekodierung (WebCodecs zuerst, WASM als Fallback). `bufferResets` / `concealedFrames` bleiben `0`; `skippedFrames` / `lateFrames` spiegeln Worklet-Verwürfe bzw. Underruns wider.
- **v3-Batch- / v2-Fallback**: Fasst Multi-Sprecher-Ticks (`0xF3`-Header + `audioStartMs`-Taktanker) mit einem 2-s-/100-Sample-`p95`-Jitterziel (`60 + p95`, Untergrenze `80 ms`, schneller Anstieg `+40 ms`, langsamer Abbau `-2 ms/2s`), linear abklingender PLC (bis zu 3 Frames) und einer 12-Frame-Decoder-Grenze zusammen.
- **Opus-Uplink**: Standardmäßig 24 kbit/s Opus (`packetlossperc=10`, `useinbandfec=true`) in `0x02 + Opus`- / `0x01 + PCM`-Frames (abwärtskompatibel zu rohem 1.920-Byte-PCM); fällt ohne WebCodecs automatisch auf PCM zurück.
- **Profil `legacy`**: Stellt das historische feste 80-ms-Fenster (`clear()` + Decoder-Neuaufbau bei Überlauf), rohes 1.920-Byte-PCM und die 4-Frame-WebRTC-Mixer-Warteschlange wieder her.

## End-to-End-Prüfcheckliste {#_5-end-to-end-prufcheckliste}

1. **Direktes LAN-/öffentliches UDP**: In `chrome://webrtc-internals` prüfen, dass das gewählte Kandidatenpaar `host` oder `srflx` ist, niemals `relay`.
2. **Mobilfunk / WLAN mit blockiertem UDP**: Prüfen, dass ein direkter Fehlschlag das automatische TURN-Relay-Neuversuchsbanner auslöst, während kompatibles Audio unterbrechungsfrei weiterläuft, und das Banner verschwindet, sobald `relay` steht.
3. **Wiederherstellung bei WebRTC-Ausfall**: Schlägt eine angekündigte WebRTC-Sitzung fehl, muss der Nutzer im TeamSpeak-Raum bleiben – mit automatischem Fallback auf kompatibles Audio und einer `WEBRTC_FAILED`-Schaltfläche zum Neuverbinden; ein Klick handelt nur WebRTC neu aus, ohne TeamSpeak neu zu verbinden.
4. **2–3-Minuten-Kompatibilitätstest**: Prüfen, dass `connected` `voiceProfile=adaptive` meldet und `audioDownlinkVersions` `4` (oder `3` beim Fallback) enthält; bestätigen, dass `/ws/compat-audio` gleichmäßig Frames mit `bufferResets=0` empfängt und `audio.opus` `active` oder `pcm-fallback` protokolliert.
5. **Prüfung von Standard-`auto`**: Sowohl direkter als auch getunnelter Ingress melden `voiceProfile=adaptive`; nur explizites `legacy` stellt das 80-ms-Fenster wieder her.

## Rollback & bekannte Einschränkungen {#_6-rollback-bekannte-einschrankungen}

- **Legacy-Timing wiederherstellen**: Unter Administration → Sprache **Kompatibilität (`legacy`)** wählen oder `WEBSPEAK_VOICE_PROFILE=legacy` setzen (kein Frontend-Downgrade nötig).
- **Kompatibilitäts-Opus abschalten**: Unter Administration → Sprache deaktivieren oder `WEBSPEAK_VOICE_OPUS_WS=0` setzen.
- **Jitter-Puffer begrenzen**: Das Absenken auf `WEBSPEAK_VOICE_JITTER_MAX_MS=80` reduziert die adaptive Obergrenze, ohne die alten `clear()`-Decoder-Resets wieder einzuschalten.
- **TURN abschalten**: TURN-URL leeren / Geheimnis in der Administration entfernen oder Umgebungsvariablen löschen; **`WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=relay` niemals dauerhaft belassen**, da es Probleme mit direktem UDP verdeckt.
- **Schema-Abwärtskompatibilität**: Sprach-Überschreibungen liegen in der bestehenden Metadaten-Tabelle (SQLite-Schema 13); ein Downgrade auf `0.3.3` ignoriert die zusätzlichen Schlüssel problemlos.
- **Bekannte Grenzen**: Kompatibilitäts-WebCodecs-Dekodierung und Worklet-Scheduling setzen einen `48 kHz`-AudioContext voraus; WebCodecs-Opus-Fallback in Safari/Firefox sowie reale coturn-/cloudflared-Topologien sollten in der Zielumgebung geprüft werden.

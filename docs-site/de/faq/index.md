# FAQ & Problemlösung

Schnelle Diagnose-Checklisten für die häufigsten Probleme rund um Bereitstellung, Sprache, Bildschirmfreigabe und Upgrades.

## Verbindungen & Anti-Flood

### 1. Besucher erhalten `FLOOD_PROTECTION` („Zu viele Anfragen“)

- **Ursache**: Mehrere Browsernutzer teilen sich die ausgehende IP des WebSpeak-Gateways, sodass gleichzeitige Beitritte oder Wiederverbindungen den Client-Flood-Schutz von TeamSpeak auslösen können.
- **Lösung**:
  1. Manuelle Neuversuche pausieren, bis die vorübergehende Sperre abgelaufen ist.
  2. Auf vertrauenswürdigen/privaten TeamSpeak-Servern die TS-Administration bitten, den **Flood-Schutz für Clients zu deaktivieren**. Auf öffentlichen Servern den Schutz aktiviert lassen und den Schwellenwert für IP-Sperren im Client-Anti-Flood anheben.
  3. **Hinweis**: Das Eintragen der Gateway-IP in der TeamSpeak-**ServerQuery-Ausnahmeliste** hat keinen Einfluss auf reguläre Sprachclient-Verbindungen.

### 2. Ziel wird als lokale oder private Adresse abgelehnt

- **Ursache**: Der offene Modus blockiert Loopback- (`127.0.0.1` / `::1`) und private Netzwerkbereiche zum Schutz vor SSRF.
- **Lösung**:
  - Für Verbindungen zu einem TeamSpeak-Server auf **demselben Host oder im privaten LAN** unter `/admin` → **Server** in den **Modus mit festem Server** wechseln und das Ziel administrativ hinterlegen.
  - Im offenen Modus müssen Besucher einen öffentlich routbaren Host oder eine Domain angeben.

### 3. Ein zweiter Browser-Tab trennt die erste Sitzung

- **Ursache**: Bei aktivierter **gespeicherter Identität** kann eine Browseridentität jeweils nur eine aktive Verbindung halten.
- **Lösung**: Die gespeicherte Identität im zweiten Tab deaktivieren oder für parallele Tests ein Inkognito-Fenster bzw. ein separates Browserprofil verwenden.

## Sprache, WebRTC & Cloudflare Tunnel

### 4. WebRTC ist aktiviert, aber Gespräche fallen in den Kompatibilitätsmodus zurück oder zeigen `NO_MEDIA_PATH`

Diese fünf Punkte der Reihe nach prüfen:

1. **HTTPS**: Öffentliche Bereitstellungen erfordern HTTPS für eine vollständige WebRTC-Aushandlung und Mikrofonberechtigungen.
2. **Kompletter UDP-Bereich offen**: Prüfen, ob sowohl Host-Firewall als auch Cloud-Sicherheitsgruppe den gesamten konfigurierten UDP-Bereich zulassen (Standard `40000–40099/UDP`). Statische NAT-Portweiterleitungen müssen identische Portnummern beibehalten.
3. **Cloudflare Tunnel transportiert kein UDP**: Niemals eine über Cloudflare geproxyte Domain als **öffentliche Medienadresse** eintragen. Unter `/admin` → **Server → Netzwerk** den Ingress-Modus auf `Cloudflare Tunnel` stellen und die **reine öffentliche IP** des Hosts als Medienadresse hinterlegen (siehe [WebRTC- & Tunnel-Leitfaden](/de/config/webrtc-and-tunnel)).
4. **Mobilfunk oder Firmennetze mit blockiertem UDP**: Externes `coturn` als TURN-Fallback einrichten und `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all` beibehalten (direktes UDP zuerst, automatisches Relay-Fallback).
5. **Diagnose prüfen**: In der oberen Leiste **Sprachstatus** für den Gateway-Fehlercode öffnen und `chrome://webrtc-internals` (in Firefox `about:webrtc`) auf ICE-Kandidatenpaare prüfen.

### 5. GTCRN- / RNNoise-Rauschunterdrückung fällt auf den Browser-Modus zurück oder startet nicht

- **AudioContext-Voraussetzungen**: Neuronale Rauschunterdrücker benötigen `AudioWorklet` und einen `48 kHz`-AudioContext. Wird dies nicht unterstützt, fällt WebSpeak automatisch auf Browser-Rauschunterdrückung zurück und zeigt den genauen Grund (`no-worklet` / `sample-rate` / `load-failed`) in den Audioeinstellungen an.
- **Strenge Reverse-Proxy-CSP**: Setzt der Proxy einen `Content-Security-Policy`-Header, müssen `wasm-unsafe-eval` (WASM-Instanziierung) und `worker-src 'self' blob:` (Laden von AudioWorklets) erlaubt sein, sonst werden `gtcrn.wasm` und `mic-agc-worklet.js` blockiert.

### 6. Audio stoppt oder trennt beim Sperren des Smartphones oder App-Wechsel

- Prüfen, ob die Sitzung über **WebRTC** läuft (der kompatible WebSocket-Pfad stützt sich auf JavaScript und Web Audio und kann keine mobile Hintergrundaufnahme garantieren).
- Desktop-Browser behalten beim Minimieren die verarbeitete Spur bei, während mobile Browser automatisch auf die rohe Mikrofonspur umschalten. Tritt ein Problem reproduzierbar auf, ohne Neuladen in den Vordergrund zurückkehren und im Sprachstatus auf **Audio- & Hintergrundgesprächs-Diagnose exportieren** klicken, bevor ein Issue gemeldet wird.

## Bildschirmfreigabe

### 7. Sprache funktioniert, aber die Bildschirmfreigabe läuft ab oder bleibt schwarz

- Die Bildschirmfreigabe nutzt eine **eigene WebRTC-Peer-Verbindung**, unabhängig von der Sprache.
- Player-Telemetrie (Direkt / Zuschauer-Relay / Gateway-SFU), ICE-Zustand und Codec prüfen.
- Sicherstellen, dass das Gateway-SFU-Fallback nicht deaktiviert wurde (`WEBSPEAK_SCREEN_SFU=0`) und der WebRTC-Medienpfad des Gateways erreichbar ist, oder `WEBSPEAK_SCREEN_SHARE_ICE_SERVERS` mit einem autorisierten externen TURN-Server konfigurieren.
- Wenn native **TeamSpeak-6**-Clients zuschauen, `Automatisch` oder `VP8` bevorzugen.

## Plugins, Upgrades & Backups

### 8. Funktionale Plugins lassen sich in einer öffentlichen Bereitstellung nicht öffnen

- Plugins dürfen keinen Origin mit der WebSpeak-Hauptseite teilen. Den Plugin-Laufzeitport (Standard `3042`) über eine **separate HTTPS-Domain** bereitstellen und diese unter `/admin/plugins` → **Anwendungslaufzeit** speichern (siehe [Funktionale Plugins](/de/extensions/plugins)).
- Sicherstellen, dass der Reverse Proxy WebSocket-Upgrades und ungepufferte SSE-Streams unterstützt.

### 9. Einstellungen sind nach einem Upgrade / Umzug verschwunden oder Geheimnisse lassen sich nicht entschlüsseln

- **Docker-Volume gelöscht**: Beim Aktualisieren niemals `docker compose down -v` ausführen – das löscht `webspeak-data`. Immer mit `docker compose pull && docker compose up -d` aktualisieren.
- **Fehlender `master.key`**: `webspeak.db` stets gemeinsam mit dem zugehörigen `master.key` sichern oder umziehen. Ohne Originalschlüssel lassen sich TS-Query-Zugangsdaten, TURN-Secrets und private Plugin-Einstellungen nicht entschlüsseln.

### 10. Schaltfläche für Ein-Klick-Updates in der Konsole ist nicht verfügbar

- Direkte Updates über die Konsole sind absichtlich nur für **im Vordergrund laufende offizielle Linux-`x64`-Release-Pakete** aktiviert und prüfen streng gegen `SHA256SUMS.txt`.
- Für Instanzen unter `systemd`, `PM2`, `Supervisor` oder Bereitstellungen auf Windows, Linux `ARM64`, Docker bzw. aus dem Quellcode den manuellen Upgrade-Schritten unter [Release-Pakete & Quellcode](/de/guide/release-and-source) folgen und dabei `data/`, `config.json` und `certs/` erhalten.

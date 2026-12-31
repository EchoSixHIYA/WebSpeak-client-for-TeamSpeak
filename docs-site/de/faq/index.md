# Fehlerbehebung und häufige Fragen

## Fehler eingrenzen {#connection}

### Seite lädt nicht oder `Failed to fetch` {#http}

Öffne `/health` auf derselben Website im selben Browser. Bei Fehlern prüfe DNS, TLS und Reverse-Proxy. Bei `ok` suche im Netzwerk-Tab die fehlgeschlagene Anfrage.

### `GATEWAY_NETWORK_LOST` {#gateway}

Die Verbindung vom Browser zum Sprach-Gateway ist abgebrochen. Probiere ein anderes Netz. Prüfe WebSocket-Upgrades und Zeitlimits für `/ws/voice` am Proxy.

### `SERVER_REJECTED` {#teamspeak}

Das Gateway hat versucht, TeamSpeak beizutreten. Prüfe das Serverprotokoll zum Fehlerzeitpunkt sowie [Adresse und Sprachport](/de/guide/join-a-call#address).

### Im Kanal, aber kein Ton {#audio}

[Lokale Wiedergabe und beide Richtungen testen](/de/guide/join-a-call#test). Exportiere die Diagnose vor dem Verlassen.

## Verbindungen & Anti-Flood

### Besucher erhalten `FLOOD_PROTECTION` („Zu viele Anfragen“) {#_1-besucher-erhalten-flood-protection-„zu-viele-anfragen}

- **Ursache**: Mehrere Browsernutzer teilen sich die ausgehende IP des WebSpeak-Gateways, sodass gleichzeitige Beitritte oder Wiederverbindungen den Client-Flood-Schutz von TeamSpeak auslösen können.
- **Lösung**:
  1. Manuelle Neuversuche pausieren, bis die vorübergehende Sperre abgelaufen ist.
  2. Auf vertrauenswürdigen/privaten TeamSpeak-Servern die TS-Administration bitten, den **Flood-Schutz für Clients zu deaktivieren**. Auf öffentlichen Servern den Schutz aktiviert lassen und den Schwellenwert für IP-Sperren im Client-Anti-Flood anheben.
  3. **Hinweis**: Das Eintragen der Gateway-IP in der TeamSpeak-**ServerQuery-Ausnahmeliste** hat keinen Einfluss auf reguläre Sprachclient-Verbindungen.
  4. **0.3.8+** · [TeamSpeak-Floodschutz für Clients](/de/config/administration#client-antiflood)

### Ziel wird als lokale oder private Adresse abgelehnt {#_2-ziel-wird-als-lokale-oder-private-adresse-abgelehnt}

- **Ursache**: Der offene Modus blockiert Loopback- (`127.0.0.1` / `::1`) und private Netzwerkbereiche zum Schutz vor SSRF.
- **Lösung**:
  - Für Verbindungen zu einem TeamSpeak-Server auf **demselben Host oder im privaten LAN** unter `/admin` → **Server** in den **Modus mit festem Server** wechseln und das Ziel administrativ hinterlegen.
  - Im offenen Modus müssen Besucher einen öffentlich routbaren Host oder eine Domain angeben.

### Ein zweiter Browser-Tab trennt die erste Sitzung {#_3-ein-zweiter-browser-tab-trennt-die-erste-sitzung}

- **Ursache**: Bei aktivierter **gespeicherter Identität** kann eine Browseridentität jeweils nur eine aktive Verbindung halten.
- **Lösung**: Die gespeicherte Identität im zweiten Tab deaktivieren oder für parallele Tests ein Inkognito-Fenster bzw. ein separates Browserprofil verwenden.

## Sprache, WebRTC & Cloudflare Tunnel

### WebRTC ist aktiviert, aber Gespräche fallen in den Kompatibilitätsmodus zurück oder zeigen `NO_MEDIA_PATH` {#_4-webrtc-ist-aktiviert-aber-gesprache-fallen-in-den-kompatibilitatsmodus-zuruck-oder-zeigen-no-media-path}

Diese fünf Punkte der Reihe nach prüfen:

1. **HTTPS**: Öffentliche Bereitstellungen erfordern HTTPS für eine vollständige WebRTC-Aushandlung und Mikrofonberechtigungen.
2. **Kompletter UDP-Bereich offen**: Prüfen, ob sowohl Host-Firewall als auch Cloud-Sicherheitsgruppe den gesamten konfigurierten UDP-Bereich zulassen (Standard `40000–40099/UDP`). Statische NAT-Portweiterleitungen müssen identische Portnummern beibehalten.
3. **Cloudflare Tunnel transportiert kein UDP**: Niemals eine über Cloudflare geproxyte Domain als **öffentliche Medienadresse** eintragen. Unter `/admin` → **Server → Netzwerk** den Ingress-Modus auf `Cloudflare Tunnel` stellen und die **reine öffentliche IP** des Hosts als Medienadresse hinterlegen (siehe [WebRTC- & Tunnel-Leitfaden](/de/config/webrtc-and-tunnel)).
4. **Mobilfunk oder Firmennetze mit blockiertem UDP**: Externes `coturn` als TURN-Fallback einrichten und `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all` beibehalten (direktes UDP zuerst, automatisches Relay-Fallback).
5. **Diagnose prüfen**: In der oberen Leiste **Sprachstatus** für den Gateway-Fehlercode öffnen und `chrome://webrtc-internals` (in Firefox `about:webrtc`) auf ICE-Kandidatenpaare prüfen.

### GTCRN- / RNNoise-Rauschunterdrückung fällt auf den Browser-Modus zurück oder startet nicht {#_5-gtcrn-rnnoise-rauschunterdruckung-fallt-auf-den-browser-modus-zuruck-oder-startet-nicht}

- **AudioContext-Voraussetzungen**: Neuronale Rauschunterdrücker benötigen `AudioWorklet` und einen `48 kHz`-AudioContext. Wird dies nicht unterstützt, fällt WebSpeak automatisch auf Browser-Rauschunterdrückung zurück und zeigt den genauen Grund (`no-worklet` / `sample-rate` / `load-failed`) in den Audioeinstellungen an.
- **Strenge Reverse-Proxy-CSP**: Setzt der Proxy einen `Content-Security-Policy`-Header, müssen `wasm-unsafe-eval` (WASM-Instanziierung) und `worker-src 'self' blob:` (Laden von AudioWorklets) erlaubt sein, sonst werden `gtcrn.wasm` und `mic-agc-worklet.js` blockiert.

### Audio stoppt oder trennt beim Sperren des Smartphones oder App-Wechsel {#_6-audio-stoppt-oder-trennt-beim-sperren-des-smartphones-oder-app-wechsel}

- Prüfen, ob die Sitzung über **WebRTC** läuft (der kompatible WebSocket-Pfad stützt sich auf JavaScript und Web Audio und kann keine mobile Hintergrundaufnahme garantieren).
- Desktop-Browser behalten beim Minimieren die verarbeitete Spur bei, während mobile Browser automatisch auf die rohe Mikrofonspur umschalten. Tritt ein Problem reproduzierbar auf, ohne Neuladen in den Vordergrund zurückkehren und im Sprachstatus auf **Audio- & Hintergrundgesprächs-Diagnose exportieren** klicken, bevor ein Issue gemeldet wird.

## Bildschirmfreigabe

### Sprache funktioniert, aber die Bildschirmfreigabe läuft ab oder bleibt schwarz {#_7-sprache-funktioniert-aber-die-bildschirmfreigabe-lauft-ab-oder-bleibt-schwarz}

- Die Bildschirmfreigabe nutzt eine **eigene WebRTC-Peer-Verbindung**, unabhängig von der Sprache.
- Player-Telemetrie (Direkt / Zuschauer-Relay / Gateway-SFU), ICE-Zustand und Codec prüfen.
- Sicherstellen, dass das Gateway-SFU-Fallback nicht deaktiviert wurde (`WEBSPEAK_SCREEN_SFU=0`) und der WebRTC-Medienpfad des Gateways erreichbar ist, oder `WEBSPEAK_SCREEN_SHARE_ICE_SERVERS` mit einem autorisierten externen TURN-Server konfigurieren.
- Wenn native **TeamSpeak-6**-Clients zuschauen, `Automatisch` oder `VP8` bevorzugen.

## Skins und App-Bibliothek {#skins}

### Warum sehe ich nach einer Änderung des Standards noch meinen bisherigen Skin?

Der Browser speichert deine eigene Auswahl. Wähle den neuen Skin direkt im Menü. Den [Standard der Instanz](/de/extensions/skins#default) kannst du in einem neuen Browserprofil prüfen.

### Wie komme ich zurück, wenn das Skin-Menü fehlt?

Öffne das Wiederherstellungsmenü mit `Strg+Alt+Umschalt+R` oder unter macOS mit `⌘+⌥+Shift+R` und wähle **Integrierten Skin verwenden**. Lösche die Websitedaten nicht, sonst kann deine gespeicherte TeamSpeak-Identität verloren gehen.

### Wo ist die App-Bibliothek in Pro?

Wähle bei geöffneter rechter Spalte **Angeheftete Apps verwalten** und dann **App-Bibliothek öffnen**. Bei eingeklappter Spalte findest du die Bibliothek oben in der Symbolleiste.

Fehlen beide Zugänge, tritt einem Sprachraum bei und prüfe im Skin-Menü die Zustimmung zu Drittanbieterinhalten. Bitte die Administration, die [Plugin-Einstellungen](/de/extensions/plugins#setup) zu prüfen.

## Plugins, Upgrades & Backups

### Fehler beim Plugin-Start {#plugins}

- `PLUGIN_PUBLIC_ORIGIN_REQUIRED` — Bei Zugriff außerhalb von Loopback in `/admin/plugins` unter der Anwendungslaufzeit einen im Browser erreichbaren Origin wie `https://apps.example.com` speichern. Leite diese Domain an den Plugin-Dienst auf Port `3042` weiter. Ein Port allein, Loopback oder ein Pfad der Hauptseite reicht nicht.
- `PLUGIN_SEPARATE_ORIGIN_REQUIRED` — Der Origin stimmt mit der Hauptseite überein. Vergleiche Protokoll, Host und Port. Verwende eine eigene HTTPS-Subdomain.
- `PLUGIN_START_FAILED` — Der Plugin-Prozess konnte nicht starten. Prüfe Pflichtfelder, Installationshinweise des Autors und Gateway-Protokolle zur Fehlerzeit. Melde Plugin-Name, Version und die um vertrauliche Daten bereinigte Fehlermeldung.

[Beispiel für den Reverse-Proxy](/de/extensions/plugins). Erlaube WebSocket-Upgrades und deaktiviere die Pufferung für SSE.

### Einstellungen sind nach einem Upgrade / Umzug verschwunden oder Geheimnisse lassen sich nicht entschlüsseln {#_9-einstellungen-sind-nach-einem-upgrade-umzug-verschwunden-oder-geheimnisse-lassen-sich-nicht-entschlusseln}

- **Docker-Volume gelöscht**: Beim Aktualisieren niemals `docker compose down -v` ausführen – das löscht `webspeak-data`. Immer mit `docker compose pull && docker compose up -d` aktualisieren.
- **Fehlender `master.key`**: `webspeak.db` stets gemeinsam mit dem zugehörigen `master.key` sichern oder umziehen. Ohne Originalschlüssel lassen sich TS-Query-Zugangsdaten, TURN-Secrets und private Plugin-Einstellungen nicht entschlüsseln.

### Schaltfläche für Ein-Klick-Updates in der Konsole ist nicht verfügbar {#_10-schaltflache-fur-ein-klick-updates-in-der-konsole-ist-nicht-verfugbar}

- Direkte Updates über die Konsole sind absichtlich nur für **im Vordergrund laufende offizielle Linux-`x64`-Release-Pakete** aktiviert und prüfen streng gegen `SHA256SUMS.txt`.
- Für Instanzen unter `systemd`, `PM2`, `Supervisor` oder Bereitstellungen auf Windows, Linux `ARM64`, Docker bzw. aus dem Quellcode den manuellen Upgrade-Schritten unter [Release-Pakete & Quellcode](/de/guide/release-and-source) folgen und dabei `data/`, `config.json` und `certs/` erhalten.

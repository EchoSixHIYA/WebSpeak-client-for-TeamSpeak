# Verteilter Relay-Modus

Ein oder mehrere **WebSpeak-Relay-Knoten** helfen, wenn ein TeamSpeak-Server Verbindungen aus einer anderen Region blockiert oder der direkte Weg zwischen Haupt-Gateway und TeamSpeak instabil ist.

Ein Relay ist **kein allgemeines VPN**: Es leitet ausschließlich den vom Eingangs-Gateway delegierten TeamSpeak-Sitzungsverkehr weiter, während Besucher den Zielserver weiterhin auf der Hauptseite auswählen. Die Umsetzung basiert vollständig auf Node.js-Standardbibliotheken – ohne GOST, sing-box oder externe Proxy-Frameworks.

## Funktionsweise

```mermaid
flowchart LR
  Browser["Besucher-Browser"] -->|"1. Oberfläche laden & Beitritts-Ticket anfordern"| Ingress["Eingangs-Gateway (:3040)"]
  Ingress -.->|"Signiert Einmal-Sprach-Ticket mit gemeinsamem Token"| Browser
  Browser -->|"2. Direkte WSS-Verbindung zum Relay-Sprach-Gateway (:3041 / HTTPS)"| Relay["Relay-Knoten (WEBSPEAK_MODE=relay)"]
  Browser <-->|"WebRTC-UDP 40000-40099"| Relay
  Relay <-->|"TeamSpeak-UDP-Sprache & Protokoll"| TS["Ziel-TeamSpeak-3/6-Server"]
```

- Jede Relay-Instanz betreibt sowohl ein **eigenständiges Sprach-Gateway** (Standard `127.0.0.1:3041`) als auch die **ältere UDP-Kompatibilitätsweiterleitung** (`39087/UDP`), jedoch keine Besucher-Oberfläche und keine `/admin`-Konsole.
- Der Browser bleibt auf der URL des Eingangs-Gateways und öffnet Sprach-WebSocket sowie WebRTC-Medien direkt zum gewählten Relay-Knoten, sodass zusätzliche Weiterleitungssprünge entfallen.
- Eingangs-Gateway und Relay teilen ein zufälliges `WEBSPEAK_RELAY_TOKEN` mit **mindestens 16 Zeichen**, um einmalige delegierte Sprach-Tickets zu signieren.

## 1. Relay-Knoten starten

::: code-group

```bash [Docker (Empfohlen)]
docker run -d --name webspeak-relay --restart unless-stopped --network host \
  -e WEBSPEAK_MODE=relay \
  -e WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
  -e WEBSPEAK_RELAY_PORT='39087' \
  -e WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20' \
  ghcr.io/echosixhiya/webspeak:latest
```

```bash [Linux-Release-Paket]
export WEBSPEAK_MODE=relay
export WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token'
export WEBSPEAK_RELAY_HOST='0.0.0.0'
export WEBSPEAK_RELAY_PORT='39087'
export WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20'
./runtime/node ./dist/index.js
```

```powershell [Windows-Paket / Quellcode (PowerShell)]
$env:WEBSPEAK_MODE = "relay"
$env:WEBSPEAK_RELAY_TOKEN = "replace-with-a-long-random-token"
$env:WEBSPEAK_RELAY_HOST = "0.0.0.0"
$env:WEBSPEAK_RELAY_PORT = "39087"
$env:WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST = "203.0.113.20"
# Für Release-Pakete .\runtime\node.exe verwenden, für Quellcode-Builds node
node .\dist\index.js
```

```bash [Aus dem Quellcode]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm run build

WEBSPEAK_MODE=relay \
WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
WEBSPEAK_RELAY_HOST='0.0.0.0' \
WEBSPEAK_RELAY_PORT='39087' \
WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20' \
node dist/index.js
```

:::

## 2. HTTPS und Firewall auf dem Relay-Host einrichten

1. Dem Relay einen HTTPS-Hostnamen zuweisen und per Reverse Proxy an `127.0.0.1:3041` weiterleiten:

```txt
relay.example.com {
  reverse_proxy 127.0.0.1:3041
}
```

2. Folgende Ports in der Firewall und Sicherheitsgruppe des Relay-Hosts freigeben:
   - **HTTPS-Port** (typischerweise `443/TCP`) für WSS-Sprachverbindungen
   - **WebRTC-UDP-Bereich**: Standard `40000–40099/UDP` (WebRTC ist auf Relays standardmäßig aktiv)
   - **Ältere Kompatibilitätsweiterleitung**: Standard `39087/UDP`
3. `WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST` auf eine öffentliche IP oder direkt erreichbare Domain des Relay-Knotens setzen.

## 3. Relay im Eingangs-Gateway registrieren

1. Auf dem Eingangs-Gateway unter `/admin` anmelden und **Server → Relay-Server** öffnen.
2. Einen oder mehrere Relay-Einträge anlegen:
   - **Anzeigename**: Bezeichnung auf der Willkommensseite (z. B. `Hongkong`, `Frankfurt`)
   - **UDP-Endpunkt**: z. B. `relay.example.com#39087`
   - **Adresse des Sprach-Gateways**: HTTPS-Origin wie `https://relay.example.com`
   - **Token**: exakt passend zu `WEBSPEAK_RELAY_TOKEN`
3. Speichern. Besucher können nun auf der Willkommensseite zwischen Direktzugriff und einem konfigurierten Relay-Knoten wählen. Das Deaktivieren von Relays blendet die Auswahl aus.

::: tip Funktionale Plugins mit Relays
Funktionale Plugins laufen auf dem **Gateway, das die Sprachverbindung tatsächlich abwickelt**. Wenn Browser direkt mit einem Relay-Sprach-Gateway verbunden sind, müssen Plugins auf diesem Gateway installiert und konfiguriert werden; Gateways teilen keinen Plugin-Zustand untereinander.
:::

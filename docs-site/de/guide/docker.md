# Docker Compose & HTTPS

Docker Compose ist die empfohlene Methode, um WebSpeak auf Linux-Hosts zu betreiben. Das offizielle Image `ghcr.io/echosixhiya/webspeak:latest` wird als Multi-Architektur-Build für `linux/amd64` und `linux/arm64` veröffentlicht.

::: info Linux-Host-Netzwerk
Die `docker-compose.yml` im Repository verwendet `network_mode: host`, damit WebSpeak einen TeamSpeak-Server auf demselben Host erreichen und den WebRTC-UDP-Portbereich ohne NAT-Overhead bereitstellen kann. Auf Windows-Hosts stattdessen das [Windows-ZIP-Release-Paket](/de/guide/release-and-source) verwenden.
:::

## Dienst starten

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

Die standardmäßige `docker-compose.yml` ist bewusst schlank gehalten:

```yaml
services:
  webspeak:
    image: ${WEBSPEAK_IMAGE:-ghcr.io/echosixhiya/webspeak:latest}
    pull_policy: missing
    restart: unless-stopped
    network_mode: host
    volumes:
      - webspeak-data:/data

volumes:
  webspeak-data:
```

Containerstatus, Protokolle und Health-Endpunkt prüfen:

```bash
docker compose ps
docker compose logs -f webspeak
curl -s http://127.0.0.1:3040/health
```

## HTTPS-Reverse-Proxy

Browser verlangen einen sicheren Kontext (HTTPS oder `localhost`) für Mikrofonaufnahme, Rauschunterdrückung und Bildschirmfreigabe. TLS in einem Reverse Proxy wie Caddy oder Nginx terminieren und HTTP- sowie WebSocket-Verkehr an `127.0.0.1:3040` weiterleiten.

### Caddy-Beispiel

`webspeak.example.com` durch die eigene, auf den Host zeigende Domain ersetzen:

```txt
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}
```

### Nginx-Grundlagen

Sicherstellen, dass WebSocket-Upgrades und weitergeleitete Client-IP-Header übergeben werden:

```nginx
location / {
    proxy_pass http://127.0.0.1:3040;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

::: warning Hinweise zu Proxy & Medien
- WebSpeak vertraut `X-Forwarded-For` standardmäßig nur von Loopback-Adressen (`127.0.0.1` / `::1`). Verbindet sich der Reverse Proxy oder `cloudflared` von einem anderen Host, dessen IP/CIDR in `WEBSPEAK_TRUSTED_PROXIES` eintragen.
- Funktionierendes HTTPS/WSS über Proxy oder Tunnel bedeutet **nicht**, dass WebRTC-UDP-Medien erreichbar sind – siehe [WebRTC, Tunnel & TURN](/de/config/webrtc-and-tunnel).
- Für den öffentlichen Betrieb funktionaler Plugins (`.wplugin`) ist eine **separate HTTPS-Domain** erforderlich, die auf den Plugin-Laufzeitport (Standard `3042`) zeigt. Siehe [Funktionale Plugins](/de/extensions/plugins).
:::

### Direktes Gateway-TLS (Optional)

Falls kein Reverse Proxy betrieben werden soll, `certs/cert.pem` und `certs/key.pem` im Arbeitsverzeichnis ablegen. Sobald beide Dateien vorhanden sind, liefert WebSpeak automatisch HTTPS aus (Zertifikate werden nicht selbst erzeugt).

## Persistente Daten & Backups

Der gesamte Docker-Zustand liegt im Volume `webspeak-data` (`/data` im Container, über `WEBSPEAK_DATA_DIR` anpassbar):

| Datei | Zweck |
| --- | --- |
| `webspeak.db` | SQLite-Datenbank für Administrator-Zugangsdaten, TeamSpeak-Ziele, Zugriffsregeln, Relays, Einladungen, Audit-Logs und Besuchermetriken |
| `master.key` | Verschlüsselungsschlüssel für gespeicherte Geheimnisse (TS-Verwaltungszugangsdaten, TURN-Secret, private Plugin-Einstellungen) |
| Installierte Skins, Plugins & Töne | Bleiben beim Neuerstellen des Containers erhalten |

::: danger `webspeak.db` und `master.key` immer gemeinsam aufbewahren
Beim Sichern oder Umziehen einer Instanz immer **beide** Dateien – `webspeak.db` und den zugehörigen `master.key` – zusammen kopieren. Ohne den Originalschlüssel lassen sich verschlüsselte Geheimnisse nicht mehr entschlüsseln. Backups können auch direkt über `/admin` exportiert werden.
:::

## Sicher aktualisieren

Bei Docker-Installationen kann die Verwaltungskonsole zwar nach neueren stabilen Versionen suchen, das Container-Image aber nicht aus dem Container heraus ersetzen. Das Upgrade erfolgt auf dem Host:

```bash
git pull --ff-only
docker compose pull
docker compose up -d
```

::: danger Niemals `docker compose down -v` ausführen
`docker compose down -v` löscht das Volume `webspeak-data` und zerstört damit unwiderruflich Datenbank, `master.key` und Konfiguration.
:::

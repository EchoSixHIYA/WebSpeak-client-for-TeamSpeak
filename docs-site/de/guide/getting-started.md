# 5-Minuten-Schnellstart

WebSpeak bringt einen bestehenden **TeamSpeak-3- oder TeamSpeak-6-Server** direkt in den Browser. Besucher öffnen einen Link, wählen einen Nicknamen und erlauben den Mikrofonzugriff, um ohne Client-Installation zu sprechen, zu chatten und ihren Bildschirm zu teilen. Normale Sprachsitzungen verwenden das reguläre TeamSpeak-Clientprotokoll und **benötigen keine Query-Zugangsdaten**.

::: warning Wichtig: TeamSpeak-Flood-Schutz (Anti-Flood)
Da jede Browsersitzung das Sprach-Gateway über dieselbe Host-IP verlässt, können mehrere Nutzer beim gleichzeitigen Beitreten oder Wiederverbinden den TeamSpeak-Flood-Schutz für Clients (`FLOOD_PROTECTION`) auslösen.

- **Vertrauenswürdige / private Server**: Die TeamSpeak-Administration bitten, den **Flood-Schutz für Clients zu deaktivieren**.
- **Öffentliche Server**: Den Schutz aktiviert lassen und bei Bedarf den Schwellenwert für IP-Sperren im Client-Anti-Flood anheben.
- Ein Eintrag der Gateway-IP in der ServerQuery-Ausnahmeliste schützt Sprachverbindungen nicht.
:::

## Bereitstellungsmethode wählen

| Methode | Plattform & Voraussetzungen | Datenspeicherung | Upgrades | Leitfaden |
| --- | --- | --- | --- | --- |
| **Docker Compose (Empfohlen)** | Linux (`amd64` / `arm64`) mit Docker Engine & Compose v2 | Volume `webspeak-data` (`/data` im Container) | `docker compose pull && docker compose up -d` auf dem Host ausführen | [Docker Compose & HTTPS](/de/guide/docker) |
| **Linux-Release-Pakete** | Bare-Metal-Linux `x64` / `ARM64` (Node.js-Laufzeit enthalten) | `data/` neben dem Starter | Offizielle `x64`-Pakete im Vordergrund unterstützen Ein-Klick-Updates unter `/admin`; ARM64 oder systemd-Dienste manuell aktualisieren | [Release-Pakete & Quellcode](/de/guide/release-and-source) |
| **Windows-Release-ZIP** | Windows `x64` (Node.js-Laufzeit enthalten, kein Docker nötig) | `data/` neben dem Starter | Prozess stoppen, Anwendungsdateien ersetzen und `data/`, `config.json`, `certs/` behalten | [Release-Pakete & Quellcode](/de/guide/release-and-source) |
| **Aus dem Quellcode bauen** | Node.js `22.12+`, Git, Python / Make / C++-Toolchain | `data/` im Repository | Neueste Commits abrufen und neu bauen | [Release-Pakete & Quellcode](/de/guide/release-and-source) |
| **Android-Vorschau-APK** | Android-Sideload (eingebettetes Loopback-Gateway, ohne `/admin`) | App-privater Speicher | Neuere Vorschau-APK installieren (echte Gerätesprachtests stehen noch aus) | [Android-Vorschau](/de/guide/android) |

::: tip Schnelle Entscheidungshilfe
- **Linux-VPS / Server**: **Docker Compose** verwenden (nutzt `network_mode: host`, um einen TeamSpeak-Server auf demselben Host zu erreichen und WebRTC-UDP-Ports direkt freizugeben).
- **Windows-Server**: `windows-x64.zip` aus den [GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) herunterladen, statt die Linux-Compose-Datei mit Host-Netzwerk zu verwenden.
- **Regionsübergreifende Beschleunigung**: Das Eingangs-Gateway mit dem [Verteilten Relay-Modus](/de/guide/relay) kombinieren.
:::

## Erste Bereitstellung in 3 Schritten

### Schritt 1: Sprach-Gateway starten

Auf einem Linux-Docker-Host:

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

Das Gateway lauscht standardmäßig auf `3040/TCP`.

### Schritt 2: Bei `/admin` anmelden und Passwort ändern

1. `http://127.0.0.1:3040/admin` (oder `http://<dein-host>:3040/admin`) öffnen.
2. Mit `admin` / `admin` anmelden.
3. Sofort ein neues Administratorpasswort mit mindestens **12 Zeichen** festlegen, bevor der Dienst öffentlich erreichbar gemacht wird.

### Schritt 3: TeamSpeak-Ziel konfigurieren und HTTPS aktivieren

1. **Server** öffnen und einen Zugriffsmodus wählen:
   - **Modus mit festem Server**: Verbindet Besucher mit genau einem administrativ festgelegten TeamSpeak-Server (erforderlich, wenn TeamSpeak auf demselben Host läuft).
   - **Offener Modus**: Erlaubt Besuchern die Eingabe öffentlicher TeamSpeak-Adressen (Loopback- und private Netzwerkziele werden standardmäßig blockiert).
2. Die Serveradresse eintragen:
   - Dynamischer Port: Nur den Hostnamen eingeben (z. B. `voice.example.com`) und den Port leer lassen, um `_ts3._udp`-SRV-Einträge abzufragen; ohne Eintrag gilt `9987`.
   - Fester Port: `voice.example.com:12345` oder `voice.example.com#12345` eintragen (explizite Ports haben Vorrang vor SRV).
   - IPv6-Literal: Als `[2001:db8::1]#9987` schreiben.
3. Die Seite über **HTTPS** bereitstellen, damit Browser Mikrofonaufnahme, neuronale Rauschunterdrückung und Bildschirmfreigabe zulassen (siehe [Docker Compose & HTTPS](/de/guide/docker)).
4. Bei aktiviertem WebRTC den konfigurierten UDP-Bereich (Standard `40000–40099/UDP`) sowohl in der Host-Firewall als auch in der Cloud-Sicherheitsgruppe freigeben.

Danach die öffentliche Willkommensseite öffnen oder einen Einladungslink teilen – Besucher können direkt im Browser beitreten.

## Empfohlene nächste Schritte

- [Docker Compose & HTTPS](/de/guide/docker) — Reverse Proxys, persistente Volumes und sichere Upgrades
- [WebRTC, Cloudflare Tunnel & TURN](/de/config/webrtc-and-tunnel) — Direktes UDP zuerst hinter Proxys und Tunneln
- [Administration & TS-Verwaltung](/de/config/administration) — Zugriffsregeln, Kanaltöne und optionale TS-Verwaltung
- [FAQ & Problemlösung](/de/faq/) — Schnelle Checklisten für Flood-Schutz, WebRTC-Fallback und Bildschirmfreigabe

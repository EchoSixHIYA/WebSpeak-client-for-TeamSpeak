# WebSpeak einrichten und das erste Gespräch testen

Du hast eine Einladung? [Einem Sprachkanal beitreten](/de/guide/join-a-call). Für den Betrieb brauchst du einen vom Gateway erreichbaren TeamSpeak-3- oder -6-Server. Für Sprachverbindungen sind keine ServerQuery-Zugangsdaten erforderlich.

## 1. Paket auswählen {#package}

Unter Linux empfehlen wir Docker Engine mit Compose v2. Sperre während der Einrichtung den öffentlichen Zugang zu `3040/TCP`. Veröffentliche die Seite nach dem Passwortwechsel über HTTPS.

| Plattform | Vorgehen |
| --- | --- |
| Linux amd64 / arm64 | [Docker Compose](#health) |
| [Windows x64](/de/guide/release-and-source) | Entpacken und starten mit `start-webspeak.cmd` |
| [Linux x64 / ARM64](/de/guide/release-and-source) | Entpacken und starten mit `./start-webspeak.sh` |
| Node.js 22.12+ | [Aus dem Quellcode bauen](/de/guide/release-and-source) |
| Eigenes Gerät | [Android-Vorschau](/de/guide/android) |

::: details Datenverzeichnisse und Updates
| Methode | Plattform & Voraussetzungen | Datenspeicherung | Upgrades | Leitfaden |
| --- | --- | --- | --- | --- |
| **Docker Compose (Empfohlen)** | Linux (`amd64` / `arm64`) mit Docker Engine & Compose v2 | Volume `webspeak-data` (`/data` im Container) | `docker compose pull && docker compose up -d` auf dem Host ausführen | [Docker Compose & HTTPS](/de/guide/docker) |
| **Linux-Release-Pakete** | Bare-Metal-Linux `x64` / `ARM64` (Node.js-Laufzeit enthalten) | `data/` neben dem Starter | Offizielle `x64`-Pakete im Vordergrund unterstützen Ein-Klick-Updates unter `/admin`; ARM64 oder systemd-Dienste manuell aktualisieren | [Release-Pakete & Quellcode](/de/guide/release-and-source) |
| **Windows-Release-ZIP** | Windows `x64` (Node.js-Laufzeit enthalten, kein Docker nötig) | `data/` neben dem Starter | Prozess stoppen, Anwendungsdateien ersetzen und `data/`, `config.json`, `certs/` behalten | [Release-Pakete & Quellcode](/de/guide/release-and-source) |
| **Aus dem Quellcode bauen** | Node.js `22.12+`, Git, Python / Make / C++-Toolchain | `data/` im Repository | Neueste Commits abrufen und neu bauen | [Release-Pakete & Quellcode](/de/guide/release-and-source) |
| **Android-Vorschau-APK** | Android-Sideload (eingebettetes Loopback-Gateway, ohne `/admin`) | App-privater Speicher | Neuere Vorschau-APK installieren (echte Gerätesprachtests stehen noch aus) | [Android-Vorschau](/de/guide/android) |
:::

## 2. Gateway starten und prüfen {#health}

Führe die Befehle auf dem Linux-Host aus. Bei einem bereits gestarteten Release-Paket genügt die URL in der letzten Zeile.

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
docker compose ps
curl -fsS http://127.0.0.1:3040/health
```

Erwartet werden `"status":"ok"` und die Version. Damit prüfst du nur das Web-Gateway. Bei Fehlern helfen die Startprotokolle unter `docker compose logs --tail=100 webspeak`.

## 3. Anmelden und Passwort ändern {#admin}

Öffne auf dem Gateway-Rechner `http://127.0.0.1:3040/admin`. Bei einem entfernten Linux-Server führe diesen Befehl mit deinem SSH-Benutzernamen und Servernamen auf deinem eigenen Rechner aus.

```bash
ssh -N -L 13040:127.0.0.1:3040 user@server.example.com
```

Lass das Terminal offen und rufe lokal `http://127.0.0.1:13040/admin` auf. Melde dich bei einer Neuinstallation mit `admin` / `admin` an und lege ein Passwort mit mindestens **12 Zeichen** fest.

## 4. TeamSpeak verbinden und die Seite veröffentlichen {#target}

1. **Server** öffnen und einen Zugriffsmodus wählen:
   - **Modus mit festem Server**: Verbindet Besucher mit genau einem administrativ festgelegten TeamSpeak-Server (erforderlich, wenn TeamSpeak auf demselben Host läuft).
   - **Offener Modus**: Erlaubt Besuchern die Eingabe öffentlicher TeamSpeak-Adressen (Loopback- und private Netzwerkziele werden standardmäßig blockiert).
2. Die Serveradresse eintragen:
   - Dynamischer Port: Nur den Hostnamen eingeben (z. B. `voice.example.com`) und den Port leer lassen, um `_ts3._udp`-SRV-Einträge abzufragen; ohne Eintrag gilt `9987`.
   - Fester Port: `voice.example.com:12345` oder `voice.example.com#12345` eintragen (explizite Ports haben Vorrang vor SRV).
   - IPv6-Literal: Als `[2001:db8::1]#9987` schreiben.
3. Die Seite über **HTTPS** bereitstellen, damit Browser Mikrofonaufnahme, neuronale Rauschunterdrückung und Bildschirmfreigabe zulassen (siehe [Docker Compose & HTTPS](/de/guide/docker)).
4. Bei aktiviertem WebRTC den konfigurierten UDP-Bereich (Standard `40000–40099/UDP`) sowohl in der Host-Firewall als auch in der Cloud-Sicherheitsgruppe freigeben.

Lauscht TeamSpeak auf demselben Rechner unter `127.0.0.1:9987/UDP`, wähle den festen Modus mit Adresse `127.0.0.1` und Sprachport `9987`. Ein Ping bestätigt nur die Erreichbarkeit. Passwort und Zugangsrechte werden dabei nicht geprüft.

::: warning Wichtig: TeamSpeak-Flood-Schutz (Anti-Flood)
Da jede Browsersitzung das Sprach-Gateway über dieselbe Host-IP verlässt, können mehrere Nutzer beim gleichzeitigen Beitreten oder Wiederverbinden den TeamSpeak-Flood-Schutz für Clients (`FLOOD_PROTECTION`) auslösen.

- **Vertrauenswürdige / private Server**: Die TeamSpeak-Administration bitten, den **Flood-Schutz für Clients zu deaktivieren**.
- **Öffentliche Server**: Den Schutz aktiviert lassen und bei Bedarf den Schwellenwert für IP-Sperren im Client-Anti-Flood anheben.
- Ein Eintrag der Gateway-IP in der ServerQuery-Ausnahmeliste schützt Sprachverbindungen nicht.
- **0.3.8+** · [TeamSpeak-Floodschutz für Clients](/de/config/administration#client-antiflood)
:::

## 5. Mit zwei Geräten testen {#verify}

Tritt über die HTTPS-Seite bei und kopiere den Einladungslink. Öffne ihn auf einem zweiten Gerät mit anderer Identität und anderem Spitznamen. Sprich abwechselnd mit der zweiten Person im selben Kanal. Prüft den Ton auf beiden Seiten und die [Werte im Sprachstatus](/de/guide/join-a-call#test). Lädt die Seite, aber der Beitritt scheitert? [Verbindung prüfen](/de/faq/#connection).

Für einen eigenen Ausgangspunkt für Sprache siehe [verteilte Relays](/de/guide/relay).

## Empfohlene nächste Schritte

- [Docker Compose & HTTPS](/de/guide/docker) — Reverse Proxys, persistente Volumes und sichere Upgrades
- [WebRTC, Cloudflare Tunnel & TURN](/de/config/webrtc-and-tunnel) — Direktes UDP zuerst hinter Proxys und Tunneln
- [Administration & TS-Verwaltung](/de/config/administration) — Zugriffsregeln, Kanaltöne und optionale TS-Verwaltung
- [FAQ & Problemlösung](/de/faq/) — Schnelle Checklisten für Flood-Schutz, WebRTC-Fallback und Bildschirmfreigabe

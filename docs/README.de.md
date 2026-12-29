<div align="center" id="readme-top">
  <img src="./assets/webspeak-banner.png" alt="WebSpeak" width="100%" />
  <p>
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/"><strong>📖 Online-Dokumentation</strong></a> &nbsp;·&nbsp;
    <a href="./README.zh-CN.md">简体中文</a> &nbsp;·&nbsp;
    <a href="./README.en.md">English</a> &nbsp;·&nbsp;
    <strong>Deutsch</strong> &nbsp;·&nbsp;
    <a href="./README.ru.md">Русский</a> &nbsp;·&nbsp;
    <a href="./README.ja.md">日本語</a>
  </p>
  <h1>WebSpeak · Deutsch</h1>
  <p><strong>TeamSpeak 3 oder 6 direkt im Browser nutzen.</strong></p>
  <p>
    <a href="../README.md">Projektseite</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/">Online-Dokumentation</a> ·
    <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest">Stabile Version</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/guide/changelog">Änderungsprotokoll</a>
  </p>
</div>

> [!TIP]
> **Alle vollständigen Anleitungen für Installation, HTTPS, WebRTC / Cloudflare Tunnel, Bildschirmfreigabe, Relay, Skins, Plugins, technische Referenz und Fehlerbehebung finden Sie auf unserer deutschen Dokumentationsseite:**
> 👉 **[Zur deutschen WebSpeak-Dokumentation →](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/)**

WebSpeak verbindet einen Browserclient mit einem selbst gehosteten TeamSpeak-3/6-Sprach-Gateway. Gäste öffnen einen Link, um zu sprechen, zu chatten und ihren Bildschirm zu teilen; Betreiber verwalten Ziele, Zugriffsrichtlinien, Sounds, Skins, Plugins und Backups unter `/admin`.

- **Entdecken:** [Live-Demo](#demo) · [Funktionen](#features) · [Screenshots](#screenshots)
- **Betreiben:** [Bereitstellung](#deployment) · [Verwaltung](#administration) · [Erweiterte Einstellungen](#advanced)
- **Erweitern & Hilfe:** [Skins & Plugins](#extensions) · [Problemlösung](#troubleshooting) · [Änderungsprotokoll](#changelog)

<a id="demo"></a>

## Live-Demo

- [Shanghai · shanghai.webspeak.online](https://shanghai.webspeak.online)
- [Hongkong · webspeak.online](https://webspeak.online)

<a id="features"></a>

## Funktionen

| Bereich | Highlights |
| --- | --- |
| **Echtzeit-Sprache & Rauschunterdrückung** | Opus, optionales WebRTC + adaptives WebSocket-Fallback; lokale GTCRN-/RNNoise-Rauschunterdrückung, automatische Mikrofonverstärkung (AGC), A/B-Test, Hintergrundanrufe & individuelle Lautstärke |
| **Kanäle & Chat** | Live-Kanalbaum, TeamSpeak-Spacer, Mitgliederstatus, Kanal-/Server-/Privatchat, Pokes, Flüstern & lokaler Verlauf |
| **Plattformübergreifende Bildschirmfreigabe** | Zwischen Browsern und nativen TeamSpeak-6-Clients; 1080p 60 FPS mit automatischer Abstufung, standardmäßig aktives Zuschauer-Relay & automatisches Gateway-SFU-Fallback |
| **Identität & Verbindungen** | Gemerkte Identitäten, TS3-Identitäts-Import/Export, SRV- & Nickname-Auflösung, IPv4/IPv6 & Einladungslinks (keine Query-Zugangsdaten für Sprache erforderlich) |
| **Verwaltung** | `/admin`-Konsole für Ziele, Zugriffsrichtlinien, Kanalsounds, Sitzungen, Protokolle, Backups & optionale `/admin/ts-admin`-Verwaltung |
| **Erweiterungen & Bereitstellung** | Fünf geschützte integrierte Skins + GitHub-Stores für Skins & Plugins; Docker `amd64/arm64`, Windows/Linux-Pakete, verteilte Relays & Android-Vorschau-APKs |

Kompatibilität & Ports: [Kompatibilität, Ports & Grenzen](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/config/compatibility).

<a id="screenshots"></a>

## Screenshots

![WebSpeak · Sprachbereich](./screenshots/webspeak-de.png)

<details>
<summary>Weitere Screenshots & Skins anzeigen</summary>

| Startseite | Audioeinstellungen |
| --- | --- |
| ![Startseite](./screenshots/webspeak-de-home.png) | ![Audioeinstellungen](./screenshots/webspeak-de-audio.png) |

| Tag-Skin | Nacht-Skin |
| --- | --- |
| ![Tag-Skin](./screenshots/skin-day.png) | ![Nacht-Skin](./screenshots/skin-night.png) |

| ILLUSIA | KAAK |
| --- | --- |
| ![ILLUSIA](./screenshots/skin-illusia.png) | ![KAAK](./screenshots/skin-kaak.png) |

![Discord Voice Community-Skin](./screenshots/skin-discord.png)

</details>

<a id="deployment"></a>

## Bereitstellung & Ersteinrichtung

> [!IMPORTANT]
> **TeamSpeak Anti-Flood:** Wenn mehrere Nutzer gleichzeitig über dieselbe Gateway-IP beitreten oder sich neu verbinden, kann der Client-Flood-Schutz ausgelöst werden. Auf vertrauenswürdigen Servern Client-Anti-Flood deaktivieren; auf öffentlichen Servern die IP-Sperrschwelle anheben (ServerQuery-Allowlist greift hier nicht).

Schnellstart auf einem Linux-Docker-Host:

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull && docker compose up -d
```

Öffnen Sie `http://<ihr-host>:3040/admin` (`admin` / `admin`), vergeben Sie sofort ein mindestens 12-stelliges Passwort und konfigurieren Sie Ihr TeamSpeak-Ziel. Nutzen Sie öffentlich HTTPS und geben Sie den WebRTC-UDP-Bereich (`40000–40099/UDP`) frei. Aktualisieren Sie mit `docker compose pull && docker compose up -d` — **führen Sie niemals `docker compose down -v` aus**.

Vollständige Anleitungen:

- [5-Minuten-Schnellstart & Methodenvergleich](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/guide/getting-started)
- [Docker Compose, HTTPS-Reverse-Proxy & Backups](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/guide/docker)
- [Windows-/Linux-Pakete, Konsolen-Updates & Quellcode](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/guide/release-and-source)
- [Android-Vorschau & Build-Schritte](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/guide/android)

<a id="administration"></a>
<a id="advanced"></a>

## Verwaltung & erweiterte Konfiguration

- **[Verwaltung & optionales TS-Admin](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/config/administration)** — Zugriffsmodi, SRV/Nickname, Kanalsounds (`/admin/sounds`), WebQuery/SSH/TCP & Umgebungsvariablen
- **[WebRTC, Cloudflare Tunnel & TURN](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/config/webrtc-and-tunnel)** · **[Vollständige Tunnel- & coturn-Referenz](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/reference/cloudflare-tunnel-voice)**
- **[Bildschirmfreigabe, Zuschauer-Relay & SFU](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/config/screen-sharing)**
- **[Rauschunterdrückung, AGC, Hintergrundanrufe & Reconnect](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/config/audio-and-calls)** · **[Heartbeat-Referenz](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/reference/heartbeat-and-reconnect)** · **[Denoise/AGC-Spezifikation](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/reference/microphone-processing)**
- **[Verteilter Relay-Modus](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/guide/relay)**

<a id="extensions"></a>

## Skins & Funktions-Plugins

- **Skins (`.wskin`):** [Übersicht](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/extensions/skins) · [Vollreferenz](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/reference/skin-development) · [Agent Skill](../.agents/skills/webspeak-skin-development/SKILL.md) · [Skin-Katalog](https://github.com/Huddle-Up-Forge/webspeak-skins)
- **Funktions-Plugins (`.wplugin`):** [Übersicht](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/extensions/plugins) · [Vollreferenz](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/reference/plugin-development) · [Agent Skill](../.agents/skills/webspeak-plugin-development/SKILL.md) · [Plugin-Katalog](https://github.com/Huddle-Up-Forge/webspeak-plugin)

<a id="troubleshooting"></a>

## Problemlösung

Diagnose-Checklisten für `FLOOD_PROTECTION`, WebRTC-Fallback / `NO_MEDIA_PATH`, lokale Adresssperren, Bildschirmfreigabe, CSP/WASM und `master.key`:
👉 **[FAQ & Fehlerbehebung](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/faq/)**

<a id="changelog"></a>
<a id="latest-release-notes"></a>

## Aktuelle Version ([v0.3.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.7) · 2026-12-27)

- **Zuschauer-Relay standardmäßig aktiv & automatisches SFU-Fallback:** Direkte Zuschauer leiten den Stream an bis zu zwei Kanalteilnehmer weiter (im Player umschaltbar); Gateways mit WebRTC übernehmen automatisch per SFU, falls Peer-Pfade fehlschlagen (`WEBSPEAK_SCREEN_SFU=0` zum Deaktivieren).
- **1080p 60 FPS & automatische Qualitätsanpassung:** Wählbare Codecs (H.264 / VP8 / AV1), Live-Anzeige von Route/FPS und automatische Entlastung bei dauerhafter Encoder-Überlast.
- **Sprache & Raumbedienung:** Live-Transportwechsel im Sprachstatus, verbesserte Mikrofon-Wiederherstellung, Server-Sortierung und schwebende Verbindungs-Hinweise.

Komplette Versionshistorie seit `v0.1.3`: [Änderungsprotokoll](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/guide/changelog).

<a id="contributors"></a>

## Community, Ökosystem & Lizenz

- **Community:** [GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [QQ-Gruppe `869500475`](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)
- **Verwandtes Projekt & Mitwirkende:** [NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot) · [Ökosystem & Danksagung](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/extensions/ecosystem)
- **Lizenz:** [AGPL-3.0-only](../LICENSE)

<p align="right"><a href="#readme-top">Nach oben ↑</a></p>

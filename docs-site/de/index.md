---
layout: home

hero:
  name: WebSpeak
  text: TeamSpeak 3 oder 6 direkt im Browser nutzen
  tagline: Selbst gehosteter Open-Source-TeamSpeak-Webclient mit Sprach-Gateway · Ohne Client-Installation, WebRTC & neuronale Rauschunterdrückung, plattformübergreifende Bildschirmfreigabe, Skins und Plugins
  image:
    src: /logo.jpg
    alt: WebSpeak Logo
  actions:
    - theme: brand
      text: 5-Minuten-Schnellstart
      link: /de/guide/getting-started
    - theme: alt
      text: Live-Demo (Shanghai)
      link: https://shanghai.webspeak.online/
    - theme: alt
      text: Live-Demo (Hongkong)
      link: https://webspeak.online/
    - theme: alt
      text: GitHub-Repository
      link: https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak

features:
  - icon: 🎙️
    title: Echtzeit-Sprache & lokale neuronale Rauschunterdrückung
    details: Opus-Audio mit optionalem WebRTC und adaptivem WebSocket-Fallback; integrierte GTCRN- & RNNoise-Rauschunterdrückung, automatische Mikrofonverstärkung (AGC), A/B-Mikrofontest und Lautstärke je Mitglied.
    link: /de/config/audio-and-calls
    linkText: Audio & Gespräche entdecken
  - icon: 🖥️
    title: Plattformübergreifende Bildschirmfreigabe & Zuschauer-Relay
    details: Bildschirmfreigabe zwischen Browsern und nativen TeamSpeak-6-Clients mit bis zu 1080p 60 FPS, automatischer Qualitätsanpassung, standardmäßig aktivem Zuschauer-Relay und optionalem Gateway-SFU-Fallback.
    link: /de/config/screen-sharing
    linkText: Leitfaden Bildschirmfreigabe
  - icon: 🌐
    title: Tunnelfreundliches Netzwerk & Relays
    details: HTTPS/WSS über Cloudflare Tunnel betreiben und dabei direktes UDP für Medien bevorzugen sowie optionales externes TURN-Fallback nutzen; verteilte Relay-Knoten für regionsübergreifende Verbindungen bereitstellen.
    link: /de/config/webrtc-and-tunnel
    linkText: WebRTC & Tunnel einrichten
  - icon: 🎨
    title: Portables Skin-Ökosystem (.wskin)
    details: Enthält die geschützten Skins Tag, Nacht, ILLUSIA, KAAK und Classic; Community-Skins lassen sich mit SHA-256-Prüfung über GitHub installieren – von reinem CSS bis zu begrenzten v4-Wasm-Oberflächen.
    link: /de/extensions/skins
    linkText: Skins entdecken
  - icon: 🧩
    title: Eigenständige funktionale Plugins (.wplugin)
    details: Anwendungen mit API v2 & v3 und deklarierten Fähigkeiten, isoliertem Browser-Origin, optionalen Node.js-Backends und gemeinsamen Arbeitsbereichs-Tabs für Musiksteuerungen, Dateitransfer und gemeinsames Anschauen.
    link: /de/extensions/plugins
    linkText: Plugin-Plattform
  - icon: 🛠️
    title: Selbst gehostete Konsole & flexible Bereitstellung
    details: Docker amd64/arm64, eigenständige Windows-/Linux-Pakete und Android-Vorschau-APKs; Ziele, Einladungen, Kanaltöne, Backups und optionale TS-Verwaltung direkt unter /admin steuern.
    link: /de/config/administration
    linkText: Administrations-Leitfaden
---

## In wenigen Minuten startklar

::: code-group

```bash [Docker Compose (Auf Linux empfohlen)]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

```txt [Caddy HTTPS-Reverse-Proxy]
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}
```

```bash [Aus dem Quellcode bauen (Node.js 22.12+)]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm --prefix web ci && npm --prefix web run build
npm run build && npm start
```

:::

::: warning TeamSpeak-Flood-Schutz vor dem Produktivstart prüfen
Wenn mehrere Besucher gleichzeitig beitreten oder sich erneut verbinden, kann die gemeinsame IP des Sprach-Gateways den TeamSpeak-Flood-Schutz für Clients (`FLOOD_PROTECTION`) auslösen. Auf Servern für vertrauenswürdige Nutzer sollte die TeamSpeak-Administration den **Flood-Schutz für Clients deaktivieren**. Auf öffentlichen Servern den Schutz aktiviert lassen und bei Bedarf den Schwellenwert für IP-Sperren anheben (die ServerQuery-Ausnahmeliste hat auf Sprachanmeldungen keinen Einfluss).
:::

::: tip Erste Einrichtung in 3 Schritten
1. `http://<dein-host>:3040/admin` öffnen, mit `admin` / `admin` anmelden und sofort ein neues Passwort mit mindestens 12 Zeichen setzen.
2. Unter **Server** entweder einen festen TeamSpeak-Server festlegen oder offene öffentliche Ziele zulassen (Port leer lassen für `_ts3._udp`-SRV-Auflösung; Standardport ist `9987`).
3. Die Weboberfläche über HTTPS bereitstellen und den konfigurierten WebRTC-UDP-Bereich (Standard `40000–40099/UDP`) in der Host-Firewall und Sicherheitsgruppe freigeben.
:::

## Vorschau der Oberfläche

<div class="ws-showcase-grid">
  <div class="ws-showcase-card">
    <img src="/screenshots/webspeak-de.png" alt="WebSpeak Sprachbereich" loading="lazy" />
    <p>Sprachbereich mit Live-Kanalbaum, Mitgliedern, Chat und Plugin-Tabs</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/webspeak-de-audio.png" alt="Audio- und Rauschunterdrückungseinstellungen" loading="lazy" />
    <p>Audioeinstellungen mit GTCRN- / RNNoise-Rauschunterdrückung, AGC und Original-/Verarbeitet-Mikrofontest</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/skin-night.png" alt="Integrierter Nacht-Skin" loading="lazy" />
    <p>Integrierter Nacht-Skin mit frei skalierbaren Bereichen für Desktop und Mobilgeräte</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/skin-discord.png" alt="Community-Skin Discord Voice" loading="lazy" />
    <p>Vorschau einer Community-Erweiterung als .wskin-Paket (Discord-Voice-Skin)</p>
  </div>
</div>

---
layout: home

hero:
  name: WebSpeak
  text: Join TeamSpeak 3 or 6 directly from your browser
  tagline: Open-source self-hosted TeamSpeak web client and voice gateway · Zero client install, WebRTC & neural denoising, cross-platform screen sharing, skins and plugins
  image:
    src: /logo.jpg
    alt: WebSpeak Logo
  actions:
    - theme: brand
      text: 5-Minute Quick Start
      link: /en/guide/getting-started
    - theme: alt
      text: Live Demo (Shanghai)
      link: https://shanghai.webspeak.online/
    - theme: alt
      text: Live Demo (Hong Kong)
      link: https://webspeak.online/
    - theme: alt
      text: GitHub Repository
      link: https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak

features:
  - icon: 🎙️
    title: Realtime Voice & Local Neural Denoising
    details: Opus audio with optional WebRTC and adaptive WebSocket fallback; built-in GTCRN & RNNoise denoising, automatic microphone gain (AGC), A/B mic testing and per-member volume.
    link: /en/config/audio-and-calls
    linkText: Explore Audio & Calls
  - icon: 🖥️
    title: Cross-Platform Screen Sharing & Viewer Relay
    details: Share screens between browsers and native TeamSpeak 6 clients at up to 1080p 60 FPS with automatic downscaling, default-on viewer relay and optional gateway SFU fallback.
    link: /en/config/screen-sharing
    linkText: Screen Sharing Guide
  - icon: 🌐
    title: Tunnel-Friendly Networking & Relays
    details: Run HTTPS/WSS behind Cloudflare Tunnel while keeping direct UDP media first and optional external TURN fallback; deploy distributed relay nodes for cross-region connectivity.
    link: /en/config/webrtc-and-tunnel
    linkText: WebRTC & Tunnel Setup
  - icon: 🎨
    title: Portable Skin Ecosystem (.wskin)
    details: Includes protected Day, Night, ILLUSIA, KAAK and Classic skins; install community skins from GitHub with SHA-256 verification, from pure CSS to bounded v4 Wasm surfaces.
    link: /en/extensions/skins
    linkText: Explore Skins
  - icon: 🧩
    title: Independent Functional Plugins (.wplugin)
    details: API v2 & v3 capability-declared apps with isolated browser origins, optional Node.js backends and shared workspace stage tabs for music consoles, file transfer and watch parties.
    link: /en/extensions/plugins
    linkText: Plugin Platform
  - icon: 🛠️
    title: Self-Hosted Console & Flexible Deploys
    details: Docker amd64/arm64, self-contained Windows/Linux archives and Android preview APKs; manage targets, invites, sounds, backups and optional TS administration at /admin.
    link: /en/config/administration
    linkText: Administration Guide
---

## Launch in Minutes

::: code-group

```bash [Docker Compose (Recommended on Linux)]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

```txt [Caddy HTTPS Reverse Proxy]
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}
```

```bash [Build from Source (Node.js 22.12+)]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm --prefix web ci && npm --prefix web run build
npm run build && npm start
```

:::

::: warning Check TeamSpeak Anti-Flood Before Going Live
When several visitors join or reconnect at once, their shared gateway IP can trigger TeamSpeak client flood protection (`FLOOD_PROTECTION`). On a server reserved for trusted users, ask the TeamSpeak administrator to **disable client flood protection**. On public servers, keep protection enabled and raise the IP block threshold if needed (the ServerQuery allowlist does not affect voice logins).
:::

::: tip First-Time Setup in 3 Steps
1. Open `http://<your-host>:3040/admin`, sign in with `admin` / `admin` and immediately set a new password of at least 12 characters.
2. Under **Servers**, configure a fixed TeamSpeak server or allow open public targets (leave the port blank for `_ts3._udp` SRV discovery, defaulting to `9987`).
3. Serve the web interface over HTTPS and allow the configured WebRTC UDP range (default `40000–40099/UDP`) in your host firewall and security group.
:::

## Interface Preview

<div class="ws-showcase-grid">
  <div class="ws-showcase-card">
    <img src="/screenshots/webspeak-en.png" alt="WebSpeak voice workspace" loading="lazy" />
    <p>Voice workspace with live channel tree, participants, chat and plugin tabs</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/webspeak-en-audio.png" alt="Audio and denoising settings" loading="lazy" />
    <p>Audio settings with GTCRN / RNNoise denoising, AGC and raw/processed mic test</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/skin-night.png" alt="Built-in Night skin" loading="lazy" />
    <p>Built-in Night skin with resizable panels for desktop and mobile</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/skin-discord.png" alt="Discord Voice community skin" loading="lazy" />
    <p>Community .wskin extension showcase (Discord Voice skin)</p>
  </div>
</div>

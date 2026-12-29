<div align="center" id="readme-top">
  <img src="./assets/webspeak-banner.png" alt="WebSpeak" width="100%" />
  <p>
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/"><strong>📖 Online Docs</strong></a> &nbsp;·&nbsp;
    <a href="./README.zh-CN.md">简体中文</a> &nbsp;·&nbsp;
    <strong>English</strong> &nbsp;·&nbsp;
    <a href="./README.de.md">Deutsch</a> &nbsp;·&nbsp;
    <a href="./README.ru.md">Русский</a> &nbsp;·&nbsp;
    <a href="./README.ja.md">日本語</a>
  </p>
  <h1>WebSpeak · English</h1>
  <p><strong>Join TeamSpeak 3 or 6 directly from your browser.</strong></p>
  <p>
    <a href="../README.md">Project home</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/">Online Docs</a> ·
    <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest">Download latest</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/changelog">Full Changelog</a>
  </p>
</div>

> [!TIP]
> **Full deployment, HTTPS, WebRTC / Cloudflare Tunnel, screen sharing, relays, skins/plugins, troubleshooting and release history have moved to our documentation site:**
> 👉 **[Open the WebSpeak English Documentation Site →](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/)**

WebSpeak pairs a browser client with a self-hosted TeamSpeak 3 / 6 voice gateway. Visitors follow a link to talk, chat and share their screen with no client installation; operators manage targets, access policies, sounds, skins, plugins and backups at `/admin`.

- **Explore:** [Live Demo](#demo) · [Features](#features) · [Screenshots](#screenshots)
- **Operate:** [Deployment](#deployment) · [Administration](#administration) · [Advanced Settings](#advanced)
- **Extend & Help:** [Skins & Plugins](#extensions) · [Troubleshooting](#troubleshooting) · [Changelog](#changelog)

<a id="demo"></a>

## Live Demo

- [Shanghai · shanghai.webspeak.online](https://shanghai.webspeak.online)
- [Hong Kong · webspeak.online](https://webspeak.online)

<a id="features"></a>

## Features

| Capability | Highlights |
| --- | --- |
| **Realtime Voice & Denoising** | Opus, optional WebRTC + adaptive WebSocket fallback; local GTCRN / RNNoise denoising, automatic mic gain (AGC), A/B mic testing, background calls & per-speaker volume |
| **Channels & Messaging** | Live channel tree, TeamSpeak spacers, member states, channel/server/private chat, pokes, whispers & local chat history |
| **Cross-Platform Screen Sharing** | Browser-to-browser and native TeamSpeak 6 sharing; 1080p 60 FPS with automatic downscaling, default-on viewer relay & automatic gateway SFU fallback |
| **Identity & Connections** | Remembered identities, TS3 identity import/export, SRV & Nickname discovery, IPv4/IPv6 & invitation links (no Query credentials required for voice) |
| **Administration** | `/admin` console for targets, access policy, channel sounds, sessions, logs, backups & optional `/admin/ts-admin` management |
| **Extensions & Deployment** | Five protected built-in skins + GitHub skin/plugin stores; Docker `amd64/arm64`, Windows/Linux packages, distributed relays & Android preview APKs |

Compatibility & port reference: [Compatibility, Ports & Limits](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/config/compatibility).

<a id="screenshots"></a>

## Screenshots

![WebSpeak · Voice workspace](./screenshots/webspeak-en.png)

<details>
<summary>Show more screenshots & skins</summary>

| Welcome Page | Audio Controls |
| --- | --- |
| ![Welcome page](./screenshots/webspeak-en-home.png) | ![Audio controls](./screenshots/webspeak-en-audio.png) |

| Day Skin | Night Skin |
| --- | --- |
| ![Day skin](./screenshots/skin-day.png) | ![Night skin](./screenshots/skin-night.png) |

| ILLUSIA | KAAK |
| --- | --- |
| ![ILLUSIA](./screenshots/skin-illusia.png) | ![KAAK](./screenshots/skin-kaak.png) |

![Discord Voice community skin](./screenshots/skin-discord.png)

</details>

<a id="deployment"></a>

## Deployment & First-Time Setup

> [!IMPORTANT]
> **TeamSpeak Anti-Flood:** Multiple visitors sharing one gateway IP can trigger client flood protection. Ask the TS administrator to disable client flood protection on trusted servers, or raise the client Anti-Flood IP ban threshold on public servers (the ServerQuery allowlist does not apply to voice logins).

Quick start on a Linux Docker host:

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull && docker compose up -d
```

Open `http://<your-host>:3040/admin` (`admin` / `admin`), set a new 12+ character password and configure your TeamSpeak target. Use HTTPS in production and allow the WebRTC UDP range (default `40000–40099/UDP`). Upgrade with `docker compose pull && docker compose up -d`—**never run `docker compose down -v`**.

Detailed deployment guides:

- [5-Minute Quick Start & Method Comparison](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/getting-started)
- [Docker Compose, HTTPS Reverse Proxy & Backups](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/docker)
- [Windows / Linux Archives, Console Updates & Source Builds](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/release-and-source)
- [Android Preview Scope & Build Steps](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/android)

<a id="administration"></a>
<a id="advanced"></a>

## Administration & Advanced Configuration

- **[Administration & Optional TS Management](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/config/administration)** — Access modes, SRV/Nickname resolution, channel sounds (`/admin/sounds`), WebQuery/SSH/TCP management & environment variables
- **[WebRTC, Cloudflare Tunnel & TURN](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/config/webrtc-and-tunnel)** · **[Tunnel & coturn Rollout/Rollback Reference](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/reference/cloudflare-tunnel-voice)**
- **[Screen Sharing, Viewer Relay & SFU](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/config/screen-sharing)** — 1080p 60 FPS auto-downscaling, viewer relay, automatic SFU fallback & external ICE/TURN
- **[Denoising, AGC, Background Calls & Reconnect](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/config/audio-and-calls)** · **[Heartbeats & Close Codes](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/reference/heartbeat-and-reconnect)** · **[Denoise & AGC Spec](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/reference/microphone-processing)** · **[Background Calls](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/reference/background-calls)**
- **[Distributed Relay Mode](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/relay)** — Standalone relay deployment, HTTPS voice gateway (`:3041`) & ingress pairing

<a id="extensions"></a>

## Skins & Functional Plugins

- **Skins (`.wskin`):** [Overview](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/extensions/skins) · [Full Reference](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/reference/skin-development) · [Agent Skill](../.agents/skills/webspeak-skin-development/SKILL.md) · [Skin Catalog](https://github.com/Huddle-Up-Forge/webspeak-skins)
- **Functional Plugins (`.wplugin`):** [Overview](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/extensions/plugins) · [Full Reference](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/reference/plugin-development) · [Agent Skill](../.agents/skills/webspeak-plugin-development/SKILL.md) · [Plugin Catalog](https://github.com/Huddle-Up-Forge/webspeak-plugin)

<a id="troubleshooting"></a>

## Troubleshooting

Checklists for flood protection, WebRTC fallback / `NO_MEDIA_PATH`, local-address blocks, screen-share timeouts, CSP / WASM rules and `master.key` migration live in:
👉 **[FAQ & Troubleshooting](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/faq/)**

<a id="changelog"></a>
<a id="latest-release-notes"></a>

## Latest Release ([v0.3.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.7) · 2026-12-27)

- **Default-on viewer relay & automatic SFU fallback:** direct viewers relay to up to two peers (toggleable in the player), and WebRTC-enabled gateways automatically assist via SFU when peer paths fail (`WEBSPEAK_SCREEN_SFU=0` to disable).
- **1080p 60 FPS & adaptive downscaling:** selectable H.264 / VP8 / AV1 codecs with live route/FPS readouts and automatic quality reduction under sustained encoder load.
- **Voice & room refinements:** live transport switching in Voice Status, stronger microphone recovery, Cloudflare Tunnel improvements, server reordering and floating connection notices.

Full release history since `v0.1.3`: [Changelog](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/changelog).

<a id="contributors"></a>

## Community, Ecosystem & License

- **Community:** [GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [QQ Group `869500475`](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)
- **Related & Credits:** [NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot) (TeamSpeak 3/6 music bot) · [Ecosystem & Contributors](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/extensions/ecosystem)
- **License:** [AGPL-3.0-only](../LICENSE)

<p align="right"><a href="#readme-top">Back to top ↑</a></p>

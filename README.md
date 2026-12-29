<div align="center" id="readme-top">
  <img src="./docs/assets/webspeak-banner.png" alt="WebSpeak — TeamSpeak in your browser" width="100%" />

  <p>
    <strong>
      📖 Docs:
      <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/">简体中文</a> ·
      <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/">English</a> ·
      <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/">Deutsch</a> ·
      <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/">Русский</a> ·
      <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/">日本語</a>
    </strong>
  </p>

  <h1>WebSpeak</h1>
  <p>Join a TeamSpeak 3 or 6 server from your browser — no client install required.<br />打开浏览器，直接加入你的 TeamSpeak 3 / 6 语音频道。</p>

  <p>
    <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest"><img src="https://img.shields.io/github/v/release/EchoSixHIYA/WebSpeak-client-for-TeamSpeak?sort=semver&amp;display_name=tag&amp;style=flat-square&amp;color=0f766e" alt="Latest stable release" /></a>
    <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/ci.yml?branch=master&amp;style=flat-square&amp;label=CI" alt="CI status" /></a>
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/"><img src="https://img.shields.io/badge/docs-VitePress-0f766e?style=flat-square" alt="Online Documentation" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--only-0f766e?style=flat-square" alt="AGPL-3.0-only" /></a>
    <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/stargazers"><img src="https://img.shields.io/github/stars/EchoSixHIYA/WebSpeak-client-for-TeamSpeak?style=flat-square&amp;logo=github&amp;color=0f766e" alt="GitHub stars" /></a>
  </p>

  <p>
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/"><b>文档中心 · Docs</b></a> ·
    <a href="#live-demo">在线演示 · Demo</a> ·
    <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest">下载 · Download</a> ·
    <a href="#quick-start">快速部署 · Self-host</a> ·
    <a href="#extensions">扩展 · Extensions</a> ·
    <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues">反馈 · Issues</a>
  </p>
</div>

---

<a id="live-demo"></a>

## Overview & Live Demo

WebSpeak connects your browser to an existing **TeamSpeak 3 or 6** server through a self-hosted Node.js gateway—talk, chat, adjust per-speaker volume and share screens with zero client install and no Query credentials required for voice.

**Public demos:** [上海 · Shanghai (`shanghai.webspeak.online`)](https://shanghai.webspeak.online) · [香港 · Hong Kong (`webspeak.online`)](https://webspeak.online)

| Capability | Highlights |
| --- | --- |
| 🎙️ **Voice & Denoising** | Opus, optional WebRTC + adaptive WebSocket fallback, local GTCRN / RNNoise denoising, automatic mic gain (AGC), background calling & per-speaker volume |
| 🖥️ **Screen Sharing** | Browser-to-browser & native TeamSpeak 6 interop, 1080p 60 FPS with auto downscaling, default-on viewer relay & automatic gateway SFU fallback |
| 🌐 **Tunnel & Relays** | Cloudflare Tunnel-friendly signaling with direct-UDP-first media, external TURN fallback & built-in distributed relay nodes |
| 🎨 **Skins (`.wskin`)** | Five built-in skins (Day, Night, ILLUSIA, KAAK, Classic) + GitHub Skin Store with SHA-256 checks, CSS to bounded v4 Wasm surfaces |
| 🧩 **Plugins (`.wplugin`)** | API v2 / v3 isolated-origin apps with optional Node.js backends & shared workspace stage tabs |
| 🛠️ **Self-Hosting** | Docker `amd64/arm64`, self-contained Windows/Linux archives, Android preview APKs & `/admin` console (5 UI languages) |

![WebSpeak voice room with channels, participants and chat](./docs/screenshots/webspeak-en.png)

<details>
<summary>More skins & interface screenshots · 展开皮肤预览</summary>

| Day | Night |
| --- | --- |
| ![Day](./docs/screenshots/skin-day.png) | ![Night](./docs/screenshots/skin-night.png) |
| **ILLUSIA** | **KAAK** |
| ![ILLUSIA](./docs/screenshots/skin-illusia.png) | ![KAAK](./docs/screenshots/skin-kaak.png) |

[Discord Voice](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice) · Community skin

![Discord Voice](./docs/screenshots/skin-discord.png)

</details>

## [What's new in v0.3.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.7)

- **Automatic viewer relay & SFU fallback:** direct viewers assist up to two channel peers by default (toggleable in the player), and WebRTC-enabled gateways automatically fall back to SFU forwarding when peer paths fail (`WEBSPEAK_SCREEN_SFU=0` to disable).
- **1080p 60 FPS & adaptive quality:** live route/FPS display, selectable H.264 / VP8 / AV1 codecs and automatic one-step quality reduction under sustained encoder load.
- **Voice & room polish:** live transport switching in Voice Status, improved microphone recovery, server reordering, per-server pinned plugin shortcuts and floating connection notices.

Full release history: [中文更新日志](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/guide/changelog) · [English Changelog](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/changelog)

<a id="documentation"></a>
<a id="quick-start"></a>

## Documentation & Quick Start

> **All installation, HTTPS, WebRTC/Cloudflare Tunnel, screen sharing, relay, skin/plugin specs, engineering references and troubleshooting guides live on our 5-language documentation site:**
>
> 👉 **[简体中文](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/)** · **[English](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/)** · **[Deutsch](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/)** · **[Русский](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/)** · **[日本語](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/)**
>
> [Quick Start](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/getting-started) · [Docker & HTTPS](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/docker) · [Packages & Source](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/release-and-source) · [WebRTC & Tunnel](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/config/webrtc-and-tunnel) · [Screen Sharing](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/config/screen-sharing) · [Denoising & Calls](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/config/audio-and-calls) · [Relay Mode](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/relay) · [Engineering Reference](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/reference/cloudflare-tunnel-voice) · [FAQ](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/faq/)

**Quick Docker launch on Linux (`amd64` / `arm64`):**

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull && docker compose up -d
```

Open `http://127.0.0.1:3040/admin` (`admin` / `admin`), set a 12+ character password, configure your TeamSpeak target and serve over HTTPS. Windows/Linux prebuilt archives and Android preview APKs are available on [GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest).

> [!IMPORTANT]
> **TeamSpeak Anti-Flood** — Shared gateway IPs can trigger client flood protection when multiple users join together. Disable client flood protection on trusted servers, or raise the client Anti-Flood IP ban threshold on public servers.

**Repository READMEs by language:** [简体中文](./docs/README.zh-CN.md) · [English](./docs/README.en.md) · [Deutsch](./docs/README.de.md) · [Русский](./docs/README.ru.md) · [日本語](./docs/README.ja.md)

<a id="extensions"></a>

## Extensions & Ecosystem

| Extension | Documentation | Catalog & Agent Skill |
| --- | --- | --- |
| **Skins (`.wskin`)** | [Overview (EN)](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/extensions/skins) · [Full Reference (EN)](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/reference/skin-development) · [完整规格 (ZH)](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/reference/skin-development) | [webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) · [Skin Agent Skill](./.agents/skills/webspeak-skin-development/SKILL.md) |
| **Plugins (`.wplugin`)** | [Overview (EN)](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/extensions/plugins) · [Full Reference (EN)](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/reference/plugin-development) · [完整规格 (ZH)](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/reference/plugin-development) | [webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) · [Plugin Agent Skill](./.agents/skills/webspeak-plugin-development/SKILL.md) |

Local development requires Node.js `22.12+` (`npm ci --ignore-scripts && npm rebuild @discordjs/opus --foreground-scripts && npm --prefix web ci && npm run verify`). See the [Source & Development Guide](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/release-and-source).

## Community & Related Projects

- **Support:** [GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [QQ Group `869500475`](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)
- **Related Project:** [NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot) — Open-source self-hosted TeamSpeak 3 / 6 multi-source music bot with web console.

<details>
<summary>QQ group QR code · QQ 群二维码</summary>

<p align="center"><a href="http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475"><img src="./web/public/qq-group-qr.jpg" alt="WebSpeak QQ group 869500475" width="240" /></a></p>

</details>

<details>
<summary>Contributors & attribution · 贡献者致谢</summary>

Thanks to all [contributors](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/graphs/contributors), translators, testers and extension authors:

- [HoneyBBQ](https://github.com/HoneyBBQ) — Upstream [teamspeak-js (`@honeybbq/teamspeak`)](https://github.com/HoneyBBQ/teamspeak-js) SDK.
- [ph1gros](https://github.com/ph1gros) — Security findings and regression tests ([#48](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/48)) & TS3 version detection ([#46](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/46)).
- [LainHE](https://github.com/LainHE) — [Merged PRs #2, #8, #28, #31–#35, #37, #38, #40](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pulls?q=is%3Apr+is%3Amerged+author%3ALainHE) (error i18n, screen share, relays, trusted proxies & WebRTC cleanup).
- [TimmySheep](https://github.com/TimmySheep) — [Merged PRs #13, #15–#24](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pulls?q=is%3Apr+is%3Amerged+author%3ATimmySheep) (TS6 share discovery, mobile UX, PWA, chat history & audio states).
- [yichen11818](https://github.com/yichen11818) — Registered nickname targets ([#25](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/25)), KAAK reconnect ([#51](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/51)) and original Discord skin ([#27](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/27), [#52](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/52)).
- [Jh_Harry](https://github.com/JhHarry) — [Persona 3](https://github.com/JhHarry/webspeak-skin-persona3), [Persona 4](https://github.com/JhHarry/webspeak-skin-persona4) and [Persona 5](https://github.com/JhHarry/webspeak-skin-persona5) skins.
- [OddTurtleHead](https://github.com/OddTurtleHead) — Host chrome & recovery ([#57](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/57)), Classic ([#73](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/73)), channel sounds ([#74](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/74)), background voice ([#75](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/75)) and gateway recovery ([#77](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/77)).

</details>

<details>
<summary>Star History</summary>

<a href="https://star-history.com/#EchoSixHIYA/WebSpeak-client-for-TeamSpeak&amp;Date"><img src="https://api.star-history.com/svg?repos=EchoSixHIYA/WebSpeak-client-for-TeamSpeak&amp;type=Date" alt="WebSpeak star history" width="100%" /></a>

</details>

## License

[AGPL-3.0-only](./LICENSE). Third-party packages and artwork retain their respective licenses.

<p align="right"><a href="#readme-top">Back to top ↑</a></p>

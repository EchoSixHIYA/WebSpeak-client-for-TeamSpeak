<div align="center" id="readme-top">
  <img src="./docs/assets/webspeak-banner.png" alt="WebSpeak — TeamSpeak in your browser" width="100%" />

  <p>
    <strong><a href="./docs/README.zh-CN.md">简体中文</a> &nbsp; · &nbsp; <a href="./docs/README.en.md">English</a> &nbsp; · &nbsp; <a href="./docs/README.de.md">Deutsch</a> &nbsp; · &nbsp; <a href="./docs/README.ru.md">Русский</a> &nbsp; · &nbsp; <a href="./docs/README.ja.md">日本語</a></strong>
  </p>

  <h1>WebSpeak</h1>
  <p>Join a TeamSpeak 3 or 6 server from your browser.<br />打开浏览器，加入你的 TeamSpeak 语音频道。</p>
  <p>
    <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest"><img src="https://img.shields.io/github/v/release/EchoSixHIYA/WebSpeak-client-for-TeamSpeak?sort=semver&amp;display_name=tag&amp;style=flat-square&amp;color=0f766e" alt="Latest stable release" /></a>
    <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/actions/workflows/ci.yml"><img src="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/actions/workflows/ci.yml/badge.svg?branch=master" alt="Build and tests" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--only-0f766e?style=flat-square" alt="AGPL-3.0-only" /></a>
  </p>
  <p>
    <a href="#live-demo">Try it</a> · <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest">Download</a> · <a href="#quick-start">Self-host</a> · <a href="#documentation">Documentation</a> · <a href="#extensions">Extensions</a> · <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues">Issues</a>
  </p>
</div>

<a id="live-demo"></a>

## Join a voice room

Open an invite, choose a nickname and allow microphone access. WebSpeak connects your browser to an existing TeamSpeak server through a self-hosted gateway. You can switch channels, send messages, adjust each speaker’s volume and share your screen with supported clients.

**Try a public demo** &nbsp; [上海 · Shanghai](https://shanghai.webspeak.online) &nbsp;·&nbsp; [香港 · Hong Kong](https://webspeak.online)

![WebSpeak voice room with channels, participants and chat](./docs/screenshots/webspeak-en.png)

<details>
<summary>See the same voice workspace in different skins</summary>

| Day | Night |
| --- | --- |
| ![Day](./docs/screenshots/skin-day.png) | ![Night](./docs/screenshots/skin-night.png) |
| **ILLUSIA** | **KAAK** |
| ![ILLUSIA](./docs/screenshots/skin-illusia.png) | ![KAAK](./docs/screenshots/skin-kaak.png) |

[Discord Voice](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice) · Community skin

![Discord Voice](./docs/screenshots/skin-discord.png)

</details>

## [What’s new in 0.3.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.7)

- **Screen sharing** targets 1080p at 60 FPS by default. The player shows the active route and frame rate. Automatic quality adjustment can reduce encoding load without asking you to pick the window again.
- **Viewer relay is on by default.** Direct viewers can use their upload bandwidth to serve up to two others in the same channel. Turn it off with the people button in the player. The browser remembers your choice.
- **Voice calls** support transport selection during a call, better microphone recovery and smoother channel switching on mobile.

<a id="documentation"></a>

## Documentation

| Language | Get started | Run a server | Get help | What’s new |
| --- | --- | --- | --- | --- |
| **[简体中文](./docs/README.zh-CN.md)** | [使用指南](./docs/README.zh-CN.md#features) | [部署](./docs/README.zh-CN.md#deployment) | [常见问题](./docs/README.zh-CN.md#troubleshooting) | [更新日志](./docs/README.zh-CN.md#latest-release-notes) |
| **[English](./docs/README.en.md)** | [User guide](./docs/README.en.md#features) | [Deployment](./docs/README.en.md#deployment) | [Troubleshooting](./docs/README.en.md#troubleshooting) | [Release notes](./docs/README.en.md#latest-release-notes) |
| **[Deutsch](./docs/README.de.md)** | [Anleitung](./docs/README.de.md#features) | [Installation](./docs/README.de.md#deployment) | [Fehlerbehebung](./docs/README.de.md#troubleshooting) | [Änderungen](./docs/README.de.md#latest-release-notes) |
| **[Русский](./docs/README.ru.md)** | [Руководство](./docs/README.ru.md#features) | [Установка](./docs/README.ru.md#deployment) | [Помощь](./docs/README.ru.md#troubleshooting) | [История версий](./docs/README.ru.md#latest-release-notes) |
| **[日本語](./docs/README.ja.md)** | [使い方](./docs/README.ja.md#features) | [導入](./docs/README.ja.md#deployment) | [トラブル対処](./docs/README.ja.md#troubleshooting) | [更新履歴](./docs/README.ja.md#latest-release-notes) |

<a id="quick-start"></a>

## Host a gateway

WebSpeak uses an existing TeamSpeak server. Ordinary voice connections require no Query credentials.

> [!IMPORTANT]
> **TeamSpeak Anti-Flood** — When several users join or reconnect at once, their shared gateway IP can trigger flood protection. On a TeamSpeak server reserved for trusted users, ask the administrator to **disable client flood protection**. On public servers, keep protection enabled and raise the IP block threshold if needed.

| Platform | Installation | Updates |
| --- | --- | --- |
| Linux · amd64 / arm64 | [Docker Compose](./docker-compose.yml) with host networking | Pull and recreate the container with its data volume |
| Windows · x64 | [Windows ZIP](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) with Node.js included | Replace the application files while the service is stopped |
| Linux · x64 / ARM64 | [Linux archives](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) with Node.js included | Console updates on supported x64 packages, manual updates on ARM64 |
| Android | [Preview APKs](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) with an on-device gateway | [Android build and limitations](./mobile/README.md) |

### Linux with Docker Compose

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

1. Open [the local admin console](http://127.0.0.1:3040/admin) on the host. Sign in with `admin` / `admin` and set a new password of at least 12 characters before exposing the service.
2. Choose a fixed TeamSpeak server or allow visitors to enter a public address. Leave the voice port blank for SRV discovery. An explicit port such as `voice.example.org:12345` takes priority.
3. Serve the site over HTTPS. For WebRTC, allow the configured UDP range (default `40000–40099`). See [Tunnel and TURN setup](./docs/CLOUDFLARE_TUNNEL_VOICE.md) for restricted networks.
4. Open the public page or send a room invite. Visitors only need a browser.

**Upgrading Docker** · Back up the `webspeak-data` volume, then run `docker compose pull && docker compose up -d` from the same directory. Avoid `docker compose down -v` because it deletes that volume.

<details>
<summary>Voice, screen sharing and recovery guides</summary>

- [Background and lock-screen calling](./docs/EXPERIMENTAL_BACKGROUND_CALLS.md) covers desktop and mobile microphone behavior.
- [Microphone processing](./docs/MICROPHONE_DENOISE.md) covers browser processing, RNNoise and GTCRN.
- [WebRTC, screen sharing and relays](./docs/README.en.md#advanced) explains network configuration.
- [Gateway reconnection](./docs/HEARTBEAT_AND_RECONNECT.md) explains how a call recovers after a network interruption.

</details>

<a id="extensions"></a>

## Build an extension

| Package | What you can change | Resources |
| --- | --- | --- |
| `.wskin` | Appearance, layout, widgets and toolbar placement | [Guide](./docs/SKIN_DEVELOPMENT.md) · [Agent Skill](./.agents/skills/webspeak-skin-development/SKILL.md) · [Catalog](https://github.com/Huddle-Up-Forge/webspeak-skins) |
| `.wplugin` | Independent apps with a browser UI and an optional Node.js service | [Guide](./docs/PLUGIN_DEVELOPMENT.md) · [Agent Skill](./.agents/skills/webspeak-plugin-development/SKILL.md) · [Catalog](https://github.com/Huddle-Up-Forge/webspeak-plugin) |

Install packages under `/admin/skins` or `/admin/plugins`. Review plugin code and dependencies before enabling a backend. It runs with the operating system permissions of the WebSpeak service account.

### Try an app in a voice room

1. In `/admin/plugins`, install a package from the store. Check the repository and requested capabilities, fill in any required settings and choose the scope. Mark the plugin as trusted and enable it. Repeat the review after each plugin update.
2. Join a room within that scope and open the app library. Select an app to open it, or pin it for quick access. Apps that request audio control or chat sending through API v3 ask for your approval when opened.
3. Switch back to the room using the tab bar. Close the app tab to end its session. Reopening an app that requests those controls prompts for approval again.

Skin authors can try the [Stage Surface example](./docs/examples/stage-surface/) to see how a custom skin places the tab bar and the active app in separate parts of the workspace.

## Contribute

For local development, install Node.js 22.12 or later and the build tools for native dependencies. Run these commands from the repository root.

```bash
npm ci
npm --prefix web ci
npm run verify
```

[Report a bug](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) with the WebSpeak version, platform and steps to reproduce. Remove credentials, identity files and invite tokens from logs before sharing.

### Community

[GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [QQ group `869500475`](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)

<details>
<summary>QQ group QR code</summary>

<p align="center"><a href="http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475"><img src="./web/public/qq-group-qr.jpg" alt="WebSpeak QQ group 869500475" width="260" /></a></p>

</details>

[Related project · NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot) brings music playback and a web console to TeamSpeak 3 and 6.

### Contributors

Thanks to the [contributors](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/graphs/contributors), translators, testers and skin creators who maintain WebSpeak.

<details>
<summary>Protocol, code and skin credits</summary>

- [HoneyBBQ](https://github.com/HoneyBBQ) — Author of the upstream [teamspeak-js (`@honeybbq/teamspeak`)](https://github.com/HoneyBBQ/teamspeak-js) SDK, which provides the TeamSpeak protocol client used by WebSpeak.
- [ph1gros](https://github.com/ph1gros) — [PR #48](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/48) reported security issues and supplied proposed fixes and regression tests for open-target IPv6 validation, admin authentication/sessions, proxy-aware limits and PCM uplink boundaries. WebSpeak reimplemented the fixes on `dev`. [PR #46](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/46) covered TS3 version detection and compatibility.
- [LainHE](https://github.com/LainHE) — [merged PRs #2, #8, #28, #31–#35, #37, #38 and #40](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pulls?q=is%3Apr+is%3Amerged+author%3ALainHE), covering browser error translations, scaling and home layout, screen-share bitrate and viewer avatars, relay target validation and recovery, trusted proxy handling, connection-failure propagation, audio fault reporting, and WebRTC failure cleanup.
- [TimmySheep](https://github.com/TimmySheep) — [merged PRs #13 and #15–#24](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pulls?q=is%3Apr+is%3Amerged+author%3ATimmySheep), covering existing TS6 share discovery, share aspect ratio, mobile voice/wake/skin-menu behavior, identity channel options, PWA/theme work, chat history, member audio states, and microphone permission.
- [yichen11818](https://github.com/yichen11818) — [PR #25](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/25) added registered TeamSpeak nickname connections and preserved nickname targets. [PR #51](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/51) improved KAAK workspace retention and reconnection after the first connection. [PR #27](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/27) and [PR #52](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/52) supplied the original Discord skin design and implementation (commit author **yumi**), later adapted by the WebSpeak project into an [independently distributed `.wskin` skin](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice).
- [Jh_Harry](https://github.com/JhHarry) — Styles, build scripts and packages for [Persona 3](https://github.com/JhHarry/webspeak-skin-persona3), [Persona 4](https://github.com/JhHarry/webspeak-skin-persona4) and [Persona 5](https://github.com/JhHarry/webspeak-skin-persona5).
- [OddTurtleHead](https://github.com/OddTurtleHead) — [Skin controls, recovery and examples](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/57), [Classic](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/73), [channel sounds](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/74), [background voice](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/75) and [gateway recovery](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/77).

</details>

<details>
<summary>Star History</summary>

<a href="https://star-history.com/#EchoSixHIYA/WebSpeak-client-for-TeamSpeak&amp;Date"><img src="https://api.star-history.com/svg?repos=EchoSixHIYA/WebSpeak-client-for-TeamSpeak&amp;type=Date" alt="WebSpeak star history" width="100%" /></a>

</details>

## License

[AGPL-3.0-only](./LICENSE). Third-party packages and artwork retain their respective licenses.

<p align="right"><a href="#readme-top">Back to top ↑</a></p>

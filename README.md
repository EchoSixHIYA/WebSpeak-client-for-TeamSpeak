<div align="center" id="readme-top">
  <img src="./docs/assets/webspeak-banner.png" alt="WebSpeak — TeamSpeak in your browser" width="100%" />

  <h1>WebSpeak</h1>
  <p>Voice, chat and screen sharing for TeamSpeak 3 and 6, right in your browser.<br />
  打开浏览器，加入 TeamSpeak 3 或 6 服务器，语音、聊天和共享屏幕。</p>

  <p>
    <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest"><img src="https://img.shields.io/github/v/release/EchoSixHIYA/WebSpeak-client-for-TeamSpeak?sort=semver&amp;display_name=tag&amp;style=flat-square&amp;color=0f766e" alt="Latest stable release" /></a>
    <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/ci.yml?branch=master&amp;style=flat-square&amp;label=CI" alt="CI status" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--only-0f766e?style=flat-square" alt="AGPL-3.0-only" /></a>
  </p>

  <a id="documentation"></a>
  <p>
    <strong>Documentation · 在线文档</strong><br />
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/">简体中文</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/">English</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/de/">Deutsch</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/">Русский</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/">日本語</a>
  </p>
</div>

<a id="live-demo"></a>

**Try WebSpeak** on the [Shanghai](https://shanghai.webspeak.online/) or [Hong Kong](https://webspeak.online/) demo. If you already have an invitation, open it, pick a nickname and [join your first call](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/join-a-call).

![WebSpeak voice room with channels, participants and chat](./docs/screenshots/webspeak-en.png)

<details>
<summary>More skins & interface screenshots · 展开皮肤预览</summary>

| Day mode Pro · 日间模式Pro | Night mode Pro · 夜间模式Pro |
| --- | --- |
| ![Day mode Pro](./docs/screenshots/webspeak-en.png) | ![Night mode Pro](./docs/screenshots/webspeak-en-night.png) |
| **Day** | **Night** |
| ![Day](./docs/screenshots/skin-day.png) | ![Night](./docs/screenshots/skin-night.png) |
| **ILLUSIA** | **KAAK** |
| ![ILLUSIA](./docs/screenshots/skin-illusia.png) | ![KAAK](./docs/screenshots/skin-kaak.png) |
| **Classic** | **[Discord Voice](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice)** · Community skin |
| ![Classic](./docs/screenshots/skin-classic.png) | ![Discord Voice](./docs/screenshots/skin-discord.png) |

</details>

<a id="quick-start"></a>

## Host your own gateway

WebSpeak connects browsers to an existing TeamSpeak server. Voice calls work without ServerQuery credentials. The gateway handles invitations and access rules. Each member can adjust microphone processing and individual speaker volumes.

Follow the [setup guide](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/getting-started) for Docker on Linux or download a [Windows or Linux package](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest). Change the initial admin password before publishing your site over HTTPS.

For the [Cloudflare Pages template](./deploy/split-web/README.md#cloudflare-pages) or other static hosts, see [Split web deployment · 前后端分离部署](./deploy/split-web/README.md).

> [!IMPORTANT]
> TeamSpeak sees users of one gateway under a shared IP. On a trusted private server, disable client Anti-Flood if simultaneous joins trigger blocks. On a public server, keep protection enabled and [adjust the IP threshold](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/faq/#connection) as needed.

<a id="extensions"></a>

## Customize WebSpeak

| Extension | Developer guide | Workshop | Agent skill |
| --- | --- | --- | --- |
| Skins (`.wskin`) | [Style the interface](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/reference/skin-development) | [Skin catalog](https://github.com/Huddle-Up-Forge/webspeak-skins) | [Skin skill](./.agents/skills/webspeak-skin-development/SKILL.md) |
| Plugins (`.wplugin`) | [Build an app](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/reference/plugin-development) | [Plugin catalog](https://github.com/Huddle-Up-Forge/webspeak-plugin) | [Plugin skill](./.agents/skills/webspeak-plugin-development/SKILL.md) |

## Community

[GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [QQ Group `869500475`](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)

For a self-hosted TeamSpeak music bot, see [NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot).

<details>
<summary>QQ group QR code · QQ 群二维码</summary>

<p align="center"><a href="http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475"><img src="./web/public/qq-group-qr.jpg" alt="WebSpeak QQ group 869500475" width="240" /></a></p>

</details>

<details>
<summary>Contributors & attribution · 贡献者致谢</summary>

Thanks to all [contributors](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/graphs/contributors), translators, testers and extension authors.

- [HoneyBBQ](https://github.com/HoneyBBQ) — Upstream [teamspeak-js (`@honeybbq/teamspeak`)](https://github.com/HoneyBBQ/teamspeak-js) SDK.
- [ph1gros](https://github.com/ph1gros) — Security findings and regression tests ([#48](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/48)) & TS3 version detection ([#46](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/46)).
- [LainHE](https://github.com/LainHE) — [Merged PRs #2, #8, #28, #31–#35, #37, #38, #40](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pulls?q=is%3Apr+is%3Amerged+author%3ALainHE) (error i18n, screen share, relays, trusted proxies & WebRTC cleanup).
- [TimmySheep](https://github.com/TimmySheep) — [Merged PRs #13, #15–#24](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pulls?q=is%3Apr+is%3Amerged+author%3ATimmySheep) (TS6 share discovery, mobile UX, PWA, chat history & audio states).
- [yichen11818](https://github.com/yichen11818) — Registered nickname targets ([#25](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/25)), KAAK reconnect ([#51](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/51)) and original Discord skin ([#27](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/27), [#52](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/52)).
- [Jh_Harry](https://github.com/JhHarry) — [Persona 3](https://github.com/JhHarry/webspeak-skin-persona3), [Persona 4](https://github.com/JhHarry/webspeak-skin-persona4) and [Persona 5](https://github.com/JhHarry/webspeak-skin-persona5) skins.
- [OddTurtleHead](https://github.com/OddTurtleHead) — Host chrome & recovery ([#57](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/57)), Classic ([#73](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/73)), channel sounds ([#74](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/74)), background voice ([#75](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/75)), gateway recovery ([#77](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/77)), adaptive audio mixing ([#90](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/90)), voice activation ([#94](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/94)) and the design behind the Pro skins ([#95](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/95)).

</details>

<details>
<summary>Star History</summary>

<a href="https://star-history.com/#EchoSixHIYA/WebSpeak-client-for-TeamSpeak&amp;Date"><img src="https://api.star-history.com/svg?repos=EchoSixHIYA/WebSpeak-client-for-TeamSpeak&amp;type=Date" alt="WebSpeak star history" width="100%" /></a>

</details>

## License

[AGPL-3.0-only](./LICENSE). Third-party packages and artwork retain their respective licenses.

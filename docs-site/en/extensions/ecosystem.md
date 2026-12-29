# Ecosystem & Related Projects

WebSpeak's open `.wskin` and `.wplugin` contracts—paired with first-class Agent Skills—make it straightforward to build, validate and distribute community extensions alongside complementary TeamSpeak tools.

## Official Distribution Catalogs & Agent Skills

| Extension Type | Catalog Repository | Guide | Agent Skill |
| --- | --- | --- | --- |
| **Skin Packages (`.wskin`)** | [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) | [Skins Guide](/en/extensions/skins) · [Full Spec](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/SKIN_DEVELOPMENT.md) | [Skin Development Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md) |
| **Functional Plugins (`.wplugin`)** | [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) | [Plugins Guide](/en/extensions/plugins) · [Full Spec](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/PLUGIN_DEVELOPMENT.md) | [Plugin Development Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md) |

When developing with the official Agent Skills, the coding agent handles building, verification, publishing immutable packages with SHA-256 integrity metadata in your independent repository, and opening a clean catalog PR for maintainer review.

## Community Highlights

- **Discord Voice Skin**: [Huddle-Up-Forge/webspeak-skin-discord-voice](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice) (independently distributed `.wskin` package)
- **Persona Skin Series**: [Persona 3](https://github.com/JhHarry/webspeak-skin-persona3), [Persona 4](https://github.com/JhHarry/webspeak-skin-persona4) and [Persona 5](https://github.com/JhHarry/webspeak-skin-persona5) created by [Jh_Harry](https://github.com/JhHarry)
- **Functional Apps**: P2P File Transfer, Watch Together and the TSMusicBot embedded console (installable from `/admin/plugins` with built-in configuration forms)

## Related Projects

### NeteaseTSBot (Multi-Source TeamSpeak 3 / 6 Music Bot)

- **GitHub**: [yichen11818/NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot)
- **Documentation**: [yichen11818.github.io/NeteaseTSBot/en/](https://yichen11818.github.io/NeteaseTSBot/en/)

An open-source self-hosted TeamSpeak 3 / 6 (and optional Discord) music bot supporting NetEase Cloud Music, QQ Music, Kugou, Bilibili, YouTube (`yt-dlp`), Jellyfin and full-screen synchronized lyrics—ideal for running alongside WebSpeak or embedding as a workspace plugin.

## Community & Support

- **GitHub Issues**: [Report bugs or request features](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) (strip credentials, identity files and invite tokens from logs before sharing)
- **QQ Group**: `869500475` ([Join link](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475))
- **Telegram**: [Join Telegram group](https://t.me/+8qShpTcuN9A3MWY9)

## Contributors & Attribution

Thank you to all [contributors](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/graphs/contributors), translators, testers and extension authors:

- **[HoneyBBQ](https://github.com/HoneyBBQ)** — Author of upstream [teamspeak-js (`@honeybbq/teamspeak`)](https://github.com/HoneyBBQ/teamspeak-js) providing the TeamSpeak protocol client.
- **[ph1gros](https://github.com/ph1gros)** — Security review and test cases for open-target IPv6 validation, admin auth, rate limits and PCM bounds (#48), plus TS3 version detection (#46).
- **[LainHE](https://github.com/LainHE)** — Error localization, screen-share bitrate/avatars, relay target checks & recovery, trusted proxies and WebRTC cleanup across a dozen merged PRs.
- **[TimmySheep](https://github.com/TimmySheep)** — Existing TS6 screen-share discovery, mobile UX, PWA/theming, chat history and member audio state improvements.
- **[yichen11818](https://github.com/yichen11818)** — Registered TeamSpeak nickname resolution (#25), KAAK workspace retention/reconnect (#51) and original Discord skin design & implementation (#27 / #52).
- **[Jh_Harry](https://github.com/JhHarry)** — Styles, build scripts and packaging for the Persona 3 / 4 / 5 skins.
- **[OddTurtleHead](https://github.com/OddTurtleHead)** — Host chrome & protected recovery controls (#57), Classic skin (#73), channel sounds (#74), desktop background voice (#75) and gateway recovery (#77).

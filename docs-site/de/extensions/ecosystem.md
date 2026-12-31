# Erweiterungskataloge und Community-Projekte

Mit [Skins](/de/extensions/skins) änderst du die Oberfläche, mit [Plugins](/de/extensions/plugins) fügst du Apps hinzu. Hier findest du Kataloge, Community-Projekte und Kontaktmöglichkeiten.

## Offizielle Verteilungskataloge & Agent Skills

| Erweiterungstyp | Katalog-Repository | Leitfaden | Agent Skill |
| --- | --- | --- | --- |
| **Skin-Pakete (`.wskin`)** | [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) | [Skins auswählen und verwalten](/de/extensions/skins) · [Referenz zur Skin-Entwicklung](/de/reference/skin-development) | [Skin-Entwicklungs-Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md) |
| **Funktionale Plugins (`.wplugin`)** | [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) | [Plugins installieren und einrichten](/de/extensions/plugins) · [Referenz zur Plugin-Entwicklung](/de/reference/plugin-development) | [Plugin-Entwicklungs-Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md) |

Bei der Entwicklung mit den offiziellen Agent Skills übernimmt der Coding-Agent Paketbau, Validierung, Veröffentlichung unveränderlicher Pakete samt SHA-256-Integritätsmetadaten im eigenen Repository sowie das Erstellen eines sauberen Katalog-PRs für das Maintainer-Review.

## Community-Highlights

- **Discord-Voice-Skin**: [Huddle-Up-Forge/webspeak-skin-discord-voice](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice) (eigenständig verteiltes `.wskin`-Paket)
- **Persona-Skin-Reihe**: [Persona 3](https://github.com/JhHarry/webspeak-skin-persona3), [Persona 4](https://github.com/JhHarry/webspeak-skin-persona4) und [Persona 5](https://github.com/JhHarry/webspeak-skin-persona5) von [Jh_Harry](https://github.com/JhHarry)
- **Funktionale Apps**: P2P-Dateitransfer, gemeinsames Anschauen und die eingebettete TSMusicBot-Konsole (direkt über `/admin/plugins` mit integrierten Konfigurationsformularen installierbar)

## Verwandte Projekte

### NeteaseTSBot (Multi-Quellen-Musikbot für TeamSpeak 3 / 6)

- **GitHub**: [yichen11818/NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot)
- **Dokumentation**: [yichen11818.github.io/NeteaseTSBot/en/](https://yichen11818.github.io/NeteaseTSBot/en/)

Ein selbst gehosteter Open-Source-Musikbot für TeamSpeak 3 / 6 (und optional Discord) mit Unterstützung für NetEase Cloud Music, QQ Music, Kugou, Bilibili, YouTube (`yt-dlp`), Jellyfin sowie synchronisierte Vollbild-Songtexte – ideal neben WebSpeak oder eingebettet als Arbeitsbereichs-Plugin.

## Community & Support

- **GitHub Issues**: [Fehler melden oder Funktionen vorschlagen](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) (vor dem Teilen Zugangsdaten, Identitätsdateien und Einladungstokens aus Logs entfernen)
- **QQ-Gruppe**: `869500475` ([Beitrittslink](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475))
- **Telegram**: [Telegram-Gruppe beitreten](https://t.me/+8qShpTcuN9A3MWY9)

## Mitwirkende & Danksagung

Vielen Dank an alle [Mitwirkenden](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/graphs/contributors), Übersetzer, Tester und Erweiterungsautoren:

- **[HoneyBBQ](https://github.com/HoneyBBQ)** — Autor des Upstream-Projekts [teamspeak-js (`@honeybbq/teamspeak`)](https://github.com/HoneyBBQ/teamspeak-js), das den TeamSpeak-Protokollclient bereitstellt.
- **[ph1gros](https://github.com/ph1gros)** — Sicherheitsreview und Testfälle für IPv6-Validierung offener Ziele, Admin-Authentifizierung, Ratenlimits und PCM-Grenzen (#48) sowie TS3-Versionserkennung (#46).
- **[LainHE](https://github.com/LainHE)** — Fehlerlokalisierung, Bildschirmfreigabe-Bitrate/Avatare, Relay-Zielprüfungen & Wiederherstellung, vertrauenswürdige Proxys und WebRTC-Bereinigung in rund einem Dutzend gemergter PRs.
- **[TimmySheep](https://github.com/TimmySheep)** — Erkennung bestehender TS6-Bildschirmfreigaben, mobile UX, PWA/Theming, Chatverlauf und Verbesserungen am Mitglieds-Audiostatus.
- **[yichen11818](https://github.com/yichen11818)** — Auflösung registrierter TeamSpeak-Nicknamen (#25), KAAK-Arbeitsbereichs-Beibehaltung/Wiederverbindung (#51) sowie ursprüngliches Design & Umsetzung des Discord-Skins (#27 / #52).
- **[Jh_Harry](https://github.com/JhHarry)** — Styles, Build-Skripte und Paketierung der Persona-3-/-4-/-5-Skins.
- **[OddTurtleHead](https://github.com/OddTurtleHead)** — Host-Chrome & geschützte Wiederherstellungs-Bedienelemente (#57), Classic-Skin (#73), Kanaltöne (#74), Desktop-Hintergrundsprache (#75) und Gateway-Wiederherstellung (#77).

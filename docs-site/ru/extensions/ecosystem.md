# Экосистема и связанные проекты

Открытые контракты WebSpeak для `.wskin` и `.wplugin` — в паре с официальными Agent Skills — позволяют удобно разрабатывать, проверять и распространять расширения сообщества наряду со смежными инструментами для TeamSpeak.

## Официальные каталоги распространения и Agent Skills

| Тип расширения | Репозиторий каталога | Руководство | Agent Skill |
| --- | --- | --- | --- |
| **Пакеты скинов (`.wskin`)** | [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) | [Обзор скинов](/ru/extensions/skins) · [Полный справочник](/ru/reference/skin-development) | [Skin Development Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md) |
| **Функциональные плагины (`.wplugin`)** | [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) | [Обзор плагинов](/ru/extensions/plugins) · [Полный справочник](/ru/reference/plugin-development) | [Plugin Development Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md) |

При разработке с использованием официальных Agent Skills агент-разработчик берёт на себя сборку, проверку, публикацию неизменяемых пакетов с метаданными целостности SHA-256 в вашем независимом репозитории и подготовку аккуратного PR в каталог на ревью мейнтейнерам.

## Проекты сообщества

- **Скин Discord Voice**: [Huddle-Up-Forge/webspeak-skin-discord-voice](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice) (независимо распространяемый пакет `.wskin`)
- **Серия скинов Persona**: [Persona 3](https://github.com/JhHarry/webspeak-skin-persona3), [Persona 4](https://github.com/JhHarry/webspeak-skin-persona4) и [Persona 5](https://github.com/JhHarry/webspeak-skin-persona5), созданные [Jh_Harry](https://github.com/JhHarry)
- **Функциональные приложения**: P2P-передача файлов, Совместный просмотр и встроенная консоль TSMusicBot (устанавливаются из `/admin/plugins` со встроенными формами настройки)

## Связанные проекты

### NeteaseTSBot (многоисточниковый музыкальный бот для TeamSpeak 3 / 6)

- **GitHub**: [yichen11818/NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot)
- **Документация**: [yichen11818.github.io/NeteaseTSBot/en/](https://yichen11818.github.io/NeteaseTSBot/en/)

Самостоятельно размещаемый музыкальный бот с открытым исходным кодом для TeamSpeak 3 / 6 (и опционально Discord), поддерживающий NetEase Cloud Music, QQ Music, Kugou, Bilibili, YouTube (`yt-dlp`), Jellyfin и полноэкранные синхронизированные тексты песен — отлично подходит для совместного запуска с WebSpeak или встраивания в качестве плагина рабочей области.

## Сообщество и поддержка

- **GitHub Issues**: [Сообщить об ошибке или предложить функцию](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) (перед отправкой удалите из логов учётные данные, файлы идентичности и токены приглашений)
- **Группа QQ**: `869500475` ([Ссылка для входа](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475))
- **Telegram**: [Присоединиться к группе Telegram](https://t.me/+8qShpTcuN9A3MWY9)

## Участники и благодарности

Спасибо всем [участникам](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/graphs/contributors), переводчикам, тестировщикам и авторам расширений:

- **[HoneyBBQ](https://github.com/HoneyBBQ)** — автор upstream [teamspeak-js (`@honeybbq/teamspeak`)](https://github.com/HoneyBBQ/teamspeak-js), обеспечивающего клиент протокола TeamSpeak.
- **[ph1gros](https://github.com/ph1gros)** — аудит безопасности и тесты для проверки IPv6 открытых целей, аутентификации администратора, лимитов запросов и границ PCM (#48), а также определения версий TS3 (#46).
- **[LainHE](https://github.com/LainHE)** — локализация ошибок, битрейт и аватары демонстрации экрана, проверки целей и восстановление ретрансляторов, доверенные прокси и очистка WebRTC в десятке принятых PR.
- **[TimmySheep](https://github.com/TimmySheep)** — обнаружение существующих трансляций TS6, мобильный UX, PWA/темизация, история чата и улучшения состояния звука участников.
- **[yichen11818](https://github.com/yichen11818)** — разрешение зарегистрированных псевдонимов TeamSpeak (#25), сохранение и переподключение рабочей области KAAK (#51), а также исходный дизайн и реализация скина Discord (#27 / #52).
- **[Jh_Harry](https://github.com/JhHarry)** — стили, скрипты сборки и упаковка скинов Persona 3 / 4 / 5.
- **[OddTurtleHead](https://github.com/OddTurtleHead)** — оформление оболочки хоста и защищённые элементы восстановления (#57), скин Classic (#73), звуки каналов (#74), фоновый голос на компьютере (#75) и восстановление шлюза (#77).

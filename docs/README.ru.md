<div align="center" id="readme-top">
  <img src="./assets/webspeak-banner.png" alt="WebSpeak" width="100%" />
  <p>
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/"><strong>📖 Онлайн-документация</strong></a> &nbsp;·&nbsp;
    <a href="./README.zh-CN.md">简体中文</a> &nbsp;·&nbsp;
    <a href="./README.en.md">English</a> &nbsp;·&nbsp;
    <a href="./README.de.md">Deutsch</a> &nbsp;·&nbsp;
    <strong>Русский</strong> &nbsp;·&nbsp;
    <a href="./README.ja.md">日本語</a>
  </p>
  <h1>WebSpeak · Русский</h1>
  <p><strong>Подключайтесь к TeamSpeak 3 или 6 прямо из браузера.</strong></p>
  <p>
    <a href="../README.md">Главная страница</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/">Онлайн-документация</a> ·
    <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest">Скачать релиз</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/guide/changelog">История версий</a>
  </p>
</div>

> [!TIP]
> **Все полные руководства по развёртыванию, HTTPS, WebRTC / Cloudflare Tunnel, демонстрации экрана, ретрансляции, скинам, плагинам, техническим спецификациям и диагностике перенесены на сайт документации:**
> 👉 **[Открыть русскую документацию WebSpeak →](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/)**

WebSpeak объединяет веб-клиент и самостоятельный голосовой шлюз для TeamSpeak 3 / 6. Гости переходят по ссылке, чтобы говорить, писать в чат и делиться экраном без установки клиента; администратор управляет серверами, доступом, звуками, скинами, плагинами и резервными копиями в `/admin`.

- **Обзор:** [Онлайн-демо](#demo) · [Возможности](#features) · [Скриншоты](#screenshots)
- **Эксплуатация:** [Развёртывание](#deployment) · [Управление](#administration) · [Расширенные настройки](#advanced)
- **Расширения и помощь:** [Скины и плагины](#extensions) · [Решение проблем](#troubleshooting) · [История изменений](#changelog)

<a id="demo"></a>

## Онлайн-демо

- [Шанхай · shanghai.webspeak.online](https://shanghai.webspeak.online)
- [Гонконг · webspeak.online](https://webspeak.online)

<a id="features"></a>

## Возможности

| Раздел | Основные функции |
| --- | --- |
| **Голос и шумоподавление** | Opus, опциональный WebRTC + адаптивный WebSocket-резерв; локальное шумоподавление GTCRN / RNNoise, автоусиление микрофона (AGC), A/B-тест, фоновые звонки и громкость каждого участника |
| **Каналы и чат** | Живое дерево каналов, разделители TeamSpeak, статусы участников, чат канала/сервера/ЛС, poke, шёпот и локальная история |
| **Кроссплатформенная демонстрация экрана** | Между браузерами и нативным TeamSpeak 6; 1080p 60 FPS с автоснижением, ретрансляция зрителей по умолчанию и автоматический резерв SFU на шлюзе |
| **Идентичность и подключения** | Сохранение идентичности, импорт/экспорт TS3, SRV и Nickname, IPv4/IPv6 и ссылки-приглашения (учётные данные Query для голоса не требуются) |
| **Администрирование** | Панель `/admin` для целей, доступа, звуков каналов, сессий, логов, бэкапов и опционального `/admin/ts-admin` |
| **Расширения и установка** | 5 защищённых встроенных скинов + GitHub-каталоги скинов/плагинов; Docker `amd64/arm64`, архивы Windows/Linux, ретрансляторы и Android APK (предпросмотр) |

Совместимость и порты: [Совместимость, порты и ограничения](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/config/compatibility).

<a id="screenshots"></a>

## Скриншоты

![WebSpeak · Голосовое пространство](./screenshots/webspeak-ru.png)

<details>
<summary>Показать больше скриншотов и скинов</summary>

| Главная | Настройки аудио |
| --- | --- |
| ![Главная](./screenshots/webspeak-ru-home.png) | ![Настройки аудио](./screenshots/webspeak-ru-audio.png) |

| Дневной скин | Ночной скин |
| --- | --- |
| ![Дневной скин](./screenshots/skin-day.png) | ![Ночной скин](./screenshots/skin-night.png) |

| ILLUSIA | KAAK |
| --- | --- |
| ![ILLUSIA](./screenshots/skin-illusia.png) | ![KAAK](./screenshots/skin-kaak.png) |

![Скин сообщества Discord Voice](./screenshots/skin-discord.png)

</details>

<a id="deployment"></a>

## Развёртывание и первичная настройка

> [!IMPORTANT]
> **TeamSpeak Anti-Flood:** При одновременном входе или переподключении нескольких пользователей общий IP шлюза может вызвать срабатывание защиты от флуда. На доверенных серверах отключите клиентский Anti-Flood; на публичных серверах увеличьте порог блокировки IP (белый список ServerQuery на голосовые подключения не влияет).

Быстрый запуск на Linux-хосте с Docker:

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull && docker compose up -d
```

Откройте `http://<ваш-хост>:3040/admin` (`admin` / `admin`), задайте пароль не короче 12 символов и укажите целевой сервер TeamSpeak. Для публичного доступа используйте HTTPS и откройте диапазон UDP для WebRTC (`40000–40099/UDP`). Обновляйте командой `docker compose pull && docker compose up -d` — **никогда не выполняйте `docker compose down -v`**.

Подробные руководства:

- [Быстрый старт за 5 минут и выбор способа установки](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/guide/getting-started)
- [Docker Compose, HTTPS-прокси и резервное копирование](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/guide/docker)
- [Пакеты Windows/Linux, обновления в консоли и сборка из исходников](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/guide/release-and-source)
- [Предпросмотр Android и сборка](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/guide/android)

<a id="administration"></a>
<a id="advanced"></a>

## Управление и расширенные настройки

- **[Администрирование и опциональный TS Admin](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/config/administration)** — режимы доступа, SRV/Nickname, звуки каналов (`/admin/sounds`), WebQuery/SSH/TCP и переменные окружения
- **[WebRTC, Cloudflare Tunnel и TURN](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/config/webrtc-and-tunnel)** · **[Полный справочник Tunnel и coturn](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/reference/cloudflare-tunnel-voice)**
- **[Демонстрация экрана, ретрансляция зрителей и SFU](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/config/screen-sharing)**
- **[Шумоподавление, AGC, фоновые звонки и реконнект](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/config/audio-and-calls)** · **[Справочник Heartbeat](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/reference/heartbeat-and-reconnect)** · **[Спецификация Denoise и AGC](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/reference/microphone-processing)**
- **[Распределённый режим ретранслятора](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/guide/relay)**

<a id="extensions"></a>

## Скины и функциональные плагины

- **Скины (`.wskin`):** [Обзор](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/extensions/skins) · [Полный справочник](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/reference/skin-development) · [Agent Skill](../.agents/skills/webspeak-skin-development/SKILL.md) · [Каталог скинов](https://github.com/Huddle-Up-Forge/webspeak-skins)
- **Плагины (`.wplugin`):** [Обзор](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/extensions/plugins) · [Полный справочник](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/reference/plugin-development) · [Agent Skill](../.agents/skills/webspeak-plugin-development/SKILL.md) · [Каталог плагинов](https://github.com/Huddle-Up-Forge/webspeak-plugin)

<a id="troubleshooting"></a>

## Решение проблем

Чек-листы для `FLOOD_PROTECTION`, отката WebRTC / `NO_MEDIA_PATH`, блокировки локальных адресов, демонстрации экрана, CSP/WASM и переноса `master.key`:
👉 **[Частые вопросы и диагностика (FAQ)](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/faq/)**

<a id="changelog"></a>
<a id="latest-release-notes"></a>

## Последний релиз ([v0.3.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.7) · 2026-12-27)

- **Ретрансляция зрителей по умолчанию и автоматический SFU-резерв:** прямые зрители помогают ретранслировать поток до 2 участникам канала (можно отключить в плеере), а шлюзы с WebRTC автоматически включают SFU при сбое P2P (`WEBSPEAK_SCREEN_SFU=0` для отключения).
- **1080p 60 FPS и автоснижение качества:** выбор кодеков H.264 / VP8 / AV1, отображение маршрута/FPS и плавное снижение нагрузки при перегрузке кодировщика.
- **Голос и интерфейс:** переключение транспорта в статусе голоса, улучшенное восстановление микрофона, сортировка серверов и плавающие уведомления о соединении.

Полная история релизов с `v0.1.3`: [История версий](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/guide/changelog).

<a id="contributors"></a>

## Сообщество, экосистема и лицензия

- **Сообщество:** [GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [Группа QQ `869500475`](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)
- **Связанный проект и участники:** [NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot) · [Экосистема и благодарности](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/extensions/ecosystem)
- **Лицензия:** [AGPL-3.0-only](../LICENSE)

<p align="right"><a href="#readme-top">Наверх ↑</a></p>

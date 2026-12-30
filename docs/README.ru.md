<div align="center" id="readme-top">
  <img src="./assets/webspeak-banner.png" alt="WebSpeak" width="100%" />

  <h1>WebSpeak</h1>
  <p>Голосовые звонки, чат и демонстрация экрана в TeamSpeak 3 и 6 прямо из браузера.</p>
  <p>
    <a href="../README.md">Главная страница проекта</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/">Документация</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/guide/changelog">История изменений</a>
  </p>
</div>

<a id="demo"></a>

Откройте приглашение, укажите ник и разрешите доступ к микрофону, чтобы [войти в канал](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/guide/join-a-call). Попробуйте демоверсию в [Шанхае](https://shanghai.webspeak.online/) или [Гонконге](https://webspeak.online/).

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

## Свой голосовой шлюз

Подготовьте действующий сервер TeamSpeak. Следуйте [инструкции по установке через Docker](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/guide/getting-started) или скачайте [сборку для Windows или Linux](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest). Для звонков учётные данные ServerQuery не нужны. Смените начальный пароль администратора до публикации сайта по HTTPS.

> [!IMPORTANT]
> При одновременном входе с одного IP шлюза может сработать защита от флуда TeamSpeak. На закрытом сервере с доверенными пользователями её можно отключить для клиентов. На публичном сервере сохраните защиту и при необходимости повысьте порог блокировки IP.

<a id="extensions"></a>

## Помощь и расширения

[Проблемы со связью](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/faq/) · [Создание скина](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/reference/skin-development) · [Разработка плагина](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/reference/plugin-development)

<a id="contributors"></a>

## Сообщество, экосистема и лицензия

- **Сообщество:** [GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [Группа QQ `869500475`](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)
- **Связанный проект и участники:** [NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot) · [Экосистема и благодарности](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ru/extensions/ecosystem)
- **Лицензия:** [AGPL-3.0-only](../LICENSE)

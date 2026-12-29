---
layout: home

hero:
  name: WebSpeak
  text: Подключайтесь к TeamSpeak 3 или 6 прямо из браузера
  tagline: Самостоятельно размещаемый веб-клиент и голосовой шлюз TeamSpeak с открытым исходным кодом · Без установки клиента, WebRTC и нейросетевое шумоподавление, кроссплатформенная демонстрация экрана, скины и плагины
  image:
    src: /logo.jpg
    alt: Логотип WebSpeak
  actions:
    - theme: brand
      text: Быстрый старт за 5 минут
      link: /ru/guide/getting-started
    - theme: alt
      text: Онлайн-демо (Шанхай)
      link: https://shanghai.webspeak.online/
    - theme: alt
      text: Онлайн-демо (Гонконг)
      link: https://webspeak.online/
    - theme: alt
      text: Репозиторий GitHub
      link: https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak

features:
  - icon: 🎙️
    title: Голос в реальном времени и локальное нейросетевое шумоподавление
    details: Аудио Opus с необязательным WebRTC и адаптивным резервным WebSocket; встроенное шумоподавление GTCRN и RNNoise, автоматическая регулировка усиления микрофона (AGC), A/B-тест микрофона и громкость каждого участника.
    link: /ru/config/audio-and-calls
    linkText: Настройка аудио и звонков
  - icon: 🖥️
    title: Кроссплатформенная демонстрация экрана и ретрансляция зрителями
    details: Обмен экраном между браузерами и нативными клиентами TeamSpeak 6 до 1080p 60 FPS с автоматическим снижением нагрузки, включённой по умолчанию ретрансляцией зрителями и необязательным резервным SFU шлюза.
    link: /ru/config/screen-sharing
    linkText: Руководство по демонстрации экрана
  - icon: 🌐
    title: Поддержка туннелей и распределённые ретрансляторы
    details: Размещайте HTTPS/WSS за Cloudflare Tunnel с приоритетом прямого UDP-медиа и необязательным внешним резервным TURN; разворачивайте узлы ретрансляции для стабильной межрегиональной связи.
    link: /ru/config/webrtc-and-tunnel
    linkText: Настройка WebRTC и Tunnel
  - icon: 🎨
    title: Переносимая экосистема скинов (.wskin)
    details: Включает защищённые скины Дневной, Ночной, ILLUSIA, KAAK и Classic; устанавливайте скины сообщества из GitHub с проверкой SHA-256 — от чистого CSS до ограниченных поверхностей v4 Wasm.
    link: /ru/extensions/skins
    linkText: Обзор скинов
  - icon: 🧩
    title: Независимые функциональные плагины (.wplugin)
    details: Приложения API v2 и v3 с декларацией возможностей, изолированными источниками браузера, необязательными сервисами Node.js и общими вкладками рабочей области для музыкальных пультов, передачи файлов и совместного просмотра.
    link: /ru/extensions/plugins
    linkText: Платформа плагинов
  - icon: 🛠️
    title: Панель управления и гибкое развёртывание
    details: Docker amd64/arm64, автономные пакеты для Windows и Linux, а также предварительные Android APK; управление целями, приглашениями, звуками, резервными копиями и необязательным управлением TS в /admin.
    link: /ru/config/administration
    linkText: Руководство администратора
---

## Запуск за несколько минут

::: code-group

```bash [Docker Compose (рекомендуется для Linux)]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

```txt [Обратный прокси HTTPS на Caddy]
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}
```

```bash [Сборка из исходников (Node.js 22.12+)]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm --prefix web ci && npm --prefix web run build
npm run build && npm start
```

:::

::: warning Проверьте защиту TeamSpeak от флуда (Anti-Flood) перед запуском
Когда несколько посетителей одновременно подключаются или переподключаются с одного IP-адреса шлюза, может сработать клиентская защита от флуда TeamSpeak (`FLOOD_PROTECTION`). На сервере для доверенных пользователей попросите администратора TeamSpeak **отключить защиту от флуда для клиентов**. На публичных серверах оставьте защиту включённой и при необходимости повысьте порог блокировки IP-адреса (список разрешённых адресов ServerQuery на голосовые входы не влияет).
:::

::: tip Первичная настройка за 3 шага
1. Откройте `http://<ваш-хост>:3040/admin`, войдите с `admin` / `admin` и сразу задайте новый пароль длиной не менее 12 символов.
2. В разделе **Сервер** укажите фиксированный сервер TeamSpeak или разрешите ввод публичных адресов (оставьте порт пустым для поиска SRV-записи `_ts3._udp`, по умолчанию `9987`).
3. Обеспечьте доступ к веб-интерфейсу по HTTPS и откройте настроенный диапазон UDP для WebRTC (по умолчанию `40000–40099/UDP`) в firewall хоста и группе безопасности.
:::

## Обзор интерфейса

<div class="ws-showcase-grid">
  <div class="ws-showcase-card">
    <img src="/screenshots/webspeak-ru.png" alt="Голосовое пространство WebSpeak" loading="lazy" />
    <p>Голосовое пространство с деревом каналов, участниками, чатом и вкладками плагинов</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/webspeak-ru-audio.png" alt="Настройки аудио и шумоподавления" loading="lazy" />
    <p>Настройки аудио с шумоподавлением GTCRN / RNNoise, AGC и проверкой исходного/обработанного звука микрофона</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/skin-night.png" alt="Встроенный ночной скин" loading="lazy" />
    <p>Встроенный ночной скин с изменяемыми панелями для компьютера и мобильных устройств</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/skin-discord.png" alt="Скин сообщества Discord Voice" loading="lazy" />
    <p>Пример пакета скина сообщества .wskin (скин Discord Voice)</p>
  </div>
</div>

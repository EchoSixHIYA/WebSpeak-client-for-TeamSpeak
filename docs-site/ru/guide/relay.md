# Режим распределённых ретрансляторов

Разворачивайте один или несколько **узлов ретрансляции WebSpeak**, если сервер TeamSpeak блокирует подключения из другого региона или прямой маршрут между основным шлюзом и TeamSpeak нестабилен.

Ретранслятор **не является универсальным VPN**: он пересылает только трафик сессий TeamSpeak, делегированный вашим входным шлюзом WebSpeak, при этом посетители по-прежнему выбирают целевой сервер на главной странице. Он реализован нативно на стандартных библиотеках Node.js без GOST, sing-box или сторонних прокси-фреймворков.

## Как это работает

```mermaid
flowchart LR
  Browser["Браузер посетителя"] -->|"1. Загрузка интерфейса и запрос билета подключения"| Ingress["Входной шлюз (:3040)"]
  Ingress -.->|"Подписывает одноразовый голосовой билет общим токеном"| Browser
  Browser -->|"2. Прямое WSS к голосовому шлюзу ретранслятора (:3041 / HTTPS)"| Relay["Узел ретранслятора (WEBSPEAK_MODE=relay)"]
  Browser <-->|"WebRTC UDP 40000-40099"| Relay
  Relay <-->|"Голос и протокол TeamSpeak UDP"| TS["Целевой сервер TeamSpeak 3/6"]
```

- Каждый экземпляр ретранслятора запускает и **независимый голосовой шлюз** (по умолчанию `127.0.0.1:3041`), и **устаревший совместимый UDP-пересыльщик** (`39087/UDP`), не предоставляя пользовательский интерфейс и консоль `/admin`.
- Браузер остаётся на URL входного шлюза, открывая голосовой WebSocket и медиапоток WebRTC напрямую к выбранному узлу ретранслятора, что устраняет лишние транзитные переходы.
- Входной шлюз и ретранслятор используют общий случайный токен `WEBSPEAK_RELAY_TOKEN` длиной **не менее 16 символов** для подписи одноразовых делегированных голосовых билетов.

## 1. Запуск узла ретранслятора

::: code-group

```bash [Docker (рекомендуется)]
docker run -d --name webspeak-relay --restart unless-stopped --network host \
  -e WEBSPEAK_MODE=relay \
  -e WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
  -e WEBSPEAK_RELAY_PORT='39087' \
  -e WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20' \
  ghcr.io/echosixhiya/webspeak:latest
```

```bash [Пакет Release для Linux]
export WEBSPEAK_MODE=relay
export WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token'
export WEBSPEAK_RELAY_HOST='0.0.0.0'
export WEBSPEAK_RELAY_PORT='39087'
export WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20'
./runtime/node ./dist/index.js
```

```powershell [Архив Windows / из исходников (PowerShell)]
$env:WEBSPEAK_MODE = "relay"
$env:WEBSPEAK_RELAY_TOKEN = "replace-with-a-long-random-token"
$env:WEBSPEAK_RELAY_HOST = "0.0.0.0"
$env:WEBSPEAK_RELAY_PORT = "39087"
$env:WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST = "203.0.113.20"
# Используйте .\runtime\node.exe для архива Release или node для сборки из исходников
node .\dist\index.js
```

```bash [Из исходников]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm run build

WEBSPEAK_MODE=relay \
WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
WEBSPEAK_RELAY_HOST='0.0.0.0' \
WEBSPEAK_RELAY_PORT='39087' \
WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20' \
node dist/index.js
```

:::

## 2. Настройка HTTPS и firewall на хосте ретранслятора

1. Назначьте ретранслятору HTTPS-домен и настройте обратный прокси на `127.0.0.1:3041`:

```txt
relay.example.com {
  reverse_proxy 127.0.0.1:3041
}
```

2. Откройте в firewall хоста и группе безопасности ретранслятора следующие порты:
   - **Порт HTTPS** (обычно `443/TCP`) для голосовых соединений WSS
   - **Диапазон UDP WebRTC**: по умолчанию `40000–40099/UDP` (на ретрансляторах WebRTC включён по умолчанию)
   - **Совместимый UDP-пересыльщик**: по умолчанию `39087/UDP`
3. Задайте в `WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST` публичный IP или напрямую доступное доменное имя узла ретранслятора.

## 3. Регистрация ретранслятора на входном шлюзе

1. Войдите в `/admin` на входном шлюзе и откройте **Сервер → Ретрансляторы**.
2. Добавьте одну или несколько записей ретрансляторов:
   - **Отображаемое имя**: подпись на странице входа для посетителей (например, `Гонконг`, `Франкфурт`)
   - **UDP-адрес**: например, `relay.example.com#39087`
   - **Адрес голосового шлюза**: HTTPS-источник, например `https://relay.example.com`
   - **Токен**: точное совпадение с `WEBSPEAK_RELAY_TOKEN`
3. Сохраните изменения. Посетители теперь могут выбрать прямое подключение или любой настроенный узел ретрансляции на странице входа. Отключение ретрансляторов скрывает этот переключатель.

::: tip Функциональные плагины с ретрансляторами
Функциональные плагины работают на **том шлюзе, который фактически обслуживает голосовое подключение**. Когда браузеры подключаются напрямую к голосовому шлюзу ретранслятора, устанавливайте и настраивайте плагины на нём; шлюзы не синхронизируют состояние плагинов автоматически.
:::

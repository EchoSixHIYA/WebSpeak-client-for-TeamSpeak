# Docker Compose и HTTPS

Docker Compose — рекомендуемый способ запуска WebSpeak на Linux-хостах. Официальный образ `ghcr.io/echosixhiya/webspeak:latest` публикует мультиархитектурные сборки одновременно для `linux/amd64` и `linux/arm64`.

::: info Сетевой режим Linux Host
В `docker-compose.yml` репозитория используется `network_mode: host`, чтобы WebSpeak мог подключаться к серверу TeamSpeak на том же хосте и открывать диапазон UDP-портов WebRTC без накладных расходов NAT. На хостах Windows используйте [пакет Release ZIP для Windows](/ru/guide/release-and-source).
:::

## Запуск сервиса

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

Стандартный файл `docker-compose.yml` намеренно лаконичен:

```yaml
services:
  webspeak:
    image: ${WEBSPEAK_IMAGE:-ghcr.io/echosixhiya/webspeak:latest}
    pull_policy: missing
    restart: unless-stopped
    network_mode: host
    volumes:
      - webspeak-data:/data

volumes:
  webspeak-data:
```

Проверка состояния контейнера, журналов и эндпоинта проверки работоспособности:

```bash
docker compose ps
docker compose logs -f webspeak
curl -s http://127.0.0.1:3040/health
```

## Обратный прокси HTTPS

Браузеры требуют защищённый контекст (HTTPS или `localhost`) для захвата микрофона, шумоподавления и демонстрации экрана. Завершайте TLS на обратном прокси, например Caddy или Nginx, и перенаправляйте HTTP- и WebSocket-трафик на `127.0.0.1:3040`.

### Пример для Caddy

Замените `webspeak.example.com` своим доменом, направленным на хост:

```txt
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}
```

### Основные настройки Nginx

Убедитесь, что передаются заголовки обновления WebSocket и исходного IP клиента:

```nginx
location / {
    proxy_pass http://127.0.0.1:3040;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

::: warning Замечания о прокси и медиатрафике
- По умолчанию WebSpeak доверяет `X-Forwarded-For` от локального интерфейса loopback (`127.0.0.1` / `::1`). Если ваш обратный прокси или `cloudflared` подключается с другого хоста, добавьте его IP/CIDR в `WEBSPEAK_TRUSTED_PROXIES`.
- Работающий HTTPS/WSS через прокси или туннель **не означает**, что UDP-медиа WebRTC доступно — см. [WebRTC, Tunnel и TURN](/ru/config/webrtc-and-tunnel).
- Для публичного размещения функциональных плагинов (`.wplugin`) требуется **отдельный HTTPS-домен**, проксирующий трафик на порт среды выполнения плагинов (по умолчанию `3042`). См. [Функциональные плагины](/ru/extensions/plugins).
:::

### Прямой TLS шлюза (необязательно)

Если вы не хотите разворачивать обратный прокси, поместите `certs/cert.pem` и `certs/key.pem` в рабочий каталог. При наличии обоих файлов WebSpeak автоматически переходит на HTTPS (сам сертификаты не генерируются).

## Постоянные данные и резервное копирование

Всё состояние Docker хранится в томе `webspeak-data` (`/data` внутри контейнера, настраивается через `WEBSPEAK_DATA_DIR`):

| Файл | Назначение |
| --- | --- |
| `webspeak.db` | База данных SQLite с учётными данными администратора, целями TeamSpeak, политиками доступа, ретрансляторами, приглашениями, журналами аудита и метриками посетителей |
| `master.key` | Ключ шифрования, защищающий сохранённые секреты (учётные данные управления TS, секрет TURN, приватные настройки плагинов) |
| Установленные скины, плагины и звуки | Сохраняются при пересоздании контейнера |

::: danger Всегда храните `webspeak.db` и `master.key` вместе
При резервном копировании или переносе экземпляра копируйте **оба** файла — `webspeak.db` и соответствующий ему `master.key`. Без исходного ключа зашифрованные секреты невозможно расшифровать. Резервные копии также можно экспортировать прямо из `/admin`.
:::

## Безопасное обновление

При развёртывании в Docker панель администратора умеет проверять наличие новых стабильных релизов, но не может заменить образ изнутри контейнера. Выполняйте обновление на хосте:

```bash
git pull --ff-only
docker compose pull
docker compose up -d
```

::: danger Никогда не выполняйте `docker compose down -v`
Команда `docker compose down -v` удаляет том `webspeak-data`, безвозвратно уничтожая базу данных, `master.key` и все настройки.
:::

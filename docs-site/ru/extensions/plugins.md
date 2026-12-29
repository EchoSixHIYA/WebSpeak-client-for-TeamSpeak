# Функциональные плагины (`.wplugin`)

Функциональные плагины (`.wplugin`) — это независимые приложения, отделённые от скинов. Созданные на стандартном фронтенде HTML/CSS/JS с необязательным бэкендом Node.js, они реализуют музыкальные пульты, P2P-передачу файлов, комнаты совместного просмотра и интерактивные доски.

## 1. Требование развёртывания: отдельный HTTPS-источник приложений

Среда выполнения плагинов по умолчанию слушает `0.0.0.0:3042`. **Публичные развёртывания обязаны предоставлять плагины на отдельном HTTPS-источнике** — никогда не на том же источнике, что основной сайт WebSpeak — для изоляции cookie, хранилища и DOM.

```txt
# Основной сайт WebSpeak
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}

# Отдельный источник плагинов (проксируйте все пути, WebSocket-обновления и небуферизованный SSE)
apps.example.com {
  reverse_proxy 127.0.0.1:3042
}
```

Сохраните публичный источник (например, `https://apps.example.com`) в `/admin/plugins` → **Среда выполнения приложений**; настройки консоли переопределяют `WEBSPEAK_PLUGIN_PUBLIC_ORIGIN` и при изменении отзывают активные сессии плагинов. На localhost адрес `127.0.0.1` автоматически связывается с `localhost:3042` (и наоборот) для сохранения изоляции источников.

::: danger Границы доверия и безопасности
- **Фронтенд**: работает внутри iframe на изолированном источнике со стандартными возможностями браузера.
- **Необязательный бэкенд Node**: запускается в дочернем процессе с **правами операционной системы учётной записи сервиса WebSpeak**. Отдельные каталоги и лимит кучи JS 256 МиБ обеспечивают изоляцию сбоев, но **не являются песочницей безопасности против недоверенного кода**.
- **Ручная проверка кода**: администраторы обязаны проверить код и зависимости, назначить область действия и явно отметить плагин как **Доверенный** перед включением. **Каждое обновление плагина сбрасывает доверие и отключает приложение** до повторной проверки.
:::

## 2. Установка, настройка и запуск приложений

1. Откройте `/admin/plugins` и установите приложение из [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) либо загрузите локальный архив `.wplugin`.
2. Изучите репозиторий и заявленные возможности, затем выберите область действия:
   - **Область `server`**: объединяет участников по фактическому `host:port` сервера TeamSpeak и каналу (переоткрывается при смене канала).
   - **Область `instance`**: разделяет контекст между подключёнными посетителями одного голосового шлюза и обновляется в реальном времени при смене канала.
3. Настройте публичные параметры и необязательные **приватные настройки** (шифруются с `master.key` и передаются только включённому бэкенду Node):
   - Раскройте расширенные настройки и выберите **Заменить приватную конфигурацию** (корневой тип `object`), чтобы добавить ключи, например `baseUrl` или API-токены. При замене повторно укажите все обязательные приватные поля; если меняете только публичные поля, оставьте режим **Сохранить**.
   - Для P2P-передачи файлов, Совместного просмотра и TSMusicBot встроены специализированные формы; остальные приложения используют универсальный редактор полей.
4. При желании отметьте **Закрепить на голосовой панели**, отметьте плагин как **Доверенный** и включите его.
5. В голосовой комнате в пределах этой области откройте приложение из библиотеки приложений или закреплённой панели:
   - **Общая сцена рабочей области (Shared Workspace Stage)**: встроенные скины Дневной/Ночной и поддерживающие открытые скины открывают приложение во вкладке на всю центральную панель. Переключение обратно на вкладку голоса сохраняет живой iframe и сессию; закрытие вкладки завершает её.
   - **Запросы подтверждения API v3**: приложения, заявляющие `host.audio.control` или `host.chat.send`, запрашивают явное подтверждение пользователя при каждом открытии.

## 3. Структура пакета и API v2 / v3

Начните с шаблона в [docs/templates/plugin-app/](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/templates/plugin-app):

```text
my-app/
  manifest.json
  client/
    index.html
    main.js
    style.css
    assets/icon.png     # Необязательно: статический PNG, рекомендуется 128×128, ≤ 64 КиБ
  server/               # Необязательно: пропустите для чисто фронтенд-приложений
    main.mjs
    node_modules/       # Необязательно: проверенные runtime-зависимости (хост никогда не запускает npm install)
```

Минимальный `manifest.json` для API v3:

```json
{
  "apiVersion": 3,
  "id": "community.my-app",
  "name": "My Application",
  "version": "1.0.0",
  "author": "Author",
  "license": "MIT",
  "description": "An independently implemented WebSpeak application",
  "scopes": ["server", "instance"],
  "capabilities": ["host.theme.read", "host.window.control"],
  "client": { "entry": "client/index.html" },
  "server": { "entry": "server/main.mjs" }
}
```

### Стабильные возможности хоста API v3

Существующие пакеты `apiVersion: 2` полностью поддерживаются. `apiVersion: 3` следует принципу минимальных привилегий и позволяет объявить до 32 возможностей, вызываемых через `await webspeak.invoke(capability, args)`:

| Возможность | Поведение | Запрос подтверждения при открытии |
| --- | --- | --- |
| `host.theme.read` | Читает семантические CSS-токены `{theme, language, tokens}` и получает живые обновления темы | Нет |
| `host.window.control` | Выполняет `{action: "minimize" \| "maximize" \| "close"}` для окна хоста | Нет |
| `host.session.read` | Читает состояние подключения, собственные `id`/`nickname` и текущий `channelId` (без учётных данных и адреса сервера) | Нет |
| `host.directory.read` | Включает в контекст публичный список участников канала и `uid` участников | Нет |
| `host.audio.read` | Читает состояние подключения, отключения микрофона и отключения звука вывода | Нет |
| `host.audio.control` | Вызывает `{action: "toggleMicrophone" \| "toggleOutputMute" \| "openSettings"}` | **Да** |
| `host.chat.send` | Отправляет обычное текстовое сообщение `{text}` в текущий канал от имени активного пользователя | **Да** |

### Пример фронтенда и необязательного бэкенда Node

::: code-group

```js [client/main.js]
const ctx = await window.webspeak.ready
const unsubscribe = window.webspeak.onContextChange((next) => {
  // Реагируйте на смену темы, языка, канала или состава участников
})

// Обращение к необязательному бэкенду Node (для чисто клиентских приложений ctx.serverUrl равен null)
const res = await fetch(`${ctx.serverUrl}/ping`, {
  signal: window.webspeak.signal,
})

if (window.webspeak.capabilities.includes('host.window.control')) {
  await window.webspeak.invoke('host.window.control', { action: 'minimize' })
}
```

```js [server/main.mjs]
export default async function activate({ dataDir, config, publicConfig, events, signal, log }) {
  return {
    handle(req, res) {
      // req.webspeak проверен хостом (self / connection / scope)
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ ok: true, user: req.webspeak.self.id }))
    },
    upgrade(req, socket, head) {
      // Пользовательский обработчик WebSocket
    },
    async stop() {
      // Сброс постоянного состояния и очистка ресурсов
    },
  }
}
```

:::

### Упаковка и ссылки для разработчиков

Упаковывайте с помощью автономного скрипта сборки (его можно скопировать в репозиторий вашего плагина):

```bash
node scripts/build-plugin.mjs docs/templates/plugin-app /tmp/application.wplugin
```

- **Полная спецификация (на сайте)**: [Полный справочник по разработке функциональных плагинов (`.wplugin`)](/ru/reference/plugin-development) (исходник в репозитории: [docs/PLUGIN_DEVELOPMENT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/PLUGIN_DEVELOPMENT.md))
- **Agent Skill**: [.agents/skills/webspeak-plugin-development/SKILL.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md)
- **Официальный каталог**: [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) (требует полный 40-символьный SHA коммита в `package.ref` и 64-символьный SHA-256)

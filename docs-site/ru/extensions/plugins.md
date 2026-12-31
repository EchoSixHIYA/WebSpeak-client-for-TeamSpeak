# Установка и настройка плагинов

Плагины добавляют в голосовые комнаты приложения для передачи файлов и совместного просмотра видео. Администратор устанавливает пакеты `.wplugin` и настраивает среду выполнения. Участники запускают приложения из библиотеки. См. [разработку плагинов](/ru/reference/plugin-development).

## Требование развёртывания: отдельный HTTPS-источник приложений {#_1-требование-развертывания-отдельныи-https-источник-приложении}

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

## Установка, настройка и запуск приложений {#setup}

1. Откройте `/admin/plugins` и установите приложение из [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) либо загрузите локальный архив `.wplugin`.
2. Изучите репозиторий и заявленные возможности, затем выберите область действия:
   - **Область `server`**: объединяет участников по фактическому `host:port` сервера TeamSpeak и каналу (переоткрывается при смене канала).
   - **Область `instance`**: разделяет контекст между подключёнными посетителями одного голосового шлюза и обновляется в реальном времени при смене канала.
3. Настройте публичные параметры и необязательные **приватные настройки** (шифруются с `master.key` и передаются только включённому бэкенду Node):
   - Раскройте расширенные настройки и выберите **Заменить приватную конфигурацию** (корневой тип `object`), чтобы добавить ключи, например `baseUrl` или API-токены. При замене повторно укажите все обязательные приватные поля; если меняете только публичные поля, оставьте режим **Сохранить**.
   - Для P2P-передачи файлов, Совместного просмотра и TSMusicBot встроены специализированные формы; остальные приложения используют универсальный редактор полей.
4. При желании отметьте **Закрепить на голосовой панели**, отметьте плагин как **Доверенный** и включите его.
5. В голосовой комнате в пределах этой области откройте приложение из библиотеки приложений или закреплённой панели:
   - [Pro](/ru/extensions/skins#apps) · Если правая панель открыта, выберите «Управление закреплёнными», затем «Открыть библиотеку». Если свернуть панель, кнопка библиотеки появится на верхней панели инструментов.
   - Открыв приложение, можно перейти на вкладку чата. При сворачивании и раскрытии боковой панели встроенное приложение не перезагружается.
   - **Запросы подтверждения API v3**: приложения, заявляющие `host.audio.control` или `host.chat.send`, запрашивают явное подтверждение пользователя при каждом открытии.

## Структура пакета и API v2 / v3 {#_3-структура-пакета-и-api-v2-v3}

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
  "capabilities": ["host.window.control"],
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

Сохраните манифест и три файла ниже в `my-app`. Для приложения без серверной части удалите поле `server` из манифеста и пропустите `server/main.mjs`. Кнопка проверки сервера будет недоступна.

::: code-group

```html [client/index.html]
<!doctype html>
<html lang="ru">
  <meta charset="utf-8">
  <title>My Application</title>
  <button id="check" disabled>Проверить сервер</button>
  <button id="minimize" disabled>Свернуть</button>
  <output id="result"></output>
  <script type="module" src="./main.js"></script>
</html>
```

```js [client/main.js]
const host = window.webspeak
const context = await host.ready
const check = document.querySelector('#check')
const minimize = document.querySelector('#minimize')
const result = document.querySelector('#result')

function render(ctx) {
  check.disabled = !ctx.serverUrl
  result.textContent = ctx.self.nickname
}

render(context)
const unsubscribe = host.onContextChange(render)
host.signal.addEventListener('abort', unsubscribe, { once: true })

check.onclick = async () => {
  const { serverUrl } = host.getContext()
  if (!serverUrl) return
  try {
    const response = await fetch(serverUrl + '/ping', { signal: host.signal })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    result.textContent = (await response.json()).user
  } catch (error) {
    if (!host.signal.aborted) result.textContent = error.message
  }
}

minimize.disabled = !host.capabilities.includes('host.window.control')
minimize.onclick = async () => {
  try {
    await host.invoke('host.window.control', { action: 'minimize' })
  } catch (error) {
    result.textContent = error.message
  }
}
```

```js [server/main.mjs]
export default function activate() {
  return {
    handle(req, res) {
      if (req.method !== 'GET' || req.url !== '/ping') {
        res.writeHead(404)
        return res.end()
      }
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ user: req.webspeak.self.id }))
    },
  }
}
```

:::

### Упаковка и ссылки для разработчиков

Выполните команду в корне репозитория WebSpeak. Вместо `my-app` укажите путь к каталогу плагина.

```bash
node scripts/build-plugin.mjs my-app application.wplugin
```

- [Разработка плагинов](/ru/reference/plugin-development) · [docs/PLUGIN_DEVELOPMENT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/PLUGIN_DEVELOPMENT.md)
- **Agent Skill**: [.agents/skills/webspeak-plugin-development/SKILL.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md)
- [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin)

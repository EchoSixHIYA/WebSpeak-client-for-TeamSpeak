# Разработка скинов

Здесь описаны структура `.wskin`, параметры рабочей области и проверка перед публикацией. Для смены оформления см. [выбор скина](/ru/extensions/skins).

[Руководство разработчика](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/SKIN_DEVELOPMENT.md) · [Исходный код Pro и команды сборки]([Оба скина Pro](/ru/extensions/skins) обновлены до 1.0.2 и перенесены в начало списка. Идентификаторы, выбор пользователя и настройки сайта сохранены.) · [Agent Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md)

## Переносимость и структура пакета {#_1-переносимость-и-структура-пакета}

Файл `.wskin` представляет собой ZIP-архив. Поместите `manifest.json` и основной CSS-файл в корень. Стили действуют только на публичных страницах. У панели управления своё оформление.

```text
manifest.json                   # Обязательно: идентификатор, версия, schemaVersion и точки входа
skin.css                        # Обязательно: таблица стилей скина с автоматической областью действия
content.json                    # Необязательно: тексты главной страницы и локализованные переопределения
layout.json                     # Обязательно в v2 / необязательно в v3-v4: компоновка по умолчанию
components.json                 # Необязательно в v3: декларативные виджеты или полные поверхности
chrome.json                     # Необязательно в v3/v4: декорации хоста, растровые иконки и слоты восстановления
theme.json                      # Необязательно в v3/v4: ограниченные семантические токены темы
assets/                         # Упакованные изображения (PNG/JPG/WebP/AVIF/GIF; без SVG) и шрифты WOFF2
plugins.json                    # Обязательно в v4: от 1 до 64 дескрипторов плагинов
plugins/<id>/index.wasm         # Ограниченная точка входа Wasm v4 (.js только проверяется/кэшируется, никогда не исполняется)
plugins/<id>/style.css          # Необязательная таблица стилей плагина v4
plugins/<id>/assets/            # Приватные изображения / шрифты плагина v4
```

- Пути используют `/`, чувствительны к регистру и задаются относительно корня архива; внешние URL, символические ссылки и необъявленные файлы (`README.md`) отклоняются.

Чтобы после отключения или обновления страницы оставаться в рабочей области, задайте `"mode": "persistent"` в объекте `workspace` манифеста v3 или v4. Добавьте `voice.connection-status` и `voice.connect` для проверки статуса и повторного подключения.

### Первый пакет {#workspace}

Сохраните пример как `manifest.json` и создайте рядом `skin.css`. Здесь используется собственный ID и [настройки рабочей области Pro](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/examples/modern).

```json
{
  "schemaVersion": 3,
  "packageType": "open-skin",
  "id": "sample.workspace",
  "name": "Sample Workspace",
  "version": "1.0.0",
  "minAppVersion": "0.3.8",
  "author": "Example",
  "license": "MIT",
  "entry": "skin.css",
  "workspace": {
    "apiVersion": 1,
    "stage": "tabs",
    "layout": "split",
    "joinForm": "compact"
  }
}
```

```css
:root [data-ws-part="home.join-card"] {
  border-radius: 20px;
}

[data-ws-part="host.plugins.stage"] {
  border-radius: 0 0 17px 17px;
}
```

Для `layout: "split"` требуется `stage: "tabs"`. Параметр `joinForm: "compact"` можно использовать отдельно. При ширине окна до 740 CSS-пикселей включительно панели сменяет мобильная навигация.

Добавьте оба файла в корень ZIP-архива и назовите его `sample-workspace.wskin`. Загрузите и включите его на странице `/admin/skins` тестового сайта, затем выберите на главной. Перед публикацией укажите собственный ID, автора и лицензию.

### Первый показ и встроенные окна {#startup}

[Ещё не выпущено](/ru/guide/changelog#unreleased) · [06cc76e](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/commit/06cc76ed2c8e286345a5fbc1fa776dd925fcf25c)

**Первый показ.** При сборке WebSpeak проверяет зарегистрированные пакеты только со стилями и создаёт отдельный файл для каждого. Браузер заранее загружает наиболее вероятный вариант. Если файла нет, WebSpeak ищет установленную копию или загружает `.wskin`. Авторам сторонних скинов достаточно распространять `.wskin`.

**Встроенные окна.** Задайте `border-radius` для `[data-ws-part="host.plugins.stage"]`. WebSpeak применит вычисленные радиусы к окну и его `iframe`. У плавающего окна останется собственная форма. Если справа примыкает панель, скруглите только нижний левый угол.

**Проверка.** Отключите кеш, ограничьте скорость сети и откройте главную страницу и демо с каждым скином Pro. В новом профиле браузера проверьте скин по умолчанию. Форма подключения должна сразу появляться в нужных цветах.

Отключите кеш и перезагрузите главную страницу при ширине 740 и 741 пиксель. Откройте приложение в комнате, перейдите в чат, сверните и раскройте правую панель. Проверьте сохранение состояния, скругления углов и доступ к библиотеке.

### Правила `manifest.json`

- `id`: максимум 80 символов (строчные латинские буквы, цифры, `.`, `-`), не может начинаться с `builtin.` или совпадать с защищёнными ID (`builtin.light`, `builtin.dark`, `community.illusia-voice`, `community.kaak-voice`, `community.ts3-classic-console`, `official.modern-light`, `official.modern-dark`).
- Обязательные поля: `schemaVersion` (`1` / `2` / `3` / `4`), `id`, `name`, `author`, `license`, `version`, `minAppVersion`, `entry`; `packageType` равен `"layout-skin"` для v2 и `"open-skin"` для v3/v4.
- Минимальные вехи среды выполнения: `voice.plugin-launcher` (`≥ 0.3.2`), `chrome.json` `mode: "toolbar"` и `voice.plugin-rail` (`≥ 0.3.4-dev`), `theme.json` и `voice.stage*` (`≥ 0.3.6`).

## Эволюция схем (v1 – v4) и жёсткие лимиты {#_2-эволюция-схем-v1-–-v4-и-жесткие-лимиты}

| Схема | Возможности | Область CSS и правила | Ключевые лимиты |
| --- | --- | --- | --- |
| **v1** | Визуальное оформление и графика | Только визуальные декларации; блокируются изменения компоновки/позиционирования/размеров/display/pointer | ZIP ≤ 20 МиБ, распакованный ≤ 50 МиБ, файлов ≤ 128 |
| **v2** | v1 + декларативный `layout.json` | Те же ограничения CSS, что и в v1; смещения, размеры, видимость и `order` (`-100..100`) по устройствам (`desktop`/`tablet`/`mobile`) задаются в `layout.json` | Нельзя скрыть `home.security-note`, статус подключения или UI ошибок |
| **v3** | Открытый скин (`components.json`) | Полная CSS-компоновка и адаптивные медиа-запросы на публичных страницах; защищённые элементы нельзя скрыть, увести за экран или отключить | `components.json` ≤ 256 КиБ; потолок v3: 128 компонентов / 2 048 узлов / глубина 32 / 250 строк повторения / 8 192 отрисованных узлов / 64 локальных состояний и действий |
| **v4** | v3 + ограниченный Wasm в `plugins.json` | Как в v3 + изолированный CSS плагинов (≤ 512 КиБ каждый) | 1–64 плагинов; Wasm ≤ 256 КиБ; проекция данных ≤ 48 КиБ; вывод UI ≤ 256 КиБ; макс. 2 параллельных Wasm-воркера / 64 задачи в очереди на страницу; **JS никогда не исполняется** |

### Семантические токены `theme.json` (v3 / v4)

Принимает `color` (`canvas`, `surface`, `surfaceRaised`, `field`, `textPrimary`, `textSecondary`, `textTertiary`, `border`, `borderStrong`, `accent`, `accentHover`, `onAccent`, `accentSoft`, `success`, `warning`, `danger`, `info`), `dimension` (`radiusControl`, `radiusCard`, `radiusOverlay`, `spaceBase`) и `fontFamily`, компилируясь в корень скина вместе с устаревшими псевдонимами CSS-переменных.

### Публичные виджеты хоста (v3 `components.json`)

- **Главная страница**: `home.connection-form`, `home.connection-status`, `home.visitor-count`, `home.server-announcement`, `home.social-links` (`options.communityLinks: false`), `home.identity-provider`, `app.skin-switcher`, `app.language-switcher`.
- **Голосовое пространство**: `voice.channel-panel`, `voice.channel-tree` (`layout: "server-sidebar"`, `options.memberActions`, `options.memberDragDrop`, разделители TeamSpeak через `voice.channel-spacer`), `voice.member-cards` (`options.memberActions`, `options.screenShare`), `voice.chat-panel`, `voice.audio-controls`, `voice.screen-share-player`, `voice.screen-share-start` (должен запускать захват по доверенному клику), `voice.whisper-controls`, `voice.performance-panel`, `voice.connection-controls`, `voice.disconnect-control`, `voice.server-header`, `voice.server-banner`, `voice.server-switcher`.
- **Плагины и сцена**: `voice.plugin-launcher` (`options.pluginPresentation`: `dialog` / `drawer-below` / `drawer-side`), `voice.plugin-rail`, объединённый `voice.stage` или разделённые `voice.stage-tabs` + `voice.stage-content` (монтируйте только одну сцену на голосовую поверхность; никогда не сочетайте с дополнительным `voice.screen-share-player`).

## Права доступа к данным, локальное хранилище и действия хоста {#_3-права-доступа-к-данным-локальное-хранилище-и-деиствия-хоста}

Адреса серверов, пароли, ключи идентичности, cookie, личные сообщения, сырой звук и потоки экрана **никогда не попадают в данные скинов**. Разрешения привязаны к версии скина/плагина, странице и хэшу:

| Право | Открываемые данные / возможности |
| --- | --- |
| `session.status.read` | Состояние подключения, канал и очищенный `serverLabel` (удаляются формы IP/хостов) |
| `session.channels.read` | Дерево каналов, число участников, `maxClients`, `displayName` / `isSpacer` / `spacerAlignment` / `spacerStyle` |
| `session.members.read` | Видимые имена участников, каналы, состояния речи/отключения/отошёл, `screenSharing` / `screenShareStreamId` |
| `session.memberAvatars.read` | Позволяет доверенным виджетам хоста отображать кэшированные аватары без раскрытия байтов/URL скинам |
| `chat.channel.read` / `chat.channel.send` | Только сообщения текущего публичного канала (без личных чатов) |
| `favorites.read` / `servers.quickList.read` | Названия и непрозрачные локальные токены (в паре с `favorites.switch` / `servers.quickList.switch`) |
| `audio.status.read` / `audio.noise.control` / `audio.microphone.control` / `audio.output.control` | Управление отключением звука, шумоподавлением, аккомпанементом и громкостью вывода |
| `voice.whisper.status.read` / `voice.screenShare.status.read` / `voice.screenShare.read` / `voice.screenShare.control` | Состояние, просмотр и управление шёпотом и демонстрацией экрана |
| `session.channel.join` / `session.invite.copy` / `voice.connect` / `voice.disconnect` | Вход в канал, открытие диалога приглашений со сроком действия (1–43 200 мин), подключение и отключение |
| `member.volume.control` / `ui.toast.show` / `diagnostics.export` | Локальная громкость участника, текстовое уведомление toast и очищенный экспорт диагностики |
| `ui.surface.replace` / `ui.input.read` | Полная замена страницы / чтение полей ввода самого скина (password/file/hidden всегда отклоняются) |
| `plugin.storage.local` | Изолированное хранилище небольших UI-настроек (макс. 64 ключа, 4 КиБ/значение, 16 КиБ всего на пространство имён) |

Wasm KV ABI v4: синхронные `storage_get` / `storage_set` / `storage_delete` работают поверх снимка конкретной задачи и фиксируются атомарно при корректном завершении (ключи `ui-state:` зарезервированы за декларативным состоянием).

## Оформление оболочки хоста, защищённые элементы и `chrome.json` {#_4-оформление-оболочки-хоста-защищенные-элементы-и-chrome-json}

### Закрытый Shadow DOM и неблокируемое восстановление

- `host.recovery`, `app.skin-load-recovery` и диалог авторизации рендерятся внутри **закрытого Shadow DOM + верхнего слоя браузера** (`popover="manual"` / `<dialog>.showModal()`), неуязвимого для `z-index: 2147483647` или соседних селекторов `:root ~ *`.
- Нажатие **`Ctrl+Alt+Shift+R`** (`⌘+⌥+⇧+R` на macOS, перехватывается по физической клавише `KeyR` в фазе capture) мгновенно выводит полную капсулу восстановления на верхний слой.
- Неприкреплённые плавающие капсулы автоматически избегают перекрытия видимых интерактивных элементов, «смотрят» сквозь уведомления toast и учитывают safe-area отступы.

### Спецификация `chrome.json` (макс. 32 КиБ)

```json
{
  "schemaVersion": 1,
  "visibleParts": ["host.watermark", "host.hint", "host.voice-status-decoration"],
  "hiddenParts": ["home.footer.decoration"],
  "icons": {
    "language.trigger": "assets/icons/language.png",
    "skin.trigger": "assets/icons/skin.png",
    "host.plugins.launcher": "assets/icons/apps.png"
  },
  "slots": {
    "host.recovery": {
      "mode": "toolbar",
      "appearance": "icon",
      "anchor": ["home.header", "voice.header"],
      "align": "end"
    }
  }
}
```

- **`visibleParts` / `hiddenParts`**: ограничены списком из 28 декоративных элементов (`host.watermark`, `host.hint`, `host.voice-status-decoration`, `host.plugins.launcher`, `home.footer.decoration`, `home.features`, `voice.activity.artwork` и т. д.); 30 защищённых элементов управления никогда нельзя скрыть. Значения по умолчанию на уровне экземпляра задаются через `WEBSPEAK_HOST_CHROME_HIDDEN_PARTS`.
- **`icons`**: максимум 16 записей для 5 слотов иконок (`host.plugins.launcher`, `language.trigger`, `skin.trigger`, `home.toolbar.settings`, `voice.performance`), только растровые изображения в `assets/icons/` (≤ 64 КиБ каждое, ≤ 512 КиБ всего, без SVG).
- **`slots`**: объявляйте либо объединённый `host.recovery` (`capsule` или `toolbar`), либо взаимоисключающую пару `host.recovery.built-in` + `host.recovery.library` (только `toolbar`); `anchor` принимает одну часть или массив из 1–8 кандидатов; `mode: "toolbar"` поддерживает `appearance: "label" | "icon" | "icon-and-label"` и убирает дублирование стандартного `host.plugins.launcher`; отсутствующие или перекрытые якоря мгновенно откатываются к полной плавающей капсуле.
- **Токены защищённых элементов**:
  - Глобальные `--skin-host-{accent,background,foreground,border,radius,font,size}` с переопределениями для конкретных элементов `--skin-recovery-*`, `--skin-permission-*`, `--skin-load-recovery-*`, плюс токены тулбара `--skin-recovery-toolbar-*` / `--skin-host-toolbar-*` (`hover-background`, `hover-border`, `surface`, `font-size`, `padding`, `height`, `shadow`, `gap`, `icon-size`).
  - Хост проверяет контрастность WCAG (`≥ 4.5` для текста, `≥ 3.0` для акцента/границы) и игнорирует шрифты `@font-face` скина на защищённых элементах для предотвращения подмены пустыми глифами, чисто откатываясь к значениям хоста при нарушении.

## Потолки архива и локальные редакторы {#_5-потолки-архива-и-локальные-редакторы}

| Лимит | Потолок | Лимит | Потолок |
| --- | ---: | --- | ---: |
| ZIP-архив `.wskin` | `20 МиБ` | Одно изображение (включая превью) | `16 МиБ` |
| Всего в распакованном виде | `50 МиБ` | Один шрифт WOFF2 | `4 МиБ` |
| Записей в ZIP | `128` | Один CSS-файл | `512 КиБ` |
| `content.json` / `components.json` / `plugins.json` | `256 КиБ` | Скинов / общее хранилище на экземпляр | `50` / `200 МиБ` |

- Вход в `/admin` в том же браузере открывает локальные редакторы компоновки и структуры компонентов на публичных страницах; правки сохраняются локально по ID/версии скина и проходят точно такую же проверку схем и прав.

## Примеры эталонных скинов в репозитории {#_6-примеры-эталонных-скинов-в-репозитории}

| Пример скина | Схема и мин. версия | Что демонстрирует | Команда сборки |
| --- | --- | --- | --- |
| **Дневной режим Pro / Ночной режим Pro** | v3 (`≥ 0.3.8`) | Настройка ширины панелей, перестановка чата и голосовой панели, смена сервера на телефоне | `npm run skin:modern:build` |
| **Classic (`ts3-classic-console`)** | v3 / встроенный официальный | Светлый классический стиль, восстановление `mode: "toolbar"` в шапке, каталог `drawer-below` и `voice.plugin-rail` | `npm run skin:classic:build` |
| **ILLUSIA Voice** | v3 / встроенный официальный | Полупрозрачное стекло, локальная графика маскота, карточка статуса канала и плеер экрана с полями | `npm run skin:illusia:build` |
| **KAAK Voice** | v3 / встроенный образец | Левая панель серверов 86px + дерево каналов 290px + широкая сцена участников + сворачиваемый чат + зелёная палитра | `npm run skin:kaak:build` |
| **Stage Surface** | v3 (`≥ 0.3.6`) | `theme.json` + разделённые `voice.stage-tabs` и `voice.stage-content` в трёхколоночном рабочем пространстве | `npm run skin:stage:build` |
| **Host Chrome Toolbar** | v3 (`≥ 0.3.4-dev.0`) | Минимальный `chrome.json` `mode: "toolbar"`, `appearance: "icon"`, кандидаты якорей и откат на капсулу | `npm run skin:host-chrome:build` |
| **Discord Voice** | v3 (`≥ 0.3.2`) | Независимый эталон сообщества (`Huddle-Up-Forge/webspeak-skin-discord-voice`) | `node web/scripts/build-discord-voice-skin.mjs` |
| **Open Voice Surface / Harbor Voice** | v3 | Полный декларативный каркас страницы и тестовый пакет чистой компонентной поверхности | `npm run skin:open-voice:build` / `npm run skin:harbor:build` |

## Публикация в магазине скинов и процесс Agent Skill {#_7-публикация-в-магазине-скинов-и-процесс-agent-skill}

1. Соберите и проверьте ваш `.wskin` и клиентским, и серверным импортёром (проверьте десктопную/мобильную вёрстку, все 5 языков интерфейса, контрастность, фокус с клавиатуры, `prefers-reduced-motion` и `Ctrl+Alt+Shift+R`).
2. Отправьте готовый пакет в репозиторий. Рассчитайте SHA-256 всего архива и запишите в `package.sha256` 64 шестнадцатеричных символа в нижнем регистре. Опубликуйте `skin.json` в корне основной ветки. Для `ref` укажите тег релиза или полный идентификатор коммита с пакетом (40 символов).
   - Метаданные · `schemaVersion: 1`, `id`, `name`, `version`, `author`, `license`, `description`, `minAppVersion`, `package: { ref, path, sha256 }`
3. Для новой публикации откройте PR с добавлением `{ id, repository }` в `index.json` репозитория [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins). Для последующих обновлений достаточно обновить `skin.json` в вашем репозитории. Использование `.agents/skills/webspeak-skin-development/SKILL.md` автоматизирует проверку и создание PR в каталог.

# Предварительная версия для Android

Приложение WebSpeak для Android объединяет клиент Vue и облегчённый локальный шлюз Node.js внутри оболочки Capacitor. При запуске оно поднимает шлюз только на локальном интерфейсе `127.0.0.1:3040` и открывает его в WebView, не открывая сетевых портов в локальной сети.

::: warning Статус предварительной версии (только ручная установка)
В [GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) доступны **APK с отладочной подписью** для `arm64-v8a`, `armeabi-v7a` и `x86_64`. Они предназначены для ручной установки и тестирования, а не для распространения через Google Play.
:::

## Ошибка при запуске или нет звука после входа? {#startup}

На эмуляторе Android 15 `x86_64` при запуске шлюза из APK `v0.3.7` возникла ошибка `Invalid property name in character class`. Это наблюдение относится только к этому эмулятору. Если форма входа не появляется, откройте сайт по HTTPS в браузере. Если вход выполнен, но нет звука, [проверьте запись и воспроизведение](/ru/guide/join-a-call#test).

## Область действия и текущие ограничения

| Область | Подробности |
| --- | --- |
| **Функции локального шлюза** | Обслуживает страницу входа, публичную конфигурацию, скины, эндпоинт билетов подключения и мост голосового WebSocket. Раздел `/admin` и серверное управление скинами отключены |
| **Голосовой транспорт и кодек** | Голосовой WebRTC на шлюзе отключён; используется совместимый голосовой транспорт с JavaScript/WASM-кодеком `opusscript` вместо нативного `@discordjs/opus` |
| **Встроенная среда Node.js** | Включена среда `Node.js 18.20.4`. SDK TeamSpeak требует `Node.js 22.12+`. На физических устройствах ещё нужно отдельно проверить подключение и двустороннюю передачу голоса. |
| **Демонстрация экрана** | Проверенные сборки Android WebView не предоставляют `getDisplayMedia`; нативная интеграция `MediaProjection` пока не реализована |
| **Фоновые звонки** | Постоянная foreground-служба аудио Android и фоновый двусторонний голос на реальных устройствах ещё не реализованы и не проверены |

::: tip Рекомендуемый вариант для мобильных сегодня
Если у вас уже развёрнут шлюз WebSpeak по HTTPS, откройте его URL прямо в мобильном браузере (Chrome, Edge или Safari) — так вы получите полноценный голос по WebRTC, улучшения для звонков при заблокированном экране, просмотр демонстрации экрана и адаптивный мобильный интерфейс.
:::

## Сборка отладочных APK в Windows

::: warning Используйте короткий путь к репозиторию
Клонируйте репозиторий в короткий путь, например `C:\src\webspeak`. Глубоко вложенные каталоги могут превысить ограничение Windows CMake/Ninja в 250 символов для путей объектных файлов.
:::

Убедитесь, что установлены **Node.js 22.12+**, **Android Studio (JDK + Android SDK)** и нативные инструменты сборки:

```powershell
# 1. Установите зависимости корня, web и mobile, затем синхронизируйте Capacitor
npm ci --ignore-scripts --no-audit --no-fund
npm rebuild @discordjs/opus --foreground-scripts --no-audit --no-fund
npm --prefix web ci --no-audit --no-fund
npm --prefix mobile ci --no-audit --no-fund
npm run android:sync

# 2. Соберите отладочные APK для каждого ABI с помощью Gradle
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
Set-Location web\android
.\gradlew.bat assembleDebug
```

Gradle сохраняет APK в `web/android/app/build/outputs/apk/debug/`:

- `arm64-v8a` — для большинства современных смартфонов Android
- `armeabi-v7a` — для старых 32-битных устройств
- `x86_64` — для эмуляторов Android

Полные примечания по сборке см. в [mobile/README.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/mobile/README.md) в репозитории.

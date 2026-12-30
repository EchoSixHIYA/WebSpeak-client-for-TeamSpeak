# Android プレビュー

WebSpeak の Android アプリは、Vue クライアントと軽量なローカル Node.js ゲートウェイを Capacitor シェルに同梱したものです。起動すると `127.0.0.1:3040` でループバック専用のゲートウェイを立ち上げ、LAN にポートを公開せず WebView 内で開きます。

::: warning プレビュー版（サイドロード専用）
[GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) には、`arm64-v8a`・`armeabi-v7a`・`x86_64` 向けの**デバッグ署名済み APK** が含まれています。手動サイドロードによるテスト向けであり、Google Play 配布用ではありません。
:::

## 起動しない場合と参加後に無音になる場合 {#startup}

Android 15 の `x86_64` エミュレーターで、`v0.3.7` APK の内蔵ゲートウェイが `Invalid property name in character class` で起動に失敗しました。この結果は当該エミュレーターに限られます。接続画面が出ない場合はブラウザーから HTTPS サイトを開いてください。参加後に音が出ない場合は[録音と再生を確認](/ja/guide/join-a-call#test)します。

## 対応範囲と現在の制約

| 項目 | 内容 |
| --- | --- |
| **ローカルゲートウェイの範囲** | 参加画面、公開設定、スキン、参加チケットエンドポイント、音声 WebSocket ブリッジのみ提供。`/admin` とサーバー側のスキン管理は無効 |
| **音声トランスポートとコーデック** | ゲートウェイ WebRTC 音声は無効。ネイティブ `@discordjs/opus` の代わりに JavaScript/WASM 版 `opusscript` コーデックを使った互換音声経路を使用 |
| **同梱 Node.js ランタイム** | 同梱の `Node.js 18.20.4` に対し、TeamSpeak SDK は `Node.js 22.12+` を要求します。実機での接続と双方向通話は個別に確認が必要です。 |
| **画面共有** | 検証済み Android WebView ビルドでは `getDisplayMedia` が公開されておらず、ネイティブ `MediaProjection` 連携は未実装です |
| **バックグラウンド通話** | 永続的な Android フォアグラウンド音声サービスおよび実機バックグラウンド双方向音声は未実装・未検証です |

::: tip 現時点でのおすすめモバイル体験
すでに HTTPS で WebSpeak ゲートウェイをホストしている場合は、スマートフォンのブラウザー（Chrome・Edge・Safari）から直接ゲートウェイの URL を開いてください。フル機能の WebRTC 音声、ロック画面通話の改善、画面共有視聴、レスポンシブなモバイルワークスペースを利用できます。
:::

## Windows でデバッグ APK をビルドする

::: warning 短いチェックアウトパスを使用してください
`C:\src\webspeak` のような短いパスにリポジトリをクローンしてください。深い階層では Windows の CMake/Ninja の 250 文字パス上限に抵触することがあります。
:::

**Node.js 22.12+**、**Android Studio（JDK + Android SDK）**、およびネイティブビルドツールがインストールされていることを確認します：

```powershell
# 1. ルート、web、mobile の依存関係をインストールし、Capacitor を同期
npm ci --ignore-scripts --no-audit --no-fund
npm rebuild @discordjs/opus --foreground-scripts --no-audit --no-fund
npm --prefix web ci --no-audit --no-fund
npm --prefix mobile ci --no-audit --no-fund
npm run android:sync

# 2. Gradle で ABI ごとのデバッグ APK をビルド
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
Set-Location web\android
.\gradlew.bat assembleDebug
```

Gradle は `web/android/app/build/outputs/apk/debug/` に APK を出力します：

- `arm64-v8a`：大半の現行 Android スマートフォン向け
- `armeabi-v7a`：旧型の 32-bit 端末向け
- `x86_64`：Android エミュレーター向け

詳細なビルド手順はリポジトリ内の [mobile/README.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/mobile/README.md) を参照してください。

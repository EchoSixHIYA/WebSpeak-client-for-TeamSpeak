# スキン開発リファレンス

`.wskin` の構成、ワークスペースの設定、公開時の確認項目を説明します。利用者向けの手順は[スキンの選択と管理](/ja/extensions/skins)を参照してください。

[開発ガイド](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/SKIN_DEVELOPMENT.md) · [Pro のソースとビルド手順]([2 種類の Pro スキン](/ja/extensions/skins)を 1.0.2 に更新し、メニューの先頭に移動しました。スキン ID、利用者の選択、インスタンスの既定値は変わりません。) · [Agent Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md)

## ポータビリティとパッケージ構成 {#_1-ポータビリティとパッケージ構成}

`.wskin` は ZIP 形式です。ルートに `manifest.json` とエントリー用の CSS ファイルを置きます。スタイルは公開ページだけに適用され、管理画面には影響しません。

```text
manifest.json                   # 必須：ID、バージョン、schemaVersion、エントリー定義
skin.css                        # 必須：自動スコープ化されるスキンスタイルシート
content.json                    # 任意：ランディング文言と多言語上書き
layout.json                     # v2 で必須 / v3-v4 で任意：既定レイアウト
components.json                 # v3 で任意：宣言的ウィジェットまたは全面サーフェス
chrome.json                     # v3/v4 で任意：ホスト装飾、ビットマップアイコン、復元スロット
theme.json                      # v3/v4 で任意：有界セマンティックテーマトークン
assets/                         # 同梱画像（PNG/JPG/WebP/AVIF/GIF、SVG 不可）と WOFF2 フォント
plugins.json                    # v4 で必須：1 ～ 64 個のプラグイン記述子
plugins/<id>/index.wasm         # v4 制限付き Wasm エントリー（.js は検証・キャッシュのみで未実行）
plugins/<id>/style.css          # 任意の v4 プラグインスタイルシート
plugins/<id>/assets/            # v4 プラグイン専用の画像／フォント
```

- パス区切りは `/`、大文字小文字を区別し、アーカイブのルートからの相対パスで記述します。外部 URL、シンボリックリンク、未宣言ファイル（`README.md` など）は拒否されます。

v3 または v4 の `workspace` 内に `"mode": "persistent"` を指定すると、切断や再読み込みの後もワークスペースに留まります。接続状態の確認と再接続のために `voice.connection-status` と `voice.connect` を配置します。

### 最初のパッケージを作る {#workspace}

以下を `manifest.json` として保存し、同じフォルダーに `skin.css` を作ります。独自の ID で [Pro のワークスペース設定](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/examples/modern)を利用する例です。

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

`layout: "split"` には `stage: "tabs"` が必要です。`joinForm: "compact"` は単独でも使えます。表示領域の幅が 740 CSS ピクセル以下になるとモバイル用のナビゲーションに切り替わります。

2 ファイルをフォルダーごとではなく ZIP の直下に入れ、`sample-workspace.wskin` に改名します。テスト環境の `/admin/skins` でアップロードして有効にし、ホームで選びます。公開前に ID、作者、ライセンスを差し替えてください。

### 初期表示とドッキングしたウィンドウ {#startup}

[未リリース](/ja/guide/changelog#unreleased) · [06cc76e](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/commit/06cc76ed2c8e286345a5fbc1fa776dd925fcf25c)

**初期表示。** フロントエンドのビルド時に、配布対象として登録されたスタイル専用スキンを検証し、個別のファイルを生成します。ブラウザーは使用する可能性の高いファイルを先読みします。取得できなければインストール済みのコピーまたは `.wskin` のダウンロードを試みます。外部の作者が配布するのは `.wskin` だけです。

**ドッキング時。** `[data-ws-part="host.plugins.stage"]` に `border-radius` を設定すると、計算後の値がウィンドウと `iframe` に反映されます。フローティングウィンドウの形は変わりません。右側にパネルが接する場合は、左下だけを丸められます。

**確認。** キャッシュを無効にし、低速回線で両方の Pro スキンのホームとデモを確認します。新しいブラウザープロファイルで既定のスキンも確認します。接続フォームの初回表示から選択した配色になることを確認します。

ブラウザーのキャッシュを無効にし、幅 740 と 741 ピクセルでホームを再読み込みします。ルームでアプリを開き、チャットに切り替え、右パネルを開閉します。アプリの状態、角丸、ライブラリへのアクセスを確認します。

### `manifest.json` の規則

- `id`：最大 80 文字（小文字英数字、`.`、`-`）。`builtin.` で始めることや、保護 ID（`builtin.light`、`builtin.dark`、`community.illusia-voice`、`community.kaak-voice`、`community.ts3-classic-console`、`official.modern-light`、`official.modern-dark`）との衝突は禁止です。
- 必須フィールド：`schemaVersion`（`1` / `2` / `3` / `4`）、`id`、`name`、`author`、`license`、`version`、`minAppVersion`、`entry`。`packageType` は v2 で `"layout-skin"`、v3/v4 で `"open-skin"` とします。
- 最低ランタイム要件のマイルストーン：`voice.plugin-launcher`（`≥ 0.3.2`）、`chrome.json` `mode: "toolbar"` および `voice.plugin-rail`（`≥ 0.3.4-dev`）、`theme.json` および `voice.stage*`（`≥ 0.3.6`）。

## スキーマの進化（v1 – v4）と厳格な上限 {#_2-スキーマの進化-v1-–-v4-と厳格な上限}

| スキーマ | できること | CSS スコープと規則 | 主な上限 |
| --- | --- | --- | --- |
| **v1** | 見た目とアートワーク | 装飾プロパティのみ許可。レイアウト／配置／サイズ／display／pointer の変更は禁止 | ZIP ≤ 20 MiB、展開後 ≤ 50 MiB、ファイル数 ≤ 128 |
| **v2** | v1 + 宣言的 `layout.json` | v1 と同じ CSS 制約。端末別（`desktop`/`tablet`/`mobile`）のオフセット・サイズ・表示・`order`（`-100..100`）は `layout.json` に記述 | `home.security-note`、接続状態、エラー UI は非表示不可 |
| **v3** | オープンスキン（`components.json`） | 公開ページで完全な CSS レイアウトとレスポンシブメディアクエリが利用可能。保護コントロールの非表示・画面外移動・無効化は禁止 | `components.json` ≤ 256 KiB。v3 上限：128 コンポーネント / 2,048 ノード / 深さ 32 / 繰り返し 250 行 / 描画 8,192 ノード / 64 ローカル状態＆アクション |
| **v4** | v3 + `plugins.json` 制限付き Wasm | v3 と同様＋スコープ済みプラグイン CSS（各 ≤ 512 KiB） | 1–64 プラグイン、Wasm ≤ 256 KiB、データ投影 ≤ 48 KiB、UI 出力 ≤ 256 KiB、1 ページあたり同時 Wasm ワーカー最大 2 / キュー 64 ジョブ。**JS は一切実行不可** |

### `theme.json` セマンティックトークン（v3 / v4）

`color`（`canvas`、`surface`、`surfaceRaised`、`field`、`textPrimary`、`textSecondary`、`textTertiary`、`border`、`borderStrong`、`accent`、`accentHover`、`onAccent`、`accentSoft`、`success`、`warning`、`danger`、`info`）、`dimension`（`radiusControl`、`radiusCard`、`radiusOverlay`、`spaceBase`）、および `fontFamily` を受け付け、旧 CSS 変数エイリアスとともにスキンルートへ展開します。

### 公開ホストウィジェット（v3 `components.json`）

- **ホーム**：`home.connection-form`、`home.connection-status`、`home.visitor-count`、`home.server-announcement`、`home.social-links`（`options.communityLinks: false`）、`home.identity-provider`、`app.skin-switcher`、`app.language-switcher`。
- **音声ワークスペース**：`voice.channel-panel`、`voice.channel-tree`（`layout: "server-sidebar"`、`options.memberActions`、`options.memberDragDrop`、`voice.channel-spacer` による TeamSpeak 区切り）、`voice.member-cards`（`options.memberActions`、`options.screenShare`）、`voice.chat-panel`、`voice.audio-controls`、`voice.screen-share-player`、`voice.screen-share-start`（信頼されたクリックでキャプチャ開始必須）、`voice.whisper-controls`、`voice.performance-panel`、`voice.connection-controls`、`voice.disconnect-control`、`voice.server-header`、`voice.server-banner`、`voice.server-switcher`。
- **プラグインとステージ**：`voice.plugin-launcher`（`options.pluginPresentation`: `dialog` / `drawer-below` / `drawer-side`）、`voice.plugin-rail`、一体型の `voice.stage` または分離型の `voice.stage-tabs` + `voice.stage-content`（1 つの音声サーフェスにつきステージは 1 組のみ配置し、追加の `voice.screen-share-player` と併用しないこと）。

## データ権限・ローカル保存・ホストアクション {#_3-データ権限・ローカル保存・ホストアクション}

サーバーアドレス、パスワード、ID キー、Cookie、個人メッセージ、生音声、画面ストリームが**スキンデータへ渡ることは決してありません**。承認はスキン／プラグインのバージョン、ページ、ダイジェストに紐づきます：

| 権限 ID | 公開されるデータ / 機能 |
| --- | --- |
| `session.status.read` | 接続状態、チャンネル、IP／ホスト名形式を取り除いたサニタイズ済み `serverLabel` |
| `session.channels.read` | チャンネルツリー、人数、`maxClients`、`displayName` / `isSpacer` / `spacerAlignment` / `spacerStyle` |
| `session.members.read` | 可視メンバー名、所属チャンネル、発話／ミュート／離席状態、`screenSharing` / `screenShareStreamId` |
| `session.memberAvatars.read` | 信頼されたホストウィジェットにキャッシュ済みアバターを描画させる（バイト列や URL はスキンへ非公開） |
| `chat.channel.read` / `chat.channel.send` | 現在の公開チャンネルメッセージのみ（個人チャット不可） |
| `favorites.read` / `servers.quickList.read` | 名称と不透明なローカルトークン（`favorites.switch` / `servers.quickList.switch` と併用） |
| `audio.status.read` / `audio.noise.control` / `audio.microphone.control` / `audio.output.control` | ミュート、ノイズ抑制、伴奏、出力音量の制御 |
| `voice.whisper.status.read` / `voice.screenShare.status.read` / `voice.screenShare.read` / `voice.screenShare.control` | ささやきおよび画面共有の状態・視聴・制御 |
| `session.channel.join` / `session.invite.copy` / `voice.connect` / `voice.disconnect` | チャンネル移動、期限付き招待ダイアログ（1–43,200 分）、接続、切断 |
| `member.volume.control` / `ui.toast.show` / `diagnostics.export` | メンバー別ローカル音量、プレーンテキストトースト、サニタイズ済み診断エクスポート |
| `ui.surface.replace` / `ui.input.read` | ページ全面置換／スキン所有入力の読み取り（password/file/hidden は常に拒否） |
| `plugin.storage.local` | 分離された小規模 UI 設定ストレージ（最大 64 キー、値 4 KiB 上限、名前空間あたり合計 16 KiB） |

v4 Wasm KV ABI：同期型の `storage_get` / `storage_set` / `storage_delete` はジョブ単位のスナップショットに対して実行され、正常終了時にアトミックにコミットされます（`ui-state:` キーは宣言的状態向けに予約）。

## Host Chrome 装飾・保護コントロール・`chrome.json` {#_4-host-chrome-装飾・保護コントロール・chrome-json}

### Closed Shadow DOM と遮断不能な復元操作

- `host.recovery`、`app.skin-load-recovery`、および許可ダイアログは **closed Shadow DOM ＋ ブラウザートップレイヤー**（`popover="manual"` / `<dialog>.showModal()`）に描画されるため、`z-index: 2147483647` や `:root ~ *` 兄弟セレクターで覆い隠すことはできません。
- **`Ctrl+Alt+Shift+R`**（macOS では `⌘+⌥+⇧+R`、キャプチャフェーズで物理キー `KeyR` を判定）を押すと、完全な復元カプセルが即座にトップレイヤーへ表示されます。
- 未ドッキングのフローティングカプセルは、可視の対話要素との重なりを自動回避し、トーストの下を透過判定し、セーフエリアインセットを尊重します。

### `chrome.json` 仕様（最大 32 KiB）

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

- **`visibleParts` / `hiddenParts`**：28 項目の装飾許可リスト（`host.watermark`、`host.hint`、`host.voice-status-decoration`、`host.plugins.launcher`、`home.footer.decoration`、`home.features`、`voice.activity.artwork` など）に限定され、30 個の保護コントロールは絶対に非表示にできません。インスタンス全体の既定非表示は `WEBSPEAK_HOST_CHROME_HIDDEN_PARTS` で指定可能です。
- **`icons`**：5 つのアイコンスロット（`host.plugins.launcher`、`language.trigger`、`skin.trigger`、`home.toolbar.settings`、`voice.performance`）に対し最大 16 エントリ。`assets/icons/` 配下のラスタービットマップのみ許可（各 ≤ 64 KiB、合計 ≤ 512 KiB、SVG 不可）。
- **`slots`**：一体型の `host.recovery`（`capsule` または `toolbar`）か、排他的な `host.recovery.built-in` + `host.recovery.library`（`toolbar` 専用）のいずれかを宣言します。`anchor` は単一パーツまたは 1–8 件の候補配列を受け付け、`mode: "toolbar"` は `appearance: "label" | "icon" | "icon-and-label"` をサポートし標準の `host.plugins.launcher` の重複を除去します。アンカー欠落や遮蔽時は即座に完全なフローティングカプセルへフォールバックします。
- **保護コントロール用トークン**：
  - グローバルの `--skin-host-{accent,background,foreground,border,radius,font,size}` に加え、個別上書き用の `--skin-recovery-*`、`--skin-permission-*`、`--skin-load-recovery-*`、さらにツールバー用 `--skin-recovery-toolbar-*` / `--skin-host-toolbar-*`（`hover-background`、`hover-border`、`surface`、`font-size`、`padding`、`height`、`shadow`、`gap`、`icon-size`）。
  - ホストは WCAG コントラスト比（テキスト `≥ 4.5`、アクセント／枠線 `≥ 3.0`）を検証し、空白グリフ偽装を防ぐため保護コントロールではスキンの `@font-face` を無視します。検証不合格時はホスト既定スタイルへ安全にフォールバックします。

## アーカイブ上限とローカルエディター {#_5-アーカイブ上限とローカルエディター}

| 項目 | 上限 | 項目 | 上限 |
| --- | ---: | --- | ---: |
| `.wskin` ZIP | `20 MiB` | 単一画像（プレビュー含む） | `16 MiB` |
| 展開後合計 | `50 MiB` | 単一 WOFF2 フォント | `4 MiB` |
| ZIP エントリ数 | `128` | 単一 CSS ファイル | `512 KiB` |
| `content.json` / `components.json` / `plugins.json` | `256 KiB` | 1 インスタンスのスキン数／総容量 | `50` / `200 MiB` |

- 同じブラウザーで `/admin` にログインすると、公開ページ上でローカルのレイアウト・コンポーネント構造エディターが解放されます。編集結果はスキン ID／バージョンごとにローカル保持され、同一のスキーマ・権限バリデーターを通過します。

## リポジトリ同梱のリファレンススキン一覧 {#_6-リポジトリ同梱のリファレンススキン一覧}

| サンプルスキン | スキーマと最低バージョン | デモしている機能 | ビルドコマンド |
| --- | --- | --- | --- |
| **昼モード Pro / 夜モード Pro** | v3 (`≥ 0.3.8`) | 左右の幅調整、チャットと通話の入れ替え、モバイルでのサーバー切り替え | `npm run skin:modern:build` |
| **Classic（`ts3-classic-console`）** | v3 / 公式内蔵 | 明るいクラシック調、ヘッダー `mode: "toolbar"` 復元、`drawer-below` ライブラリ、`voice.plugin-rail` | `npm run skin:classic:build` |
| **ILLUSIA Voice** | v3 / 公式内蔵 | 半透明ガラス表現、ローカルマスコット素材、チャンネル状態カード、レターボックス付き画面プレーヤー | `npm run skin:illusia:build` |
| **KAAK Voice** | v3 / 公式サンプル内蔵 | 86px サーバーレール＋290px チャンネルツリー＋ワイド参加者ステージ＋折りたたみチャット＋グリーン配色 | `npm run skin:kaak:build` |
| **Stage Surface** | v3（`≥ 0.3.6`） | `theme.json` ＋分離型 `voice.stage-tabs`＆`voice.stage-content` の 3 カラムワークスペース | `npm run skin:stage:build` |
| **Host Chrome Toolbar** | v3（`≥ 0.3.4-dev.0`） | 最小の `chrome.json` `mode: "toolbar"`、`appearance: "icon"`、アンカー候補、カプセルフォールバック | `npm run skin:host-chrome:build` |
| **Discord Voice** | v3（`≥ 0.3.2`） | 独立コミュニティ参考実装（`Huddle-Up-Forge/webspeak-skin-discord-voice`） | `node web/scripts/build-discord-voice-skin.mjs` |
| **Open Voice Surface / Harbor Voice** | v3 | フル宣言ページのひな型および純粋なコンポーネントサーフェス検証パッケージ | `npm run skin:open-voice:build` / `npm run skin:harbor:build` |

## スキンストア公開と Agent Skill ワークフロー {#_7-スキンストア公開と-agent-skill-ワークフロー}

1. `.wskin` をビルドし、クライアント側・サーバー側の両インポーターで検証します（デスクトップ／モバイル配置、5 言語 UI、コントラスト、キーボードフォーカス、`prefers-reduced-motion`、`Ctrl+Alt+Shift+R` を確認）。
2. 完成したパッケージをリポジトリにプッシュします。アーカイブ全体の SHA-256 を計算し、64 桁の小文字の 16 進数で `package.sha256` に記録します。既定ブランチのルートに `skin.json` を公開します。`ref` にリリースタグまたはパッケージを含むコミットの 40 文字の ID を指定します。
   - メタデータ · `schemaVersion: 1`, `id`, `name`, `version`, `author`, `license`, `description`, `minAppVersion`, `package: { ref, path, sha256 }`
3. 新規掲載時は [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) の `index.json` へ `{ id, repository }` を追加する PR を提出します。以降の更新はご自身のリポジトリ側の `skin.json` を書き換えるだけで反映されます。`.agents/skills/webspeak-skin-development/SKILL.md` を利用すると、検証とカタログ PR 作成を自動化できます。

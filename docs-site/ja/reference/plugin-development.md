# プラグイン開発リファレンス

`.wplugin` の開発では、最初にアプリの適用範囲、権限、設定項目を決めます。既存のパッケージは[プラグインのインストールと設定](/ja/extensions/plugins)を参照してください。

[PLUGIN_DEVELOPMENT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/PLUGIN_DEVELOPMENT.md) · [Agent Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md)

## ランタイムモデルとデプロイ {#_1-ランタイムモデルとデプロイ}

機能プラグインは `.wskin` スキンとは完全に独立した Web アプリケーション（HTML/CSS/JS フロントエンド＋任意の Node.js バックエンド）です。ホストは認証済みコンテキスト、設定、ライフサイクル分離、および独立オリジンを提供するのみで、特定機能向けの業務 API や `room.read/write` テーブルは提供しません。

### 独立アプリオリジンとプロキシ

プラグインランタイムは既定で `0.0.0.0:3042` で待ち受けます：

| 環境変数 | 既定値 | 用途 |
| --- | --- | --- |
| `WEBSPEAK_PLUGIN_PORT` | `3042` | アプリランタイムのポート（変更には再起動が必要） |
| `WEBSPEAK_PLUGIN_HOST` | `0.0.0.0` | 待ち受けアドレス（変更には再起動が必要） |
| `WEBSPEAK_PLUGIN_PUBLIC_ORIGIN` | 空 | 初期の公開 HTTPS オリジン（例：`https://apps.example.com`）。`/admin/plugins` の保存値が優先 |

- **オリジン分離の必須要件**：公開デプロイではメインの WebSpeak サイトとは別の**独立した HTTPS ドメイン**を割り当てる必要があります（メインサイトと同一オリジンの場合、アプリの起動が拒否されます）。ローカルの `127.0.0.1` は自動的に `localhost:3042` と対になります（逆も同様）。
- **プロキシ規則**：すべてのパスを `:3042` へ転送し、WebSocket アップグレードと非バッファ SSE ストリームを維持してください。**`/apps/...` に含まれる一時トークンをログ出力せず**、メインサイトと親ドメイン Cookie を共有しないでください。
- **障害分離**：プラグインポートのバインドに失敗しても、メインサイトと音声ゲートウェイは正常稼働を続け、`/admin/plugins` に利用不可と表示されます。全アプリが `PLUGIN_PUBLIC_ORIGIN_REQUIRED` で開けない場合は、公開オリジン設定・DNS・TLS 証明書・プロキシ設定を最初に確認してください。

### 信頼と審査の境界

- フロントエンドは分離オリジンの iframe 内で読み込まれます。同じアプリオリジンを共有するアプリ同士はオリジン単位のブラウザーストレージを共有するため、キーにはプラグイン ID プレフィックスを付けてください（相互に信頼しないアプリ間の分離境界ではありません）。
- 任意の Node バックエンドは **WebSpeak OS サービスアカウントの権限**を持つ子プロセスとして実行されます。プロセス分離と `256 MiB` の JS ヒープ上限はライフサイクルと障害制御のためのものであり、**悪意あるコードに対するサンドボックスではありません**。
- 新規インストールおよび更新のたびに信頼は取り消されて無効化されるため、管理者がコードと依存関係を審査したうえで再有効化する必要があります。

## スコープ（`server` / `instance`）と識別子 {#_2-スコープ-server-instance-と識別子}

- **`server`**：SRV / Nickname 解決後の実際の TeamSpeak `host:port` とチャンネル単位で訪問者をグループ化します。チャンネルを移動するとパネルの再オープンが必要です。
- **`instance`**：同じ音声ゲートウェイに接続している訪問者間でコンテキストを共有し、チャンネル変更もコンテキスト更新としてリアルタイム通知します。
- スコープが提供するのは入場制御とグルーピングキー（`scope.key`）のみであり、**ルーム状態の同期は行いません**。バックエンドはホスト検証済みの `req.webspeak.scope.key` を認可キーとして使用し、生のファイルシステムパスとして扱わないでください。
- 切断、再接続、更新、無効化、再起動、設定変更、アンインストール時には即座にトークンが失効し、HTTP/SSE/WS セッションが終了します。

## パッケージ構成・アイコン・制限・ビルダー {#_3-パッケージ構成・アイコン・制限・ビルダー}

`docs/templates/plugin-app/` をひな型としてコピーしてください：

```text
my-app/
  manifest.json
  client/index.html
  client/main.js
  client/style.css
  client/assets/icon.png  # 任意：静的 PNG、128×128 推奨、64 KiB 以下、512px 以下
  server/main.mjs         # 任意（.mjs / .cjs）
  server/node_modules/    # 任意：審査済み実行時依存関係（ホストは npm install を実行しません）
```

- フロントエンドアセットは必ず**相対パス**を使用してください（ルート `/` を前提にしないこと）。
- アイコンは静的 PNG のみ許可されます（外部 URL、SVG、APNG、パストラバーサル不可）。
- 依存関係ゼロの単体パッケージャー（ご自身のプラグインリポジトリへコピーして利用可能）：

```bash
node scripts/build-plugin.mjs docs/templates/plugin-app /tmp/application.wplugin
```

- `.wplugin` は UTF-8 JSON `{ manifest, files }` で、相対パスを `{ encoding: "utf8" | "base64", data }` へマッピングした形式です。
- **厳格な検証上限**：アーカイブ `≤ 48 MiB`、デコード後合計 `≤ 32 MiB`、単一ファイル `≤ 16 MiB`、最大 `4096` ファイル、1 インスタンスあたり最大 `50` 導入プラグイン。パストラバーサル、シンボリックリンク、Windows デバイス名、大文字小文字衝突は禁止。エントリーファイルは UTF-8 必須。ホスト要件は Node `22.12+`。

## ブラウザーコンテキストと API v2 / v3 {#_4-ブラウザーコンテキストと-api-v2-v3}

アプリスクリプト実行前に `window.webspeak` として注入されます：

| フィールド | API v2 | API v3 |
| --- | --- | --- |
| `apiVersion` | `2` | `3`（最大 32 個の `capabilities` を宣言。旧 `permissions` は拒否） |
| `capabilities` | 空（`invoke` 利用不可） | ホスト検証済みの宣言済み機能リスト |
| `plugin` | マニフェストオブジェクト | 同左 |
| `self` | 公開 `id` / `nickname` / `uid?` | `id`/`nickname` は `host.session.read`、`uid` は `host.directory.read` が必要 |
| `connection` | `target`、`channelId`、公開 `members` を含む | 機能許可に応じた `channelId` と `members`。**`target` は除外** |
| `scope` | `{ type, key }` | `server` スコープではプロセス単位の不透明な `scope.key`（ゲートウェイ再起動で変化） |
| `config` | 管理者設定の公開 JSON | 同左 |
| `theme` / `language` | `<html>` に同期される `light/dark` と `zh/en/de/ru/ja` | 同左 |
| `appId` | 一時的な公開オープン ID | 同左 |
| `serverUrl` / `socketUrl` / `contextUrl` | セッション用バックエンドルート（フロントエンドのみなら `null`）とコンテキスト URL | 同左（一時認証情報を含むため**保存・ブロードキャスト・ログ出力厳禁**） |

### 安定版 API v3 ホスト RPC 機能（Capabilities）

厳格なオリジン、ウィンドウ送信元、インスタンス、マニフェスト、型、レート検証のもとで `await window.webspeak.invoke(capability, args)` を通じて呼び出します：

| 機能 ID | 引数 / 戻り値 | 起動時の利用者承認 |
| --- | --- | --- |
| `host.theme.read` | 引数なし → `{ theme, language, tokens }` ＋スキン変更時のライブ通知 | なし |
| `host.window.control` | `{ action: "minimize" \| "maximize" \| "close" }` | なし |
| `host.session.read` | 引数なし → 接続状態と `channelId`（認証情報・ホスト名なし） | なし |
| `host.directory.read` | 公開チャンネルメンバーと `uid` をコンテキストに含める | なし |
| `host.audio.read` | 引数なし → 接続状態、マイクミュート状態、出力ミュート状態 | なし |
| `host.audio.control` | `{ action: "toggleMicrophone" \| "toggleOutputMute" \| "openSettings" }` | **あり** |
| `host.chat.send` | `{ text }` をアクティブユーザーとして現在のチャンネルへプレーンテキスト送信 | **あり** |

## 任意の Node バックエンドとリソース上限 {#_5-任意の-node-バックエンドとリソース上限}

`{ handle(req, res), upgrade(req, socket, head), stop() }`（または直接 `(req, res) => ...` ハンドラー）を返すデフォルトエクスポート `activate({ dataDir, config, publicConfig, events, signal, log })` を定義します：

- `req.webspeak` にはホスト検証済みの `apiVersion`/`appId`/`self`/`connection`/`scope` が格納されます（管理者シークレットは含みません）。プロキシはメインサイトの Cookie、`Authorization`、偽装された `x-webspeak-*` ヘッダーを除去します。
- `dataDir` は更新・再起動・アンインストールを跨いで保持されます。展開済みコードディレクトリへ永続ファイルを書き込まないでください。
- `config` には復号済みの非公開 JSON（レスポンスやログへの露出厳禁）、`publicConfig` には公開 JSON が渡されます。
- `events`（`EventEmitter`）は開いているアプリパネルに対し `participantJoined`、`contextChanged`、`participantLeft`（`{ appId, selfId, scopeKey }`）を発火します。
- `signal` は停止・失効時にアボートされ、`log(level, message)` はレート制限付きデバッグログを出力します。

| ランタイム上限 | 値 |
| --- | --- |
| インスタンスあたりの稼働バックエンド子プロセス数 | 既定最大 `8` |
| 起動タイムアウト / 停止猶予 | `10 秒` / `2 秒` |
| バックエンドごとの JS ヒープ上限 | `256 MiB`（無限自動再起動なし。`/admin` から手動再起動） |
| 音声リンクあたり／全体のオープンセッション上限 | `8` / `800` |
| セッションあたりの同時プロキシ接続 / コンテキスト SSE | `32` / `4` |
| HTTP アイドルタイムアウト / SSE なしセッション回収 | `120 秒` / `90 秒` |

## ウィンドウ・共有ステージ・管理設定 {#_6-ウィンドウ・共有ステージ・管理設定}

- チャットに戻ったときや最小化したときは `iframe` が維持されます。終了時、別のアプリの起動時、権限の取り消し時にはリソースを解放してください。
- `ResizeObserver` で表示領域を監視します。ドッキング時はホストが[スキンの角丸](/ja/reference/skin-development#startup)に合わせて表示範囲を切り取ります。サイドパネルの開閉時に操作部が見えることを確認し、タイトルバーの重複を避けます。
- **管理画面設定**：`config`（公開）と `serverConfig`（非公開）を分けたコピー可能な `config.example.json` を用意してください。`/admin/plugins` は P2P ファイル転送・同時視聴・TSMusicBot 向けに専用フォームを備え、その他のアプリでは汎用型付きエディターを提供します。

## ストア配布とカタログ PR ワークフロー {#_7-ストア配布とカタログ-pr-ワークフロー}

公式カタログ：[Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin)（`schemaVersion: 2`）：

1. 独立した公開 GitHub リポジトリにソース、ライセンス、テスト、および `.wplugin` 成果物（`dist/community.my-app-1.2.0.wplugin` のようなバージョン付きファイル名に対応、安全なパス文字のみ、`≤ 160` 文字）を配置します。
2. 完成したパッケージをリポジトリにプッシュします。アーカイブ全体の SHA-256 を計算し、64 桁の小文字の 16 進数で `package.sha256` に記録します。既定ブランチの `plugin.json` に `manifest` と `package: { ref, path, sha256 }` を含めます。`ref` にはパッケージを含むコミットの 40 文字の ID を指定します。
3. 各インスタンスは最初に GitHub Raw を読み込み、レート制限や切断時には自動的に GitHub Contents API へフォールバックします（キャッシュ 5 分、オフライン猶予 30 分）。
4. 新規掲載時は `index.json` に `{ id, repository, metadataPath: "plugin.json" }` を追加し、カタログ側で `npm run verify` と `npm run verify:remote` を通過させて PR を作成します。以降のバージョンアップはご自身のリポジトリ側の `plugin.json` を更新するだけで反映されます。

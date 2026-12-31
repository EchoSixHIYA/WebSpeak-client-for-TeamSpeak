# プラグインのインストールと設定

プラグインでファイル転送や動画の同時視聴などのアプリを追加できます。管理者が `.wplugin` をインストールして実行環境を設定すると、メンバーはライブラリからアプリを開けます。[開発リファレンス](/ja/reference/plugin-development)も参照してください。

## デプロイ要件：独立した HTTPS アプリオリジン {#_1-デプロイ要件-独立した-https-アプリオリジン}

プラグインランタイムは既定で `0.0.0.0:3042` で待ち受けます。Cookie・ストレージ・DOM を確実に分離するため、**公開環境では必ずメインの WebSpeak サイトとは別の独立した HTTPS オリジンで公開**してください（メインサイトと同じオリジンは使用できません）。

```txt
# メインの WebSpeak サイト
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}

# 独立したプラグインオリジン（全パス、WebSocket アップグレード、非バッファ SSE を転送）
apps.example.com {
  reverse_proxy 127.0.0.1:3042
}
```

`/admin/plugins` → **アプリランタイム**に公開オリジン（例：`https://apps.example.com`）を保存します。コンソール設定は `WEBSPEAK_PLUGIN_PUBLIC_ORIGIN` より優先され、変更時は既存のプラグインセッションが失効します。ローカルホスト開発では、オリジン分離を保つため `127.0.0.1` と `localhost:3042`（およびその逆）が自動的に組み合わされます。

::: danger 信頼とセキュリティ境界
- **フロントエンド**：標準ブラウザー機能を持つ分離オリジンの iframe 内で動作します。
- **任意の Node バックエンド**：**WebSpeak サービスアカウントの OS 権限**を持つ子プロセスとして動作します。専用ディレクトリと 256 MiB の JS ヒープ上限は障害分離のためのものであり、**信頼できないコードに対するセキュリティサンドボックスではありません**。
- **手動コード審査**：管理者はコードと依存関係を確認したうえでスコープを割り当て、明示的に**信頼済み**としてマークしてから有効化する必要があります。**プラグインを更新するたびに信頼は取り消されて無効化**されるため、再審査が必要です。
:::

## アプリのインストール・設定・起動 {#setup}

1. `/admin/plugins` を開き、[Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) からアプリをインストールするか、ローカルの `.wplugin` アーカイブをアップロードします。
2. リポジトリと宣言された権限を確認し、スコープを選択します：
   - **`server` スコープ**：実際の TeamSpeak `host:port` とチャンネル単位で参加者をまとめます（チャンネル移動時に再オープンします）。
   - **`instance` スコープ**：同じ音声ゲートウェイに接続中の訪問者間でコンテキストを共有し、チャンネル移動時もリアルタイムに更新します。
3. 公開設定と、任意の**非公開設定**（`master.key` で暗号化され、有効化された Node バックエンドにのみ渡されます）を構成します：
   - 詳細設定を開き、**非公開設定の置き換え**（最上位型は `object`）を選んで `baseUrl` や API トークンなどのキーを追加します。置き換えるときは必要な非公開項目をすべて再入力してください。公開項目のみ変更する場合は**保持**のままにします。
   - P2P ファイル転送、同時視聴、TSMusicBot には専用フォームが組み込まれており、その他のアプリでは汎用項目エディターを使用します。
4. 必要に応じて**音声ツールバーに固定**にチェックを入れ、プラグインを**信頼済み**にして有効化します。
5. 該当スコープの音声ルーム内で、アプリライブラリまたは固定バーからアプリを開きます：
   - [Pro](/ja/extensions/skins#apps) · デスクトップで右パネルを開き、「固定アプリを管理」から「アプリライブラリを開く」を選びます。右パネルを閉じると、ライブラリのボタンは上部のツールバーに移ります。
   - アプリを開いた後はチャットのタブに戻れます。サイドパネルを開閉しても、ドッキングしたアプリは再読み込みされません。
   - **API v3 の起動時確認**：`host.audio.control` または `host.chat.send` を宣言するアプリは、開くたびに利用者へ明示的な許可確認ダイアログを表示します。

## パッケージ構成と API v2 / v3 {#_3-パッケージ構成と-api-v2-v3}

[docs/templates/plugin-app/](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/templates/plugin-app) のテンプレートから始められます：

```text
my-app/
  manifest.json
  client/
    index.html
    main.js
    style.css
    assets/icon.png     # 任意：静的 PNG、128×128 推奨、64 KiB 以下
  server/               # 任意：フロントエンドのみのアプリでは省略
    main.mjs
    node_modules/       # 任意：審査済みの実行時依存関係（ホストは npm install を実行しません）
```

最小の API v3 `manifest.json`：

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

### 安定版 API v3 ホスト機能（Capabilities）

既存の `apiVersion: 2` パッケージも引き続き完全サポートされます。`apiVersion: 3` は最小権限の原則に従い、最大 32 個の機能を宣言して `await webspeak.invoke(capability, args)` で呼び出します：

| 機能 ID | 動作 | 起動時の利用者確認 |
| --- | --- | --- |
| `host.theme.read` | `{theme, language, tokens}` のセマンティック CSS トークンを読み取り、テーマ変更をリアルタイム受信 | なし |
| `host.window.control` | ホストウィンドウに対して `{action: "minimize" \| "maximize" \| "close"}` を実行 | なし |
| `host.session.read` | 接続状態、自身の `id`／`nickname`、現在の `channelId` を読み取り（認証情報・サーバーアドレスは除外） | なし |
| `host.directory.read` | 公開チャンネルメンバー一覧とメンバー `uid` をコンテキストに含める | なし |
| `host.audio.read` | 接続状態、マイクミュート状態、出力ミュート状態を読み取り | なし |
| `host.audio.control` | `{action: "toggleMicrophone" \| "toggleOutputMute" \| "openSettings"}` を呼び出し | **あり** |
| `host.chat.send` | アクティブユーザーとして現在のチャンネルへプレーンテキストメッセージ `{text}` を送信 | **あり** |

### フロントエンドと任意の Node バックエンド実装例

上記の `manifest.json` と以下の 3 ファイルを `my-app` に保存します。フロントエンドのみの場合はマニフェストから `server` を削除し、`server/main.mjs` を省略します。バックエンドの確認ボタンは無効になります。

::: code-group

```html [client/index.html]
<!doctype html>
<html lang="ja">
  <meta charset="utf-8">
  <title>My Application</title>
  <button id="check" disabled>バックエンドを確認</button>
  <button id="minimize" disabled>最小化</button>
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

### パッケージングと開発者リンク

WebSpeak リポジトリのルートで実行します。`my-app` はプラグインのディレクトリに置き換えてください。

```bash
node scripts/build-plugin.mjs my-app application.wplugin
```

- [プラグイン開発リファレンス](/ja/reference/plugin-development) · [docs/PLUGIN_DEVELOPMENT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/PLUGIN_DEVELOPMENT.md)
- **Agent Skill**：[.agents/skills/webspeak-plugin-development/SKILL.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md)
- [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin)

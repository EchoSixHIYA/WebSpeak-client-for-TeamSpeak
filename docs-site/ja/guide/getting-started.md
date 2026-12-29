# 5 分でクイックスタート

WebSpeak は、既存の **TeamSpeak 3 / TeamSpeak 6** サーバーをそのままブラウザーで利用できるようにします。訪問者はリンクを開き、ニックネームを入力してマイク権限を許可するだけで、クライアントをインストールせずに通話・チャット・画面共有に参加できます。通常の音声セッションは標準の TeamSpeak クライアントプロトコルを使用するため、**Query の認証情報は不要**です。

::: warning 重要：TeamSpeak のフラッド対策（Anti-Flood）
すべてのブラウザーセッションが同じゲートウェイホストの IP から接続されるため、複数人が同時に参加または再接続すると TeamSpeak のクライアント側フラッド対策（`FLOOD_PROTECTION`）が作動することがあります。

- **信頼できるメンバー専用／プライベートサーバー**：TeamSpeak 管理者に**クライアントのフラッド対策を無効にする**よう依頼してください。
- **公開サーバー**：保護を維持したまま、必要に応じてクライアント Anti-Flood の IP ブロックしきい値を引き上げてください。
- ゲートウェイ IP を ServerQuery の許可リストに追加しても、音声接続は免除されません。
:::

## デプロイ方法を選ぶ

| 方法 | プラットフォームと前提条件 | データ保存先 | アップグレード | ガイド |
| --- | --- | --- | --- | --- |
| **Docker Compose（推奨）** | Docker Engine と Compose v2 を備えた Linux（`amd64` / `arm64`） | `webspeak-data` ボリューム（コンテナー内 `/data`） | ホスト上で `docker compose pull && docker compose up -d` を実行 | [Docker Compose と HTTPS](/ja/guide/docker) |
| **Linux Release パッケージ** | ベアメタル Linux `x64` / `ARM64`（Node.js ランタイム同梱） | ランチャー横の `data/` | フォアグラウンド実行の公式 `x64` 版は `/admin` からワンクリック更新に対応。ARM64 や systemd 配下は手動更新 | [Release パッケージとソースビルド](/ja/guide/release-and-source) |
| **Windows Release ZIP** | Windows `x64`（Node.js ランタイム同梱、Docker 不要） | ランチャー横の `data/` | プロセスを停止し、`data/`・`config.json`・`certs/` を残してアプリファイルを置き換え | [Release パッケージとソースビルド](/ja/guide/release-and-source) |
| **ソースからビルド** | Node.js `22.12+`、Git、Python / Make / C++ ツールチェーン | リポジトリ内の `data/` | 最新コミットを取得して再ビルド | [Release パッケージとソースビルド](/ja/guide/release-and-source) |
| **Android プレビュー APK** | Android サイドロード（内蔵ループバックゲートウェイ、`/admin` なし） | アプリ専用ストレージ | 新しいプレビュー APK を上書きインストール（実機音声は未検証） | [Android プレビュー](/ja/guide/android) |

::: tip 選び方の目安
- **Linux VPS / サーバー**：**Docker Compose** を使ってください（`network_mode: host` により同居する TeamSpeak サーバーへの到達と WebRTC UDP ポートの直接公開ができます）。
- **Windows サーバー**：host ネットワーク版の Compose ファイルは使わず、[GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) から `windows-x64.zip` をダウンロードしてください。
- **リージョン間の高速化**：入口ゲートウェイと[分散リレー（中継）モード](/ja/guide/relay)を組み合わせます。
:::

## 3 ステップの初回デプロイ

### ステップ 1：ゲートウェイを起動する

Linux Docker ホストで次を実行します：

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

ゲートウェイは初期設定で `3040/TCP` で待ち受けます。

### ステップ 2：`/admin` にログインしてパスワードを変更する

1. `http://127.0.0.1:3040/admin`（または `http://<your-host>:3040/admin`）を開きます。
2. `admin` / `admin` でログインします。
3. 外部公開する前に、直ちに **12 文字以上**の新しい管理者パスワードを設定します。

### ステップ 3：TeamSpeak 接続先を設定し HTTPS を有効化する

1. **サーバー**を開き、アクセス方式を選択します：
   - **固定サーバーモード**：管理者が指定した 1 台の TeamSpeak サーバーへ訪問者を接続します（TeamSpeak が同じホスト上にある場合はこのモードが必須です）。
   - **公開モード**：訪問者が公開 TeamSpeak アドレスを自由に入力できます（ループバックおよびプライベートネットワーク宛ては初期設定で遮断されます）。
2. サーバーアドレスを入力します：
   - 動的ポート：ホスト名だけ（例：`voice.example.com`）を入力しポートを空欄にすると、`_ts3._udp` SRV レコードを検索し、見つからない場合は `9987` を使用します。
   - 固定ポート：`voice.example.com:12345` または `voice.example.com#12345` と入力します（明示したポートは SRV より優先されます）。
   - IPv6 リテラル：`[2001:db8::1]#9987` の形式で指定します。
3. ブラウザーでマイク収音・ニューラルノイズ抑制・画面共有を利用できるよう、サイトを **HTTPS** で公開します（[Docker Compose と HTTPS](/ja/guide/docker) を参照）。
4. WebRTC を有効にする場合は、ホストのファイアウォールとクラウドのセキュリティグループの両方で、設定した UDP 範囲（初期値 `40000–40099/UDP`）を許可してください。

公開トップページを開くかルーム招待リンクを共有すれば、訪問者はブラウザーからそのまま参加できます。

## 次に読むおすすめページ

- [Docker Compose と HTTPS](/ja/guide/docker) — リバースプロキシ、永続ボリューム、安全なアップグレード
- [WebRTC・Cloudflare Tunnel・TURN](/ja/config/webrtc-and-tunnel) — プロキシや Tunnel 配下でも直接 UDP 優先で通話する設定
- [管理コンソールと TS 管理](/ja/config/administration) — アクセス方針、チャンネル通知音、任意の TS 管理機能
- [よくある質問とトラブル対処](/ja/faq/) — フラッド対策、WebRTC フォールバック、画面共有のチェックリスト

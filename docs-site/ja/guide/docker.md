# Docker Compose と HTTPS

Linux ホストで WebSpeak を運用する場合、Docker Compose が推奨方法です。公式イメージ `ghcr.io/echosixhiya/webspeak:latest` は `linux/amd64` と `linux/arm64` のマルチアーキテクチャビルドを提供しています。

::: info Linux のホストネットワーク利用について
リポジトリ同梱の `docker-compose.yml` は `network_mode: host` を使用します。これにより同じホスト上の TeamSpeak サーバーへ到達でき、NAT のオーバーヘッドなしで WebRTC の UDP ポート範囲を直接公開できます。Windows ホストでは代わりに [Windows ZIP Release パッケージ](/ja/guide/release-and-source)を使用してください。
:::

## サービスを起動する

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

既定の `docker-compose.yml` は最小構成になっています：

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

コンテナーの状態、ログ、ヘルスチェックエンドポイントを確認します：

```bash
docker compose ps
docker compose logs -f webspeak
curl -s http://127.0.0.1:3040/health
```

## HTTPS リバースプロキシ

ブラウザーでマイク収音、ノイズ抑制、画面共有を利用するにはセキュアコンテキスト（HTTPS または `localhost`）が必要です。Caddy や Nginx などのリバースプロキシで TLS を終端し、HTTP と WebSocket の通信を `127.0.0.1:3040` に転送してください。

### Caddy の設定例

`webspeak.example.com` をホストに向けたご自身のドメインに置き換えてください：

```txt
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}
```

### Nginx の必須設定

WebSocket アップグレードとクライアント IP 転送ヘッダーが透過されるよう設定します：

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

::: warning プロキシとメディア経路の注意
- WebSpeak は既定でループバック（`127.0.0.1` / `::1`）からの `X-Forwarded-For` を信頼します。リバースプロキシや `cloudflared` が別ホストから接続する場合は、その IP/CIDR を `WEBSPEAK_TRUSTED_PROXIES` に追加してください。
- プロキシや Tunnel 経由で HTTPS/WSS が開けても、WebRTC の UDP メディアが到達可能とは限りません。詳細は [WebRTC・Tunnel・TURN](/ja/config/webrtc-and-tunnel) を確認してください。
- 機能プラグイン（`.wplugin`）を公開運用するには、プラグイン実行ポート（既定 `3042`）へ転送する**独立した HTTPS ドメイン**が必要です。詳しくは[機能プラグイン](/ja/extensions/plugins)を参照してください。
:::

### ゲートウェイ直接 TLS（任意）

リバースプロキシを使わない場合は、作業ディレクトリに `certs/cert.pem` と `certs/key.pem` を配置してください。両方存在すれば WebSpeak は自動的に HTTPS で待ち受けます（証明書の自動生成は行いません）。

## 永続データとバックアップ

Docker 運用の状態はすべて `webspeak-data` ボリューム（コンテナー内 `/data`、`WEBSPEAK_DATA_DIR` で変更可能）に保存されます：

| ファイル | 役割 |
| --- | --- |
| `webspeak.db` | 管理者認証情報、TeamSpeak 接続先、アクセス方針、中継ノード、招待、監査ログ、訪問者メトリクスを保持する SQLite データベース |
| `master.key` | 保存済みシークレット（TS 管理認証情報、TURN シークレット、プラグイン非公開設定）を保護する暗号化キー |
| 導入済みスキン・プラグイン・通知音 | コンテナー再作成後も保持されます |

::: danger 必ず `webspeak.db` と `master.key` をセットで保管してください
インスタンスをバックアップまたは移行するときは、`webspeak.db` と対応する `master.key` の**両方**をコピーしてください。元の鍵がないと暗号化されたシークレットを復号できません。`/admin` から直接バックアップをエクスポートすることもできます。
:::

## 安全なアップグレード

Docker 環境では、管理コンソールから新しい安定版の確認はできますが、コンテナー内部からイメージ自体を差し替えることはできません。ホスト側で次を実行して更新してください：

```bash
git pull --ff-only
docker compose pull
docker compose up -d
```

::: danger `docker compose down -v` は実行しないでください
`docker compose down -v` を実行すると `webspeak-data` ボリュームが削除され、データベース・`master.key`・各種設定が永久に失われます。
:::

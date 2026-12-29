<div align="center" id="readme-top">
  <img src="./assets/webspeak-banner.png" alt="WebSpeak" width="100%" />
  <p><a href="./README.zh-CN.md">简体中文</a> &nbsp;·&nbsp; <a href="./README.en.md">English</a> &nbsp;·&nbsp; <a href="./README.de.md">Deutsch</a> &nbsp;·&nbsp; <a href="./README.ru.md">Русский</a> &nbsp;·&nbsp; <strong>日本語</strong></p>
  <h1>WebSpeak · 日本語</h1>
  <p><strong>ブラウザーから TeamSpeak 3 / 6 に参加。</strong></p>
  <p><a href="../README.md">プロジェクトトップ</a> · <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/">オンラインドキュメント (EN/ZH)</a> · <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest">安定版をダウンロード</a> · <a href="#latest-release-notes">更新履歴</a></p>
</div>

WebSpeak はブラウザークライアントとセルフホスト型の音声ゲートウェイを提供します。リンクを開くだけで、通話、チャット、画面共有ができます。管理者は接続先を固定するか、利用者による公開アドレスの入力を許可できます。

- **通話に参加する**　[オンラインデモ](#demo) · [機能](#features) · [画面プレビュー](#screenshots)
- **ゲートウェイを運用する**　[デプロイ](#deployment) · [管理](#administration) · [詳細設定](#advanced)
- **拡張機能とサポート**　[スキンとプラグイン](#extensions) · [トラブル対処](#troubleshooting) · [更新履歴](#changelog)

<a id="demo"></a>

## オンラインデモ

- [上海 · shanghai.webspeak.online](https://shanghai.webspeak.online)
- [香港 · webspeak.online](https://webspeak.online)

ホームと音声ワークスペースを体験できます。デモのネットワーク、負荷、稼働状況は変動します。

<a id="features"></a>

## 主な機能

| 機能 | 内容 |
| --- | --- |
| リアルタイム音声 | Opus、任意の WebRTC、WebSocket へのフォールバック。ミュート、VOX、デバイス選択、ブラウザー側ノイズ抑制、メンバー別音量に対応。 |
| チャンネルとメッセージ | チャンネルツリーと TeamSpeak 区切り、メンバー状態、移動、チャンネル・サーバー・個人チャット、Poke、ささやき、ローカル履歴。 |
| 画面と音声の共有 | ブラウザー間および対応する TeamSpeak 6 クライアントとの画面共有。品質、ビットレート、統計を設定でき、デスクトップではウィンドウやタブの音声も共有可能。 |
| ID と接続 | ID 保持、TS3 ID インポート・エクスポート、お気に入りと履歴、SRV・Nickname 名前解決、IPv4/IPv6、招待リンク。 |
| インスタンス管理 | 固定・公開接続先、アクセス方針、招待、セッション、ログ、診断、バックアップ、任意の TeamSpeak 管理接続。 |
| スキンと画面 | 昼・夜・ILLUSIA・KAAK・Classic、GitHub 経由の `.wskin` 配布、5 言語、レスポンシブ表示。 |
| 分散音声 | ブラウザーが選択した中継の音声ゲートウェイに直接接続し、ページの URL は入口インスタンスのまま維持。 |
| デプロイ方法 | Docker amd64/arm64、Windows x64・Linux x64/ARM64 サーバーパッケージ、Android プレビュー APK。 |

### TeamSpeak のバージョン互換性

音声接続には標準の TeamSpeak クライアントプロトコルを使い、Query の認証情報は不要です。任意の TS 管理機能では、別途 WebQuery / ServerQuery の認証情報を使用します。

- **TeamSpeak 3**: 先頭の `3.x` バージョンを使ってプロトコルを判定します。すべての旧バージョンを個別に検証しているわけではないため、古いサーバーは実際の環境で確認してください。
- **TeamSpeak 6**: 対応しています。TeamSpeak 6 ネイティブクライアントとの画面共有も可能です。
- **自動検出**: ゲートウェイはサーバーの `version` 応答を読み取り、接続診断に判定結果を記録します。
- ゲートウェイは上流 SDK `1.0.0-beta.24` の [`@honeybbq/teamspeak`](https://github.com/HoneyBBQ/teamspeak-js) を使用し、WebSpeak は TeamSpeak 3 と 6 を対象とします。

<a id="screenshots"></a>

## 画面プレビュー

![WebSpeak · 音声ワークスペース](./screenshots/webspeak-ja.png)

<details>
<summary>ホーム、オーディオ設定、メンバーメニューを表示</summary>

### ホーム

![WebSpeak · ホーム](./screenshots/webspeak-ja-home.png)

### オーディオ設定

![WebSpeak · オーディオ設定](./screenshots/webspeak-ja-audio.png)

### メンバーメニュー

![WebSpeak · メンバーメニュー](./screenshots/webspeak-ja-menu.png)

</details>

<a id="deployment"></a>

## デプロイと初期設定

> [!IMPORTANT]
> **TeamSpeak のフラッド対策（Anti-Flood）**　複数のユーザーが同じゲートウェイの IP アドレスから同時に接続または再接続すると、フラッド対策が作動することがあります。信頼できるユーザー専用の TeamSpeak サーバーでは、管理者に**クライアントのフラッド対策を無効にする**よう依頼してください。公開サーバーでは保護を維持し、必要に応じて IP ブロックのしきい値を引き上げてください。

Compose は `network_mode: host` を使う Linux Docker ホスト向けの構成です。Windows サーバーには Release パッケージを使用してください。

| 方法 | 用途 |
| --- | --- |
| Docker Compose | 常時稼働サーバーと簡単な更新 |
| Release パッケージ | Node.js やビルドツールを使わない起動 |
| ソースから | 開発やカスタマイズ |

### Docker Compose

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

起動後に `http://<your-host>:3040/admin` を開き、`admin` / `admin` でログインして直ちにパスワードを変更し、TeamSpeak を設定します。データは `webspeak-data` volume に保存されます。データベースを消さない場合は `docker compose down -v` を実行しないでください。

```bash
docker compose ps
docker compose logs -f webspeak
```

データを保持して更新：

```bash
git pull --ff-only
docker compose pull
docker compose up -d
```

### Release パッケージ

[Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) から `windows-x64.zip`、`linux-x64.tar.gz`、`linux-arm64.tar.gz` のいずれかを取得し、同梱ランチャーを実行します。Docker は amd64/arm64 に対応します。`arm64-v8a`、`armeabi-v7a`、`x86_64` の Android APK もあります。APK は手動インストールとテスト向けのデバッグ署名で、Google Play 用ではありません。実機 TeamSpeak 音声は未検証です。

### ソースから

```bash
git clone https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm --prefix web ci
npm run web:build
npm run build
npm start
```

ビルドには Node.js `>=22.12`、Python、Make、C/C++ コンパイラーが必要です。

### 初期設定

1. `http://<your-host>:3040/admin` を開きます。
2. `admin` / `admin` でログインし、直ちに 12 文字以上の新しいパスワードに変更します。
3. **サーバー**でアクセス方法と TeamSpeak の接続先を設定します。動的ポートの場合は `voice.example.com` と入力し、ポートを空欄にします。`_ts3._udp` の SRV レコードがなければ `9987` を使用します。ポートを固定するには `voice.example.com:12345` または `voice.example.com#12345` と入力します。
4. 公開時は HTTPS を設定し、WebRTC 有効時は指定した UDP 範囲全体を許可します。

### HTTPS とデータ保持

公開ページと WebSocket は HTTPS で提供してください。例えば、自分のドメインをホストに向け、Caddy から WebSpeak へ転送します。

```caddyfile
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}
```

例のドメインは自分のものに置き換えてください。リバースプロキシや Tunnel でページが開けても、WebRTC の UDP が到達可能とは限りません。[詳細設定](#advanced)を確認してください。パッケージとソースは `data/`、Docker は `webspeak-data` volume を使用します。移行・バックアップ時は `webspeak.db` と対応する `master.key` を一緒に保存します。

<a id="administration"></a>

## 管理コンソール

`/admin` で接続先、アクセス、WebRTC、中継、招待、アクティブセッション、ログ、バックアップを管理します。スキンストアは `/admin/skins`、機能プラグインストアは `/admin/plugins` です。

### チャンネルの通知音

`/admin/sounds` で中国語または英語の音声を選べます。入室、退室、切断の通知音は個別にアップロードできます。リセットすると選択した言語の標準音声に戻ります。利用者は音声設定で通知音を一括でオフにできます。

### 任意の TeamSpeak 管理

WebSpeak 管理画面と音声接続は、この機能に依存しません。固定サーバーモードで `/admin/ts-admin` を開き、TS 管理用の接続を設定します。

1. TS サーバーで WebQuery を有効にし、権限のある TS 管理者に API キーを作成してもらいます。WebQuery の HTTP/HTTPS URL とキーを入力します。WebSpeak のサイトではなく、TS Query サービスの URL です。TS3（3.12 以降）と TS6 に対応します。
2. 仮想サーバー ID `0` は固定接続先の音声ポートから選択します。制限付きキーでは許可された ID を入力してください。読み取りキーでは閲覧ができ、変更には書き込み可能なスコープと対応する TS 権限が必要です。
3. ServerQuery SSH、または TS3 の ServerQuery TCP も選べます。Query ホスト（空欄は固定接続先）、ポート、ユーザー名、パスワードを入力し、SSH では信頼できるホストキーのフィンガープリントも指定します。OS への SSH ログインではありません。TCP は暗号化されないため信頼できるネットワークで使用します。HTTPS 証明書はゲートウェイで信頼されている必要があります。
4. 保存して接続または更新します。サーバー設定、チャンネル管理、メンバーの移動・退出・ID による BAN、グループ割り当て、BAN 解除に対応します。操作には確認が必要で、TS が権限を検証します。リストは手動更新します。

認証情報はサーバーで暗号化され、API から返されません。データベースと `master.key` を一緒にバックアップしてください。管理接続の失敗は WebSpeak 管理画面や音声に影響しません。UID による BAN で同じゲートウェイ IP を使う他のユーザーへの影響を避けます。

<a id="advanced"></a>

## 詳細設定

### WebRTC

**管理コンソール → サーバー → 詳細設定** で有効にします。無効の状態で UDP ポート範囲（初期値 `40000–40099`）を設定し、ファイアウォールで許可して保存してください。有効中は範囲がロックされ、新しい接続で WebRTC を使用します。非対応のブラウザは互換トランスポートに戻ります。公開サイトでは HTTPS が必要です。

### リバースプロキシ・TCP Tunnel 経由の音声 WebRTC

**サーバー → 詳細設定** の**公開メディアアドレス**には、UDP で到達可能な音声ゲートウェイの IP またはドメインを入力します。スキーム、パス、ポートは含めません。ページのリクエストから推測する接続先より優先され、プロキシのドメインが音声にも到達可能とは限りません。

**IPv6 候補**は任意で、IPv4 も維持します。IPv6 の経路とファイアウォール許可が必要です。**音声 STUN** に `stun:turn.teamspeak.com:3478` を設定すると、ブラウザーとゲートウェイが同じサービスを使います。空欄では従来どおり、ゲートウェイのライブラリ内蔵 STUN を使い、ブラウザーには設定しません。IPv4 で到達可能な UDP STUN ドメイン・IPv4 アドレスに対応し、IPv6 リテラルや TURN 認証情報は指定できません。

保存後に再接続してください。ページと WebSocket に到達できても、UDP メディアが到達可能とは限りません。UDP 範囲全体を許可し、固定ポート転送では番号を維持します。STUN はアドレスを検出するだけで音声を中継せず、すべての NAT を通過できるわけでもありません。

モバイル回線や UDP が遮断される環境では、**管理コンソール → サーバー → 音声**で外部 TURN を任意のフォールバックとして設定できます。TURN REST URL、共有シークレット、認証情報の有効期限を入力してください。対応する環境変数は `WEBSPEAK_TURN_REST_URLS` と `WEBSPEAK_TURN_REST_SECRET` です。コンソールの値が優先され、ゲートウェイの再起動なしで新しい接続に適用されます。`WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all` ではまず直接 UDP を試します。

**管理コンソール → サーバー → ネットワーク**の上部で **接続方式** を選びます。`自動認識`（信頼できるプロキシのヘッダーからのみ Cloudflare を判定）、`Cloudflare Tunnel`（Cloudflare のエッジ Host をメディアアドレスにフォールバックしない）、`通常 DNS 解析`（Cloudflare ヘッダーを無視し、Host/Origin からの推定を許可）の 3 択です。対応する環境変数は `WEBSPEAK_VOICE_INGRESS_MODE` で、旧 `WEBSPEAK_ASSUME_CLOUDFLARE=1` は `Cloudflare Tunnel` に対応します。`WEBSPEAK_VOICE_PROFILE` の初期値 `auto` は、直接接続と Tunnel のどちらでも適応オーディオ制御を統一して使います。`legacy` は明示的なロールバック用にのみ残しています。ローカルの Tunnel 接続は初期状態で信頼されます。cloudflared が別のアドレスから接続する場合は `WEBSPEAK_TRUSTED_PROXIES` を設定してください。信頼できるプロキシが `X-Forwarded-For` / `X-Real-IP` を送らない場合は、クライアントアドレスに `CF-Connecting-IP` を使います。WebSocket 経由の Opus は既定の `auto` で有効です。WebCodecs 対応ブラウザーは 24 kbps Opus + FEC を使い、非対応時は PCM にフォールバックします。`WEBSPEAK_VOICE_OPUS_WS=0` または「音声」で PCM を強制できます。適応互換モードは v3 一括ダウンリンク、独立した互換オーディオソケット（ワンタイムチケット、指数バックオフ再接続、アプリケーション heartbeat）、オーディオクロック基準、p95 ジッター目標、PLC、自動リレー再試行も使います。直接 UDP と TURN のどちらもメディア経路を提供できない場合、セッションは `NO_MEDIA_PATH` を報告して互換トランスポートを使います。詳細は [`CLOUDFLARE_TUNNEL_VOICE.md`](CLOUDFLARE_TUNNEL_VOICE.md) を参照してください。

### 画面共有の ICE 候補

ブラウザーは最初に WebRTC の直接接続を試みます。初期状態では TeamSpeak の公開 STUN サービスで外部候補を検出します。STUN はメディアを運びません。認可済みの外部 TURN を使う場合は、起動前に `WEBSPEAK_SCREEN_SHARE_ICE_SERVERS` を JSON 配列で設定できます。

```json
[{"urls":"stun:turn.teamspeak.com:3478"},{"urls":"turns:turn.example.com:5349","username":"<username>","credential":"<credential>"}]
```

TURN を設定すると外部サービスを経由する場合があります。ゲートウェイの SFU は個別に無効化できます。

### クロスプラットフォーム画面共有

ブラウザーと TeamSpeak 6 クライアントで相互に画面を共有できます。初期設定は 1080p、最大 60 FPS、滑らかさ優先、ビットレート自動です。元のサイズ、720p、1080p、1440p、4K と、自動、H.264、VP8、AV1 を選択できます。ネイティブクライアントへの配信は VP8 優先です。音声はブラウザーで選択してください（初期上限 128 kbps）。実測値はプレーヤーと性能パネルに表示されます。約 2 秒間のエンコード過負荷を連続 2 回検出すると、共有ごとに一度だけ 60 FPS から 30 FPS に、または低フレームレートでは解像度を 1 段階下げます。

- **視聴者中継** は初期設定でオンです。直接接続が 2 件になると、映像を直接受信している視聴者は自分の上り帯域を使って同じチャンネルの最大 2 人に自動で中継できます。中継を受けた視聴者は再中継しません。プレーヤーの人物ボタンに中継先の人数が表示され、クリックでオンとオフを切り替えられます。ブラウザーが選択を記憶します。中継が止まると、受信側はほかの利用可能な経路を試します。
- **ゲートウェイ中継** は WebRTC が有効でメディア経路がある場合に自動で利用されます。UDP ポート範囲と公開アドレスまたは TURN の疎通を確認してください。無効にするには `WEBSPEAK_SCREEN_SFU=0` を設定してゲートウェイを再起動します。接続失敗時、ゲートウェイが映像と音声を受信し、VP8 / Opus の 1 系統を最大 8 人に転送します。送信帯域を確保してください。1 プロセスの上限は配信者を含む 24 端点です。

### 中継サーバー

入口ゲートウェイが署名付きの一度限りのチケットを発行し、ブラウザーは中継の音声ゲートウェイに直接接続します。中継が TeamSpeak に接続し、ページの URL はそのままです。中継ノードはホームや管理コンソールを提供しません。

<details>
<summary>中継の起動と設定</summary>

```bash
docker run -d --name webspeak-relay --restart unless-stopped --network host \
  -e WEBSPEAK_MODE=relay \
  -e WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
  -e WEBSPEAK_RELAY_PORT='39087' \
  -e WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='relay.example.com' \
  ghcr.io/echosixhiya/webspeak:latest
```

共通トークンはランダムな 16 文字以上にします。音声ゲートウェイは `127.0.0.1:3041` で待ち受けるため、Caddy などで HTTPS/WSS ドメインから転送します。

```caddyfile
relay.example.com {
  reverse_proxy 127.0.0.1:3041
}
```

入口側の**サーバー → 中継**で、名前、UDP 接続先 `relay.example.com#39087`、音声接続先 `https://relay.example.com`、同じトークンを設定して保存します。ユーザーは直接接続か中継を選べます。UDP `39087` と WebRTC の `40000–40099` を許可してください。公開メディアアドレスは HTTP プロキシではなく、中継に直接到達できる必要があります。

ソースや Release パッケージでも同じ環境変数を指定します。ビルド後は `node dist/index.js`、パッケージでは `./runtime/node ./dist/index.js`（Windows：`.\runtime\node.exe .\dist\index.js`）で起動します。

</details>

### 依存ライブラリ

中継は WebSpeak に組み込まれ、Node.js 標準ライブラリを使います。WebRTC は [werift](https://github.com/shinyoshiaki/werift-webrtc) `0.24.4`、TeamSpeak は上流 [HoneyBBQ/teamspeak-js](https://github.com/HoneyBBQ/teamspeak-js) の `@honeybbq/teamspeak@1.0.0-beta.24` を使用し、fork のビルドは不要です。

<a id="extensions"></a>

## スキンと機能プラグイン

### スキンパッケージ `.wskin`

スキンは外観、配置、付属ウィジェットを扱います。管理者がインストール、有効化、デフォルト選択を行い、開発者は WebSpeak のソースを変更せず公開 API で制作します。

[開発ガイド](./SKIN_DEVELOPMENT.md) · [Agent Skill](../.agents/skills/webspeak-skin-development/SKILL.md) · [スキン一覧](https://github.com/Huddle-Up-Forge/webspeak-skins) · [Discord Voice サンプル](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice)

### 機能プラグイン `.wplugin`

機能プラグインは標準ブラウザー機能と任意の Node バックエンドを使う独立アプリです。ルート、状態、共同作業は作者が実装します。管理者はコードと依存関係を審査して有効化し、更新後は再び信頼を確認します。TS サーバーまたはインスタンス範囲に対応し、別オリジンで動作します。API v2 は v0.3.0 から利用できます。

[開発ガイド](./PLUGIN_DEVELOPMENT.md) · [Agent Skill](../.agents/skills/webspeak-plugin-development/SKILL.md) · [配布一覧とサンプル](https://github.com/Huddle-Up-Forge/webspeak-plugin)

### プラグインの非公開設定

`/admin/plugins` から対象の詳細設定を開き、非公開設定の置き換えを選びます。最上位の型は `object` のまま、キーを一つずつ追加します。例えば `baseUrl` を追加し、`string` の入力欄に URL を入力します。置き換えるときは必要な非公開項目をすべて再入力してください。公開設定だけを変更する場合は既存の値を保持します。

<a id="troubleshooting"></a>

## トラブル対処

| 症状 | 確認する内容 |
| --- | --- |
| リクエストが多すぎる（`FLOOD_PROTECTION`） | 一時制限が解除されるまで再接続を控えてください。複数人の同時参加時に繰り返し発生する場合は、TeamSpeak 管理者にクライアントのフラッド対策で IP アドレスをブロックするしきい値を確認してもらってください。ServerQuery の許可リストはこの制限に影響しません。 |
| WebRTC を有効にしてもフォールバックする | 音声状態のエラーコード、HTTPS、UDP 範囲全体、公開メディアアドレスを確認します。TCP Tunnel はこの UDP メディア経路を転送しません。 |
| ローカルアドレス保護で接続先が拒否される | 公開モードはループバック・プライベートアドレスを制限します。同じホストの TS には、管理者が設定する固定サーバーモードを使います。 |
| 画面共有がタイムアウトする・黒いまま | 画面共有は独立した WebRTC 接続です。共有統計のネゴシエーション、ICE、コーデックを確認します。音声の接続成功だけでは画面の到達性を確認できません。 |
| 更新後にデータがない・復号できない | 元のデータディレクトリまたは volume と対応する `master.key` を使います。`docker compose down -v` で更新しないでください。 |

### ⚠️ 要件と注意

- ソースからのビルドには Node.js `>=22.12` が必要です。Docker と Release には必要な実行環境が含まれます。
- WebRTC に対応した最新の Chrome、Edge などを使用してください。マイクとウィンドウ音声には通常 HTTPS が必要です。
- WebSpeak のホストから TeamSpeak に到達できる必要があります。標準音声ポートは `9987` です。
- Web サービスは `3040/TCP` を使用します。公開時は HTTPS と WebSocket をリバースプロキシ経由で公開してください。
- IPv6 にはルーティング可能な IPv6、OS/コンテナで有効な IPv6、適切なファイアウォール設定が必要です。リテラルは `[2001:db8::1]#9987` の形式です。
- 保存したブラウザ ID は同じブラウザで同時に1接続だけ使用できます。
- BGM共有はデスクトップのみで、WebRTC が必要です。

- WebRTC の初期範囲は UDP `40000–40099` です。全体を許可し、変更前に WebRTC を無効化して保存します。
- アプリケーションの上限は 1 インスタンス 100 ブラウザーセッションです。性能保証や TS ライセンス上限を示すものではありません。

<a id="changelog"></a>

## 更新履歴

<a id="latest-release-notes"></a>

### [v0.3.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.7) · 2026-12-27

**画面共有で視聴者による自動中継に対応**

- **視聴者中継は初期設定でオンです。** 映像を直接受信すると、自分の上り帯域を使って同じチャンネルの最大 2 人に自動で中継できます。プレーヤーの人物ボタンに中継先の人数が表示され、クリックでオフにできます。ブラウザーが選択を記憶します。
- **画質**　初期設定では 1080p、60 FPS を要求します。H.264、VP8、AV1 を選択でき、実際のフレームレートと経路を確認できます。エンコーダーの過負荷が続くと、ウィンドウを選び直さずに画質を自動で一段階下げられます。
- **ゲートウェイ経由の配信**　直接接続と視聴者中継の両方が失敗した場合、WebRTC が利用できれば SFU が共有映像と音声を自動で受信して転送します。サーバーの送信帯域を使います。無効にするには `WEBSPEAK_SCREEN_SFU=0` を設定し、ゲートウェイを再起動します。
- **通話と接続**　通話状態パネルで伝送方式を切り替えられます。マイク権限の再取得、互換モードでの音声再生、Cloudflare Tunnel 接続を改善しました。マイクが切断されてもほかのメンバーの声を聞けます。
- **ルーム操作**　サーバーの並べ替えとサーバーごとのプラグインの固定に対応しました。モバイルでのチャンネルのスクロールと切り替えを修正しました。参加が確定してからチャットが切り替わり、接続通知で画面がずれなくなりました。

### [v0.3.6](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.6) · 2026-12-21

**音声ワークスペース、マイクの自動ゲイン調整、プラグインのダウンロード**

- **ワークスペース**（[#81](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/81)）境界線をドラッグしてパネルの幅を調整できます。チャットを折りたたむと、共有画面を広く表示できます。タブで音声ルームとアプリを切り替え、不要なアプリを閉じられます。モバイル表示と管理画面も更新しました。
- **画面共有とメンバー表示**　共有プレビューを全画面で表示できます。全画面表示の終了時やタブの切り替え時に、非表示のプレーヤーがリソースを解放します。チャンネルの階層、アバター、サーバーバナーの表示も修正しました。
- **マイクの自動ゲイン調整**（[#79](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/79)）話し声の音量差を抑える機能を標準で有効にしました。音声設定で無効にできます。調整用のモジュールが起動しなくてもマイクは引き続き使えます。
- **プラグインとスキンのストア**　GitHub Raw の接続が切れたり、リクエスト制限に達したりした場合、GitHub Contents API で同じリビジョンを再取得します。プラグインのファイル名にバージョン番号を含められます。インストール時には引き続き SHA-256 とマニフェストを検証します。
- **拡張機能**　プラグイン API v2 も引き続き利用できます。v3 では宣言した機能だけが許可され、音声操作やチャット送信を要求するアプリを開く際に確認画面が表示されます。スキン拡張は個別のローカル設定領域を要求できます。Stage Surface ではタブとコンテンツ領域のカスタマイズ例を確認できます。

**更新前に** データと鍵をバックアップしてください。Linux 用の両パッケージは Ubuntu 24.04 でビルドしています。プラグインの更新後は `/admin/plugins` でコードを再確認し、信頼済みとして有効にしてください。

### [v0.3.5](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.5) · 2026-12-15

**接続先の自動検出、通話の再接続、チャンネル通知音**

- **接続先**（[#78](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues/78)）音声ポートを空欄にすると、ドメインの `_ts3._udp` SRV レコードを検索します。レコードがない場合は `9987` を使用します。`ホスト:ポート` または `ホスト#ポート` を貼り付けると指定したポートが優先されます。TeamSpeak SDK を `1.0.0-beta.24` に更新しました。
- **再接続**（[#77](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/77)）ハートビートが遅れたときは、直近の音声通信も考慮します。ゲートウェイとの接続が突然切れた場合は、招待先を維持して再接続します。自分で退出した場合、キックされた場合、サーバーに拒否された場合は自動再試行を停止します。
- **バックグラウンド通話**（[#75](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/75)）デスクトップでは最小化してもノイズ抑制、入力ゲイン、音声検出が有効です。モバイルでは引き続き、WebRTC と OS が対応していれば画面ロック時にマイク音声を直接送信します。
- **通知音**（[#74](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/74)）`/admin/sounds` で中国語または英語を選び、入室、退室、切断の音を個別に変更できます。利用者は音声設定で通知音を一括でオフにできます。
- **プラグイン設定**（[#76](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues/76)）新しい項目の既定型は `string` です。真偽値から切り替えた後も文字列を入力できます。追加し忘れた項目や、キー欄に貼り付けた JSON オブジェクトを検出します。
- **Classic**（[#73](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/73)）Classic 4.1.22 が公式スキンに加わり、アプリメニューに対応しました。使用中のアプリを示すマークはツールバーのボタン内に収まります。

**更新時の注意**　データとマスターキーをバックアップしてください。旧版で空文字列として保存された非公開の値は復元できません。非公開設定の置き換えを選び、必要な項目をすべて再入力してください。

### [v0.3.4](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.4) · 2026-12-09

**主な変更：ロック中の通話、トンネル経由の音声、スキンとプラグインの改善。**

- バックグラウンド・ロック画面通話は専用スイッチなしで自動動作します。前面ではノイズ抑制、入力ゲイン、伴奏ミックスを維持し、背景では同じ WebRTC 送信器を元のマイク音声に切り替え、戻ると処理を復元します。マイク権限の再要求やミュートの自動解除は行わず、入力音量 0% も維持します。自動離席で TeamSpeak が音声を破棄する問題（#55）を修正し、手動離席は保持します。
- Cloudflare Tunnel と制限されたネットワークでの音声接続を改善し、TURN 設定、自動リレー再試行、転送調整を追加しました。フォールバック切り替え、Opus のチャンネルとフレーム、バッファー、送信間隔、エラー統計を修正しました。
- RNNoise に加えて GTCRN を強いノイズ抑制の選択肢に追加しました。マイクテストで元の音声と処理後を比較でき、両方のテスト録音を再生できない問題を修正しました。
- 固定プラグインのショートカットをサイドバーやスキンの宣言した位置に配置できます。ウィンドウのドラッグ、ホストツールバー、復元操作、小画面での配置を改善しました。
- Classic 4.1.21 を同梱し、スキンストアのカタログ、プラグインバー、復元操作との互換性を改善しました。[OddTurtleHead](https://github.com/OddTurtleHead) と [yichen11818](https://github.com/yichen11818) の貢献に感謝します。#63–#71 と追加修正を含みます。
- 診断出力にマイク状態、バックグラウンドのイベント、実際の送信カウンターを追加しました。音声測定値は2分、ライフサイクルのイベントは20分保持し、録音は出力しません。

**利用と更新：** バックグラウンド収音には WebRTC が必要で、対応はブラウザーと OS に依存します。背景では強いノイズ抑制、ソフトウェアゲイン、伴奏ミックスを一時的に経由せず、前面で元の設定を復元します。APK の背景通話は個別には未検証です。[通話ガイド](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/v0.3.4/docs/EXPERIMENTAL_BACKGROUND_CALLS.md)を参照してください。対応する公式 Linux x64 はコンソールから更新できます。サービス管理下では停止後に交換し、Docker はデータと設定を保持してコンテナーを再作成してください。

検証：1279 件の自動テスト、フロントエンド・バックエンドのビルド、Docker ヘルスチェックを通過しました。2つの実際の TeamSpeak クライアントでバックグラウンドのオンライン維持と手動離席を確認しました。 上海ノードでのユーザー実機テストで、前面の音声、背景のマイク送信、ロック解除後の復元を確認しました。

### [v0.3.3](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.3) · 2026-11-26

**主な変更：管理コンソールから安定版の確認とワンクリック更新が可能になりました。**

- 公式 GitHub Releases を確認し、管理者がバージョンを選んでインストールを承認します。パッケージは SHA-256 検証が必須です。自動インストールの対象は、フォアグラウンドで実行する公式 Linux x64 パッケージです。Windows、Linux arm64、Docker、ソース実行、systemd・PM2・Supervisor 管理の環境では、バージョン確認とリリースノートの閲覧ができ、インストールは手動です。
- 置き換えるのはプログラムファイルのみです。`data/`、`config.json`、`certs/`、インストール済みのスキンとプラグインは保持します。プロセスの再起動により、音声セッションと管理画面が一時的に切断されます。SHA256SUMS.txt は整合性のチェックサムであり、デジタル署名ではありません。
- ヘルスチェック、ロールバック、中断後の起動復元を強化しました。復元処理は更新処理とロックを共有し、重複起動による実行中の更新の巻き戻しを防ぎます。サイズ超過、書き込み失敗、キャンセル時にはリクエストと並列ダウンロードを中止し、読み取りストリームを解放します。
- 宣言したスロットと保護されたスタイル変数で、スキン内の復元入口とホスト操作部を調整できます。利用できない配置や色は標準に戻ります。浮動ボタンの重なり回避、通知の下にある要素の判定、スキンの遅延読み込みとアニメーションの互換性を改善し、復元ショートカットを維持しました。
- #60、#61、#62 と追加修正を収録し、スキン開発ガイドとサンプルを更新しました。OddTurtleHead の貢献に感謝します。

**更新方法：** v0.3.2 以前は、最初に v0.3.3 へ手動で更新してください。その後、対応する環境ではコンソールから今後の安定版をインストールできます。事前にデータをバックアップしてください。Docker はデータボリュームを保持して `docker compose pull && docker compose up -d` を実行します。サービス管理下では、停止してからプログラムファイルを置き換え、再起動してください。

検証：1102 件の自動テスト、フロントエンド・バックエンドのビルド、Docker 起動ヘルスチェックを通過。

### [v0.3.2](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.2) · 2026-11-14

- サードパーティースキンでホストの装飾を変更できます。復元と許可の操作は WebSpeak が管理し、組み込みスキンに戻せます。TS3 判定と互換性情報の ph1gros（#46）、ホスト装飾と復元機能の OddTurtleHead（#57）に感謝します。
- 日間、夜間、ILLUSIA、Classic では上部バーからアプリライブラリを開けます。KAAK 3.1.134 では左端のアイコン列に移動し、隣のボタンとサイズを揃えました。固定したアプリは先頭に表示されます。
- 管理画面にフィールドエディター、P2P ファイル転送・動画の同時視聴・TSMusicBot の設定フォーム、各リポジトリへのリンクを追加しました。
- ストアでは表示情報の差異を許容し、SHA-256、パッケージ形式、インストールや実行に必要な項目を検証します。
- 開発ガイドと Agent Skill に、アプリ入口の配置、設定項目、公開プラグインに必要な独立した HTTPS オリジンを記載しました。

### [v0.3.1](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.1) · 2026-11-13

- WebSocket 再生で Opus のチャンネル情報と実際のパケット長を扱うよう修正しました。WebRTC の下りミックスでもステレオを維持します。関連 #54。
- ノイズ抑制にオフ・標準・強の3段階を追加しました。強ではブラウザーのノイズ抑制と RNNoise を併用します。関連 #53。
- 音声パネルから直近2分間のゲートウェイ、音声、マイクの診断をエクスポートできます。バックグラウンドでの録音はブラウザーと OS の制約を受けます。関連 #49、#55。
- プラグインの入口を音声ワークスペースのツールバーに移動し、管理者がショートカットを固定できるようにしました。関連 #56。
- 有効期限付きの非公開招待を追加し、KAAK のウェルカム画面を復元しました。デモのスキンメニューが隠れる問題と、大きなスキンのダウンロードが早くタイムアウトする問題を修正しました。README に5種類のスキン画像を追加しました。

### [v0.3.0](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.0) · 2026-11-03

#### プラグインアプリ

- 独立したブラウザアプリと任意の Node バックエンドに対応するプラグイン API v2 を公開。作者がルート、状態、通信、機能を実装できます。
- GitHub ストアまたはローカルの `.wplugin` からインストール。管理者が公開・非公開設定を管理し、確認して有効化します。更新後は再度信頼の確認が必要です。
- スキンに依存しないフローティング起動ボタンとアプリライブラリを追加。ウィンドウの移動、サイズ変更、最小化、最大化、復元に対応し、最小化やライブラリへの移動でもアプリを再読み込みしません。
- アプリテンプレート、開発ガイド、Agent Skill を提供。P2P ファイル転送と動画の同時視聴は独立リポジトリで配布します。

#### スキンと許可

- 初回アクセス時に、インスタンスのサードパーティ製スキンとプラグインをまとめて確認します。接続用の認証情報は含みません。スキンメニュー末尾の「許可」から変更できます。
- 同意しない場合は昼・夜・ILLUSIA・Classic のみ利用でき、KAAK、その他のスキン、プラグイン入口は非表示になります。許可を取り消すとサードパーティースキンのコンポーネントとアプリページを停止し、現在のスキンが許可されなくなった場合のみ内蔵スキンに戻ります。
- マニフェストの権限、データ投影、ファイルハッシュ、ホスト操作の検証は維持します。管理者による確認と信頼は別途必要です。

#### 修正と更新

- ウィンドウ、画面全体、音声なしの共有で、映像のみの offer にネイティブ TS クライアントが応答しない問題を修正。必要な音声セクションを交渉しますが、マイクの収録や音声の生成は行いません。ウィンドウと画面全体での表示はユーザーの再テストで確認済みです。
- SDK を `@honeybbq/teamspeak@1.0.0-beta.23` に更新。省略可能なメンバーフィールドに対応し、発話終了を表す空の音声パケットを除外します。
- upstream の TSDNS、Query の制限時リトライ、ファイル転送、切断処理の修正を取り込みました。
- IPv6 の接続先検証、並列ログイン制限、パスワード変更時のセッション失効、信頼済みプロキシの制限、PCM 送信保護を修正しました。
- スキンの初回読み込みに実際のビルドバージョンを使用する修正を維持。デスクトップ、Web、Android のアプリバージョンを統一しました。

#### アップグレード

- API v2 は v1 のプラグインと互換性がありません。対応アプリへ更新し、確認後に有効化してください。
- 公開環境のプラグインには、管理画面で設定した独立 HTTPS オリジンと実行ポート（既定 `3042`）へのプロキシが必要です。メインサイトと同じオリジンは使用できません。
- インスタンス単位の許可を改めて選択してください。旧スキン単位の許可は同意として引き継がれません。


### [v0.2.9](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.9) · 2026-10-24

#### 機能追加

- 上流 SDK 1.0.0-beta.19 へ移行しました。通常の音声接続はクライアントのライブ一覧を使用し、Query の一覧取得権限を必要としません。
- GitHub スキンストアと、インスタンスごとのインストール、更新、有効化の管理を追加しました。Discord Voice は標準 `.wskin` の独立したサンプルとして配布します。
- 固定サーバーモードに任意の TS 管理パネルを追加しました。WebQuery、TCP または SSH Query の認証情報を設定し、サーバー、チャンネル、メンバー、サーバーグループ、BAN を管理できます。
- 中継ノードがブラウザー向けの音声接続先を公開し、音声セッションを担当できるようになりました。ゲートウェイ間の余分な転送を減らせます。
- ワークスペース保持と再接続の共通 API を追加し、KAAK に適用しました。管理画面、プロジェクトの GitHub、QQ グループへの入口も追加しました。
- TeamSpeak のチャンネル区切りに対応しました。配置、繰り返し、空白行、標準線種を扱い、表示データをスキンにも公開します。

#### 修正

- 画面共有の全画面サイズと、退出したメンバーの状態および再生リソースの解放を修正しました。
- BAN 成功時の誤った失敗表示、Query 接続の人数への混入、チャンネルパスワードのラベルを修正しました。
- 権限不足、レート制限、タイムアウトを区別します。操作成功後の更新だけが失敗した場合は別の警告を表示し、重複操作を防ぎます。
- SDK が失敗した HTTP 応答を WebQuery 成功とみなすことを防止し、DC のホーム、チャット、狭い画面の操作部品の配置を修正しました。

#### 既知の問題

- [PR #48](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/48) のセキュリティ強化は本リリースに含まれません。PR のクローズは、報告された問題の修正完了を意味しません。

<details>
<summary>v0.2.8 以前の履歴を表示</summary>

### [v0.2.8](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.8) · 2026-10-17

#### 画面共有と接続の安定性

- ブラウザーと TeamSpeak ネイティブクライアント間の画面共有で、接続ネゴシエーションと映像トラックの処理を修正しました。
- チャンネルをすばやく切り替えた際の処理を改善し、クライアント状態の不整合を減らしました。
- 一部スキンコンポーネントの内容表示と KAAK の多言語表示を修正しました。

#### インターフェースの改善

- 音声デバイス名を省略せず表示し、幅が足りない場合は折り返して、長い名前を判別しやすくしました。
- アバターの代替テキストが誤って選択される問題を修正しました。

### [v0.2.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.7) · 2026-10-13

#### より開かれたスキンシステム

- より開かれたスキン編集・実行環境を提供し、任意のコンポーネントのスタイルや配置を変更したり、ウィジェットを追加したりできるようになりました。
- 音声パネルに入った後、同じブラウザーで管理画面を新しいウィンドウに開いてログインすると、スキンエディターが有効になります。
- 開発例として「KAAK」スキンを同梱しました。
- スキン開発 Agent Skill を更新しました。

#### 機能強化

- SRV レコードと TeamSpeak Nickname 形式のサーバーアドレス解決に対応しました。
- 自由モードでは複数サーバーのタブを管理できます。このボタンは「固定サーバー」モードでは使用できません。
- 画面共有にビットレート設定を追加しました。
- 入力したチャンネルパスワードを WebSpeak がブラウザーに保存するようになりました。
- ロックされたチャンネルの前に鍵アイコンを表示します。
- チャット履歴を永続的に保存するようになりました。

#### バグ修正

- アドレス解析の不具合を修正しました。
- 音量操作とメンバーカードのドラッグでフォーカスが競合する問題を修正しました。
- ユーザーステータスが誤って「不明」と解析される問題を修正しました。

### [v0.2.6](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.6) · 2026-10-08

0.2.5 から音声ゲートウェイ、共有プロトコル、音声ワークスペース、管理モジュールを大規模に再構成。#6/#7/#10 を修正し、#9/#12 を実装。PR #13 が報告した既存 TS6 画面共有の検出漏れも修正しました。Opus、セッションのライフサイクル、モバイル操作を改善。Windows x64、Linux x64/ARM64、Docker amd64/arm64、Android arm64-v8a/armeabi-v7a/x86_64 APK を提供。

### [v0.2.5](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.5) · 2026-09-27

`.wskin` スキン、管理者向けの有効化/デフォルト設定、保護された昼・夜・ILLUSIA 内蔵スキンを追加。未完成の Aurora Voice サンプルを削除し、読み込み時のちらつき、ダークモードの視認性、音声画面のアートレイヤーを修正。公式スキン開発 Agent Skill も追加しました。

### [v0.2.4](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.4) · 2026-09-22

ブラウザと TeamSpeak 6 ネイティブクライアント間のクロスプラットフォーム P2P 画面共有を追加しました。STUN/外部 TURN 設定、プレーヤーと視聴者状態、1080p/60 FPS 取得設定、WebRTC 統計に対応し、共有操作と訪問者番号も改善しました。

### [v0.2.3](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.3) · 2026-09-19

チャンネルメンバーの移動操作と権限に応じた直接移動を追加し、アバター表示、ミュート状態の同期、保存 ID の復元に対応しました。5 言語のスクリーンショットとドキュメントも更新しました。

### [v0.2.2](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.2) · 2026-09-17

ブラウザ側マイクノイズ抑制、ロシア語・日本語 UI、言語別ウェルカム文を追加。音量操作と PR #2 を基にしたエラー表示・エラーコードを改善しました。

### [v0.2.1](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.1) · 2026-09-13

接続エラー表示を改善し、IPv6 接続先を標準対応しました。

### [v0.2.0](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.0) · 2026-09-10

パスワード案内、正式な中継モード、複数中継選択、接続診断を追加しました。

### [v0.1.8](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.8) · 2026-09-08

Docker 起動を簡略化し、15秒の接続タイムアウトと継続的なネットワーク監視を追加しました。

### [v0.1.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.7) · 2026-09-06

ドイツ語、Telegram、ネットワーク統計、全体音量を追加し、BGM 音量の変動を修正しました。

### [v0.1.6](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.6) · 2026-09-04

ウィンドウ・タブ音声の共有、ID 保持の案内、サイトアイコンを追加し、WebRTC のメンバー別音量を修正しました。

### [v0.1.5](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.5) · 2026-09-04

ID 保存処理を修正し、テーマ切り替えを改善しました。

### [v0.1.4](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.4) · 2026-09-03

WebRTC とチャンネルチャットを修正し、管理画面、ログ、モバイル配置を改善しました。

### [v0.1.3](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.3) · 2026-09-03

内蔵 WebRTC を追加し、TeamSpeak SDK を移行しました。メンバー同期と音声バッファーを改善しました。

</details>

<a id="contributors"></a>

## 貢献者と主な貢献

<details>
<summary>上流作者と PR の貢献を表示</summary>

上流 SDK の作者、マージ済みの GitHub PR、および独立配布のスキンパッケージへ移植された原作の貢献を記載しています。

- [HoneyBBQ](https://github.com/HoneyBBQ) — 上流 SDK [teamspeak-js（`@honeybbq/teamspeak`）](https://github.com/HoneyBBQ/teamspeak-js) の作者。WebSpeak の TeamSpeak プロトコル通信を支えるクライアントライブラリを提供。
- [ph1gros](https://github.com/ph1gros) — [PR #48](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/48) で IPv6 接続先検証、管理者認証とセッション、プロキシ配下の制限、PCM 送信境界の問題を報告し、修正案と回帰テストを提供。元のパッチは直接マージせず、`dev` で改めて修正を実装しました。
- [LainHE](https://github.com/LainHE) — [マージ済み PR #2、#8、#28、#31–#35、#37、#38、#40](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pulls?q=is%3Apr+is%3Amerged+author%3ALainHE)。ブラウザのエラー翻訳、拡大縮小とホームのレイアウト、画面共有のビットレートと視聴者アバター、中継先の検証と再接続、信頼済みプロキシの扱い、接続失敗の通知、音声エラー報告、WebRTC 失敗時のリソース解放を改善。
- [TimmySheep](https://github.com/TimmySheep) — [マージ済み PR #13、#15–#24](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pulls?q=is%3Apr+is%3Amerged+author%3ATimmySheep)。既存 TS6 共有の検出、画面比率、モバイル音声・画面点灯・スキンメニュー、ID のチャンネル設定、PWA/テーマ、チャット履歴、メンバー音声状態、マイク権限などに貢献。
- [yichen11818](https://github.com/yichen11818) — [PR #25](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/25) で TeamSpeak の登録済みニックネーム接続と接続先の保持に対応し、[PR #51](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/51) で初回接続後の KAAK ワークスペース保持と再接続を改善。[PR #27](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/27) と [PR #52](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/52) では Discord スキンの原作デザインと実装を提供（コミット名義 **yumi**）。その後、WebSpeak プロジェクトが[独立配布の `.wskin` スキン](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice)へ移植。
- [Jh_Harry](https://github.com/JhHarry) — スキンの開発とパッケージ化 · [Persona 3](https://github.com/JhHarry/webspeak-skin-persona3) · [Persona 4](https://github.com/JhHarry/webspeak-skin-persona4) · [Persona 5](https://github.com/JhHarry/webspeak-skin-persona5)
- [OddTurtleHead](https://github.com/OddTurtleHead) — Classic、スキン連携、通知音、バックグラウンド通話、再接続 · [#57](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/57) · [#73](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/73) · [#74](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/74) · [#75](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/75) · [#77](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/77)

</details>

## コミュニティと関連プロジェクト

[GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [QQ グループ 869500475](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)

[NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot)：複数サービスの再生と Web コンソールに対応した TeamSpeak 音楽ボット。

## ライセンス

WebSpeak は [AGPL-3.0-only](../LICENSE) で公開しています。依存ライブラリのライセンスと帰属は各上流プロジェクトを参照してください。

<p align="right"><a href="#readme-top">先頭へ ↑</a></p>

# WebSpeak を設置して通話を試す

招待リンクをお持ちの方は[音声チャンネルへの参加手順](/ja/guide/join-a-call)をご覧ください。設置にはゲートウェイから接続できる TeamSpeak 3 または 6 サーバーが必要です。通常の音声通話に ServerQuery の認証情報は不要です。

## 1. 起動方法を選ぶ {#package}

Linux では Docker Engine と Compose v2 を推奨します。設定中は `3040/TCP` への外部アクセスを制限し、管理者パスワードの変更後に HTTPS で公開します。

| 環境 | 操作 |
| --- | --- |
| Linux amd64 / arm64 | [Docker Compose](#health) |
| [Windows x64](/ja/guide/release-and-source) | 展開して実行 `start-webspeak.cmd` |
| [Linux x64 / ARM64](/ja/guide/release-and-source) | 展開して実行 `./start-webspeak.sh` |
| Node.js 22.12+ | [ソースからビルド](/ja/guide/release-and-source) |
| 個人端末 | [Android プレビュー版](/ja/guide/android) |

::: details データの保存先と更新方法
| 方法 | プラットフォームと前提条件 | データ保存先 | アップグレード | ガイド |
| --- | --- | --- | --- | --- |
| **Docker Compose（推奨）** | Docker Engine と Compose v2 を備えた Linux（`amd64` / `arm64`） | `webspeak-data` ボリューム（コンテナー内 `/data`） | ホスト上で `docker compose pull && docker compose up -d` を実行 | [Docker Compose と HTTPS](/ja/guide/docker) |
| **Linux Release パッケージ** | ベアメタル Linux `x64` / `ARM64`（Node.js ランタイム同梱） | ランチャー横の `data/` | フォアグラウンド実行の公式 `x64` 版は `/admin` からワンクリック更新に対応。ARM64 や systemd 配下は手動更新 | [Release パッケージとソースビルド](/ja/guide/release-and-source) |
| **Windows Release ZIP** | Windows `x64`（Node.js ランタイム同梱、Docker 不要） | ランチャー横の `data/` | プロセスを停止し、`data/`・`config.json`・`certs/` を残してアプリファイルを置き換え | [Release パッケージとソースビルド](/ja/guide/release-and-source) |
| **ソースからビルド** | Node.js `22.12+`、Git、Python / Make / C++ ツールチェーン | リポジトリ内の `data/` | 最新コミットを取得して再ビルド | [Release パッケージとソースビルド](/ja/guide/release-and-source) |
| **Android プレビュー APK** | Android サイドロード（内蔵ループバックゲートウェイ、`/admin` なし） | アプリ専用ストレージ | 新しいプレビュー APK を上書きインストール（実機音声は未検証） | [Android プレビュー](/ja/guide/android) |
:::

## 2. 起動と動作確認 {#health}

Linux ホストで次のコマンドを実行します。配布パッケージを起動済みの場合は、最後の行の URL を開くだけで確認できます。

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
docker compose ps
curl -fsS http://127.0.0.1:3040/health
```

応答に `"status":"ok"` とバージョンが含まれていれば、ウェブゲートウェイは起動しています。失敗した場合は `docker compose logs --tail=100 webspeak` で起動ログを確認します。

## 3. 初回ログインとパスワード変更 {#admin}

ゲートウェイのある端末で `http://127.0.0.1:3040/admin` を開きます。リモートの Linux サーバーの場合は、ユーザー名とホスト名を置き換え、手元の端末で次を実行します。

```bash
ssh -N -L 13040:127.0.0.1:3040 user@server.example.com
```

ターミナルを開いたまま、手元のブラウザーで `http://127.0.0.1:13040/admin` にアクセスします。初回は `admin` / `admin` でログインし、**12 文字以上**の新しいパスワードを設定します。

## 4. TeamSpeak への接続とサイト公開 {#target}

1. **サーバー**を開き、アクセス方式を選択します：
   - **固定サーバーモード**：管理者が指定した 1 台の TeamSpeak サーバーへ訪問者を接続します（TeamSpeak が同じホスト上にある場合はこのモードが必須です）。
   - **公開モード**：訪問者が公開 TeamSpeak アドレスを自由に入力できます（ループバックおよびプライベートネットワーク宛ては初期設定で遮断されます）。
2. サーバーアドレスを入力します：
   - 動的ポート：ホスト名だけ（例：`voice.example.com`）を入力しポートを空欄にすると、`_ts3._udp` SRV レコードを検索し、見つからない場合は `9987` を使用します。
   - 固定ポート：`voice.example.com:12345` または `voice.example.com#12345` と入力します（明示したポートは SRV より優先されます）。
   - IPv6 リテラル：`[2001:db8::1]#9987` の形式で指定します。
3. ブラウザーでマイク収音・ニューラルノイズ抑制・画面共有を利用できるよう、サイトを **HTTPS** で公開します（[Docker Compose と HTTPS](/ja/guide/docker) を参照）。
4. WebRTC を有効にする場合は、ホストのファイアウォールとクラウドのセキュリティグループの両方で、設定した UDP 範囲（初期値 `40000–40099/UDP`）を許可してください。

同じマシンの TeamSpeak が `127.0.0.1:9987/UDP` で待ち受けている場合、固定モードでアドレスを `127.0.0.1`、音声ポートを `9987` にします。Ping では到達性のみ確認できます。パスワードや参加権限の確認には実際に参加してください。

::: warning 重要：TeamSpeak のフラッド対策（Anti-Flood）
すべてのブラウザーセッションが同じゲートウェイホストの IP から接続されるため、複数人が同時に参加または再接続すると TeamSpeak のクライアント側フラッド対策（`FLOOD_PROTECTION`）が作動することがあります。

- **信頼できるメンバー専用／プライベートサーバー**：TeamSpeak 管理者に**クライアントのフラッド対策を無効にする**よう依頼してください。
- **公開サーバー**：保護を維持したまま、必要に応じてクライアント Anti-Flood の IP ブロックしきい値を引き上げてください。
- ゲートウェイ IP を ServerQuery の許可リストに追加しても、音声接続は免除されません。
- **0.3.8+** · [TeamSpeak クライアントのフラッド対策](/ja/config/administration#client-antiflood)
:::

## 5. 2 台の端末で通話を確認する {#verify}

HTTPS サイトから参加し、招待リンクをコピーします。別の端末でそのリンクを開き、異なる ID とニックネームで同じチャンネルに入ります。交互に話して双方で音が聞こえることを確かめ、[音声状態の送受信カウンター](/ja/guide/join-a-call#test)も確認します。ページを開けても参加できない場合は[接続の確認](/ja/faq/#connection)に進みます。

音声の出口を分けるには[分散リレー](/ja/guide/relay)を設定します。

## 次に読むおすすめページ

- [Docker Compose と HTTPS](/ja/guide/docker) — リバースプロキシ、永続ボリューム、安全なアップグレード
- [WebRTC・Cloudflare Tunnel・TURN](/ja/config/webrtc-and-tunnel) — プロキシや Tunnel 配下でも直接 UDP 優先で通話する設定
- [管理コンソールと TS 管理](/ja/config/administration) — アクセス方針、チャンネル通知音、任意の TS 管理機能
- [よくある質問とトラブル対処](/ja/faq/) — フラッド対策、WebRTC フォールバック、画面共有のチェックリスト

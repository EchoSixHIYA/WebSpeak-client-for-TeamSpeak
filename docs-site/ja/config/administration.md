# 管理画面と TeamSpeak の設定

`/admin` にログインすると、ゲートウェイの設定、アクセス権の管理、セッションの確認ができます。移行前に `webspeak.db` と `master.key` を含むデータディレクトリ全体をバックアップしてください。

## 管理コンソールのルート一覧

| ルート | 役割 |
| --- | --- |
| `/admin` | 概要、サーバーとアクセス方針、WebRTC／ネットワーク／音声および中継設定、招待、アクティブセッション、ログ、診断、バックアップ、リリース確認 |
| `/admin/sounds` | チャンネル通知音の管理（中国語・英語の既定プリセット、または入室・退室・切断のカスタム音声） |
| [`/admin/skins`](/ja/extensions/skins#manage) | 内蔵およびインスタンス導入済みスキン、デフォルトスキン選択、GitHub スキンストア |
| [`/admin/plugins`](/ja/extensions/plugins#setup) | 機能プラグインのインストール、コード審査、信頼／有効化切替、公開・非公開設定、固定ショートカット、アプリランタイムオリジン |
| `/admin/ts-admin` | 任意の TeamSpeak 管理接続（固定サーバーモード専用） |

## アクセス方式と接続先の名前解決

**サーバー**で 2 つのアクセス方式から選択します：

1. **固定サーバーモード**：管理者が指定した単一の TeamSpeak サーバーにのみ訪問者を接続します。同じホスト上またはプライベートネットワーク内の TeamSpeak サーバーへ接続する場合は**必須**です。
2. **公開モード**：訪問者が公開 TeamSpeak アドレスを入力し、複数サーバータブを管理できます。SSRF を防ぐため、ループバック（`127.0.0.1` / `::1`）およびプライベート宛先は初期設定で遮断されます。

対応している接続先アドレス形式：

- **SRV 自動検出**：ホスト名のみ（例：`voice.example.com`）を入力してポートを空欄にすると `_ts3._udp` SRV レコードを解決し、見つからなければ `9987` にフォールバックします。
- **ポート明示**：`voice.example.com:12345` または `voice.example.com#12345` を入力します（SRV より優先されます）。
- **TeamSpeak Nickname**：登録済みの TeamSpeak サーバーニックネームの名前解決に対応します。
- **IPv6 リテラル**：`[2001:db8::1]#9987` の形式で記述します。

管理者は、ワンクリックでルームに入れる**有効期限付きの非公開ワークスペース招待リンク**も発行できます。

## チャンネル通知音（`/admin/sounds`）

中国語または英語の内蔵プリセットを選択するか、以下に対して個別の音声ファイルをアップロードできます：

- メンバーのチャンネル入室
- メンバーのチャンネル退室
- 切断

各通知音をリセットすると、選択中の言語の標準音声に戻ります。訪問者側もブラウザーの音声設定から通知音を一括でオフにできます。

## 任意の TeamSpeak 管理（`/admin/ts-admin`）

::: info 通常の音声通話とは独立しています
WebSpeak の管理画面や訪問者の音声セッションには、Query 認証情報は**不要**です。
:::

**固定サーバーモード**では、`/admin/ts-admin` から 3 種類のプロトコルで任意の管理接続を構成できます：

1. **WebQuery（推奨、TS3 3.12 以降および TS6）**
   - TeamSpeak 側で WebQuery を有効化し、権限を持つ TS 管理者に API キーを発行してもらいます。
   - TS Query の HTTP/HTTPS URL と API キーを入力します（WebSpeak の Web サイトではなく TS Query のエンドポイントです）。
   - 仮想サーバー ID `0` は固定接続先の音声ポートから自動選択します。制限付きキーの場合は認可された仮想サーバー ID を明示してください。
   - 読み取り専用キーでは閲覧のみ可能です。変更操作には書き込み可能なスコープと対応する TS 権限が必要です。
2. **ServerQuery SSH**
   - Query ホスト（空欄の場合は固定接続先を継承）、ポート、ユーザー名、パスワード、および**信頼できるホストキーのフィンガープリント**を指定します。
   - 注意：これは TeamSpeak の Query SSH サービスであり、OS への SSH ログインではありません。
3. **ServerQuery TCP（TS3 専用）**
   - 暗号化されないため、完全に信頼できる内部ネットワークでのみ使用してください。

接続後は、サーバー設定、チャンネル（作成／名前変更／削除）、メンバー（移動／キック／BAN）、サーバーグループ、BAN 一覧を閲覧・操作できます：

- すべての書き込み操作では確認が求められ、TS サーバー側で権限検証が行われ、自動再試行は行いません。
- BAN はメンバーの **UID** に対して実行されます。WebSpeak が共有ゲートウェイ IP を BAN することはありません。
- 認証情報はサーバー側で暗号化され、ブラウザーへ返却されることはありません。

### TeamSpeak クライアントのフラッド対策 {#client-antiflood}

初回ログイン時にゲートウェイの共有 IP に関する案内が表示されます。確認後はこのブラウザーで再表示されません。管理画面を開くだけで設定が変わることはありません。

1. 接続先を固定して `/admin/ts-admin` を開き、フラッド設定を変更できる Query アカウントで接続します。概要から「TeamSpeak クライアントのフラッド対策」を選択します。
2. 元の値を記録してください。ティックごとの減点でポイントの減り方を決め、コマンドと IP からの新規接続にそれぞれしきい値を設定します。公開サーバーは保護を維持し、誤検知が起きる場合だけ IP のしきい値を少しずつ上げてください。
3. 確定すると変更した項目だけが仮想サーバー全体に反映されます。値が不足している場合は編集できません。他の管理者が変更した場合は再読み込みしてください。ServerQuery の制限と許可リストは変更されません。

## 環境変数リファレンス

ほとんどの項目では、SQLite に保存された管理コンソールの設定が環境変数より優先されます。主な起動用環境変数は以下のとおりです：

| 変数名 | 説明 | 既定値 |
| --- | --- | --- |
| `WEBSPEAK_DATA_DIR` | `webspeak.db`・`master.key` などを保存する永続ディレクトリ | `data/`（Docker：`/data`） |
| `WEBSPEAK_TRUSTED_PROXIES` | 転送ヘッダー（`X-Forwarded-For` / `CF-Connecting-IP`）を信頼する IP/CIDR のカンマ区切りリスト | ループバックのみ |
| `WEBSPEAK_VOICE_INGRESS_MODE` | 音声接続方式：`auto` / `cloudflare-tunnel` / `direct-dns` | `auto` |
| `WEBSPEAK_VOICE_PROFILE` | 音声タイミングプロファイル：`auto`（適応） / `adaptive` / `legacy` | `auto` |
| `WEBSPEAK_VOICE_OPUS_WS` | `0` にすると互換 WebSocket 経路で PCM を強制 | 適応モードで有効 |
| `WEBSPEAK_TURN_REST_URLS` | カンマ区切りの `turn:` / `turns:` エンドポイント | 空 |
| `WEBSPEAK_TURN_REST_SECRET` | coturn と一致させる共有 `static-auth-secret` | 空 |
| `WEBSPEAK_TURN_REST_TTL_SECONDS` | 一時 TURN 認証情報の有効期限（秒） | `21600` |
| `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY` | `all`（直接 UDP 優先）または `relay`（切り分け専用） | `all` |
| `WEBSPEAK_SCREEN_SHARE_ICE_SERVERS` | 画面共有向け外部 ICE/TURN サーバーの JSON 配列 | TeamSpeak STUN |
| `WEBSPEAK_SCREEN_SFU` | `0` を指定して再起動すると自動ゲートウェイ SFU フォールバックを無効化 | WebRTC 有効時に有効 |
| `WEBSPEAK_PLUGIN_PORT` / `WEBSPEAK_PLUGIN_HOST` | 機能プラグインランタイムの待ち受けポートとホスト | `3042` / `0.0.0.0` |
| `WEBSPEAK_PLUGIN_PUBLIC_ORIGIN` | プラグイン用の初期独立 HTTPS オリジン | 空 |
| `WEBSPEAK_MODE` | `relay` を指定して分散中継ノードとして起動 | ゲートウェイモード |

::: tip 旧設定フィールドについて
旧 `config.json` は初回起動時に `tsHost`、`tsPort`、`tsServerPassword` のみを 1 回だけインポートします。`voiceToken`、`tsApiKey`、`tsQueryPort`、`port`、`maxClients` などの過去フィールドはすでに使用されていません。
:::

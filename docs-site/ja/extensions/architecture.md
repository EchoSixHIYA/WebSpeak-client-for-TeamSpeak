# システムアーキテクチャ

WebSpeak は**ブラウザークライアント**と**セルフホスト型 Node.js 音声ゲートウェイ**を分離しています。接続中の各ブラウザーセッションはゲートウェイ内に独立した TeamSpeak クライアントを持ち、厳密に型定義された契約のもとで制御シグナリングとリアルタイムメディアを明確に分離しています。

## 全体トポロジー

```mermaid
flowchart LR
  Browser["訪問者ブラウザー / Vue 3 SPA<br/>(GTCRN / RNNoise / AGC / スキン / プラグイン)"] -->|"1. POST /api/join-ticket"| Http["WebSpeak HTTP / HTTPS (:3040)<br/>静的 SPA · /admin · スキン · チケット"]
  Browser <-->|"2. WSS /ws/voice<br/>JSON 制御 · チャット · 画面共有シグナリング · 互換音声"| Bridge["VoiceBridge & SessionManager<br/>(最大 100 同時セッション)"]
  Browser <-->|"3. 任意の WebRTC UDP 40000-40099<br/>低遅延音声・伴奏共有"| Werift["werift WebRTC ミキサー & Opus"]
  Browser <-.->|"4. 任意の独立 HTTPS オリジン (:3042)"| PluginRT["プラグインランタイム<br/>分離オリジン + 任意の Node ワーカー"]

  subgraph Gateway["WebSpeak Node.js ゲートウェイ (Node 22.12+)"]
    Http --> DB[("SQLite webspeak.db + master.key")]
    Bridge <--> Werift
    Bridge <--> Adapter["TS クライアントアダプター<br/>(@honeybbq/teamspeak)"]
    Http -.->|"任意の /admin/ts-admin"| TSAdmin["QueryClient<br/>(WebQuery / SSH / TCP)"]
  end

  Adapter <-->|"標準 TS クライアントプロトコル UDP"| TS["TeamSpeak 3 / 6 サーバー"]
  TSAdmin -.->|"任意の管理接続"| TS
```

## 接続と制御のハンドシェイク

1. **ワンタイム参加チケット**：ブラウザーが `POST /api/join-ticket` を送信します。ゲートウェイは有効なアクセス方針（固定サーバー、公開モードの SSRF 防御、招待リンク）を検証し、短命な使い捨てチケットを返します（ブラウザー側タイムアウト 15 秒）。
2. **セッション受け入れ**：ブラウザーはそのチケットを使って `/ws/voice` に接続します。ブリッジは 100 セッション上限を検証し、必要な ID リースを取得して専用の TeamSpeak クライアントを生成します。
3. **テキストフレームとバイナリフレームの分離**：WebSocket のテキストフレームは JSON コマンド、ディレクトリ／チャンネルイベント、WebRTC offer/answer、画面共有シグナリングを運び、バイナリフレーム（`isBinary`）は互換音声を運びます。
4. **接続前のイベント購読**：ハンドシェイク前に TeamSpeak のイベントリスナーを登録するため、初回ディレクトリスナップショットとリアルタイムのメンバー変動が `DirectorySynchronizer` で整合されます。**WebQuery や API キーは不要**です。

## モジュール境界

| パス | 責務 |
| --- | --- |
| `src/index.ts` | ゲートウェイ起動、SQLite、マスターキー、管理サービス、グレースフルシャットダウン、`WEBSPEAK_MODE=relay` エントリーポイント |
| `src/server/server.ts` | HTTP/HTTPS リスナー、公開設定、スキン配信、参加チケット、`/admin` ルート、Vue 静的アセット |
| `src/server/voice-bridge.ts` | `/ws/voice` ライフサイクル、受け入れ制御、再接続制御、トランスポート組み立て |
| `src/server/ts-client.ts` & `teamspeak-adapter.ts` | `@honeybbq/teamspeak` 連携、TS3/TS6 ネゴシエーション、ID・チャット・音声、上限付きアバター取得 |
| `src/server/webrtc-audio.ts` & `session-audio.ts` | `werift` WebRTC ミキシング、Opus コーデック、WebRTC／WebSocket 排他ルーティング、ささやき、有界送信 |
| `src/server/screen-share-coordinator.ts` | サーバー／チャンネル単位の画面共有参加管理、視聴者中継制御、SFU フォールバック、シグナリング |
| `src/admin/`、`src/security/`、`src/persistence/` | 管理者認証・セッション、CSRF と Origin 検証、IPv6／プライベート宛先防御、SQLite 永続化、暗号化シークレット |
| `src/relay.ts` & `acceleration-relay.ts` | 独立した分散中継ノードと入口からのチケット委譲 |
| `web/src/voice/` & `web/src/composables/` | マイク収音と GTCRN/RNNoise/AGC worklet、WebRTC／互換再生、バックグラウンド通話、画面共有、ルーム状態 |
| `web/src/skins/` & `src/plugins/` | `.wskin` パーサーと制限付き Wasm インタープリター、`.wplugin` 分離オリジンランタイムとホスト RPC ブリッジ |

## セキュリティ境界

- **暗号化されたシークレット保管**：管理者ハッシュ、TS Query 認証情報、TURN シークレット、中継トークン、プラグイン非公開設定は `master.key` で暗号化して `webspeak.db` に保存されます。管理 API が平文シークレットを返すことはありません。
- **管理操作の保護**：書き込み操作では認証済みセッション、Origin 検証、セッション紐付け CSRF トークン、監査ログ記録を強制し、パスワード変更時には既存セッションを失効させます。
- **公開モードの SSRF 防御**：公開モードではループバックおよびプライベート IPv4/IPv6 宛先を拒否し、`WEBSPEAK_TRUSTED_PROXIES` を考慮したレート制限を適用します。
- **拡張機能の分離**：
  - スキン（`.wskin`）は許可リスト済みの宣言的コンポーネントと制限付き Wasm のみを実行します。**スキン内の JavaScript は一切実行されず**、`/admin/**` にスキンが適用されることもありません。
  - 機能プラグイン（`.wplugin`）はメインサイトの DOM や Cookie から分離された別オリジンの iframe 内で読み込まれます。任意の Node バックエンドは子プロセスで動作し、管理者による明示的なコード審査と信頼承認が必須です。

# ハートビート、タイムアウト、再接続

WebSocket が一時的に途切れても、WebRTC の音声は続く場合があります。ハートビート、メディアの通信状況、終了コードから、セッション維持と再接続の条件を確認します。

[HEARTBEAT_AND_RECONNECT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/HEARTBEAT_AND_RECONNECT.md)

## 3 層の生存監視レイヤー

| レイヤー | シグナル | 担当 | 検出する障害 |
| --- | --- | --- | --- |
| **プロトコル層** | WebSocket `ping` / `pong`（`30 秒` 間隔） | ゲートウェイ（`voice-bridge.ts`） | 切断された TCP 接続や死んだリバースプロキシ経路 |
| **アプリ層** | ブラウザーの `clientPing`（`20 秒` 間隔）、`commandCompleted` で応答 | ブラウザー + ゲートウェイ | データフレームは通すが `pong` を握りつぶす中間装置 |
| **メディア層** | WebRTC RTP カウンターおよび互換 PCM 受信タイムスタンプ | メディア経路 | 通話音声が現在もアクティブにやり取りされている証明 |

`pong` が 1 回抜けただけでセッションを強制終了することはなくなりました。直近の受信フレームまたはアクティブなメディア上り通信があれば、セッションは猶予状態（grace）として維持されます。

## ゲートウェイのハートビートと猶予ポリシー

- `HEARTBEAT_INTERVAL_MS = 30_000`、`MAX_MISSED_HEARTBEATS = 2`：初回タイムアウト判定は 3 ティック後（最後の受信フレームから約 `90 秒` 後）に行われます。
- `HEARTBEAT_UPLINK_GRACE_MS = 15_000`：直近 `15 秒` 以内にメディアまたは WebSocket の上り通信があれば生存とみなし、ICE 再バインド、エンコーダーの一時停止、無音時の疎な RTP を吸収します。
- **総猶予時間の上限なし**：メディア上り通信が `15 秒` ウィンドウ内に収まっている限り、制御プレーンが無音のままどれだけ経過してもセッションは猶予状態を保ちます。上り通信自体が `15 秒` を超えて途絶えると、ゲートウェイは `heartbeat-timeout` でセッションを終了します。
- `MAX_HEARTBEAT_GRACE_MS = 180_000`：正の値を設定すると猶予機能が有効になり、`0` を設定すると旧来の「2 回 ping 欠落で即切断」ルールに戻ります。
- 任意の受信 WebSocket メッセージ（音声フレーム、コマンド、`clientPing`）または `pong` を受けると、`missedHeartbeats`、`isAlive`、猶予マーカーがすべてクリアされます。
- 上り経過時間（uplink age）は `audio.ingressLastAt` と `webrtcIngressRtpLastAt` のうち新しい方を使用します（WebRTC 未使用時は互換受信のみ）。
- 猶予状態でも `100` セッション上限や ID リースをバイパスすることはなく、セッション終了時には両方確実に解放されます。

## ブラウザー側のクローズコード分類とバックオフ

`web/src/voice/gateway-reconnect.ts` が担当します：

| クローズシグナル / コード | 判定アクション | ブラウザーの挙動 |
| --- | --- | --- |
| 理由 `teamSpeak-kicked`、`teamSpeak-connect-failed`、`admin-terminated`、`session-replaced` | **terminal** | 自動再接続せず、エラーと手動再試行ボタンを保持 |
| `1008`、`4001`、`4002`、`4003`、`4004`、`4006` | **terminal** | 自動再接続しない。確立済みセッション後であれば `reconnectFailed = true` を設定 |
| `4005`（ID 使用中） | **identity-in-use** | 約 `2.5 秒` 間隔で最大 **3 回再試行**し、その後 terminal |
| terminal 理由のない `1000`、`1005`、`1006`、`1011`、`1015` | **reconnect** | サーバー・チャンネル・ニックネームを維持した上限付きバックオフ |
| その他の非 terminal コード（未マップ `4xxx` 含む） | **reconnect** | 上限付きバックオフを実行し、回数消費後に terminal へ収束 |
| 意図的な `disconnect()` | **none** | クローズ前にハンドラーを切り離し、絶対に再接続しない |

### バックオフ計画と参加チケットエラー

- **スケジュール**：`1 秒 → 2 秒 → 4 秒 → 8 秒 → 15 秒` 上限、上限適用**前**に `±20%` のジッターを適用（`15 秒` が絶対上限）、最大 **10 回**。`connected` に成功すると試行予算をリセットします。
- **チケット取得エラー**：
  - トランスポート系エラーは自動再試行：`REQUEST_FAILED`、`REQUEST_TIMEOUT`、`VOICE_GATEWAY_UNAVAILABLE`、`CONNECTION_FAILED`。
  - ポリシー／設定拒否は即座に終了して手動再試行を表示：`ORIGIN_REJECTED`、`NOT_INITIALIZED`、`RATE_LIMITED`、`INVITE_INVALID`、`TARGET_NOT_ALLOWED`、`HOST_NOT_FOUND`、`INVALID_NICKNAME` など。
  - 中断された招待セッションは、元の招待を使って手動で再試行する必要があります（使い捨てチケットは自動再送しません）。

## フォアグラウンド復帰プローブ（`visibilitychange` / `pageshow`）

接続中セッションのフォアグラウンドプローブは `3 秒` に 1 回へデバウンスされ、ページが非表示になると古いプローブは無効化されます：

1. **非表示 / `pagehide`**：ゲートウェイログにページ可視性を残すため、ベストエフォートで `clientPing { visibility: "hidden" }` を送信します。
2. **バックオフ中に可視化**：待機中の再試行を即座に発火します（予算枯渇時を除く）。開いたソケット上で TeamSpeak が復旧中の場合はプローブを送り、ゲートウェイ側の完了を待ちます。
3. **接続済みかつソケットが `OPEN` でない状態で可視化**：即座に強制再接続を実行します。
4. **接続済みかつソケットが `OPEN` の状態で可視化**：**`4 秒` 期限**付きで `clientPing { visibility: "visible" }` を送信し、タイムアウト時は OS に凍結された半開ソケットを復旧するため強制再接続します。

## 診断イベントとゲートウェイログ

- **クライアントトレースイベント**：`gateway.socket`（`connecting`/`open`/`closed`）、`gateway.close`、`gateway.connection.failed`、`gateway.reconnect`（`scheduled`/`attempting`/`restored`/`failed`/`forced`）、`gateway.probe`（`sent`/`ok`/`timeout`）、`teamspeak.session`、`teamspeak.reconnect`。
- **ゲートウェイログフィールド**：`WebSocket heartbeat missed`、`heartbeat grace`、`heartbeat timed out`、`WebSocket closed`、`Client session torn down` — `uplinkAgeMs`、`graceMs`、`missedHeartbeats`、`clientVisibility`、`transport`、`lastClientActivityAt`、`ingressLastAt`、`webrtcIngressRtpLastAt`、`webrtcIngressRtpMaxGapMs` を記録します。

```bash
docker logs webspeak-webspeak-1 2>&1 | grep -E "heartbeat grace|heartbeat timed out|Client session torn down"
```

猶予からタイムアウトに至る典型的なログ遷移：

```text
WebSocket heartbeat missed         uplinkAgeMs=412     clientVisibility="hidden"
WebSocket heartbeat grace: media uplink active  uplinkAgeMs=8  graceMs=0
WebSocket heartbeat timed out      uplinkAgeMs=64000  graceMs=240000  graceExpired=false
Client session torn down  reason=heartbeat-timeout  uplinkAgeMs=64004
```

## 関連テストスイート

```bash
node --import tsx --test src/shared/client-commands.test.ts src/server/voice-bridge.integration.test.ts
node --import tsx --test src/server/voice-bridge.test.ts
node --import tsx --test web/src/voice/gateway-reconnect.test.ts
node --import tsx --test web/test/voice-session.test.mjs
```

手動確認項目：フルスクリーンゲームを 3 ～ 5 分継続しても `heartbeat grace` が記録され再接続が発生しないこと、発話しながら `180 秒` 以上 ping を遮断しても維持され、その後 `15 秒` 超上りを止めると 1 回だけ切断され約 `1 秒` で再接続すること、通常の退出や管理者キックでは絶対に自動再接続しないこと。

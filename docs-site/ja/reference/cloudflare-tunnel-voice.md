# Cloudflare Tunnel と coturn の動作確認

Cloudflare Tunnel の設定後、Web サイト、WebSocket、WebRTC を個別に確認します。直接接続できない場合は、coturn のログとブラウザーが選択した ICE 候補ペアで中継を確認します。

[CLOUDFLARE_TUNNEL_VOICE.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/CLOUDFLARE_TUNNEL_VOICE.md)

## 基本原則と互換性マトリクス

- **直接 UDP 優先**：ブラウザーは `40000–40099/UDP` でゲートウェイのパブリック IP へ直接 WebRTC パケットを送信します。Web ホスト名は Cloudflare Tunnel 経由で HTTPS/WSS を配信する専用とし、ICE メディアアドレスには決して使用しないでください。
- **TURN はフォールバック専用**：`WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all` を維持し、モバイル回線やファイアウォールで直接 UDP が遮断された場合にのみ `turn:` / `turns:` を使用します。
- **統一された適応音声**：既定値 `WEBSPEAK_VOICE_PROFILE=auto` は、直接接続と Tunnel 経由のいずれでも一貫して `adaptive` を選択します。`legacy` は明示的なロールバック専用として残されています。

| 接続方式 / デプロイ構成 | Web とシグナリング | WebRTC メディア経路 | 既定プロファイル | TURN の要否 |
| --- | --- | --- | --- | --- |
| `direct-dns` | ドメイン A/AAAA がゲートウェイ HTTPS/WSS へ直接到達 | ブラウザー → ゲートウェイ UDP `40000–40099` | `adaptive` | 不要 |
| `direct-dns` + 明示的な公開メディアホスト | 同上 | 明示したパブリック IP／ホスト名を優先 | `adaptive` | 不要 |
| `cloudflare-tunnel` + 明示的なパブリック IP | Cloudflare Tunnel オリジン | ブラウザー → ゲートウェイのパブリック IP UDP。CF はシグナリングのみ | `adaptive` | 不要 |
| `cloudflare-tunnel` + メディアホスト未指定 | Cloudflare Tunnel オリジン | 直接経路なし。独立した互換 WebSocket 音声を使用 | `adaptive` | 必要（WebRTC を使う場合） |
| `auto` | 入口構成に依存 | 信頼済みプロキシが `cf-*` ヘッダーを送った場合は Host フォールバックを無効化。それ以外は Host 推定を許可 | `adaptive` | メディアホストなしの Tunnel 時は必要 |
| モバイル / UDP 遮断環境 | 任意 | TURN リレーフォールバック | `adaptive` | 必要 |

## 管理コンソールの接続方式ルール {#_1-管理コンソールの接続方式ルール}

**管理コンソール → サーバー → ネットワーク**で**接続方式**（`voiceIngressMode`）を、**管理コンソール → サーバー → 音声**で音声・TURN チューニングを設定します。**コンソールに保存された空でない値は環境変数より優先され**、ゲートウェイを再起動せずに新しい接続へ適用されます：

- **`cloudflare-tunnel`**：ヘッダー内容にかかわらず常に Tunnel 経由として扱い、Cloudflare エッジの `Host` がメディア候補になることを遮断します。`webRtcPublicHost` と TURN の両方が空の場合は警告を表示します。
- **`direct-dns`**：プロキシが付与した `cf-ray`、`cf-connecting-ip`、`cdn-loop` ヘッダーを無視し、`webRtcPublicHost` が空欄のときに `Origin` / `X-Forwarded-Host` / `Host` へのフォールバックを許可します。
- **`auto`（既定）**：`WEBSPEAK_TRUSTED_PROXIES` に含まれる直近プロキシ（既定はループバック）が `cf-ray`、`cf-connecting-ip`、または `cloudflare` を含む `cdn-loop` を送信した場合のみ Cloudflare と判定します。信頼済みプロキシが `X-Forwarded-For` / `X-Real-IP` を送らない場合は `CF-Connecting-IP` にフォールバックし、信頼されないクライアントからの偽装ヘッダーは常に無視します。

## cloudflared と coturn のデプロイ手順 {#_2-cloudflared-と-coturn-のデプロイ手順}

### cloudflared のセットアップ

1. Cloudflare ダッシュボードで Tunnel を作成し、`deploy/cloudflared/config.yml.example` を `config.yml` にコピーして `service` を `http://127.0.0.1:3040` に向けます。
2. ホスト上で `cloudflared tunnel --config config.yml run`（または Linux の host モードで `deploy/cloudflared/docker-compose.yml`）を起動します。
3. `cloudflared` がループバック以外のアドレスから接続する場合は、その IP/CIDR を `WEBSPEAK_TRUSTED_PROXIES` に追加してください。

### coturn フォールバックのセットアップ

`deploy/coturn/` を使用します：

```bash
cp .env.example .env
openssl rand -hex 32   # 同じシークレットを TURN_SECRET と WEBSPEAK_TURN_REST_SECRET に設定
docker compose --env-file .env up -d
```

- `TURN_EXTERNAL_IP` にホストのパブリック IPv4（1:1 NAT 配下では `PUBLIC/PRIVATE`、例：`203.0.113.10/10.0.0.5`）を設定します。
- `3478/UDP+TCP`（`turn:`）および `49160–49200/UDP`（リレー範囲 — **WebSpeak の `40000–40099/UDP` と絶対に重複させないでください**）を許可します。TLS 証明書と `5349/TCP` は `turns:` を使う場合のみ必要です。
- **裸のパブリック IP + Tunnel**：Web ドメインは Cloudflare Tunnel のみに向け、メディア側には DNS も証明書も不要な裸 IP の `40000–40099/UDP`（直接 WebRTC）と平文の `turn:<IP>:3478?transport=udp` / `?transport=tcp`（3478/TCP が遮断される環境では `443/TCP`）を使用できます。
- Compose テンプレートは悪用防止のためループバック／プライベート／リンクローカル宛てピア範囲を拒否します。ゲートウェイ自身がプライベート IP 上にある場合は、範囲を絞った `--allowed-peer-ip` を追加してください。
- `werift` ソースコードで確認済み：`parseIceServers` は `iceUseTcp: false` でも `turns:` を `TlsTransport` 経由でルーティングします（対象ネットワークで証明書と到達性を検証してください）。

## 音声関連の全環境変数一覧 {#_3-音声関連の全環境変数一覧}

| 変数名 | 既定値 | 用途 |
| --- | --- | --- |
| `WEBSPEAK_VOICE_INGRESS_MODE` | `auto` | `auto` / `direct-dns` / `cloudflare-tunnel`（コンソール設定が優先） |
| `WEBSPEAK_VOICE_PROFILE` | `auto` | `auto`（統一 `adaptive`）、`adaptive`、または明示ロールバック用 `legacy` |
| `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY` | `all` | ブラウザーの ICE 方針。直接 UDP を優先するため `all` を維持（`relay` は UDP 遮断確定時の切り分けのみ） |
| `WEBSPEAK_VOICE_GATEWAY_ICE_TRANSPORT_POLICY` | `all` | ゲートウェイ `werift` の方針。ゲートウェイ自身が厳しい NAT 配下にある場合のみ `relay` へ変更 |
| `WEBSPEAK_VOICE_ICE_SERVERS` | 空 | 静的な JSON 配列またはカンマ区切りの STUN URL（最大 8 件） |
| `WEBSPEAK_TURN_REST_URLS` | 空 | カンマ区切りの coturn `turn:` / `turns:` エンドポイント（最大 8 件） |
| `WEBSPEAK_TURN_REST_SECRET` | 空 | coturn と一致させる共有 `static-auth-secret`（16 文字以上） |
| `WEBSPEAK_TURN_REST_TTL_SECONDS` | `21600` | 一時 HMAC-SHA1 認証情報の TTL（`300–86400` 秒） |
| `WEBSPEAK_VOICE_OPUS_WS` | `1` | `adaptive` モードで WebCodecs 24 kbps Opus + FEC 上りを許可。`0` で PCM を強制 |
| `WEBSPEAK_VOICE_JITTER_MAX_MS` | `300` | 適応ジッターバッファー上限（`80–500 ms`） |
| `WEBSPEAK_VOICE_FRAME_MS` | `20` | 旧 v3 一括フォールバック専用のティック長（`20` または `40` ms。v4 は 20 ms 固定） |
| `WEBSPEAK_VOICE_AUTO_RELAY_RETRY` | `1` | `0` にすると直接 UDP 失敗後の自動 TURN `relay-only` 再試行を無効化 |
| `WEBSPEAK_ASSUME_CLOUDFLARE` | 空 | 旧エイリアス：`1` は `WEBSPEAK_VOICE_INGRESS_MODE=cloudflare-tunnel` にマップ |

## 適応型互換トランスポート（v4 / v3 / v2 / legacy） {#_4-適応型互換トランスポート-v4-v3-v2-legacy}

WebRTC が利用できないかネゴシエーション中の場合、適応モードは独立した互換音声ソケット `/ws/compat-audio` を開きます：

- **独立ソケットと生存監視**：制御 WebSocket から発行される短命なワンタイムチケットで認証し、WebRTC が引き継いだ瞬間に二重再生を防ぐため即座にクローズします。ジッター付き指数バックオフ（`1s → 2s → 4s → 8s`、上限 `10s`、終端コード `4003/4004/4009` は再試行停止）で再接続し、`25s` ハートビート＋`10s` pong タイムアウト（連続 2 回未達でのみ再構築）を使用します。
- **v4 フレーム単位ダウンリンク（既定）**：`audioCaps`（`downlinkVersion: 4`）でネゴシエーションし、`/ws/compat-audio` 上で `[codec:u8][clientId:u16be][opus]` フレームを送信します。`AudioWorklet` レンダラーは話者ごとの FIFO（開始バッファー `48 ms`、有界バックログ `180–300 ms`）を維持し、ホスト側で Opus をデコードします（WebCodecs 優先、WASM フォールバック）。`bufferResets` / `concealedFrames` は `0` のまま推移し、`skippedFrames` / `lateFrames` が worklet のドロップ／アンダーランを反映します。
- **v3 一括 / v2 フォールバック**：複数話者のティックを統合（`0xF3` ヘッダー + `audioStartMs` クロック基準）し、2 秒 / 100 サンプルの `p95` ジッター目標（`60 + p95`、下限 `80 ms`、高速上昇 `+40 ms`、緩やかな減衰 `-2 ms/2s`）、線形減衰 PLC（最大 3 フレーム）、12 フレームのデコーダー上限を使用します。
- **Opus アップリンク**：既定で 24 kbps Opus（`packetlossperc=10`、`useinbandfec=true`）を `0x02 + Opus` / `0x01 + PCM` フレームで送信（生の 1,920 バイト PCM と後方互換）。WebCodecs 非対応環境では自動的に PCM へフォールバックします。
- **`legacy` プロファイル**：従来の 80 ms 固定ウィンドウ（オーバーフロー時の `clear()`＋デコーダー再構築）、生 1,920 バイト PCM、4 フレーム WebRTC ミキサーキューへ戻します。

## エンドツーエンド検証チェックリスト {#_5-エンドツーエンド検証チェックリスト}

1. **LAN／パブリック直接 UDP**：`chrome://webrtc-internals` で選択された候補ペアが `host` または `srflx` であり、`relay` でないことを確認します。
2. **モバイル回線／UDP 遮断 Wi-Fi**：直接経路失敗時に互換音声が途切れず継続しながら自動 TURN リレー再試行バナーが表示され、`relay` 接続完了後にバナーが消えることを確認します。
3. **WebRTC 障害からの復旧**：通知済み WebRTC セッションが失敗しても TeamSpeak ルームに留まり、互換音声への自動フォールバックと `WEBRTC_FAILED` 再接続ボタンが表示されること、また再接続ボタンを押すと TeamSpeak へ再接続せず WebRTC のみ再ネゴシエーションすることを確認します。
4. **2 ～ 3 分間の互換通話テスト**：`connected` が `voiceProfile=adaptive`、および `audioDownlinkVersions` に `4`（フォールバック時は `3`）を含むことを報告し、`/ws/compat-audio` が `bufferResets=0` で安定受信すること、`audio.opus` ログが `active` または `pcm-fallback` であることを確認します。
5. **既定 `auto` の確認**：直接接続と Tunnel 接続の両方で `voiceProfile=adaptive` が報告され、明示的に `legacy` を選んだときだけ 80 ms ウィンドウに戻ります。

## ロールバックと既知の制約 {#_6-ロールバックと既知の制約}

- **旧タイミングへ戻す**：管理コンソール → 音声で **互換（`legacy`）** を選択するか `WEBSPEAK_VOICE_PROFILE=legacy` を設定します（フロントエンドのダウングレードは不要）。
- **互換 Opus を無効化**：管理コンソール → 音声でオフにするか `WEBSPEAK_VOICE_OPUS_WS=0` を設定します。
- **ジッターバッファー上限を制限**：`WEBSPEAK_VOICE_JITTER_MAX_MS=80` に下げると、旧 `clear()` デコーダーリセットを有効にせず適応上限だけを低くできます。
- **TURN を無効化**：管理コンソールで TURN URL をクリア／シークレットを削除するか環境変数を解除します。**`WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=relay` を恒久的に残さないでください**（直接 UDP の障害が隠れてしまいます）。
- **スキーマ後方互換性**：音声オーバーライドは既存のメタデータテーブル（SQLite スキーマ 13）に保存されるため、`0.3.3` へダウングレードしても追加キーは安全に無視されます。
- **既知の制約**：互換モードの WebCodecs デコードおよび worklet スケジューリングは `48 kHz` AudioContext を前提としています。対象環境で Safari / Firefox の WebCodecs Opus フォールバックおよび実際の coturn / cloudflared 構成を検証してください。

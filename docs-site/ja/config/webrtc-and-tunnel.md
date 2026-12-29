# WebRTC・Cloudflare Tunnel・TURN

WebSpeak は 2 種類の音声トランスポートを備えています。低遅延な **WebRTC メディア経路**（推奨。デスクトップ伴奏共有とモバイルのバックグラウンド通話を有効化）と、自動フォールバック先の**適応型互換 WebSocket 経路**です。

このページでは、リバースプロキシ、Cloudflare Tunnel、制限の厳しいモバイル回線環境で直接 UDP メディアを活かすための設定方法を解説します。環境変数一覧、適応型 v4/v3 の内部仕様、検証チェックリスト、ロールバック手順の詳細は [Cloudflare Tunnel と coturn 完全リファレンス](/ja/reference/cloudflare-tunnel-voice) を参照してください。

## 基本トポロジー：シグナリングは Tunnel、メディアは直接 UDP 優先、TURN はフォールバック

```mermaid
flowchart LR
  Browser["訪問者のブラウザー"] -->|"HTTPS / WSS Web・シグナリング"| Ingress["リバースプロキシ / Cloudflare Tunnel"]
  Ingress -->|"HTTP / WS :3040"| Gateway["WebSpeak ゲートウェイ"]
  Browser <-->|"1. 直接 UDP 優先 40000-40099"| Gateway
  Browser <-.->|"2. UDP 遮断時のみフォールバック"| TURN["外部 coturn (3478/UDP+TCP)"]
  TURN <-.->|"49160-49200/UDP"| Gateway
  Gateway <-->|"TeamSpeak UDP 音声"| TS["TeamSpeak 3/6 サーバー"]
```

設計上の原則は次の 3 点です：

1. **Cloudflare Tunnel は UDP を通さない**：Web ドメインは HTTPS/WSS のために Cloudflare Tunnel 配下に置き、**Cloudflare 経由のホスト名を公開メディアアドレスに入力しないでください**。
2. **直接 UDP を最優先**：ブラウザーは CDN 経路や証明書に依存せず、`40000–40099/UDP` でゲートウェイのパブリック IP と直接 WebRTC メディアを送受信します。
3. **TURN はフォールバック専用**：`WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all` を維持し、最初に直接 UDP を試行します。モバイル回線や UDP 遮断環境では TURN にフォールバックし、どちらも成立しない場合は適応型互換 WebSocket 音声にフォールバックします。

## 1. WebRTC 低遅延音声を有効にする

1. `/admin` → **サーバー → 詳細設定**を開きます。
2. WebRTC が無効の状態で、UDP ポート範囲（既定 `40000–40099`）を確認します。
3. ホストのファイアウォールとクラウドのセキュリティグループで、**UDP 範囲全体**を許可します（静的 NAT 転送を使う場合は外部・内部ポート番号を一致させてください）。
4. **WebRTC** を有効化して保存します。設定は新しい接続から即座に適用されます。

::: tip ポート範囲を変更する場合
WebRTC が有効な間は UDP 範囲がロックされます。先に WebRTC を無効にして保存し、範囲とファイアウォール規則を更新してから再度有効にしてください。
:::

## 2. 接続方式と公開メディアアドレス

**管理コンソール → サーバー → ネットワーク**の上部で**接続方式**（`voiceIngressMode` / `WEBSPEAK_VOICE_INGRESS_MODE`）を選択します：

| 接続方式 | Web とシグナリング | WebRTC メディア候補の動作 | 適した環境 |
| --- | --- | --- | --- |
| **`通常 DNS 解析`（`direct-dns`）** | ドメインの A/AAAA がゲートウェイ／プロキシへ直接向く | 注入された `cf-*` ヘッダーを無視し、空欄時は `Origin` / `X-Forwarded-Host` / `Host` からメディアアドレスを推定 | ゲートウェイを直接指す標準的な DNS 構成 |
| **`Cloudflare Tunnel`（`cloudflare-tunnel`）** | `cloudflared` 経由でプロキシ | Cloudflare エッジの `Host` をメディア候補に**一切使わず**、明示的なパブリック IP または TURN を必須とする | Cloudflare Tunnel 経由の公開（裸 IP メディア構成を含む） |
| **`自動認識`（`auto`、既定）** | 自動判定 | `WEBSPEAK_TRUSTED_PROXIES` 内の信頼できるプロキシが `cf-ray` / `cf-connecting-ip` / `cdn-loop: cloudflare` を送った場合のみ Tunnel と判定 | 混在構成または入口構成が不確定な場合 |

その他のネットワーク項目：

- **公開メディアアドレス**：スキーム・パス・ポートを含まない、UDP で直接到達可能な IP またはホスト名（例：`203.0.113.10`）。ヘッダー推定より常に優先されます。
- **IPv6 候補**：任意設定。ホストの IPv6 経路とファイアウォール許可がある場合、IPv4 に加えて IPv6 メディア候補も収集します。
- **音声 STUN サーバー**：ブラウザーとゲートウェイで共有する任意の IPv4 到達可能 UDP STUN URL（例：`stun:turn.teamspeak.com:3478`）。STUN は NAT マッピングを検出するだけで、音声自体は中継しません。
- **信頼できるプロキシ（`WEBSPEAK_TRUSTED_PROXIES`）**：既定ではループバックのみ信頼されます。別ホストのリバースプロキシや `cloudflared` から接続する場合は、その送信元 IP/CIDR を登録することで実クライアント IP（`X-Forwarded-For` / `CF-Connecting-IP`）と Tunnel 検出が正しく機能します。

## 3. 裸のパブリック IP メディア + Cloudflare Tunnel

サーバーにパブリック IP があり、HTTPS/WSS は Cloudflare Tunnel に任せつつ、メディア経路をドメインルーティングから切り離したい場合の手順です：

1. Cloudflare Tunnel の転送先を `http://127.0.0.1:3040` に向けます（[deploy/cloudflared/](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/deploy/cloudflared) のテンプレートを参照）。
2. 接続方式を `Cloudflare Tunnel` に設定し、**公開メディアアドレス**に裸のパブリック IP（例：`203.0.113.10`）を入力して `40000–40099/UDP` を開放します。
3. 必要に応じて、同じパブリック IP 上に [deploy/coturn/](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/deploy/coturn) を使って `coturn` を配置し、平文の `turn:` URL（ドメイン・TLS 証明書不要）を設定します：
   - `turn:203.0.113.10:3478?transport=udp`
   - `turn:203.0.113.10:3478?transport=tcp`（3478/TCP が遮断される環境では coturn の待ち受けを `443/TCP` に変更）
   - coturn のリレー範囲（`49160–49200/UDP`）と WebSpeak の WebRTC 範囲（`40000–40099/UDP`）は絶対に重複させないでください。

## 4. `/admin` で TURN フォールバックを設定する

**管理コンソール → サーバー → 音声**から、ゲートウェイを再起動せずに TURN を設定できます（保存されたコンソール値が環境変数より優先されます）：

- **TURN REST URL**：カンマ区切りの `turn:` / `turns:` エンドポイント
- **共有シークレット**：coturn の `static-auth-secret` と一致させる値（`master.key` で暗号化され、ブラウザーへは返却されません）
- **認証情報の有効期限（TTL）**：既定 `21600` 秒（セッションごとに短命な HMAC-SHA1 認証情報を生成）

直接 UDP が失敗して TURN が設定されている場合、ブラウザーは互換音声を継続再生したまま約 3 秒後に `relay-only` の自動再試行を 1 回行います。直接 UDP と TURN のどちらもメディア経路を確立できない場合、セッションは `NO_MEDIA_PATH` を報告し、互換トランスポートで通話を継続します。

## 5. 適応音声と互換チューニング

**管理コンソール → サーバー → 音声**で調整できます：

- **音声プロファイル**：既定は `自動（Auto）`（統一された `adaptive` タイミング、独立した互換音声ソケット、オーディオクロック基準、p95 ジッター目標、PLC パケットロス補完を使用）。`Legacy` は旧 80 ms ウィンドウへの明示的ロールバック専用として残されています。
- **適応 Opus**：既定で有効。WebCodecs `AudioEncoder` 対応ブラウザーは互換経路で **24 kbps Opus + FEC** を使用し、非対応時は自動的に PCM へフォールバックします（`WEBSPEAK_VOICE_OPUS_WS=0` で PCM 固定）。
- **適応ジッター上限**：適応バッファー目標の調整範囲は `80–500 ms` です。
- **自動 TURN 再試行**：直接 UDP 失敗後の自動リレーフォールバック再試行を切り替えます（既定でオン）。

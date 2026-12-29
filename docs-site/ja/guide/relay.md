# 分散リレー（中継）モード

TeamSpeak サーバーが他リージョンからの接続を遮断している場合や、メインゲートウェイと TeamSpeak 間の直接経路が不安定な場合は、1 台以上の **WebSpeak 中継ノード**を配置できます。

中継ノードは**汎用 VPN ではありません**。入口側の WebSpeak ゲートウェイから委譲された TeamSpeak セッション通信のみを処理し、訪問者は従来どおりメインページ上で接続先サーバーを選択します。Node.js 標準ライブラリのみで実装されており、GOST や sing-box、外部プロキシフレームワークは不要です。

## 動作の仕組み

```mermaid
flowchart LR
  Browser["訪問者のブラウザー"] -->|"1. UI 読み込みと参加チケット取得"| Ingress["入口ゲートウェイ (:3040)"]
  Ingress -.->|"共通トークンでワンタイム音声チケットに署名"| Browser
  Browser -->|"2. 中継音声ゲートウェイへ直接 WSS 接続 (:3041 / HTTPS)"| Relay["中継ノード (WEBSPEAK_MODE=relay)"]
  Browser <-->|"WebRTC UDP 40000-40099"| Relay
  Relay <-->|"TeamSpeak UDP 音声・プロトコル"| TS["接続先 TeamSpeak 3/6 サーバー"]
```

- 各中継インスタンスは**独立した音声ゲートウェイ**（既定 `127.0.0.1:3041`）と**旧方式の UDP 互換フォワーダー**（`39087/UDP`）の両方を実行し、訪問者 UI や `/admin` コンソールは提供しません。
- ブラウザーは入口ゲートウェイの URL を保ったまま、選択した中継ノードへ音声 WebSocket と WebRTC メディアを直接接続するため、余分な中継ホップを省けます。
- 入口ゲートウェイと中継ノードは **16 文字以上**のランダムな `WEBSPEAK_RELAY_TOKEN` を共有し、一度限りの委譲音声チケットに署名します。

## 1. 中継ノードを起動する

::: code-group

```bash [Docker（推奨）]
docker run -d --name webspeak-relay --restart unless-stopped --network host \
  -e WEBSPEAK_MODE=relay \
  -e WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
  -e WEBSPEAK_RELAY_PORT='39087' \
  -e WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20' \
  ghcr.io/echosixhiya/webspeak:latest
```

```bash [Linux Release アーカイブ]
export WEBSPEAK_MODE=relay
export WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token'
export WEBSPEAK_RELAY_HOST='0.0.0.0'
export WEBSPEAK_RELAY_PORT='39087'
export WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20'
./runtime/node ./dist/index.js
```

```powershell [Windows アーカイブ／ソース（PowerShell）]
$env:WEBSPEAK_MODE = "relay"
$env:WEBSPEAK_RELAY_TOKEN = "replace-with-a-long-random-token"
$env:WEBSPEAK_RELAY_HOST = "0.0.0.0"
$env:WEBSPEAK_RELAY_PORT = "39087"
$env:WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST = "203.0.113.20"
# Release アーカイブでは .\runtime\node.exe、ソースビルドでは node を使用
node .\dist\index.js
```

```bash [ソースから]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm run build

WEBSPEAK_MODE=relay \
WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
WEBSPEAK_RELAY_HOST='0.0.0.0' \
WEBSPEAK_RELAY_PORT='39087' \
WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20' \
node dist/index.js
```

:::

## 2. 中継ホストで HTTPS とファイアウォールを設定する

1. 中継ノード用の HTTPS ホスト名を割り当て、`127.0.0.1:3041` へリバースプロキシします：

```txt
relay.example.com {
  reverse_proxy 127.0.0.1:3041
}
```

2. 中継ホストのファイアウォールおよびセキュリティグループで次のポートを許可します：
   - **HTTPS ポート**（通常 `443/TCP`）：WSS 音声接続用
   - **WebRTC UDP 範囲**：既定 `40000–40099/UDP`（中継ノードでは WebRTC が既定で有効）
   - **旧互換フォワーダー**：既定 `39087/UDP`
3. `WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST` に、中継ノードへ直接到達可能なパブリック IP またはホスト名を設定します。

## 3. 入口ゲートウェイに中継ノードを登録する

1. 入口ゲートウェイの `/admin` にログインし、**サーバー → 中継サーバー**を開きます。
2. 1 つ以上の中継エントリを追加します：
   - **表示名**：訪問者ホーム画面に表示されるラベル（例：`香港`、`フランクフルト`）
   - **UDP 接続先**：例 `relay.example.com#39087`
   - **音声ゲートウェイアドレス**：`https://relay.example.com` などの HTTPS オリジン
   - **トークン**：`WEBSPEAK_RELAY_TOKEN` と完全一致する値
3. 保存します。これで訪問者はホーム画面で直接接続または登録済み中継ノードを選べるようになります。中継機能を無効にすると選択欄は非表示になります。

::: tip 中継ノード利用時の機能プラグインについて
機能プラグインは**実際に音声接続を処理しているゲートウェイ**上で動作します。ブラウザーが中継ノードの音声ゲートウェイに直接接続する場合、プラグインはそのゲートウェイ側にインストールして設定してください。ゲートウェイ間でプラグイン状態は自動共有されません。
:::

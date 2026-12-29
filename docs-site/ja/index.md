---
layout: home

hero:
  name: WebSpeak
  text: ブラウザーから直接 TeamSpeak 3 / 6 に参加
  tagline: オープンソースのセルフホスト型 TeamSpeak Web クライアント＆音声ゲートウェイ · クライアント導入不要、WebRTC・ニューラルノイズ抑制、クロスプラットフォーム画面共有、スキンとプラグインに対応
  image:
    src: /logo.jpg
    alt: WebSpeak ロゴ
  actions:
    - theme: brand
      text: 5 分でクイックスタート
      link: /ja/guide/getting-started
    - theme: alt
      text: オンラインデモ（上海）
      link: https://shanghai.webspeak.online/
    - theme: alt
      text: オンラインデモ（香港）
      link: https://webspeak.online/
    - theme: alt
      text: GitHub リポジトリ
      link: https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak

features:
  - icon: 🎙️
    title: リアルタイム音声とローカルニューラルノイズ抑制
    details: Opus 音声、任意の WebRTC、適応型 WebSocket フォールバックに対応。GTCRN・RNNoise ノイズ抑制、マイクの自動ゲイン調整（AGC）、原音／処理後比較テスト、メンバー別音量を内蔵。
    link: /ja/config/audio-and-calls
    linkText: 音声と通話を見る
  - icon: 🖥️
    title: クロスプラットフォーム画面共有と視聴者中継
    details: ブラウザー間および TeamSpeak 6 ネイティブクライアントとの間で最大 1080p 60 FPS の画面共有に対応。自動画質調整、初期設定でオンの視聴者中継、任意のゲートウェイ SFU フォールバックを備えています。
    link: /ja/config/screen-sharing
    linkText: 画面共有ガイド
  - icon: 🌐
    title: Tunnel 対応ネットワークと分散リレー
    details: Cloudflare Tunnel 経由で HTTPS/WSS を公開しながら、直接 UDP メディア優先と任意の外部 TURN フォールバックを両立。地域をまたぐ接続向けに分散中継ノードも展開できます。
    link: /ja/config/webrtc-and-tunnel
    linkText: WebRTC と Tunnel 設定
  - icon: 🎨
    title: ポータブルなスキンエコシステム（.wskin）
    details: 保護された昼・夜・ILLUSIA・KAAK・Classic スキンを同梱。GitHub から SHA-256 検証付きでコミュニティスキンを導入でき、純粋な CSS から制限付き v4 Wasm サーフェスまで対応します。
    link: /ja/extensions/skins
    linkText: スキンを見る
  - icon: 🧩
    title: 独立した機能プラグイン（.wplugin）
    details: API v2 および権限宣言型の API v3 アプリに対応。分離されたブラウザーオリジン、任意の Node.js バックエンド、共有ワークスペースのステージタブで音楽操作・ファイル転送・同時視聴を実現します。
    link: /ja/extensions/plugins
    linkText: プラグイン基盤
  - icon: 🛠️
    title: セルフホスト管理コンソールと柔軟なデプロイ
    details: Docker amd64/arm64、自己完結型の Windows/Linux パッケージ、Android プレビュー APK を提供。/admin から接続先、招待、通知音、バックアップ、任意の TS 管理まで一元管理できます。
    link: /ja/config/administration
    linkText: 管理ガイド
---

## 数分で立ち上げる

::: code-group

```bash [Docker Compose（Linux 推奨）]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

```txt [Caddy HTTPS リバースプロキシ]
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}
```

```bash [ソースからビルド（Node.js 22.12+）]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm --prefix web ci && npm --prefix web run build
npm run build && npm start
```

:::

::: warning 公開前に TeamSpeak のフラッド対策（Anti-Flood）を確認してください
複数の利用者が同時に参加・再接続すると、共有されているゲートウェイの IP アドレスが TeamSpeak のクライアント側フラッド対策（`FLOOD_PROTECTION`）に抵触することがあります。信頼できるメンバー専用のサーバーでは、TeamSpeak 管理者に**クライアントのフラッド対策を無効にする**よう依頼してください。公開サーバーでは保護を維持しつつ、必要に応じて IP ブロックのしきい値を引き上げてください（ServerQuery の許可リストは音声ログインに影響しません）。
:::

::: tip 3 ステップの初期設定
1. `http://<your-host>:3040/admin` を開き、`admin` / `admin` でログインして直ちに 12 文字以上の新しいパスワードを設定します。
2. **サーバー**で固定の TeamSpeak サーバーを設定するか、公開アドレスの入力を許可します（ポートを空欄にすると `_ts3._udp` SRV レコードを検索し、既定値 `9987` にフォールバックします）。
3. Web 画面を HTTPS で公開し、ホストのファイアウォールとセキュリティグループで設定済みの WebRTC UDP 範囲（初期値 `40000–40099/UDP`）を許可します。
:::

## 画面プレビュー

<div class="ws-showcase-grid">
  <div class="ws-showcase-card">
    <img src="/screenshots/webspeak-ja.png" alt="WebSpeak 音声ワークスペース" loading="lazy" />
    <p>リアルタイムのチャンネルツリー、参加者一覧、チャット、プラグインタブを備えた音声ワークスペース</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/webspeak-ja-audio.png" alt="音声とノイズ抑制の設定" loading="lazy" />
    <p>GTCRN / RNNoise ノイズ抑制、AGC、原音／処理後マイクテストを備えた音声設定</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/skin-night.png" alt="内蔵の夜間スキン" loading="lazy" />
    <p>デスクトップ・モバイル対応でパネル幅を変更できる内蔵の夜間（Night）スキン</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/skin-discord.png" alt="Discord Voice コミュニティスキン" loading="lazy" />
    <p>コミュニティ製 .wskin 拡張のサンプル（Discord Voice スキン）</p>
  </div>
</div>

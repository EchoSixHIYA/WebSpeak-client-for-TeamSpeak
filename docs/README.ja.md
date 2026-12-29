<div align="center" id="readme-top">
  <img src="./assets/webspeak-banner.png" alt="WebSpeak" width="100%" />
  <p>
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/"><strong>📖 オンラインドキュメント</strong></a> &nbsp;·&nbsp;
    <a href="./README.zh-CN.md">简体中文</a> &nbsp;·&nbsp;
    <a href="./README.en.md">English</a> &nbsp;·&nbsp;
    <a href="./README.de.md">Deutsch</a> &nbsp;·&nbsp;
    <a href="./README.ru.md">Русский</a> &nbsp;·&nbsp;
    <strong>日本語</strong>
  </p>
  <h1>WebSpeak · 日本語</h1>
  <p><strong>ブラウザーから TeamSpeak 3 / 6 へ直接参加。</strong></p>
  <p>
    <a href="../README.md">プロジェクトトップ</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/">オンラインドキュメント</a> ·
    <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest">安定版ダウンロード</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/guide/changelog">更新履歴</a>
  </p>
</div>

> [!TIP]
> **導入手順、HTTPS、WebRTC / Cloudflare Tunnel、画面共有、リレー、スキン / プラグイン開発リファレンス、トラブルシューティングおよび全更新履歴は日本語ドキュメントサイトに集約されています：**
> 👉 **[WebSpeak 日本語ドキュメントサイトを開く →](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/)**

WebSpeak はセルフホスト型の TeamSpeak 3 / 6 ブラウザークライアントおよび音声ゲートウェイです。参加者はリンクを開くだけでクライアント未導入のまま通話・チャット・画面共有でき、管理者は `/admin` から接続先・アクセス制御・効果音・スキン・プラグイン・バックアップを統合管理できます。

- **体験する:** [オンラインデモ](#demo) · [主な機能](#features) · [画面プレビュー](#screenshots)
- **運用する:** [デプロイ](#deployment) · [管理コンソール](#administration) · [詳細設定](#advanced)
- **拡張とサポート:** [スキンとプラグイン](#extensions) · [トラブル対処](#troubleshooting) · [更新履歴](#changelog)

<a id="demo"></a>

## オンラインデモ

- [上海 · shanghai.webspeak.online](https://shanghai.webspeak.online)
- [香港 · webspeak.online](https://webspeak.online)

<a id="features"></a>

## 主な機能

| 機能 | 特徴 |
| --- | --- |
| **リアルタイム音声とローカルノイズ抑制** | Opus、オプション WebRTC + アダプティブ WebSocket フォールバック；ローカル GTCRN / RNNoise ノイズ抑制、自動マイクゲイン (AGC)、A/B テスト、バックグラウンド通話、個別音量調整 |
| **チャンネルとチャット** | ライブチャンネルツリー、TeamSpeak スペーサー、参加者状態、チャンネル/サーバー/DM チャット、ポーク、ウィスパー、ローカル履歴 |
| **クロスプラットフォーム画面共有** | ブラウザー間およびネイティブ TeamSpeak 6 クライアント間に対応；1080p 60 FPS・自動ダウンスケール、既定で有効な視聴者リレー、自動ゲートウェイ SFU フォールバック |
| **アイデンティティと接続** | アイデンティティ保持、TS3 インポート/エクスポート、SRV・Nickname 解決、IPv4/IPv6、招待リンク（音声通話に Query 認証情報は不要） |
| **管理コンソール** | `/admin` で接続先、アクセス制御、チャンネル通知音、セッション、ログ、バックアップ、任意の `/admin/ts-admin` を管理 |
| **拡張機能と多様な導入形態** | 保護された 5 種類の標準スキン + GitHub スキン/プラグインストア；Docker `amd64/arm64`、Windows/Linux パッケージ、分散リレー、Android プレビュー APK |

互換性とポート一覧：[互換性・ポート一覧・制限事項](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/config/compatibility)。

<a id="screenshots"></a>

## 画面プレビュー

![WebSpeak · 音声ワークスペース](./screenshots/webspeak-ja.png)

<details>
<summary>その他の画面・スキンを見る</summary>

| ホーム画面 | 音声設定 |
| --- | --- |
| ![ホーム画面](./screenshots/webspeak-ja-home.png) | ![音声設定](./screenshots/webspeak-ja-audio.png) |

| デイスキン | ナイトスキン |
| --- | --- |
| ![デイスキン](./screenshots/skin-day.png) | ![ナイトスキン](./screenshots/skin-night.png) |

| ILLUSIA | KAAK |
| --- | --- |
| ![ILLUSIA](./screenshots/skin-illusia.png) | ![KAAK](./screenshots/skin-kaak.png) |

![Discord Voice コミュニティスキン](./screenshots/skin-discord.png)

</details>

<a id="deployment"></a>

## デプロイと初期設定

> [!IMPORTANT]
> **TeamSpeak Anti-Flood（フラッド保護）：** 複数ユーザーが同じゲートウェイ IP から同時に参加・再接続するとクライアント側フラッド保護が発動する場合があります。信頼済みサーバーではクライアントのフラッド保護を無効化し、公開サーバーでは IP ブロック閾値を引き上げてください（ServerQuery の許可リストは音声接続には適用されません）。

Linux Docker ホストでのクイックスタート：

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull && docker compose up -d
```

`http://<ホスト>:3040/admin`（初期 `admin` / `admin`）で 12 文字以上の新パスワードを設定し、TeamSpeak 接続先を指定してください。公開運用時は HTTPS 化し、WebRTC 用 UDP 範囲（既定 `40000–40099/UDP`）を開放します。更新時は `docker compose pull && docker compose up -d` を実行し、**`docker compose down -v` は絶対に使用しないでください**。

詳細な導入ガイド：

- [5 分クイックスタートと方式比較](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/guide/getting-started)
- [Docker Compose・HTTPS リバースプロキシ・バックアップ](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/guide/docker)
- [Windows / Linux リリース版・コンソール更新・ソースビルド](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/guide/release-and-source)
- [Android プレビュー仕様とビルド手順](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/guide/android)

<a id="administration"></a>
<a id="advanced"></a>

## 管理と詳細設定

- **[管理コンソールと任意 TS 管理](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/config/administration)** — アクセス制御、SRV/Nickname、通知音（`/admin/sounds`）、WebQuery/SSH/TCP、環境変数一覧
- **[WebRTC・Cloudflare Tunnel・TURN](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/config/webrtc-and-tunnel)** · **[Tunnel & coturn 完全リファレンス](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/reference/cloudflare-tunnel-voice)**
- **[画面共有・視聴者リレー・SFU](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/config/screen-sharing)**
- **[ノイズ抑制・AGC・バックグラウンド通話・再接続](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/config/audio-and-calls)** · **[ハートビート仕様](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/reference/heartbeat-and-reconnect)** · **[Denoise / AGC 仕様](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/reference/microphone-processing)**
- **[分散リレーモード](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/guide/relay)**

<a id="extensions"></a>

## スキンと機能プラグイン

- **スキン (`.wskin`)：** [概要](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/extensions/skins) · [完全開発リファレンス](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/reference/skin-development) · [Agent Skill](../.agents/skills/webspeak-skin-development/SKILL.md) · [スキンカタログ](https://github.com/Huddle-Up-Forge/webspeak-skins)
- **機能プラグイン (`.wplugin`)：** [概要](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/extensions/plugins) · [完全開発リファレンス](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/reference/plugin-development) · [Agent Skill](../.agents/skills/webspeak-plugin-development/SKILL.md) · [プラグインカタログ](https://github.com/Huddle-Up-Forge/webspeak-plugin)

<a id="troubleshooting"></a>

## トラブル対処

`FLOOD_PROTECTION`、WebRTC フォールバック / `NO_MEDIA_PATH`、ローカルアドレス制限、画面共有、CSP/WASM、`master.key` 移行のチェックリスト：
👉 **[よくある質問と対処法 (FAQ)](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/faq/)**

<a id="changelog"></a>
<a id="latest-release-notes"></a>

## 最新リリース（[v0.3.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.7) · 2026-12-27）

- **既定で有効な視聴者リレーと自動 SFU フォールバック：** 直接視聴者が同チャンネル内の最大 2 名へ自動リレー（プレイヤーで切替可能）。P2P が通らない場合は WebRTC ゲートウェイが自動で SFU 転送を実行（`WEBSPEAK_SCREEN_SFU=0` で無効化可）。
- **1080p 60 FPS と自動画質調整：** H.264 / VP8 / AV1 選択、経路・FPS 表示、エンコーダー過負荷時の自動ダウンスケールに対応。
- **音声と操作性の改善：** 音声ステータスからのリアルタイム転送切替、マイク権限復旧、サーバー並び替え、フローティング接続通知を導入。

`v0.1.3` 以降の全履歴：[更新履歴](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/guide/changelog)。

<a id="contributors"></a>

## コミュニティ・エコシステム・ライセンス

- **コミュニティ：** [GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [QQ グループ `869500475`](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)
- **関連プロジェクトと貢献者：** [NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot) · [エコシステムと謝辞](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/extensions/ecosystem)
- **ライセンス：** [AGPL-3.0-only](../LICENSE)

<p align="right"><a href="#readme-top">トップに戻る ↑</a></p>

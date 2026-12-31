# 拡張機能のカタログとコミュニティ

[スキン](/ja/extensions/skins)で外観を変え、[プラグイン](/ja/extensions/plugins)でアプリを追加できます。以下にカタログ、コミュニティのプロジェクト、問い合わせ先をまとめています。

## 公式配布カタログと Agent Skills

| 拡張種別 | カタログリポジトリ | ガイド | Agent Skill |
| --- | --- | --- | --- |
| **スキンパッケージ（`.wskin`）** | [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) | [スキンの選択と管理](/ja/extensions/skins) · [スキン開発リファレンス](/ja/reference/skin-development) | [Skin Development Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md) |
| **機能プラグイン（`.wplugin`）** | [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) | [プラグインのインストールと設定](/ja/extensions/plugins) · [プラグイン開発リファレンス](/ja/reference/plugin-development) | [Plugin Development Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md) |

公式 Agent Skills を使って開発すると、コーディングエージェントがビルド、検証、独立リポジトリでの SHA-256 整合性メタデータ付き不変パッケージ公開、そしてメンテナー審査向けのクリーンなカタログ PR 作成まで一貫して支援します。

## コミュニティ作品ハイライト

- **Discord Voice スキン**：[Huddle-Up-Forge/webspeak-skin-discord-voice](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice)（独立配布の `.wskin` パッケージ）
- **Persona スキンシリーズ**：[Jh_Harry](https://github.com/JhHarry) 氏制作の [Persona 3](https://github.com/JhHarry/webspeak-skin-persona3)、[Persona 4](https://github.com/JhHarry/webspeak-skin-persona4)、[Persona 5](https://github.com/JhHarry/webspeak-skin-persona5)
- **機能アプリ**：P2P ファイル転送、同時視聴、TSMusicBot 組み込みコンソール（専用設定フォーム付きで `/admin/plugins` からインストール可能）

## 関連プロジェクト

### NeteaseTSBot（マルチソース対応 TeamSpeak 3 / 6 音楽ボット）

- **GitHub**：[yichen11818/NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot)
- **ドキュメント**：[yichen11818.github.io/NeteaseTSBot/en/](https://yichen11818.github.io/NeteaseTSBot/en/)

NetEase Cloud Music、QQ 音楽、Kugou、Bilibili、YouTube（`yt-dlp`）、Jellyfin、全画面同期歌詞に対応したオープンソースのセルフホスト型 TeamSpeak 3 / 6（および任意の Discord）音楽ボットです。WebSpeak と併用したり、ワークスペースのプラグインとして組み込んだりするのに最適です。

## コミュニティとサポート

- **GitHub Issues**：[バグ報告・機能要望](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues)（ログを共有する前に認証情報、ID ファイル、招待トークンを必ず削除してください）
- **QQ グループ**：`869500475`（[参加リンク](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475)）
- **Telegram**：[Telegram グループに参加](https://t.me/+8qShpTcuN9A3MWY9)

## コントリビューターと謝辞

すべての[コントリビューター](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/graphs/contributors)、翻訳者、テスター、拡張機能作者の皆様に感謝いたします：

- **[HoneyBBQ](https://github.com/HoneyBBQ)** — TeamSpeak プロトコルクライアントを提供する上流 [teamspeak-js（`@honeybbq/teamspeak`）](https://github.com/HoneyBBQ/teamspeak-js) の作者。
- **[ph1gros](https://github.com/ph1gros)** — 公開モードの IPv6 検証、管理者認証、レート制限、PCM 境界保護のセキュリティレビューとテスト（#48）、および TS3 バージョン検出（#46）。
- **[LainHE](https://github.com/LainHE)** — エラー多言語化、画面共有ビットレート／アバター、中継先検証と復旧、信頼済みプロキシ、WebRTC クリーンアップなど多数のマージ済み PR。
- **[TimmySheep](https://github.com/TimmySheep)** — 既存 TS6 画面共有の検出、モバイル UX、PWA／テーマ、チャット履歴、メンバー音声状態表示の改善。
- **[yichen11818](https://github.com/yichen11818)** — 登録済み TeamSpeak ニックネーム解決（#25）、KAAK ワークスペース保持と再接続（#51）、オリジナル Discord スキンの設計・実装（#27 / #52）。
- **[Jh_Harry](https://github.com/JhHarry)** — Persona 3 / 4 / 5 スキンのスタイル・ビルドスクリプト・パッケージング。
- **[OddTurtleHead](https://github.com/OddTurtleHead)** — ホスト外枠装飾と保護復元操作（#57）、Classic スキン（#73）、チャンネル通知音（#74）、デスクトップバックグラウンド音声（#75）、ゲートウェイ復旧（#77）。

# スキンと `.wskin` 開発

WebSpeak のポータブルスキンパッケージシステム（`.wskin`）を使うと、WebSpeak 本体のソースコードを変更せずに公開ページの外観・レイアウト・付属ウィジェットをカスタマイズできます。中核となる TeamSpeak プロトコル処理とセキュリティ保証はすべてホスト側に留まります。

## 内蔵スキンとインスタンス管理

0.3.8 から、管理者がデフォルトを指定していない場合は「**昼モード Pro**」を使用します。保存済みの個人設定が最優先です。従来の昼・夜モードも引き続き選べます。

![スキンの選択](/screenshots/webspeak-ja-menu.png)

スキンは `/admin/skins` で管理します：

- 昼、夜、ILLUSIA、Classic、昼モード Pro、夜モード Pro、KAAK は保護された内蔵スキンです。置き換え、無効化、削除はできません。KAAK にはサードパーティの利用許可が必要です。
- **GitHub スキンストア**：公式インデックス [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins)（[Discord Voice](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice) など）からコミュニティパッケージを閲覧・導入できます。ストアは最初に GitHub Raw を読み込み、切断やレート制限時は GitHub Contents API へフォールバックし、導入前に `SHA-256` ダイジェストとマニフェストを検証します。
- **デフォルトスキンと利用者の選択**：管理者は初回訪問者向けのデフォルトスキンを設定できます。利用者が明示的に選んだスキンはローカルに保存され、後からデフォルトを変更しても上書きされません。
- **インスタンス単位の同意**：初回訪問者はオリジンごとにサードパーティ製のスキンとプラグインを一括承認します（接続用の認証情報は一切渡しません）。同意しない場合は保護された公式スキンのみ表示され、スキンメニューの**許可**からいつでも設定を変更できます。
- **保護された復元操作**：WebSpeak は内蔵スキンへ戻すためのホスト管理の復元ボタンとショートカットを常に維持します。`/admin/**` は常にスキン適用の対象外です。

## スキンプロトコル階層（v1 – v4）

| 階層 | できること | 主なファイル |
| --- | --- | --- |
| **v1（外観）** | WebSpeak の構造と 5 言語翻訳をそのまま活かし、独自 CSS・カラートークン・同梱画像／フォントを適用 | `manifest.json`, `skin.css`, `assets/` |
| **v2（レイアウト）** | 検証済みレイアウト JSON を追加し、標準ワークスペースの各ブロックを再配置 | `+ layout.json` |
| **v3（宣言的オープンスキン）** | 許可リスト済み HTML/SVG 要素と権限付きバインディングで画面全体を再構築し、`Host Chrome` 装飾、`voice.plugin-rail` ドッキング、`Stage Surface` への参加に対応 | `+ components.json`, `content.json`, `chrome.json` |
| **v4（制限付き Wasm 拡張）** | 制御されたワーカー上で制限付き Wasm ロジックを実行。48 KiB 上限の権限付きデータ投影、動的 DOM/SVG 描画、分離されたローカル設定保存に対応。**スキン内 JavaScript は検証とキャッシュのみで一切実行されません** | `+ plugins.json` + `.wasm` |

::: tip ライブビジュアルスキンエディター
音声ルームに入った状態で、同じブラウザーの別タブから `/admin` にログインすると内蔵スキンエディターが有効になり、コンポーネント配置を直接ドラッグ＆調整できます。
:::

## 開発リソースとリファレンススキン

- **完全仕様（サイト内）**：[スキンシステム（`.wskin`）完全開発＆サンプルリファレンス](/ja/reference/skin-development)（リポジトリ原文：[docs/SKIN_DEVELOPMENT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/SKIN_DEVELOPMENT.md)）
- **Agent Skill**：[.agents/skills/webspeak-skin-development/SKILL.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md)
- **リポジトリ内のリファレンスパッケージ**：
  - [Classic 4.1.22（`ts3-classic-console`）](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/examples/ts3-classic-console) — 明るいクラシックレイアウト、アプリドロワー、固定プラグインバー（`npm run skin:classic:build`）
  - [ILLUSIA Voice](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/examples/ILLUSIA-VOICE.md) — フルアートワークとビジュアルテーマ設定の参考例
  - [KAAK Voice](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/examples/KAAK-VOICE.md) — 左アイコンレールと永続ワークスペースの実装例
  - [Host Chrome Toolbar](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/examples/HOST-CHROME-TOOLBAR.md) — ツールバー装飾と復元スロット配置の最小例
  - [Stage Surface](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/examples/stage-surface) — プラグインタブバーとアクティブアプリ表示領域を別エリアに配置するカスタムスキン例

## スキンストアへの公開手順

1. 独立した公開 GitHub リポジトリで `.wskin` アーカイブを作成・パッケージングし、クライアント側とサーバー側の両インポーターで検証します。
2. リポジトリルート（`.wskin` アーカイブの外）に `skin.json` を配置し、一致する `id`、`version`、`minAppVersion`、`package.ref`（不変のタグまたは 40 文字のフルコミット SHA）、`package.path`、小文字の **64 文字 SHA-256** を記載します。
3. [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) の `index.json` へご自身のリポジトリを追加する PR を提出します。以降のアップデートはご自身のリポジトリ側の `skin.json` を更新するだけで反映されます。

# Release パッケージとソースビルド

Windows ホスト、ベアメタル Linux サーバー、ローカル開発環境など、Docker を使わずに実行したい場合は、ビルド済みの Release パッケージを利用するかソースから直接ビルドできます。

## ビルド済み Release パッケージ

[GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) から環境に合ったアーカイブを取得してください：

| アーカイブ | プラットフォーム | 備考 |
| --- | --- | --- |
| `windows-x64.zip` | Windows 64-bit | Node.js ランタイムと本番依存関係を同梱。展開してそのまま起動可能 |
| `linux-x64.tar.gz` | Linux x86_64（Ubuntu 24.04 でビルド） | Node.js ランタイム同梱。フォアグラウンド実行時は `/admin` のワンクリック更新に対応 |
| `linux-arm64.tar.gz` | Linux ARM64（Ubuntu 24.04 でビルド） | ARM サーバーおよび SBC 向けに Node.js ランタイムを同梱 |

Release パッケージの永続データは、ランチャーと同じ場所にある `data/`（`webspeak.db` と `master.key`）、または `WEBSPEAK_DATA_DIR` で指定したパスに保存されます。

## 管理コンソールのワンクリック更新と対応表

`v0.3.3` 以降、`/admin` から公式 GitHub Releases の確認とリリースノートの閲覧ができます。その場での自動適用が有効かどうかは実行形態によって決まります：

| 実行形態 | バージョン確認 | コンソール適用 | 推奨アップグレード手順 |
| --- | --- | --- | --- |
| **Linux x64 公式アーカイブ（フォアグラウンド）** | ✅ | ✅ | `/admin` でバージョンを確認してインストール |
| **systemd / PM2 / Supervisor 配下の Linux x64** | ✅ | ❌ 無効 | サービスを停止し、`data/`・`config.json`・`certs/` を残してアプリファイルを差し替えてから再起動 |
| **Linux ARM64 / Windows x64 アーカイブ** | ✅ | ❌ 無効 | プロセスを停止し、データを保持したまま新アーカイブでアプリファイルを手動置換して再起動 |
| **Docker** | ✅ | ❌ 無効 | ホストで `docker compose pull && docker compose up -d` を実行 |
| **ソースから実行** | ✅ | ❌ 無効 | 最新ソースを取得して再ビルド |

### 整合性チェックとロールバック動作

- **公式リリースと SHA-256 検証**：アップデーターは公式 GitHub Releases のみを参照し、`SHA256SUMS.txt` に一致するエントリがない場合はインストールを拒否します（`SHA256SUMS.txt` は整合性チェックサムであり、デジタル署名ではありません）。
- **データ保持**：更新で置き換えられるのはアプリケーションファイルのみです。`data/`、`config.json`、`certs/`、導入済みスキン・プラグインは保持されます。実行前にバックアップを取得してください。
- **ヘルスチェックとロールバック**：インストール中はプロセスが一時的に再起動するため、アクティブなセッションは切断されます。ヘルスチェック失敗や更新中断時は、共有の更新ロックを使って自動的に復旧・ロールバックします。
- **サービスマネージャー配下の制約**：systemd、PM2、Supervisor 管理下のインスタンスでは、切り離されたアップデーター子プロセスもサービスマネージャーのライフサイクルに縛られるため、コンソールからの直接適用は無効化されています。

## ソースからのビルドとローカル開発

### 必要環境

- **Node.js `22.12` 以上**（CI では `22.22.2` で検証）
- **Git**
- **ネイティブビルドツール**：`@discordjs/opus` をビルドするための Python 3、Make、C/C++ コンパイラー

### インストールと本番ビルド

ルートのバックエンド依存関係と `web/` のフロントエンド依存関係は個別にインストールします。上流の TeamSpeak SDK は npm からそのまま取得され、スクリプト無効インストール後にリビルドが必要なのはネイティブ Opus のみです：

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak

npm ci --ignore-scripts --no-audit --no-fund
npm rebuild @discordjs/opus --foreground-scripts --no-audit --no-fund
npm --prefix web ci --no-audit --no-fund

npm run build
npm run web:build
npm start
```

### ローカル開発と検証

```bash
# ターミナル 1：バックエンドゲートウェイ（tsx）
npm run dev

# ターミナル 2：Vue フロントエンド（Vite）
npm run web:dev
```

変更を提出する前にリポジトリのルートで `npm run verify` を実行します。テスト、バックエンドのコンパイル、フロントエンドの型チェックとビルドの順に処理されます。

```bash
npm run verify
```

### 便利なスクリプト

- `npm run plugin:build` — `scripts/build-plugin.mjs` で `.wplugin` アーカイブをビルド
- `npm run skin:modern:build` / `npm run skin:classic:build` / `npm run skin:kaak:build` / `npm run skin:illusia:build` / `npm run skin:stage:build` — 同梱およびサンプルスキンパッケージを再ビルド
- `npm run acceleration:relay` — 中継（リレー）エントリーポイントを起動

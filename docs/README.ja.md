<div align="center" id="readme-top">
  <img src="./assets/webspeak-banner.png" alt="WebSpeak" width="100%" />

  <h1>WebSpeak</h1>
  <p>ブラウザーから TeamSpeak 3 / 6 に参加して、通話、チャット、画面共有。</p>
  <p>
    <a href="../README.md">プロジェクトのトップ</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/">ドキュメント</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/guide/changelog">更新履歴</a>
  </p>
</div>

<a id="demo"></a>

招待リンクを開き、ニックネームを入力してマイクの使用を許可すると、[音声チャンネルに参加](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/guide/join-a-call)できます。[上海](https://shanghai.webspeak.online/)または[香港](https://webspeak.online/)のデモも試せます。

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

## ゲートウェイを運用する

既存の TeamSpeak サーバーを用意します。[導入手順](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/guide/getting-started)に沿って Docker を使うか、[Windows または Linux 用のパッケージ](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest)をダウンロードします。通常の音声通話に ServerQuery の認証情報は不要です。管理者の初期パスワードを変更してから HTTPS で公開してください。

> [!IMPORTANT]
> 同じゲートウェイ IP から同時に参加すると、TeamSpeak のフラッド保護が作動する場合があります。信頼できるプライベートサーバーではクライアントの保護を無効にできます。公開サーバーでは保護を維持し、必要に応じて IP のブロックしきい値を調整します。

<a id="extensions"></a>

## サポートと拡張機能

[通話のトラブルを解決](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/faq/) · [スキンを作る](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/reference/skin-development) · [プラグインを開発する](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/reference/plugin-development)

<a id="contributors"></a>

## コミュニティ・エコシステム・ライセンス

- **コミュニティ：** [GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [QQ グループ `869500475`](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)
- **関連プロジェクトと貢献者：** [NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot) · [エコシステムと謝辞](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/ja/extensions/ecosystem)
- **ライセンス：** [AGPL-3.0-only](../LICENSE)

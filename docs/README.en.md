<div align="center" id="readme-top">
  <img src="./assets/webspeak-banner.png" alt="WebSpeak" width="100%" />

  <h1>WebSpeak</h1>
  <p>Join TeamSpeak 3 or 6 in your browser for voice, chat and screen sharing.</p>
  <p>
    <a href="../README.md">Project home</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/">Documentation</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/changelog">Changelog</a>
  </p>
</div>

<a id="demo"></a>

Open your invitation, choose a nickname and allow microphone access to [join a channel](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/join-a-call). You can also try the [Shanghai](https://shanghai.webspeak.online/) or [Hong Kong](https://webspeak.online/) demo.

![WebSpeak · Voice workspace](./screenshots/webspeak-en.png)

<details>
<summary>Show more screenshots & skins</summary>

| Welcome Page | Audio Controls |
| --- | --- |
| ![Welcome page](./screenshots/webspeak-en-home.png) | ![Audio controls](./screenshots/webspeak-en-audio.png) |

| Day Skin | Night Skin |
| --- | --- |
| ![Day skin](./screenshots/skin-day.png) | ![Night skin](./screenshots/skin-night.png) |

| ILLUSIA | KAAK |
| --- | --- |
| ![ILLUSIA](./screenshots/skin-illusia.png) | ![KAAK](./screenshots/skin-kaak.png) |

![Discord Voice community skin](./screenshots/skin-discord.png)

</details>

<a id="deployment"></a>

## Host your own gateway

Start with an existing TeamSpeak server. Follow the [setup guide](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/guide/getting-started) for Docker or download a [Windows or Linux package](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest). Voice calls need no ServerQuery credentials. Change the initial admin password before publishing the site over HTTPS.

> [!IMPORTANT]
> Users of one gateway share an IP. If simultaneous joins trigger TeamSpeak client Anti-Flood, disable it on trusted private servers. On public servers keep it enabled and adjust the IP ban threshold as needed.

<a id="extensions"></a>

## Help and extensions

[Troubleshoot calls](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/faq/) · [Design a skin](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/reference/skin-development) · [Build a plugin](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/reference/plugin-development)

<a id="contributors"></a>

## Community, Ecosystem & License

- **Community:** [GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [QQ Group `869500475`](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)
- **Related & Credits:** [NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot) (TeamSpeak 3/6 music bot) · [Ecosystem & Contributors](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/en/extensions/ecosystem)
- **License:** [AGPL-3.0-only](../LICENSE)

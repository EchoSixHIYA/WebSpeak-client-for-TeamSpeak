<div align="center" id="readme-top">
  <img src="./assets/webspeak-banner.png" alt="WebSpeak" width="100%" />

  <h1>WebSpeak</h1>
  <p>通过浏览器加入 TeamSpeak 3 或 6，语音、聊天和共享屏幕。</p>
  <p>
    <a href="../README.md">项目首页</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/">在线文档</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/guide/changelog">更新日志</a>
  </p>
</div>

<a id="demo"></a>

收到邀请后，打开链接、输入昵称并允许使用麦克风，就能[加入语音频道](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/guide/join-a-call)。也可以先试用[上海节点](https://shanghai.webspeak.online/)或[香港节点](https://webspeak.online/)。

![WebSpeak · 语音工作区](./screenshots/webspeak-zh.png)

<details>
<summary>展开更多界面与皮肤截图</summary>

| 欢迎页 | 音频设置 |
| --- | --- |
| ![欢迎页](./screenshots/webspeak-zh-home.png) | ![音频设置](./screenshots/webspeak-zh-audio.png) |

| 日间皮肤 | 夜间皮肤 |
| --- | --- |
| ![日间皮肤](./screenshots/skin-day.png) | ![夜间皮肤](./screenshots/skin-night.png) |

| ILLUSIA | KAAK |
| --- | --- |
| ![ILLUSIA](./screenshots/skin-illusia.png) | ![KAAK](./screenshots/skin-kaak.png) |

![Discord Voice 社区皮肤](./screenshots/skin-discord.png)

</details>

<a id="deployment"></a>

## 部署自己的网关

准备一个现有的 TeamSpeak 服务器。按照[部署指南](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/guide/getting-started)使用 Docker，或下载 [Windows 和 Linux 发布包](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest)。普通通话无需 ServerQuery 账号。首次登录管理台后请先修改密码，再通过 HTTPS 开放站点。

> [!IMPORTANT]
> 多人共用一个网关 IP 时可能触发 TeamSpeak 客户端防洪。可信私服可关闭客户端防洪，公共服务器请保留保护并按需调整 IP 封禁阈值。

<a id="extensions"></a>

## 使用与扩展

[排查连接和声音问题](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/faq/) · [制作皮肤](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/reference/skin-development) · [开发插件](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/reference/plugin-development)

<a id="contributors"></a>

## 社区、相关项目与许可证

- **社区交流**：[GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [QQ 群 `869500475`](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)
- **相关项目**：[NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot)（TeamSpeak 3 / 6 多平台音乐机器人） · [生态与贡献者致谢](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/extensions/ecosystem)
- **许可证**：[AGPL-3.0-only](../LICENSE)

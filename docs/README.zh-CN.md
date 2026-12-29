<div align="center" id="readme-top">
  <img src="./assets/webspeak-banner.png" alt="WebSpeak" width="100%" />
  <p>
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/"><strong>📖 在线文档站</strong></a> &nbsp;·&nbsp;
    <strong>简体中文</strong> &nbsp;·&nbsp;
    <a href="./README.en.md">English</a> &nbsp;·&nbsp;
    <a href="./README.de.md">Deutsch</a> &nbsp;·&nbsp;
    <a href="./README.ru.md">Русский</a> &nbsp;·&nbsp;
    <a href="./README.ja.md">日本語</a>
  </p>
  <h1>WebSpeak · 简体中文</h1>
  <p><strong>打开浏览器，加入你的 TeamSpeak 3 或 6 服务器。</strong></p>
  <p>
    <a href="../README.md">项目首页</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/">在线文档站</a> ·
    <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest">下载正式版</a> ·
    <a href="https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/guide/changelog">完整更新日志</a>
  </p>
</div>

> [!TIP]
> **完整部署、HTTPS、WebRTC / Cloudflare Tunnel、跨端屏幕共享、中继、皮肤与插件开发、排障及完整更新日志已全部迁移至在线文档站：**
> 👉 **[进入 WebSpeak 中文在线文档站 →](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/)**

WebSpeak 是可自行部署的 TeamSpeak 3 / 6 网页客户端与语音网关。访客通过浏览器链接即可加入语音、聊天和共享屏幕；管理员可通过 `/admin` 管理目标服务器、访问策略、提示音、皮肤、插件与运行数据。

- **上手体验**：[在线演示](#demo) · [核心功能](#features) · [界面预览](#screenshots)
- **部署运维**：[部署指南](#deployment) · [管理后台](#administration) · [高级配置](#advanced)
- **生态排障**：[皮肤与插件](#extensions) · [常见问题](#troubleshooting) · [更新日志](#changelog)

<a id="demo"></a>

## 在线演示

- [上海节点 · shanghai.webspeak.online](https://shanghai.webspeak.online)
- [香港节点 · webspeak.online](https://webspeak.online)

<a id="features"></a>

## 核心功能

| 能力 | 亮点 |
| --- | --- |
| **实时语音与端侧降噪** | Opus、可选 WebRTC 与自适应 WebSocket 回退；内置 GTCRN / RNNoise 双引擎降噪、麦克风自动增益（AGC）、双轨试听、后台/锁屏通话与成员独立音量 |
| **频道与消息** | 实时频道树、TS 频道分隔栏、成员状态、频道/服务器/私聊消息、戳一戳、耳语与本地聊天历史 |
| **跨端屏幕共享** | 浏览器之间及与原生 TeamSpeak 6 互通；默认 1080p 60 FPS 与自动降档、默认开启观众互助转发及自动网关 SFU 兜底 |
| **连接与身份** | 身份保持、TS3 身份导入/导出、SRV 与 Nickname 解析、IPv4/IPv6 与有效期邀请链接（语音无需 Query 凭据） |
| **实例与 TS 管理** | `/admin` 集中配置目标、访问策略、频道提示音、会话、日志、备份及可选 `/admin/ts-admin` 管理连接 |
| **开放扩展与部署** | 5 套受保护内置皮肤 + GitHub 皮肤/插件商店；支持 Docker `amd64/arm64`、Windows/Linux 发布包、分布式中继与 Android 预览 APK |

详细兼容性与端口要求见：[兼容性、端口矩阵与限制](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/config/compatibility)。

<a id="screenshots"></a>

## 界面预览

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

## 部署与首次配置

> [!IMPORTANT]
> **TeamSpeak 防洪（Anti-Flood）**：多人经同一网关同时加入或重连可能触发客户端防洪。可信服务器建议关闭客户端防洪；公开服务器请按需调高客户端防洪的 IP 封禁阈值（ServerQuery 白名单对此无效）。

Linux Docker 主机一键拉起：

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull && docker compose up -d
```

打开 `http://<你的主机>:3040/admin`（初始账号 `admin` / `admin`）修改至少 12 位密码并配置 TeamSpeak 目标；公网部署请配 HTTPS 反代并放行 WebRTC UDP 端口范围（默认 `40000–40099`）。升级请执行 `docker compose pull && docker compose up -d`，**切勿执行 `docker compose down -v`**。

完整部署教程请查阅文档站：

- [5 分钟快速上手与版本选型](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/guide/getting-started)
- [Docker Compose、Caddy/Nginx HTTPS 与备份升级](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/guide/docker)
- [Windows / Linux 发布包、管理台一键更新与源码开发](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/guide/release-and-source)
- [Android 预览版说明与构建](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/guide/android)

<a id="administration"></a>
<a id="advanced"></a>

## 管理与高级配置

- **[管理控制台与可选 TS 管理](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/config/administration)**：访问策略、SRV/Nickname 解析、频道提示音（`/admin/sounds`）、WebQuery/SSH/TCP 管理及环境变量速查
- **[WebRTC、Cloudflare Tunnel 与 TURN 后备](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/config/webrtc-and-tunnel)** · **[Tunnel 与 coturn 完整验收回滚参考](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/reference/cloudflare-tunnel-voice)**
- **[跨端屏幕共享与互助 / SFU](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/config/screen-sharing)**：1080p 60 FPS 自动降档、观众互助机制、网关 SFU 兜底与外部 ICE/TURN 配置
- **[AI 降噪、AGC、后台通话与重连](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/config/audio-and-calls)** · **[心跳与重连关闭码](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/reference/heartbeat-and-reconnect)** · **[降噪与 AGC 完整规格](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/reference/microphone-processing)** · **[后台与锁屏通话](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/reference/background-calls)**
- **[分布式中继模式](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/guide/relay)**：多节点部署、HTTPS 语音网关（`:3041`）与入口网关对接

<a id="extensions"></a>

## 皮肤与功能插件

- **皮肤包（`.wskin`）**：[在线概览](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/extensions/skins) · [站内完整规格](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/reference/skin-development) · [Agent Skill](../.agents/skills/webspeak-skin-development/SKILL.md) · [皮肤商店索引](https://github.com/Huddle-Up-Forge/webspeak-skins)
- **功能插件（`.wplugin`）**：[在线概览](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/extensions/plugins) · [站内完整规格](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/reference/plugin-development) · [Agent Skill](../.agents/skills/webspeak-plugin-development/SKILL.md) · [插件商店索引](https://github.com/Huddle-Up-Forge/webspeak-plugin)

<a id="troubleshooting"></a>

## 常见问题

常见故障排查（防洪拦截、WebRTC 回退与 `NO_MEDIA_PATH`、本地地址保护、屏幕共享黑屏、CSP 拦截 WASM、迁移 `master.key` 等）已统一整理至：
👉 **[常见问题速查手册](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/faq/)**

<a id="changelog"></a>
<a id="latest-release-notes"></a>

## 最新版本（[v0.3.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.7) · 2026-12-27）

- **屏幕共享支持默认开启的观众互助转发**（每名直连观众最多为同频道 2 名其他观众转发，可在播放器一键关闭）与**自动网关 SFU 兜底**（`WEBSPEAK_SCREEN_SFU=0` 可关）。
- **默认 1080p 60 FPS 与自动降档**：可选 H.264 / VP8 / AV1 编码器，编码过载时平滑降档且无需重选窗口。
- **语音与房间优化**：支持通话中实时切换传输方式、改进麦克风权限恢复与 Cloudflare Tunnel 接入、服务器排序与悬浮状态提示。

查看 `v0.1.3` 至今的全部版本记录：[完整更新日志](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/guide/changelog)。

<a id="contributors"></a>

## 社区、相关项目与许可证

- **社区交流**：[GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [QQ 群 `869500475`](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)
- **相关项目**：[NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot)（TeamSpeak 3 / 6 多平台音乐机器人） · [生态与贡献者致谢](https://echosixhiya.github.io/WebSpeak-client-for-TeamSpeak/extensions/ecosystem)
- **许可证**：[AGPL-3.0-only](../LICENSE)

<p align="right"><a href="#readme-top">返回顶部 ↑</a></p>

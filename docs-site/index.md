---
layout: home

hero:
  name: WebSpeak
  text: 打开浏览器，就能加入你的 TeamSpeak
  tagline: 开源自托管 TeamSpeak 3 / 6 网页客户端与语音网关 · 零客户端直连、WebRTC & AI 降噪、跨端屏幕共享、开放皮肤与功能插件
  image:
    src: /logo.jpg
    alt: WebSpeak Logo
  actions:
    - theme: brand
      text: 5 分钟快速部署
      link: /guide/getting-started
    - theme: alt
      text: 在线演示（上海）
      link: https://shanghai.webspeak.online/
    - theme: alt
      text: 在线演示（香港）
      link: https://webspeak.online/
    - theme: alt
      text: GitHub 仓库
      link: https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak

features:
  - icon: 🎙️
    title: 实时语音与端侧 AI 降噪
    details: 支持 Opus、WebRTC 低延迟传输与自适应 WebSocket 回退；内置 GTCRN / RNNoise 双引擎降噪、麦克风自动增益（AGC）、A/B 试听与成员独立音量。
    link: /config/audio-and-calls
    linkText: 了解音频与通话机制
  - icon: 🖥️
    title: 跨端 P2P 屏幕共享与互助转发
    details: 浏览器之间及与原生 TeamSpeak 6 客户端互通；默认 1080p 60 FPS 与自动降档，支持默认开启的观众互助转发和可选网关 SFU 兜底。
    link: /config/screen-sharing
    linkText: 查看屏幕共享方案
  - icon: 🌐
    title: 穿透友好的隧道与中继架构
    details: 网页/信令可走 Cloudflare Tunnel，媒体直连 UDP 并支持外部 TURN 后备；内建分布式中继模式，改善跨境或弱网访问体验。
    link: /config/webrtc-and-tunnel
    linkText: 配置 WebRTC 与 Tunnel
  - icon: 🎨
    title: 开放皮肤系统（.wskin）
    details: 内置日间、夜间、ILLUSIA、KAAK 与 Classic 五套皮肤；通过 GitHub 皮肤商店按实例管理，支持从视觉样式到 v4 有界 Wasm 的深度定制。
    link: /extensions/skins
    linkText: 探索皮肤生态
  - icon: 🧩
    title: 独立功能插件（.wplugin）
    details: 支持 API v2 / v3 能力清单与共享中央舞台标签页，可自带独立前端与可选 Node 后端，无缝集成音乐控制台、文件传输或视频同看。
    link: /extensions/plugins
    linkText: 查看插件系统
  - icon: 🛠️
    title: 开箱自托管与集中后台
    details: 提供 Docker amd64/arm64、Windows / Linux 发布包与 Android 预览 APK；内置 /admin 管理台支持访问策略、邀请链接、备份与可选 TS 管理。
    link: /config/administration
    linkText: 了解管理后台
---

## 几行命令启动 WebSpeak

::: code-group

```bash [Docker Compose（Linux 推荐）]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

```txt [Caddy HTTPS 反向代理]
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}
```

```bash [源码编译运行（Node.js 22.12+）]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm --prefix web ci && npm --prefix web run build
npm run build && npm start
```

:::

::: warning 部署前先确认 TeamSpeak 防洪（Anti-Flood）
多人通过同一台 WebSpeak 网关同时加入或重连时，共用的网关出口 IP 可能触发 TeamSpeak 的客户端防洪限制。如果目标服务器仅供可信用户使用，建议由 TS 管理员**关闭客户端防洪**；公开服务器请保留防护并按需调高 IP 封禁阈值（修改 ServerQuery 白名单对此无效）。
:::

::: tip 首次启动 3 步
1. 打开 `http://<你的主机>:3040/admin`，用默认账号 `admin` / `admin` 登录后立即修改为至少 12 位新密码。
2. 在「服务器」页设置固定 TeamSpeak 目标或开放模式（留空端口自动查 `_ts3._udp` SRV 记录，无记录默认 `9987`）。
3. 公网部署配置 HTTPS；启用 WebRTC 时在防火墙/安全组放行配置好的 UDP 端口范围（默认 `40000–40099`）。
:::

## 实机界面预览

<div class="ws-showcase-grid">
  <div class="ws-showcase-card">
    <img src="/screenshots/webspeak-zh.png" alt="WebSpeak 语音工作区" loading="lazy" />
    <p>语音工作区：实时频道树、成员状态、聊天区与插件标签页</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/webspeak-zh-audio.png" alt="音频与降噪设置" loading="lazy" />
    <p>音频设置：GTCRN / RNNoise 降噪、AGC 自动增益与双轨试听</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/skin-night.png" alt="内置夜间皮肤" loading="lazy" />
    <p>内置夜间皮肤与可调分栏布局，适配桌面与移动端</p>
  </div>
  <div class="ws-showcase-card">
    <img src="/screenshots/skin-discord.png" alt="Discord Voice 社区皮肤" loading="lazy" />
    <p>社区 .wskin 皮肤扩展（图示：Discord Voice 社区皮肤）</p>
  </div>
</div>

<div align="center" id="readme-top">
  <img src="./assets/webspeak-banner.png" alt="WebSpeak" width="100%" />
  <p><strong>简体中文</strong> &nbsp;·&nbsp; <a href="./README.en.md">English</a> &nbsp;·&nbsp; <a href="./README.de.md">Deutsch</a> &nbsp;·&nbsp; <a href="./README.ru.md">Русский</a> &nbsp;·&nbsp; <a href="./README.ja.md">日本語</a></p>
  <h1>WebSpeak · 简体中文</h1>
  <p><strong>在浏览器中加入 TeamSpeak 3 或 6 服务器。</strong></p>
  <p><a href="../README.md">项目首页</a> · <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest">下载正式版</a> · <a href="#latest-release-notes">更新日志</a></p>
</div>

WebSpeak 提供网页客户端和可自行部署的语音网关。访客通过链接加入频道、发送消息和共享屏幕。管理员可以指定一台 TeamSpeak 服务器，也可以允许访客填写公网地址。

- **加入语音房间**　[在线演示](#demo) · [功能](#features) · [界面预览](#screenshots)
- **管理实例**　[部署](#deployment) · [管理](#administration) · [高级配置](#advanced)
- **开发与排障**　[皮肤与插件](#extensions) · [常见问题](#troubleshooting) · [更新日志](#changelog)

<a id="demo"></a>

## 在线演示

- [上海 · shanghai.webspeak.online](https://shanghai.webspeak.online)
- [香港 · webspeak.online](https://webspeak.online)

可直接体验欢迎页与语音工作区。演示节点的网络、负载和可用性会变化。

<a id="features"></a>

## 主要功能

| 能力 | 说明 |
| --- | --- |
| 实时语音 | Opus 音频、可选 WebRTC、兼容 WebSocket 回退；支持闭麦、VOX、设备选择、GTCRN / RNNoise 双引擎降噪、原始/降噪 A/B 试听和成员独立音量。 |
| 频道与消息 | 频道树、TeamSpeak 频道分隔栏、成员状态、频道切换、频道/服务器/私聊消息、戳一戳、耳语及本地聊天历史。 |
| 屏幕与音频共享 | 浏览器之间及与受支持的 TeamSpeak 6 原生客户端共享屏幕；提供采集质量、码率和统计面板，桌面端还可分享窗口或标签页音频。 |
| 身份与连接 | 身份保持、TS3 身份导入/导出、收藏和历史连接、SRV 与 Nickname 地址解析、IPv4/IPv6 及邀请链接。 |
| 实例管理 | 固定或公开目标、访问策略、邀请、会话、日志、诊断、备份及可选的 TeamSpeak 管理连接。 |
| 皮肤与界面 | 日间、夜间、ILLUSIA、KAAK 和 Classic；可通过 GitHub 皮肤商店管理 `.wskin` 包，支持五种语言和响应式布局。 |
| 分布式语音 | 配置中继后，浏览器直接连接所选中继的语音网关，网页地址仍保留在入口实例。 |
| 部署方式 | Docker amd64/arm64、Windows x64 与 Linux x64/ARM64 发布包；另有 Android 预览 APK。 |

### TeamSpeak 版本兼容性

语音连接使用标准 TeamSpeak 客户端协议，无需 Query 凭据。可选的 TS 管理功能使用独立的 WebQuery / ServerQuery 凭据。

- **TeamSpeak 3**：协议识别会读取版本号开头的 `3.x`。并非所有历史服务器版本都经过独立验证，部署旧版本时请针对实际服务器进行测试。
- **TeamSpeak 6**：支持，也支持与 TeamSpeak 6 原生客户端进行屏幕共享。
- **自动探测**：网关读取服务器的 `version` 响应并在连接诊断中记录识别到的协议。
- 网关使用上游 [`@honeybbq/teamspeak`](https://github.com/HoneyBBQ/teamspeak-js) `1.0.0-beta.24` SDK；WebSpeak 面向 TeamSpeak 3 和 TeamSpeak 6。

<a id="screenshots"></a>

## 界面预览

![WebSpeak · 语音工作区](./screenshots/webspeak-zh.png)

<details>
<summary>展开欢迎页、音频设置与成员菜单</summary>

### 欢迎页

![WebSpeak · 欢迎页](./screenshots/webspeak-zh-home.png)

### 音频设置

![WebSpeak · 音频设置](./screenshots/webspeak-zh-audio.png)

### 成员菜单

![WebSpeak · 成员菜单](./screenshots/webspeak-zh-menu.png)

</details>

<details>
<summary>展开日间、夜间、ILLUSIA、KAAK 与 Discord Voice 皮肤预览</summary>

以下截图拍摄于已连接的 TeamSpeak 语音房间。

| 日间 | 夜间 |
| --- | --- |
| ![日间皮肤](./screenshots/skin-day.png) | ![夜间皮肤](./screenshots/skin-night.png) |

| ILLUSIA | KAAK |
| --- | --- |
| ![ILLUSIA 皮肤](./screenshots/skin-illusia.png) | ![KAAK 皮肤](./screenshots/skin-kaak.png) |

![Discord Voice 社区皮肤](./screenshots/skin-discord.png)

</details>

<a id="deployment"></a>

## 部署与首次配置

> [!IMPORTANT]
> **TeamSpeak 防洪（Anti-Flood）**　多人通过同一网关同时加入或重连时，共用的出口 IP 可能触发防洪限制。若 TeamSpeak 服务器仅供可信用户使用，请管理员**关闭客户端防洪**。公共服务器建议保留防护，按需调高 IP 封禁阈值。

以下 Compose 配置使用 `network_mode: host`，适用于 Linux Docker 主机。Windows 服务端可使用发布包。

| 方案 | 适用场景 | 环境 |
| --- | --- | --- |
| Docker Compose（推荐） | 长期运行、升级简单、数据持久化 | Docker Engine + Docker Compose |
| 发布包 | 不安装 Node.js 和构建依赖 | Windows x64 或 Linux x64/ARM64 |
| 源码运行 | 开发、调试和二次开发 | Node.js 22.12+、Git 和本地编译工具 |

### Docker Compose（推荐）

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

启动后访问 `http://<你的主机>:3040`。使用反向代理时将上游指向该地址；启用 WebRTC 时放行控制台显示的 UDP 端口范围。数据保存在 `webspeak-data` volume 中。

```bash
docker compose ps
docker compose logs -f webspeak
```

升级在宿主机执行。管理控制台在 Docker 部署中只能检查新版本，不能从容器内部替换镜像：

```bash
git pull --ff-only
docker compose pull
docker compose up -d
```

不要执行 `docker compose down -v`，否则会删除 `webspeak-data` volume，包括数据库和管理员设置。

### 发布包

从 [GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) 下载与系统和架构匹配的 `windows-x64.zip`、`linux-x64.tar.gz` 或 `linux-arm64.tar.gz`，解压后运行对应启动脚本。发布包自带 Node.js 运行时和生产依赖。Docker 镜像支持 amd64/arm64。

Linux x64 发布包（已按官方 `build-release.yml` 产物形态验证）可以在管理控制台直接升级：控制台只读取官方 GitHub Releases，缺少匹配的 `SHA256SUMS.txt` 条目时拒绝安装，校验通过后仅替换程序代码并重启进程。`SHA256SUMS.txt` 只是 SHA-256 校验和，不是数字签名。`data/`、`config.json`、`certs/`、已安装的皮肤和插件都会保留。开始前建议先导出备份。Windows 发布包可以检查版本，但控制台应用更新尚未经真实 Windows 环境验证，因此已禁用，请下载新包后手动替换。Linux arm64 发布包可以检查版本，但由于原地替换尚未在真实 arm64 硬件验证，控制台应用已禁用；请下载新版发布包后手动替换。Docker 和源码运行不能在控制台应用更新。

控制台安装仅限前台运行的 Linux x64 发布包。通过 systemd、PM2 或 Supervisor 托管的实例仍可检查版本和查看发行说明，但不能在控制台直接安装。请停止服务，替换新发布包中的程序文件后再启动，并保留 `data/`、`config.json` 和 `certs/`。升级助手即使以独立子进程启动，也仍受服务管理器控制。

Release 同时提供 Android `arm64-v8a`、`armeabi-v7a` 和 `x86_64` APK。它们使用 debug 签名，可手动侧载测试；不是 Google Play 发布包，Android 真机语音仍需验收。

### 源码运行

```bash
git clone https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm --prefix web ci
npm --prefix web run build
npm run build
npm start
```

构建 `@discordjs/opus` 需要 Python、Make 和 C/C++ 编译工具。

源码运行时，管理控制台可以检查新的正式版本，但目录中没有捆绑的 Node.js 运行时，因此不能一键应用更新。请查看发行说明后拉取源码并重新构建；控制台不会下载或替换源码目录中的文件。

### 首次配置

1. 打开 `http://<你的主机>:3040/admin`。
2. 使用默认账号 `admin` / `admin` 登录，并立即设置至少 12 位的新密码。
3. 在“服务器”页设置访问方式和 TeamSpeak 地址。使用动态端口时填写 `voice.example.com`，将端口留空以查询 `_ts3._udp` SRV 记录。没有记录时默认使用 `9987`。要固定端口，直接粘贴 `voice.example.com:12345` 或 `voice.example.com#12345`。
4. 公网使用时配置 HTTPS；启用 WebRTC 时放行控制台显示的 UDP 范围。

### HTTPS 与持久化

公网部署应通过 HTTPS 提供网页和 WebSocket。例如，将已解析到主机的域名配置到 Caddy，反向代理到 WebSpeak：

```caddyfile
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}
```

以上域名仅为配置示例，请替换成自己的域名。网页能通过反向代理或 Tunnel 打开，并不表示 WebRTC 的 UDP 媒体可达；相关配置见[高级配置](#advanced)。发布包和源码的数据默认位于 `data/`，Docker 位于 `webspeak-data` volume；备份和迁移时同时保留 `webspeak.db` 与 `master.key`。

<a id="administration"></a>

## 管理员控制台

实例配置位于 `/admin`：管理服务器与访问策略、WebRTC 与中继、邀请、活动会话、运行日志和备份。皮肤商店位于 `/admin/skins`；功能插件商店位于 `/admin/plugins`。

### 频道提示音

在 `/admin/sounds` 选择中文或英文提示音，也可以分别上传成员进入频道、离开频道和断开连接的音频。恢复默认时会使用所选语言的内置音频。用户可以在音频设置中统一关闭通知和提示音。

### 可选的 TeamSpeak 管理

WebSpeak 后台和访客语音不依赖此功能。在固定服务器模式下，打开 `/admin/ts-admin`，可集中配置 TS 管理连接。

1. 在 TS 服务端启用 WebQuery，并由有权限的 TS 管理员创建 API Key。填写 WebQuery 的 HTTP/HTTPS 地址和 API Key；地址指向 TS Query 服务，而非 WebSpeak 网页。支持 TS3（3.12+）和 TS6。
2. 虚拟服务器 ID 填 `0` 时，按固定目标的语音端口选择；受限 Key 应填写其被授权的服务器 ID。只读 Key 可查看，修改需要可写作用域及相应的 TS 权限。
3. 也可选择 ServerQuery SSH 或 TS3 ServerQuery TCP，填写 Query 主机（留空沿用固定目标）、Query 端口、用户名和密码；SSH 还需要可信的主机密钥指纹。这是 TS 的 Query 服务，并非服务器操作系统的 SSH。TCP 不加密，仅适合可信网络；HTTPS 证书须受网关信任。
4. 保存后连接或刷新，可查看服务器、频道、成员、服务器组和封禁，执行服务器设置、频道创建/重命名/删除、成员移动/移出/身份封禁、服务器组分配和解封。操作需确认，由 TS 核验权限；列表手动刷新。

凭据仅加密保存在服务端，接口不返回密码或 API Key；备份时同时保留数据库和 `master.key`。管理连接失败不影响 WebSpeak 后台和普通语音。封禁按 UID 创建，避免误封共用网关 IP 的其他用户。

<a id="advanced"></a>

## 高级配置

高级功能均为可选项；关闭时仍可使用兼容语音传输。配置入口在管理员控制台的“服务器”页，保存后对新连接生效。

### WebRTC 低延迟语音

WebRTC 将浏览器语音切换到实时媒体通道，也支持桌面端伴奏。媒体服务由当前 WebSpeak 网关直接提供，不需要另设媒体服务器。

1. 登录 `/admin`，打开“服务器”页的“高级参数”。
2. 关闭 WebRTC 时设置 UDP 起止端口，默认范围为 `40000–40099`。
3. 在 WebSpeak 主机的安全组和防火墙中放行整个 UDP 范围。
4. 勾选“启用 WebRTC”并保存，用户重新进入后即可协商；不支持时会回退到兼容传输。

WebRTC 启用后端口范围会锁定。要修改端口，先关闭 WebRTC 并保存，再修改端口并同步防火墙规则。公网使用还需要 HTTPS。

### 反向代理 / TCP 隧道下的语音 WebRTC

在管理后台的 WebRTC 高级参数中可设置：

- **接入方式**：在「服务器 → 网络」顶部选择 `自动识别`、`Cloudflare Tunnel` 或 `正常 DNS 解析`。Tunnel 模式禁用 Cloudflare 边缘 Host 作为媒体地址；正常 DNS 解析模式忽略 Cloudflare 头并允许按访问入口推断；自动识别只在受信代理（`WEBSPEAK_TRUSTED_PROXIES`）携带 `cf-*` 头时按 Tunnel 处理。对应环境变量为 `WEBSPEAK_VOICE_INGRESS_MODE`，旧 `WEBSPEAK_ASSUME_CLOUDFLARE=1` 映射为 Tunnel。
- **公网媒体地址**：WebSpeak 网关可被 UDP 直达的 IP 或域名，不含协议、路径或端口。有公网 IP 时优先填它；Cloudflare Tunnel/纯 TCP 入口不要填 CF 代理域名。优先于网页入口推断；留空时按 `Origin`、`X-Forwarded-Host`、`Host` 推断，但 Tunnel 模式或自动识别出的 Cloudflare 请求不会再拿 CF 边缘 Host 当媒体地址。域名会解析为 IP 候选。
- **启用 IPv6 候选**：默认关闭；开启后保留 IPv4，同时收集 IPv6。需确保 IPv6 路由及 UDP 防火墙放行。
- **语音 STUN 服务**：可设置 `stun:turn.teamspeak.com:3478`，浏览器和网关使用同一服务发现公网映射。留空保留旧行为：werift 网关仍使用库内置 STUN，浏览器不配置 STUN。当前字段仅支持可通过 IPv4 访问的 UDP STUN 域名或 IPv4 地址，不接受 IPv6 字面量、TURN 或凭据；IPv6 媒体候选独立于 STUN 开关。

保存后重新连接。网页和 WebSocket 经反代可达，不代表媒体 UDP 可达；STUN 仅发现地址，不中继音频，也不保证穿透所有 NAT。应开放配置的整个 UDP 端口范围；静态端口转发需保持相同端口映射。

手机流量或 UDP 被拦时，可配置外部 TURN 作为可选后备：在管理台“服务器 → 语音”填写 TURN REST URL、共享密钥和有效期，或使用 `WEBSPEAK_TURN_REST_URLS`、`WEBSPEAK_TURN_REST_SECRET` 环境变量。控制台保存的配置优先，且不需要重启网关，对新连接生效。默认保持 `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all`，先试直连；只有确认 UDP 完全不可用时才用 `relay`。`WEBSPEAK_VOICE_PROFILE` 默认 `auto`，统一使用自适应音频时序（不再按直连/Tunnel 自动切换 `legacy`）；`legacy` 仅作为显式回滚项保留，可在控制台“语音模式”选择或设置 `WEBSPEAK_VOICE_PROFILE=legacy`。受信代理未提供 `X-Forwarded-For` / `X-Real-IP` 时会回退读取 `CF-Connecting-IP`；本机 Tunnel 连接默认可信，cloudflared 从其他地址连接时需配置 `WEBSPEAK_TRUSTED_PROXIES`。自适应模式 Opus 默认开启：`adaptive` 下浏览器支持 WebCodecs 就用 24 kbps Opus + FEC，否则自动回退 PCM，`legacy` 固定使用 PCM；可在“服务器 → 语音”或通过 `WEBSPEAK_VOICE_OPUS_WS=0` 强制关闭。自适应兼容模式使用 v3 批量下行（`audioCaps` 协商，一个 20/40ms tick 一条消息）、独立兼容音频连接（一次性票据、指数退避重连与应用层心跳）、音频时钟锚点、p95 抖动目标、PLC 丢包隐藏和自动 relay 重试。直连 UDP 与 TURN 都无法提供媒体路径时，会话报告 `NO_MEDIA_PATH` 并使用兼容传输。完整部署、验收和回滚见 [`CLOUDFLARE_TUNNEL_VOICE.md`](CLOUDFLARE_TUNNEL_VOICE.md)，模板见 `deploy/coturn/` 和 `deploy/cloudflared/`。

### 屏幕共享的 ICE 候选

浏览器优先尝试 WebRTC 直连。默认使用 TeamSpeak 官方 STUN 服务发现公网候选地址；STUN 不承载媒体。若部署者有合规的外部 TURN 服务，可在启动 WebSpeak 前设置 `WEBSPEAK_SCREEN_SHARE_ICE_SERVERS`，值为 JSON 数组，例如：

```json
[{"urls":"stun:turn.teamspeak.com:3478"},{"urls":"turns:turn.example.com:5349","username":"<username>","credential":"<credential>"}]
```

配置 TURN 后，媒体可能经过外部 TURN 服务。网关自带的 SFU 转发可独立关闭。

### 跨端屏幕共享

浏览器和 TeamSpeak 6 原生客户端可以互相发起、观看共享。新用户默认请求 1080p、60 FPS，优先流畅，视频码率随网络调整。可选原始尺寸、720p、1080p、1440p 或 4K，优先编码可选自动、H.264、VP8 或 AV1。原生客户端接收时优先使用 VP8。共享声音默认上限 128 kbps，需要在浏览器的共享窗口中勾选音频。实际参数请查看播放器和性能面板。

开启自动降档后，如果连续两个约 2 秒的窗口显示编码过载，本次共享最多降低一档。先从 60 FPS 降到 30 FPS，再低的帧率下则降低分辨率。无需重选窗口，下次共享保留原设置。

- **观众互助**。默认开启。直连观众收到画面后会自动加入互助。已有两路直连时，后续观众可通过互助观看。每位转发者会使用自己的上行带宽为同频道最多两名观众转发，收到转发的观众不会再次转发。播放器的双人按钮显示正在转发的人数，点击可关闭或重新开启，浏览器会记住选择。关闭互助或退出观看时，受影响的观众会尝试其他可用线路。
- **网关兜底**。网关开启 WebRTC 且有可用媒体路径时，默认自动启用 SFU 兜底，无需逐次确认。请确保 WebRTC 的 UDP 端口范围和公网地址或 TURN 可达。管理员可设置 `WEBSPEAK_SCREEN_SFU=0` 并重启网关来关闭该功能。当浏览器之间的可用线路失败时，网关可接收一路 VP8 / Opus 并转发给最多 8 名观众。网关可以访问音视频内容，会消耗服务器出站带宽。进程最多同时承载 24 个 SFU 端点，包含发布端。

### 中继模式

中继适用于 TeamSpeak 拒绝境外连接或直连不稳定的情况。它不是 VPN，只转发当前 WebSpeak 会话的 TeamSpeak 数据；目标服务器仍由用户在网页中选择。

中继实例同时运行 UDP 兼容转发和独立语音网关，不提供访客首页或管理员后台。网关收到用户的入场请求后，会用共享令牌签名并转交一次性语音票据；浏览器随后直接连接中继节点，语音网关再从中继节点连接 TeamSpeak。网页地址仍保持在入口网关，不需要跳转。令牌至少使用 16 个字符的随机值。

<details>
<summary>展开中继启动与配置示例</summary>

#### 源码启动

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm run build
WEBSPEAK_MODE=relay \
WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
WEBSPEAK_RELAY_HOST='0.0.0.0' \
WEBSPEAK_RELAY_PORT='39087' \
node dist/index.js
```

Windows PowerShell：

```powershell
$env:WEBSPEAK_MODE = "relay"
$env:WEBSPEAK_RELAY_TOKEN = "replace-with-a-long-random-token"
$env:WEBSPEAK_RELAY_HOST = "0.0.0.0"
$env:WEBSPEAK_RELAY_PORT = "39087"
node .\dist\index.js
```

#### 发布包启动

从 [Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) 下载并解压对应平台的包：

```bash
# Linux
export WEBSPEAK_MODE=relay
export WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token'
export WEBSPEAK_RELAY_HOST='0.0.0.0'
export WEBSPEAK_RELAY_PORT='39087'
./runtime/node ./dist/index.js
```

Windows PowerShell 使用同名环境变量后运行 `.\runtime\node.exe .\dist\index.js`。

#### Docker 启动

```bash
docker run -d --name webspeak-relay --restart unless-stopped --network host \
  -e WEBSPEAK_MODE=relay \
  -e WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
  -e WEBSPEAK_RELAY_PORT='39087' \
  ghcr.io/echosixhiya/webspeak:latest
```

放行中继主机的 UDP 监听端口，默认是 `39087`。

语音网关默认监听 `127.0.0.1:3041`。为中继节点配置 HTTPS 域名，并让 Caddy 等反向代理把该域名转发到 `127.0.0.1:3041`，例如：

```caddyfile
relay.example.com {
  reverse_proxy 127.0.0.1:3041
}
```

管理员后台的中继节点设置中，将“语音网关地址”填写为该 HTTPS 源站（例如 `https://relay.example.com`）。网页仍从原入口网关加载，之后会通过 WSS 连接这个中继域名。语音网关默认启用 WebRTC；还需放行 UDP `40000-40099`，并设置 `WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST` 为可从用户网络直接访问的中继公网 IP 或直连域名。若修改了 WebRTC UDP 范围，同时更新防火墙规则。UDP `39087` 保留给旧版兼容转发。

#### 在网关中启用

1. 管理员控制台 → “服务器” → “中继服务器”，添加一个或多个节点。
2. 为每个节点填写自定义名称、UDP 地址（例如 `relay.example.com#39087`）、HTTPS 语音网关源站（例如 `https://relay.example.com`）和匹配令牌并保存。
3. 访客欢迎页即可选择直连或其中一个中继。

关闭并保存中继配置后，访客页面不会显示中继选项。

</details>

### 依赖与归属

- 中继服务是 WebSpeak 自带实现，使用 Node.js 标准库，不依赖 GOST、sing-box 或其他代理框架。
- WebRTC 使用 [werift](https://github.com/shinyoshiaki/werift-webrtc) `0.24.4`，上游采用 MIT 许可证。
- TeamSpeak 协议使用上游 [HoneyBBQ/teamspeak-js](https://github.com/HoneyBBQ/teamspeak-js) 发布的 `@honeybbq/teamspeak@1.0.0-beta.24`，无需构建项目 SDK fork。

<a id="extensions"></a>

## 皮肤与功能插件

### 皮肤包 `.wskin`

皮肤包负责外观、布局及其附属小组件。管理员可安装、启用和设置默认皮肤；开发时遵循公开接口，无需修改 WebSpeak 源码。

[开发指南](./SKIN_DEVELOPMENT.md) · [Agent Skill](../.agents/skills/webspeak-skin-development/SKILL.md) · [皮肤索引仓库](https://github.com/Huddle-Up-Forge/webspeak-skins) · [Discord Voice 示例](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice) · [宿主顶栏 toolbar 示例](./examples/HOST-CHROME-TOOLBAR.md)

### 功能插件 `.wplugin`

功能插件是独立应用，使用标准浏览器能力和可选 Node 后端，自行实现路由、状态与协作。管理员审核代码和依赖后启用；更新须重新信任。支持 TS 服务器或实例范围，运行于独立源。v0.3.0 起提供 API v2。

[开发指南](./PLUGIN_DEVELOPMENT.md) · [Agent Skill](../.agents/skills/webspeak-plugin-development/SKILL.md) · [分发索引与示例](https://github.com/Huddle-Up-Forge/webspeak-plugin)

### 插件私密配置

在 `/admin/plugins` 展开插件的高级配置，选择「替换私密配置」。根类型保持 `object`，逐个添加字段。以 `baseUrl` 为例，先添加字段名，再在 `string` 输入框填写地址。替换时请重新填写插件需要的全部私密字段。只修改公开配置时选择「保留」。

<a id="troubleshooting"></a>

## 常见问题

| 现象 | 检查方向 |
| --- | --- |
| 提示“操作过于频繁”（`FLOOD_PROTECTION`） | 暂停重连，等临时限制解除后再试。若多人同时加入时反复出现，请让 TeamSpeak 管理员检查客户端防洪中的 IP 封禁阈值。修改 ServerQuery 白名单对此无效。 |
| WebRTC 启用后仍回退 | 检查语音状态中的错误代码、HTTPS、整段 UDP 防火墙规则和公网媒体地址。TCP Tunnel 不能转发这条 UDP 媒体路径。 |
| 连接目标被本地地址保护拦截 | 公开模式限制回环和私网目标。连接同机 TS 时使用管理员配置的固定服务器模式；面向访客的目标应填实际可访问的地址。 |
| 屏幕共享超时或黑屏 | 屏幕共享使用独立的 WebRTC 连接；检查共享统计中的协商、ICE 和编码信息。语音 WebRTC 已连接不代表屏幕媒体可达。 |
| 升级后数据丢失或无法解密 | 复用原数据目录或 volume，并保留匹配的 `master.key`；不要用 `docker compose down -v` 升级。 |

### ⚠️ 要求和注意事项

| 项目 | 要求或注意事项 |
| --- | --- |
| 浏览器 | 建议使用最新版 Chrome、Edge 或其他支持 WebRTC 的现代浏览器。麦克风和窗口音频通常要求 HTTPS。 |
| TeamSpeak 网络 | WebSpeak 主机必须能够访问目标 TeamSpeak；默认语音端口为 `9987`。 |
| Web 服务网络 | 服务使用 `3040/TCP`，公网建议通过 HTTPS 反向代理提供网页和 WebSocket。 |
| IPv6 | IPv6 字面量写为 `[2001:db8::1]#9987`。主机/容器需要可路由 IPv6、启用 IPv6 的操作系统和 Node.js，以及相应防火墙放行。 |
| WebRTC | 默认使用 `40000–40099/UDP`，启用后需放行整个范围；修改范围前先关闭 WebRTC。 |
| 身份保持 | 同一浏览器身份同时只能保持一条活动连接；并行连接请关闭第二条的身份保持或使用其他浏览器配置文件。 |
| 伴奏 | 仅桌面端提供且要求 WebRTC；选择窗口或标签页时还要勾选共享音频。 |
| 数据 | Docker 数据在 `webspeak-data` volume；发布包和源码运行数据在 `data/`。升级前建议备份。 |
| 会话上限 | 单实例最多允许 100 个活动网页会话；这是应用准入上限，不是性能保证或 TS 许可证额度。 |

<a id="changelog"></a>

## 更新日志

<a id="latest-release-notes"></a>

### [v0.3.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.7) · 2026-12-27

**屏幕共享支持自动互助转发**

- **观众互助默认开启**。直连观众收到画面后，无需确认即可使用上行带宽，向同频道最多两名观众转发。播放器的双人按钮显示转发人数，点击即可关闭，浏览器会记住选择。
- **共享画质**。首次共享默认请求 1080p、60 FPS。可选择 H.264、VP8 或 AV1，查看实际帧率和线路。持续编码过载时，自动降档可降低一档画质，无需重选共享窗口。
- **网关兜底**。启用 WebRTC 且媒体链路可用时，若直连和互助均失败，SFU 会自动接收并转发共享的音视频，消耗服务器出站带宽。管理员可设置 `WEBSPEAK_SCREEN_SFU=0` 并重启网关来关闭。
- **语音与连接**。可在「语音状态」中切换传输方式。改进了麦克风权限恢复、兼容音频下行和 Cloudflare Tunnel 接入，输入设备失效时仍可听到其他成员。
- **房间操作**。支持调整服务器顺序并按服务器保留插件快捷方式。修复移动端频道滚动和切换问题，加入成功后才切换聊天，连接提示不再挤压内容。

### [v0.3.6](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.6) · 2026-12-21

**语音工作区、麦克风自动增益与插件工坊**

- **工作区**（[#81](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/81)）拖动分隔线即可调整面板宽度，收起聊天区可以给屏幕共享腾出空间。可在标签中切换语音房间与插件，直接关闭不需要的插件标签。同步调整了移动端布局和管理控制台。
- **屏幕共享和成员列表**支持将共享预览全屏显示。退出全屏或切换标签后，隐藏的播放器会释放资源。修复了频道层级、成员头像和服务器横幅显示问题。
- **麦克风自动增益**（[#79](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/79)）默认开启，帮助减小说话音量的差异。可在音频设置中关闭。自动增益模块启动失败时，麦克风仍可继续发送声音。
- **插件与皮肤商店**在 GitHub Raw 连接中断或限流时，自动尝试从 GitHub Contents API 读取同一版本。支持文件名带版本号的插件包，安装时仍会校验 SHA-256 和清单。
- **扩展开发**保留插件 API v2 兼容性。v3 按声明提供能力，申请控制音频或发送聊天消息的插件会在打开时请求确认。皮肤扩展可申请隔离的本地偏好存储。Stage Surface 示例演示了自定义工作区标签和内容区。

**升级提示**　升级前请备份数据和密钥。Linux x64 与 ARM64 安装包均在 Ubuntu 24.04 构建。更新插件后，请在 `/admin/plugins` 重新审核、信任并启用。

### [v0.3.5](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.5) · 2026-12-15

**域名连接、通话恢复与频道提示音**

- **服务器地址**（[#78](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues/78)）只填域名并留空语音端口时，网关会查询 `_ts3._udp` SRV 记录。没有记录时默认使用 `9987`。粘贴 `域名:端口` 或 `域名#端口` 可直接指定端口，手动设置优先。TeamSpeak SDK 升级至 `1.0.0-beta.24`。
- **通话恢复**（[#77](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/77)）网关会结合近期音频流量判断连接状态，减少语音仍在传输时的误断线。浏览器可在网关连接意外中断后自动重连，保留邀请指定的目标。主动退出、被踢出或服务器拒绝连接后不会反复重试。
- **后台音频**（[#75](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/75)）桌面浏览器最小化后继续使用降噪、输入增益和语音阈值。移动端保留自动切换原始麦克风的锁屏通话方式，依赖 WebRTC 和系统支持。
- **频道提示音**（[#74](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/74)）管理员可在 `/admin/sounds` 选择中文或英文提示音，也可分别替换入场、离场和断开连接的声音。用户可在音频设置中统一关闭通知与提示音。
- **插件配置**（[#76](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues/76)）通用配置编辑器新增字段默认为 `string`，从布尔值切回字符串后可直接输入网址。编辑器会拦截误粘到字段名中的整段 JSON，并提示尚未添加的字段。
- **Classic 皮肤**（[#73](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/73)）Classic 4.1.22 列入官方皮肤，支持应用抽屉。插件活动标记保持在工具栏按钮内。

**升级提醒**　旧版已保存成空字符串的私密值无法自动恢复。请在「替换私密配置」中重新填写全部所需字段。升级前请备份数据和密钥。

### [v0.3.4](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.4) · 2026-12-09

**本次重点：锁屏通话、隧道语音优化与更完整的皮肤和插件工作区。**

- 默认启用后台/锁屏通话，无独立开关：前台保留降噪、输入增益和伴奏混音，切后台时自动将同一 WebRTC 发送器切到原始麦克风，返回前台后恢复处理路径。切换不会重新申请麦克风权限或自动取消静音；输入音量 0% 仍禁止发送。修复自动离开导致 TeamSpeak 丢弃语音的问题（#55），保留手动离开。
- 改进 Cloudflare Tunnel 与受限网络下的语音连接，提供 TURN 配置、自动中继重试和语音传输调节；修复回退切换、Opus 声道及帧处理问题，完善缓冲、发送节奏和错误统计。
- 新增 GTCRN 降噪引擎，与 RNNoise 一起提供可选的强降噪；麦克风测试可比较原始和处理后的声音，修复两次测试录音不能同时播放的问题。
- 固定插件快捷方式可进入侧栏，并由皮肤声明的位置承载；改进插件窗口拖动、宿主工具栏和恢复入口的布局与小屏兼容性。
- 随包提供 Classic 4.1.21 皮肤，完善 Classic、皮肤商店目录、插件栏和恢复控件兼容性。感谢 [OddTurtleHead](https://github.com/OddTurtleHead) 和 [yichen11818](https://github.com/yichen11818) 的贡献；包含 #63–#71 及合并后的维护修复。
- 音频诊断新增采集状态、后台事件和真实上行计数；音频样本保留两分钟、生命周期事件保留二十分钟，导出内容不包含录音。

**使用与升级：** 后台收音需要 WebRTC，兼容性仍取决于浏览器和系统；后台原始音轨暂不经过强降噪、软件增益或伴奏混音，前台处理恢复后重新使用原有设置。APK 后台双向通话尚未独立验收，详见[通话说明](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/v0.3.4/docs/EXPERIMENTAL_BACKGROUND_CALLS.md)。支持的官方 Linux x64 部署可从控制台更新；托管服务请停止后替换程序并重启，Docker 请拉取镜像并重建容器，保留数据与配置。

验证：1279 项自动化测试、前后端构建及 Docker 健康检查通过；真实 TeamSpeak 双客户端验证了后台在线策略和手动离开行为。 用户在上海真实手机复测确认前台、后台收音和解锁恢复正常。

### [v0.3.3](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.3) · 2026-11-26

**本次重点：管理员控制台新增正式版本检查与一键更新。**

- 管理员可检查官方 GitHub Releases，选择版本并确认安装；下载包必须通过 SHA-256 校验。首期自动安装支持前台运行的 Linux x64 官方发布包。Windows、Linux arm64、Docker、源码，以及 systemd、PM2、Supervisor 托管实例均保留版本检查和发行说明入口，安装仍按各部署方式手动完成。
- 更新仅替换程序文件，保留 `data/`、`config.json`、`certs/` 及已安装的皮肤和插件。安装会重启进程，语音会话和管理页面会短暂断开。SHA256SUMS.txt 是完整性校验和，不是数字签名。
- 加固升级健康检查、失败回滚和断电/进程中断后的启动恢复；恢复流程与更新进程共享锁，防止正常更新被重复启动误回滚。下载超限、写盘失败或取消时会中止请求、释放响应流，并清理并行下载。
- 皮肤可通过声明的布局槽位和受保护样式变量调整恢复入口与宿主控件的外观；不可读或不可用时回退到默认布局和样式。改进浮动入口的遮挡避让、提示消息穿透判断、皮肤延迟加载和动画兼容性，保留恢复快捷键。
- 纳入 #60、#61、#62 及后续维护修复，更新皮肤开发文档和示例。感谢 OddTurtleHead 的贡献。

**升级说明：** v0.3.2 及更早版本请先手动升级到 v0.3.3；之后可在支持的部署中使用控制台安装后续正式版。升级前请备份数据。Docker 使用 `docker compose pull && docker compose up -d` 并保留数据卷；服务托管实例请停止服务、替换程序文件后再启动。

验证：1102 项自动化测试通过，前后端构建及 Docker 启动健康检查通过。

### [v0.3.2](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.2) · 2026-11-14

<a id="live-update-2026-11-13"></a>

- 第三方皮肤可以为宿主装饰添加样式。恢复入口和授权弹窗由宿主管理，应用皮肤后仍能切回内置皮肤。感谢 ph1gros 对 TS3 版本识别及兼容性文档的贡献（#46），以及 OddTurtleHead 对宿主装饰和皮肤恢复的贡献（#57）。
- 日间、夜间、ILLUSIA 和 Classic 的应用库在顶部工具栏展开。KAAK 3.1.134 将应用库放入最左侧图标栏，按钮与相邻控件对齐。固定应用排在列表前面。
- 插件后台提供字段编辑器，以及 P2P 文件传输、视频同看和 TSMusicBot 的配置表单。插件页面可以打开对应仓库。
- 皮肤和插件商店允许目录与包内的展示信息有所不同，继续校验 SHA-256、包格式和影响安装或运行的字段。
- 更新皮肤及插件开发指南和 Agent Skill，说明入口布局、配置字段和公网插件所需的独立 HTTPS 地址。

### [v0.3.1](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.1) · 2026-11-13

- 修复 WebSocket 播放丢失 Opus 声道信息、固定按 20 毫秒处理音频包的问题，并保留 WebRTC 下行混音的立体声。关联 #54。
- 新增关闭、标准和强三档降噪。强档在浏览器降噪基础上使用 RNNoise。关联 #53。
- 语音性能面板可导出最近两分钟的网关、语音和麦克风诊断，帮助定位掉线和后台采音中断。后台采音仍受浏览器和操作系统限制。关联 #49、#55。
- 将插件入口移至语音工作区顶部工具栏，管理员可固定插件快捷入口。关联 #56。
- 支持有有效期的私密工作区邀请，恢复 KAAK 欢迎页，并修复演示页皮肤菜单被遮挡及首次下载较大皮肤时容易超时的问题。README 补齐五款皮肤截图。

### [v0.3.0](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.0) · 2026-11-03

#### 插件系统

- 发布功能插件 API v2：支持独立浏览器应用和可选 Node 后端，作者可自行实现路由、状态、通信和业务逻辑。
- 管理员可通过 GitHub 插件商店或本地 `.wplugin` 包安装应用，配置公开/私密设置并审核启用；更新后需要重新信任。
- 新增独立于皮肤的悬浮入口和应用库。插件窗口支持拖动、调整大小、最小化、最大化与还原，最小化或返回应用库不会重载当前应用。
- 提供应用模板、插件开发指南与 Agent Skill；P2P 文件传输和视频同看通过独立仓库分发。

#### 皮肤与授权

- 首次进入时统一确认当前实例第三方皮肤与插件的授权，不包含连接凭据；皮肤菜单末尾增加“授权”，可随时更改。
- 未同意时仅显示日间、夜间、ILLUSIA 和 Classic 四款官方皮肤，隐藏 KAAK 等其他皮肤及插件入口。撤回后停止第三方皮肤组件和插件页面，当前皮肤不再获准时切回内置皮肤。
- 保留皮肤清单权限、数据投影、文件摘要及宿主动作校验，管理员的应用审核与信任设置仍独立生效。

#### 修复与升级

- 修复窗口、整个屏幕及关闭共享音频时，TS 原生客户端不应答纯视频 offer 的问题：补充必要的音频协商段，不采集麦克风，也不伪造共享声音。窗口与全屏已由用户复测出画面。
- SDK 升级至 `@honeybbq/teamspeak@1.0.0-beta.23`，适配可选成员字段，并跳过代表说话结束的空音频数据包。
- 纳入上游 TSDNS 解析、查询限流重试、文件传输及断开连接清理等修复。
- 纳入 IPv6 目标校验、并发登录限制、改密后的会话撤销、可信代理限流与 PCM 上行保护修复。
- 保留并验证皮肤首次加载使用真实构建版本的修复，统一桌面、网页及 Android 的应用版本号。

#### 升级说明

- 插件 API v2 不兼容旧 API v1 应用包，请更新插件后重新审核并启用。
- 公网使用功能插件时，需要在管理员面板配置独立的 HTTPS 应用源并代理运行端口（默认 `3042`）；主站与应用不能使用同一个源。
- 本次统一授权需要用户重新选择，旧的逐皮肤授权记录不会自动视为同意。


### [v0.2.9](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.9) · 2026-10-24

#### 功能增强

- 接入上游 SDK 1.0.0-beta.19，普通语音连接使用客户端实时目录，不再依赖 Query 列表权限。
- 管理员控制台新增 GitHub 皮肤商店，以及按实例管理、更新和启停皮肤的入口；Discord Voice 作为标准 `.wskin` 示例独立分发。
- 指定实例模式支持可选 TS 管理面板，可配置 WebQuery、TCP 或 SSH Query 凭据，管理服务器、频道、成员、服务器组和封禁。
- 中继可配置浏览器直连的语音入口，将语音会话交给中继节点处理，减少网关间的额外转发。
- 提供通用工作区保留与重连接口，KAAK 同步接入，并新增管理员、项目 GitHub 和 QQ 群入口。
- 支持 TeamSpeak 频道分隔栏，包括左中右对齐、重复填充、空白及标准线型；向皮肤开放格式化数据。

#### 问题修复

- 修复屏幕共享播放器的全屏尺寸，以及断线成员的状态、播放资源清理。
- 修复 TS 管理中封禁成功却报错、Query 连接混入成员统计和频道密码标签错误的问题。
- 区分权限、限流和超时提示；操作完成后的刷新失败单独提示，避免用户重复执行操作。
- 防止 SDK 将 HTTP 失败响应误判为 WebQuery 成功；修复 DC 首页、聊天区与窄屏控件布局。

#### 已知问题

- [PR #48](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/48) 记录的安全加固尚未纳入本版本，关闭该 PR 不代表相关问题已修复。

<details>
<summary>展开 v0.2.8 及更早版本</summary>

### [v0.2.8](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.8) · 2026-10-17

#### 屏幕共享与连接稳定性

- 修复网页与 TeamSpeak 原生客户端之间屏幕共享的协商和视频轨道处理问题。
- 改善快速切换频道时的队列处理，减少客户端状态错乱。
- 修复部分皮肤组件内容和 KAAK 皮肤多语言显示问题。

#### 界面改进

- 音频设备名称会完整显示；空间不足时自动换行，便于区分名称较长的设备。
- 修复头像占位文字被意外选中的问题。

### [v0.2.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.7) · 2026-10-13

#### 更开放的皮肤系统

- 现在提供更开放的皮肤编辑系统与运行支持，可以自定义任意组件的样式与位置并可添加小组件。
- 进入语音面板后，在同一个浏览器中新开并登录一个管理员后台窗口即可激活皮肤编辑器。
- 随包提供一款“KAAK”皮肤作为开发示例。
- 更新了皮肤开发 Agent Skill。

#### 功能增强

- 现在支持 SRV 和 Nickname 形式的服务器地址解析。
- 自由模式下，允许用户进行多服务器标签管理（这些按钮在“固定服务器”的模式下不可用）。
- 屏幕共享新增码率选项。
- 现在 WebSpeak 会将输入过的频道密码保存到浏览器中。
- 现在会在上锁的频道前显示带锁的图标。
- 现在聊天记录能够持久化存储了。

#### Bug 修复列表

- 修复了解析 bug。
- 修复了音量和卡片拖动争抢焦点的问题。
- 修复了用户状态被错误地解析为未知的问题。

### [v0.2.6](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.6) · 2026-10-08

相对 0.2.5 大范围重构语音网关、共享协议、前端语音工作区与管理模块；修复 #6/#7/#10，完成 #9/#12 配置，并修复 PR #13 报告的既有 TS6 屏幕共享漏发现问题；改善 Opus/重连生命周期和移动端控制。提供 Windows x64、Linux x64/ARM64、Docker amd64/arm64，以及 Android arm64-v8a、armeabi-v7a、x86_64 APK。

### [v0.2.5](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.5) · 2026-09-27

新增 `.wskin` 皮肤系统、管理员启用/默认管理和受保护的日间/夜间/ILLUSIA 内置皮肤；移除未完成 Aurora Voice 样例，修复皮肤加载闪烁、暗色控件可读性与语音界面美术层级，并加入官方皮肤开发 Agent Skill。

### [v0.2.4](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.4) · 2026-09-22

新增浏览器与 TeamSpeak 6 原生客户端之间的跨端 P2P 屏幕共享；提供 STUN/外部 TURN 配置、直播播放器、观众状态、1080p/60 FPS 采集设置和 WebRTC 统计；优化屏幕共享交互并新增访客编号。

### [v0.2.3](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.3) · 2026-09-19

新增频道成员调度与按权限直接移动；支持头像、静音状态同步和身份恢复；更新五种语言的功能截图与文档。

### [v0.2.2](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.2) · 2026-09-17

提供浏览器端麦克风降噪、俄语和日语支持及按语言欢迎词配置；优化音量交互和 PR #2 基础上的错误提示与错误代码。

### [v0.2.1](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.1) · 2026-09-13

优化首页连接错误显示，保留并安全截断错误代码；默认支持 IPv6 TeamSpeak 目标。

### [v0.2.0](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.0) · 2026-09-10

增加服务器密码提示、正式中继部署模式、多中继选择和管理员日志原因显示。

### [v0.1.8](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.8) · 2026-09-08

简化 Docker 部署，支持同机 TeamSpeak，增加 15 秒连接超时和持续网络监测。

### [v0.1.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.7) · 2026-09-06

增加德语、Telegram、网络性能面板和整体音量；修复伴奏音量波动。

### [v0.1.6](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.6) · 2026-09-04

增加桌面端伴奏、身份保持提醒和网站图标；修复 WebRTC 成员独立音量。

### [v0.1.5](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.5) · 2026-09-04

修复身份保存逻辑并优化主题切换。

### [v0.1.4](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.4) · 2026-09-03

修复 WebRTC、频道聊天并优化管理页、日志和移动端布局。

### [v0.1.3](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.3) · 2026-09-03

引入内置 WebRTC、迁移 TeamSpeak SDK 并改善成员同步和语音缓冲。

</details>

<a id="contributors"></a>

## 贡献者与贡献来源

<details>
<summary>查看上游作者与 PR 贡献说明</summary>

以下列出上游 SDK 作者、已合并的 GitHub PR，以及已移植为独立皮肤包的原始贡献。

- [HoneyBBQ](https://github.com/HoneyBBQ) — 上游 [teamspeak-js（`@honeybbq/teamspeak`）](https://github.com/HoneyBBQ/teamspeak-js) SDK 的作者，为 WebSpeak 提供底层 TeamSpeak 协议客户端能力。
- [ph1gros](https://github.com/ph1gros) — [PR #48](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/48) 提供公开目标 IPv6 校验、管理员认证与会话、代理限流及 PCM 上行边界的安全审查、补丁和回归测试；原补丁未直接合并，相关修复已在 `dev` 中重新实现。
- [LainHE](https://github.com/LainHE) — [已合并 PR #2、#8、#28、#31–#35、#37、#38、#40](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pulls?q=is%3Apr+is%3Amerged+author%3ALainHE)，涉及浏览器报错翻译、缩放与首页布局、屏幕共享码率与观看者头像、中继目标校验与异常重连、可信代理校验、连接失败传递、音频故障报告及 WebRTC 失败时的资源清理。
- [TimmySheep](https://github.com/TimmySheep) — [已合并 PR #13、#15–#24](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pulls?q=is%3Apr+is%3Amerged+author%3ATimmySheep)，涉及 TS6 既有屏幕共享发现、屏幕比例、移动端语音/常亮/皮肤菜单、身份频道选项、PWA/主题、聊天历史、成员音频状态和麦克风权限等改进。
- [yichen11818](https://github.com/yichen11818) — [PR #25](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/25) 支持 TeamSpeak 注册昵称连接并保留昵称目标；[PR #51](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/51) 改进 KAAK 首次连接后的工作区保留与重连；[PR #27](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/27) 和 [PR #52](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/52) 提供 Discord 皮肤的原始设计与实现（提交署名 **yumi**），后由 WebSpeak 项目移植为[独立分发的 `.wskin` 皮肤](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice)。
- [Jh_Harry](https://github.com/JhHarry) — 皮肤开发与打包 · [Persona 3](https://github.com/JhHarry/webspeak-skin-persona3) · [Persona 4](https://github.com/JhHarry/webspeak-skin-persona4) · [Persona 5](https://github.com/JhHarry/webspeak-skin-persona5)
- [OddTurtleHead](https://github.com/OddTurtleHead) — Classic、皮肤接口、频道提示音、后台音频和断线恢复 · [#57](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/57) · [#73](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/73) · [#74](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/74) · [#75](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/75) · [#77](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/77)

</details>

## 社区与相关项目

[GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [QQ 群 869500475](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)

[NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot)：支持多平台点歌和 Web 控制台的 TeamSpeak 音乐机器人。

## 许可证

WebSpeak 按 [AGPL-3.0-only](../LICENSE) 发布。第三方依赖的许可与归属见各自项目。

<p align="right"><a href="#readme-top">返回顶部 ↑</a></p>

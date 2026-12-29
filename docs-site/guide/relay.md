# 分布式中继模式

当目标 TeamSpeak 服务器拒绝来自海外或特定地区的连接，或者入口服务器与目标 TS 之间的链路不稳定时，可以部署一个或多个 **WebSpeak 中继节点**。

中继**不是通用 VPN**：它只转发当前 WebSpeak 会话的 TeamSpeak 流量，目标服务器依然由访客在网页中选择（或由入口网关固定配置）。中继节点使用 Node.js 标准库原生实现，不依赖 GOST、sing-box 或其他代理框架。

## 工作原理

```mermaid
flowchart LR
  Browser["访客浏览器"] -->|"1. 加载网页 & 申请票据"| Ingress["入口网关 (:3040)"]
  Ingress -.->|"共享密钥签发一次性语音票据"| Browser
  Browser -->|"2. WSS 直连中继语音网关 (:3041 / HTTPS)"| Relay["中继节点 (WEBSPEAK_MODE=relay)"]
  Browser <-->|"WebRTC UDP 40000-40099"| Relay
  Relay <-->|"UDP 语音 & TS 协议"| TS["目标 TeamSpeak 3/6 服务器"]
```

- 中继实例同时运行**独立语音网关**（默认监听 `127.0.0.1:3041`）和**旧版 UDP 兼容转发**（默认 `39087/UDP`），不提供访客首页和管理后台。
- 浏览器仍停留在入口网关的域名上，无需跳转页面，但语音 WebSocket 与 WebRTC 媒体会直接连接到所选中继节点，减少额外一跳延迟。
- 入口网关与中继之间通过共享令牌（`WEBSPEAK_RELAY_TOKEN`，**至少 16 位随机字符**）签发一次性票据鉴权。

## 1. 启动中继节点

::: code-group

```bash [Docker 启动（推荐）]
docker run -d --name webspeak-relay --restart unless-stopped --network host \
  -e WEBSPEAK_MODE=relay \
  -e WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
  -e WEBSPEAK_RELAY_PORT='39087' \
  -e WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20' \
  ghcr.io/echosixhiya/webspeak:latest
```

```bash [Linux 发布包启动]
export WEBSPEAK_MODE=relay
export WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token'
export WEBSPEAK_RELAY_HOST='0.0.0.0'
export WEBSPEAK_RELAY_PORT='39087'
export WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20'
./runtime/node ./dist/index.js
```

```powershell [Windows 发布包 / 源码 PowerShell]
$env:WEBSPEAK_MODE = "relay"
$env:WEBSPEAK_RELAY_TOKEN = "replace-with-a-long-random-token"
$env:WEBSPEAK_RELAY_HOST = "0.0.0.0"
$env:WEBSPEAK_RELAY_PORT = "39087"
$env:WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST = "203.0.113.20"
# 发布包用 .\runtime\node.exe，源码用 node
node .\dist\index.js
```

```bash [源码编译后启动]
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm run build

WEBSPEAK_MODE=relay \
WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
WEBSPEAK_RELAY_HOST='0.0.0.0' \
WEBSPEAK_RELAY_PORT='39087' \
WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST='203.0.113.20' \
node dist/index.js
```

:::

## 2. 配置中继节点的 HTTPS 与防火墙

1. 为中继节点绑定一个 HTTPS 域名，并用 Caddy / Nginx 反向代理到本机语音网关监听端口 `127.0.0.1:3041`：

```txt
relay.example.com {
  reverse_proxy 127.0.0.1:3041
}
```

2. 在中继主机的防火墙与安全组中放行：
   - **HTTPS 入口端口**（如 `443/TCP`，用于 WSS 语音连接）
   - **WebRTC UDP 端口范围**：默认 `40000–40099/UDP`（中继默认启用 WebRTC；若自定义了范围，请同步调整防火墙）
   - **旧版兼容转发端口**：默认 `39087/UDP`
3. 确保设置了 `WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST` 为可从访客网络直接到达的中继公网 IP 或直连域名。

## 3. 在入口网关中登记中继

1. 登录入口网关的 `/admin`，进入 **服务器 → 中继服务器**。
2. 新增一个或多个中继节点，填写：
   - **自定义名称**：展示在访客欢迎页的线路名称（如“香港节点”“新加坡节点”）
   - **UDP 地址**：如 `relay.example.com#39087`
   - **语音网关地址**：完整的 HTTPS 源站，如 `https://relay.example.com`
   - **共享令牌**：与中继启动时的 `WEBSPEAK_RELAY_TOKEN` 一致
3. 保存后，访客即可在欢迎页选择「直连」或任意已配置的中继线路。关闭并保存中继开关后，欢迎页不再展示线路选择项。

::: tip 中继场景下的功能插件说明
功能插件运行在**实际承载语音连接的网关**上。如果浏览器直连了某台中继语音网关，需要在该中继/语音网关侧完成插件安装与配置；不同网关之间不会自动共享插件状态。
:::

# WebRTC、Cloudflare Tunnel 与 TURN

WebSpeak 默认支持两条语音路径：**WebRTC 低延迟媒体路径**（推荐，同时解锁桌面端伴奏与移动端后台通话）与**自适应兼容 WebSocket 路径**（兜底保障）。

本页重点说明如何在公网直连、反向代理、Cloudflare Tunnel 以及受限移动网络下正确配置媒体链路。完整排查清单与回滚细则也可查阅仓库原文 [docs/CLOUDFLARE_TUNNEL_VOICE.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/CLOUDFLARE_TUNNEL_VOICE.md)。

## 核心拓扑：信令走隧道、媒体直连 UDP、TURN 仅做后备

```mermaid
flowchart LR
  Browser["访客浏览器"] -->|"HTTPS / WSS 网页与信令"| Ingress["反向代理 / Cloudflare Tunnel"]
  Ingress -->|"HTTP / WS :3040"| Gateway["WebSpeak 网关"]
  Browser <-->|"1. 优先直连 UDP 40000-40099"| Gateway
  Browser <-.->|"2. 仅 UDP 被拦时自动后备"| TURN["外部 coturn (3478/UDP+TCP)"]
  TURN <-.->|"49160-49200/UDP"| Gateway
  Gateway <-->|"TeamSpeak UDP 语音"| TS["TeamSpeak 3/6 服务器"]
```

核心设计原则只有三条：

1. **Cloudflare Tunnel 不转发 UDP**：网页域名可以安全地挂在 Cloudflare Tunnel 后提供 HTTPS/WSS，但**绝对不能把 Cloudflare 代理域名填进「公网媒体地址」**。
2. **WebRTC 媒体优先直连 UDP**：浏览器直接往网关公网 IP 的 `40000–40099/UDP` 发包，不依赖域名或 CDN 回源。
3. **TURN 只做后备，不默认全程 `relay`**：保持 `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all`，只有在手机流量或企业防火墙拦截 UDP 时才自动切到 TURN；若直连与 TURN 均失败，会话会自动走兼容 WebSocket 语音（v4/v3 自适应下行 + Opus）。

## 1. 开启 WebRTC 低延迟语音

1. 登录 `/admin`，打开 **服务器 → 高级参数**。
2. 在 WebRTC 处于关闭状态时确认 UDP 端口范围（默认 `40000–40099`）。
3. 在宿主机防火墙和云服务商安全组中放行**整个 UDP 端口范围**；若网关在 NAT 后，静态端口映射需保持内外端口一致。
4. 打开 **启用 WebRTC** 并保存，对新连接立即生效。

::: tip 修改端口范围的顺序
WebRTC 启用后端口范围会被锁定。如需更改范围，先关闭 WebRTC 并保存 → 修改起止端口 → 更新防火墙规则 → 重新开启。
:::

## 2. 接入方式与媒体地址设置

管理台 **服务器 → 网络** 顶部提供三选一的 **接入方式**（`voiceIngressMode`，对应环境变量 `WEBSPEAK_VOICE_INGRESS_MODE`）：

| 接入方式 | 网页与信令 | WebRTC 媒体候选行为 | 适用场景 |
| --- | --- | --- | --- |
| **`正常 DNS 解析` (`direct-dns`)** | 域名 A/AAAA 直连反代或网关 | 忽略代理注入的 `cf-*` 头；留空媒体地址时允许按 `Origin` / `X-Forwarded-Host` / `Host` 推断 | 域名直接解析到网关公网 IP 的常规部署 |
| **`Cloudflare Tunnel` (`cloudflare-tunnel`)** | Cloudflare Tunnel 回源 | **禁止**把 Cloudflare 边缘 `Host` 当作媒体地址；需显式填写网关公网 IP 或配置 TURN | 网页通过 `cloudflared` 暴露（含“有公网 IP 但域名不落地源站”的常见组合） |
| **`自动识别` (`auto`，默认)** | 按实际入口 | 仅当来自 `WEBSPEAK_TRUSTED_PROXIES` 的受信代理携带 `cf-ray` / `cf-connecting-ip` / `cdn-loop: cloudflare` 时按 Tunnel 处理 | 混合入口或不确定环境 |

相关网络参数说明：

- **公网媒体地址**：填网关可直接收 UDP 的**公网 IP 或直连域名**，不含协议、路径或端口（例如 `203.0.113.10`）。显式填写时优先级最高。
- **启用 IPv6 候选**：默认关闭；开启后在保留 IPv4 候选的同时额外收集 IPv6 候选，需宿主机与防火墙具备可路由 IPv6。
- **语音 STUN 服务**：可填 IPv4 可达的 UDP STUN 地址（如 `stun:turn.teamspeak.com:3478`），让浏览器与网关共用同一地址发现服务；留空沿用默认行为。注意 STUN 只发现公网映射，不中继音频。
- **可信代理（`WEBSPEAK_TRUSTED_PROXIES`）**：默认信任本机回环；如果 `cloudflared` 或反向代理跑在另一台机器上，把其来源 IP/CIDR 加入该变量即可正确识别客户端真实 IP 与 Tunnel 请求头。

## 3. 仅公网 IP + Cloudflare Tunnel 的免域名落地组合

如果你有带公网 IP 的主机，希望网页走 Cloudflare Tunnel，而媒体链路不依赖域名和证书：

1. 网页域名在 Cloudflare 通过 Tunnel 回源到 `127.0.0.1:3040`（模板见仓库 [deploy/cloudflared/](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/deploy/cloudflared)）。
2. 管理台接入方式选 `Cloudflare Tunnel`，**公网媒体地址**填源站裸公网 IP（如 `203.0.113.10`），放行 `40000–40099/UDP`。
3. 如需给移动网络/严苛防火墙用户加 TURN 后备，可以在同机用仓库模板 [deploy/coturn/](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/deploy/coturn) 启动 `coturn`，使用裸 IP 明文 TURN（无需证书与域名）：
   - `turn:203.0.113.10:3478?transport=udp`
   - `turn:203.0.113.10:3478?transport=tcp`（若 3478/TCP 被拦，可将 coturn 监听端口改为 `443/TCP`）
   - 注意 coturn 的中继 UDP 范围 `49160–49200/UDP` 必须与 WebSpeak 的 WebRTC 范围 `40000–40099/UDP` **严格分开**，切勿重叠。

## 4. 在后台配置外部 TURN 后备

无需改环境变量或重启网关，直接在管理台 **服务器 → 语音** 中填写即可对新连接生效：

- **TURN REST URL**：逗号分隔的 `turn:` / `turns:` 地址
- **共享密钥**：与 coturn 的 `static-auth-secret` 保持一致（使用 `master.key` 加密存储，接口不回传明文）
- **凭证有效期**：默认 `21600` 秒（WebSpeak 使用 HMAC-SHA1 动态签发短期 `username` / `credential`）

直连 UDP 失败且已配置 TURN 时，浏览器会自动发起一次 `relay-only` 重试（约 3 秒后），期间兼容音频无缝持续播放；若直连与 TURN 均不可用，会话报告 `NO_MEDIA_PATH` 并停留在兼容传输上。

## 5. 自适应音频模式与兼容传输调优

在管理台 **服务器 → 语音** 中可调整以下参数（无需重启，新连接生效）：

- **语音模式**：默认 `自动`（统一启用 `adaptive` 自适应音频时序、独立兼容音频连接、音频时钟锚点、p95 抖动目标与 PLC 丢包隐藏）；`兼容模式 (legacy)` 仅保留用于显式回滚到旧版 80 ms 窗口。
- **自适应模式 Opus**：默认开启。`adaptive` 下若浏览器支持 WebCodecs `AudioEncoder`，兼容路径自动使用 **24 kbps Opus + FEC** 降低带宽占用，不支持或初始化失败时自动回退 PCM；也可设 `WEBSPEAK_VOICE_OPUS_WS=0` 强制关闭。
- **自适应 jitter 上限**：`80–500 ms`，用于调整自适应抖动缓冲目标上限。
- **自动 TURN 重试**：直连失败后是否自动尝试 TURN 中继，默认开启。

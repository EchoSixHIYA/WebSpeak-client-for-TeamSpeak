# Cloudflare Tunnel 与 coturn 部署验证

通过 Cloudflare Tunnel 部署后，分别验证网页、WebSocket 和 WebRTC。直连失败时，用 coturn 日志和浏览器选中的 ICE 候选对确认流量是否经过中继。

[CLOUDFLARE_TUNNEL_VOICE.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/CLOUDFLARE_TUNNEL_VOICE.md)

## 核心原则与兼容性矩阵

- **WebRTC 优先直连**：浏览器直接向网关公网 IP 的 `40000–40099/UDP` 发包；网页域名仅经 Cloudflare Tunnel 提供 HTTPS/WSS，绝不把 CF 代理域名作为 ICE 媒体地址。
- **TURN 仅做后备**：仅当手机流量、公司防火墙或对称 NAT 拦截 UDP 时才退到 `turn:` / `turns:`，默认保持 `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all`。
- **统一自适应音频**：默认 `WEBSPEAK_VOICE_PROFILE=auto` 统一启用 `adaptive`（不再按直连/Tunnel 切换旧时序）；`legacy` 仅保留作显式回滚。

| 接入方式 / 部署 | 网页与信令 | WebRTC 媒体路径 | 默认音频 Profile | 需要 TURN |
| --- | --- | --- | --- | --- |
| `direct-dns` 正常 DNS 解析 | 域名 A/AAAA 直连网关 HTTPS/WSS | 浏览器 → 网关 UDP `40000–40099` | `adaptive` | 否 |
| `direct-dns` + 显式公网媒体地址 | 同上 | 优先使用显式公网 IP/域名 | `adaptive` | 否 |
| `cloudflare-tunnel` + 显式公网 IP | Cloudflare Tunnel 回源 | 浏览器 → 网关公网 IP UDP，CF 仅走信令 | `adaptive` | 否 |
| `cloudflare-tunnel` + 无公网媒体地址 | Cloudflare Tunnel 回源 | 无直连；使用独立兼容 WebSocket 语音 | `adaptive` | 是（如需 WebRTC） |
| `auto` 自动识别 | 按部署实际入口 | 受信代理含 `cf-*` 头时禁用 Host 回退，否则允许 Host 推断 | `adaptive` | Tunnel 且无媒体地址时需要 |
| 手机流量 / UDP 被封 | 任意 | TURN relay 后备 | `adaptive` | 是 |

## 管理台接入方式与判定规则 {#_1-管理台接入方式与判定规则}

管理台「服务器 → 网络」提供三选一的 **接入方式**（`voiceIngressMode`），「服务器 → 语音」提供语音模式、Opus、jitter 上限、兼容链路调优与 TURN 后备配置；**控制台保存的非空配置优先于环境变量**，保存后对新连接生效且无需重启网关：

- **`cloudflare-tunnel`**：无论请求头是否残留 `cf-*` 均按 Tunnel 处理，禁止将 Cloudflare 边缘 `Host` 作为媒体地址；未填公网媒体地址且未配 TURN 时给出提示并走兼容 WebSocket 语音。
- **`direct-dns`**：忽略代理注入的 `cf-ray`、`cf-connecting-ip`、`cdn-loop` 头，留空公网媒体地址时允许按 `Origin` / `X-Forwarded-Host` / `Host` 推断。
- **`auto`（默认）**：仅当来源位于 `WEBSPEAK_TRUSTED_PROXIES`（默认仅本机回环）的直接相邻代理携带 `cf-ray`、`cf-connecting-ip` 或含 `cloudflare` 的 `cdn-loop` 时识别为 Tunnel。受信代理未带 `X-Forwarded-For` / `X-Real-IP` 时自动回退读取 `CF-Connecting-IP`；非受信客户端伪造头一律忽略。

## Cloudflare Tunnel 与 coturn 部署模板 {#_2-cloudflare-tunnel-与-coturn-部署模板}

### cloudflared 配置要点

1. 在 Cloudflare 后台创建 Tunnel 并获取 UUID 与凭据 JSON，复制仓库 `deploy/cloudflared/config.yml.example` 为 `config.yml`，将 `service` 指向本机 `http://127.0.0.1:3040`。
2. 宿主机运行 `cloudflared tunnel --config config.yml run`（Linux 也可用 `deploy/cloudflared/docker-compose.yml` 主机网络运行）。
3. 若 `cloudflared` 从非回环地址回源到 WebSpeak，请将其 IP/CIDR 加入 `WEBSPEAK_TRUSTED_PROXIES`。

### coturn 后备部署要点

使用仓库 `deploy/coturn/` 模板：

```bash
cp .env.example .env
openssl rand -hex 32   # 填入 TURN_SECRET 与 WEBSPEAK_TURN_REST_SECRET
docker compose --env-file .env up -d
```

- `TURN_EXTERNAL_IP` 填宿主机公网 IPv4；1:1 NAT 环境写 `PUBLIC/PRIVATE`（如 `203.0.113.10/10.0.0.5`）。
- 放行 `3478/UDP+TCP`（`turn:`）、`49160–49200/UDP`（中继媒体端口，**严禁与 WebSpeak 的 `40000–40099/UDP` 重叠**）；如需 `turns:` 则额外配置 TLS 证书并放行 `5349/TCP`。
- **裸公网 IP + Tunnel 组合**：域名仅挂 Cloudflare Tunnel，媒体用裸 IP `40000–40099/UDP`，明文 `turn:<公网IP>:3478?transport=udp` / `?transport=tcp` 无需域名与证书；若 3478/TCP 被拦可将 coturn `--listening-port` 改为 `443`。
- 模板默认拒绝私网/回环/链路本地 peer 范围以防滥用；若网关自身在内网地址需谨慎添加单点 `--allowed-peer-ip`。
- 已核对 `werift` 源码：`parseIceServers` 支持将 `turns:` 走 `TlsTransport`，不受 `iceUseTcp: false` 影响（仍需在目标网络端到端验证证书与端口）。

## 语音环境变量 {#_3-全量语音环境变量参考}

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `WEBSPEAK_VOICE_INGRESS_MODE` | `auto` | `auto` / `direct-dns` / `cloudflare-tunnel`（控制台优先） |
| `WEBSPEAK_VOICE_PROFILE` | `auto` | `auto`（统一 `adaptive`）/ `adaptive` / `legacy`（显式回滚） |
| `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY` | `all` | 浏览器 ICE 策略；直连优先保持 `all`，仅确认 UDP 全封才用 `relay` |
| `WEBSPEAK_VOICE_GATEWAY_ICE_TRANSPORT_POLICY` | `all` | `werift` 网关侧策略；网关自身在严格 NAT 后才考虑 `relay` |
| `WEBSPEAK_VOICE_ICE_SERVERS` | 空 | 静态 ICE JSON 数组或逗号分隔 STUN URL（最多 8 项） |
| `WEBSPEAK_TURN_REST_URLS` | 空 | coturn REST `turn:`/`turns:` URL，逗号分隔（最多 8 项） |
| `WEBSPEAK_TURN_REST_SECRET` | 空 | 与 coturn `static-auth-secret` 一致的共享密钥（至少 16 字符） |
| `WEBSPEAK_TURN_REST_TTL_SECONDS` | `21600` | 动态 HMAC-SHA1 TURN 凭证有效期（范围 `300–86400` 秒） |
| `WEBSPEAK_VOICE_OPUS_WS` | `1` | `adaptive` 模式下允许 WebCodecs 24 kbps Opus + FEC 上行，设 `0` 强制 PCM |
| `WEBSPEAK_VOICE_JITTER_MAX_MS` | `300` | 自适应抖动缓冲目标上限（范围 `80–500 ms`） |
| `WEBSPEAK_VOICE_FRAME_MS` | `20` | 仅 v3 批量回退路径生效的 tick 帧长（`20` 或 `40` ms）；v4 固定 20 ms |
| `WEBSPEAK_VOICE_AUTO_RELAY_RETRY` | `1` | 设 `0` 关闭首次直连失败后的自动 TURN `relay-only` 重试 |
| `WEBSPEAK_ASSUME_CLOUDFLARE` | 空 | 旧兼容变量：`1` 等价于 `WEBSPEAK_VOICE_INGRESS_MODE=cloudflare-tunnel` |

## 自适应兼容传输内部机制（v4 / v3 / v2 / legacy） {#_4-自适应兼容传输内部机制-v4-v3-v2-legacy}

当 WebRTC 不可用或正在重连时，自适应模式会启用独立兼容音频连接 `/ws/compat-audio`：

- **独立连接与保活**：控制 WebSocket 签发一次性短效票据建立 `/ws/compat-audio`；WebRTC 成功接管后立即关闭该连接防止双路叠加。支持带抖动指数退避重连（`1s → 2s → 4s → 8s`，上限 `10s`，`4003/4004/4009` 终止不重连）及 `25s` 心跳 + `10s` pong 超时（连续两周期丢 pong 才重建）。
- **v4 逐包下行（默认）**：`audioCaps` 协商到 `downlinkVersion: 4` 时，经 `/ws/compat-audio` 发送 `[codec:u8][clientId:u16be][opus]` 单帧；前端 `AudioWorklet` 为每个说话人维护独立 FIFO（`48 ms` 启动缓冲、`180–300 ms` 有界积压），宿主做 Opus 解码（WebCodecs 优先、WASM 回退）。`bufferResets` / `concealedFrames` 恒为 `0`，`skippedFrames` / `lateFrames` 反映 worklet 队列丢弃与欠载。
- **v3 批量下行 / v2 回退**：旧后端或回退路径按 `20/40 ms` tick 合并多说话人（`0xF3` 头 + `audioStartMs` 时钟锚点），使用 2s / 100 样本窗口 `p95` 抖动目标（`60 + p95`，下限 `80 ms`，快升 `+40 ms`、慢降 `-2 ms/2s`）、线性衰减 PLC（最多 3 帧）与 12 帧硬上限。
- **上行 Opus 协商**：`adaptive` 下默认 24 kbps Opus（`packetlossperc=10`, `useinbandfec=true`），帧格式 `0x02 + Opus` / `0x01 + PCM`（兼容旧 1920 字节裸 PCM）；不支持 WebCodecs 时自动回退 PCM。
- **`legacy` 分支**：恢复旧 `80 ms` 固定播放窗口（超限 `clear()` 重建解码器）、裸 1920 字节 PCM 与旧 WebRTC 4 帧队列。

## 端到端验收清单 {#_5-端到端验收清单}

1. **同网直连检查**：在 `chrome://webrtc-internals` 中确认选中候选对为 `host` 或 `srflx`，而非 `relay`。
2. **弱网 / 封 UDP 检查**：在手机 4G/5G 或屏蔽 UDP 的 Wi-Fi 下测试，首次直连失败后应提示“正在通过 TURN 中继重试”，期间兼容音频不断线，relay 成功后横幅自动消失。
3. **WebRTC 失败恢复测试**：若已下发 WebRTC 后中途失败，会话应停留在当前 TeamSpeak 会话内自动切回兼容收发并显示 `WEBRTC_FAILED` +「重新连接 WebRTC」；点击重连只重协商 WebRTC，不重连 TeamSpeak，直到 `onReady` 才停止兼容路径。
4. **兼容模式连续 2–3 分钟通话测试**：检查 `connected` 消息报告 `voiceProfile=adaptive`、`audioDownlinkVersions` 包含 `4`（或回退 `3`）；v4 路径 `/ws/compat-audio` 稳定收帧、`bufferResets` 保持 `0`；日志 `audio.opus` 显示 `active` 或 `pcm-fallback`。
5. **默认 `auto` 验证**：直连与 Tunnel 场景均应使用 `adaptive`，只有显式选择 `legacy` 时才退回 80 ms 固定窗口。

## 回滚清单与已知限制 {#_6-回滚清单与已知限制}

- **回滚旧音频时序**：管理台「语音模式」选 `兼容模式 (legacy)`，或设 `WEBSPEAK_VOICE_PROFILE=legacy`（无需回退前端版本）。
- **关闭兼容 Opus**：管理台关闭“自适应模式使用 Opus”或设 `WEBSPEAK_VOICE_OPUS_WS=0`。
- **调低 jitter 上限**：设置 `WEBSPEAK_VOICE_JITTER_MAX_MS=80` 仅压低目标上限，不会恢复旧版超限 `clear()` 销毁解码器行为。
- **关闭 TURN**：清空管理台 TURN URL / 移除密钥，或删除环境变量；**切勿为了排障把 `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY` 长期改为 `relay`**。
- **版本向下兼容**：语音覆盖配置写入既有 metadata 表，数据库保持 schema 13，回退到 `0.3.3` 会安全忽略新字段而不破坏启动。
- **已知限制**：兼容模式 WebCodecs 解码与 worklet 调度按 `48 kHz` 约束；Safari / Firefox 的 WebCodecs Opus 差异及自建 coturn/cloudflared 组合需在目标网络与真机完成最终验证。

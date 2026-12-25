# Cloudflare Tunnel 下的 WebSpeak 语音

本文说明“网页/信令走 Cloudflare Tunnel，媒体尽量直连 UDP”的部署方式。
核心原则：

- **WebRTC 优先直连**：浏览器直接向网关公网 IP 的 `40000–40099/UDP` 发包。
  网页域名只解析到 Cloudflare，供 Tunnel 的 HTTPS/WSS 使用；媒体地址填公网 IP。
- **Tunnel 只承载 HTTPS/WSS**：Cloudflare Tunnel 不转发 UDP，不能把
  Cloudflare 代理域名当作 ICE 媒体地址。
- **TURN 只做后备**：手机流量、公司网络或 UDP 被拦时，才让媒体走
  `turn:`/`turns:`，不默认全程 `relay`。`turn:` 不需要域名或证书，可以继续用
  同一个公网 IP。
- **先选接入方式**：管理台「服务器 → 网络」顶部的 **接入方式** 区分
  `自动识别`、`Cloudflare Tunnel` 和 `正常 DNS 解析`。Tunnel 模式下网页/信令
  走隧道，媒体地址不允许回退到 Cloudflare 边缘 `Host`；正常 DNS 模式下域名直接
  解析到网关公网 IP，留空媒体地址时允许按访问入口推断。
- **音频模式统一**：默认 `voiceProfile=auto` 统一使用自适应 buffer / 独立兼容
  音频下行 / Opus / pacer / 修正后的 RTP marker，不再按直连或 Tunnel 自动切换
  旧时序；`legacy` 只作为显式回滚项保留。
- **兼容模式是兜底而非二等路径**：WebRTC 无法建立或媒体地址不可达时，浏览器
  仍能通过兼容 WebSocket 语音通话；v3 批量下行、音频时钟、p95 抖动、丢包隐藏
  和 Opus 默认协商都在 `adaptive` 下生效。

## 兼容性矩阵

| 接入方式 / 部署 | 网页与信令 | WebRTC 媒体路径 | 默认音频 profile | 需要 TURN |
| --- | --- | --- | --- | --- |
| `direct-dns` 正常 DNS 解析 | 域名 A/AAAA 直连网关 HTTPS/WSS | 浏览器 → 网关 UDP `40000–40099` | `adaptive` | 否 |
| `direct-dns` + 显式公网媒体地址 | 同上 | 优先使用显式公网 IP/域名 | `adaptive` | 否 |
| `cloudflare-tunnel` + 显式公网 IP | Cloudflare Tunnel 回源 | 浏览器 → 网关公网 IP UDP，CF 只走信令 | `adaptive` | 否 |
| `cloudflare-tunnel` + 无公网媒体地址 | Cloudflare Tunnel 回源 | 无直连；使用独立兼容 WebSocket 语音 | `adaptive` | 是（若需要 WebRTC） |
| `auto` 自动识别 | 按部署实际入口 | 识别为 Tunnel 时禁用 Host 回退，否则允许 Host 推断 | `adaptive` | Tunnel 且无媒体地址时需要 |
| 手机/UDP 被拦 | 任意 | TURN relay 后备 | `adaptive` | 是 |

`legacy` 不是“禁用 WebRTC”，它只锁定旧 80 ms 音频时序和旧帧路径；WebRTC、
STUN、UDP 端口仍按原配置工作。

## 1. 管理控制台与部署检查

### 1.1 管理控制台（推荐）

管理台「服务器 → 网络」顶部提供 **接入方式**，并在「服务器 → 语音」提供音频和
TURN 开关，日常 CFT/TURN 调整不再需要修改环境变量：

- **接入方式**（`voiceIngressMode`，三选一）：`自动识别`（默认）、
  `Cloudflare Tunnel`、`正常 DNS 解析`。卡片下方会显示当前生效路径摘要，并在
  Tunnel 未填公网媒体地址且未配 TURN、或正常 DNS 模式留空媒体地址时给出非阻塞
  提示。
- **语音模式**：`自动`（推荐，统一 `adaptive`）、`自适应`、以及仅作显式回滚的
  `兼容模式`（`legacy`）。
- **自适应模式 Opus**：默认开启。仅 `adaptive` 生效；浏览器没有
  WebCodecs `AudioEncoder` 或编码器初始化失败时自动回退 PCM，不会因为开关
  打开就发不出声音。`legacy` 兼容模式固定使用 PCM。
- **自适应 jitter 上限**：80–500 ms，配置自适应缓冲目标的上限；它不是严格的
  播放前瞻上限，调低也不会恢复旧版超限 `clear()` 行为。
- **兼容链路调优**：自适应 v3 批量帧长 `20/40 ms`、直连失败后自动 TURN 重试。
  帧长仅在旧客户端回退到 v3 批量下行时生效，当前浏览器使用 v4 逐包下行且固定
  20 ms；默认 `20 ms`、自动重试开启。原先的“入口强制按 Cloudflare 处理”已移入
  **接入方式**，不再作为双重配置来源。
- **TURN 后备**：TURN REST URL、共享密钥和凭证有效期。TURN 只在直连 UDP
  失败后使用，不作为默认路径。直连失败且存在 TURN 时，浏览器会自动做一次
  relay-only 重试（约 3 秒后），兼容音频在此期间继续播放；自动重试可在
  “兼容链路调优”里关闭。

保存后对**新的语音连接**生效，不需要重启网关。配置持久化在数据库中：控制台
已保存的接入方式优先于环境变量，未配置的字段继续继承环境变量；清空 TURN URL
或在控制台移除密钥会显式停用 TURN。TURN 共享密钥使用网关主密钥加密存储，管理
API 只返回“是否已配置”，不会把明文回传浏览器。

静态 `WEBSPEAK_VOICE_ICE_SERVERS` 以及浏览器/网关的 `transportPolicy` 仍由
环境变量控制，控制台刻意不提供“全程 relay”开关，避免误把直连优先改成中继
优先；需要排障时再临时设置环境变量并重启。

**接入方式判定**：

- `cloudflare-tunnel`：无论请求头是否残留 `cf-*`，都按 Tunnel 处理，禁止用
  Cloudflare 边缘 `Host` 作为媒体地址；未填 `webRtcPublicHost` 且没有 TURN 时
  给出提示，WebRTC 将不可直连，客户端走独立兼容 WebSocket 语音或 TURN。
- `direct-dns`：忽略代理注入的 Cloudflare 请求头（包括 `cf-ray`、
  `cf-connecting-ip`、`cdn-loop`），允许按 `Origin`、`X-Forwarded-Host`、`Host`
  推断媒体地址；留空公网媒体地址时提示确认域名解析到网关公网地址。
- `auto`：只接受来自 `WEBSPEAK_TRUSTED_PROXIES` 中直接相邻代理的 `cf-ray`、
  `cf-connecting-ip` 或包含 `cloudflare` 的 `cdn-loop` 来识别 Tunnel。默认只
  信任本机回环地址；cloudflared 若从其他地址连接，应把其来源 IP/CIDR 加入该
  变量。受信代理未提供 `X-Forwarded-For` / `X-Real-IP` 时，客户端地址会回退
  读取 `CF-Connecting-IP`；非受信来源继续忽略所有转发头。

### 1.2 部署检查清单

1. 管理台“服务器 → 网络”顶部先选 **接入方式**：Cloudflare Tunnel 选
   `Cloudflare Tunnel`，域名直连选 `正常 DNS 解析`，不确定时保留 `自动识别`。
   再在“公网媒体地址”填写网关的**公网 IP**（例如 `192.0.2.10`）；Cloudflare
   Tunnel 场景不要填 Cloudflare 代理域名。保存后重新连接。
2. 主机防火墙/安全组放行 `40000–40099/UDP`，并确认云厂商安全组也放行。
3. 如果网关本身在 NAT 后面，需要把 UDP 端口映射到网关，或给网关一个
   可直连的公网地址；仅做 TCP 端口映射不够。
4. `webRtcPublicHost` 为空时：`正常 DNS 解析` 仍可按请求入口推断，建议直接
   填公网 IP；`Cloudflare Tunnel` 不再拿 CF 边缘 `Host` 当 ICE 地址，并会
   提示 WebRTC 无直连、将回退兼容 WebSocket 语音，需要 WebRTC 时请显式填写
   公网媒体地址或配置 TURN。`自动识别` 则按受信代理头决定是否允许 Host 回退。
5. “服务器 → 语音”里的 **WebRTC** 总开关必须打开；只填公网媒体地址但关闭
   WebRTC 时，`connected` 仍会报告 `webrtcAvailable=false`。

### 1.3 只有公网 IP、域名不落地 ICP 的部署

这是本项目推荐的 CFT 组合，也是“有公网 IP + 域名但不想把域名备案到境内源站”
时最省事的做法：

- 域名只添加 Cloudflare DNS 记录，由 Cloudflare Tunnel 回源到本机的
  HTTPS/WSS 端口；源站不直接监听域名，也不使用该域名做媒体地址。
- WebRTC 媒体使用 `<公网IP>:40000–40099/UDP`。浏览器拿到的是 IP 候选，
  不依赖域名解析、证书或 CDN 回源。
- TURN 可以继续用同一个公网 IP：`turn:<公网IP>:3478?transport=udp` 和
  `?transport=tcp` 都是明文 TURN，不需要域名或证书；只有 `turns:` 才需要
  证书。需要 443/TCP 时，把 coturn 的 `listening-port` 改成 443 并放行 TCP，
  URL 写 `turn:<公网IP>:443?transport=tcp`。
- Cloudflare Realtime TURN 只作为“UDP 全封”的最后兜底；它本身经过跨境网络，
  大陆用户的实际质量需要实测，不能替代同机 coturn。

媒体链路不使用域名，不等于对 ICP、许可或其他落地要求作出判断；这些要求由
部署方根据所在地区、用途和实际接入方式自行确认。本文只描述技术链路。

## 2. 服务端环境变量

在启动 WebSpeak 的环境里设置；修改后重启进程，并对新连接生效。控制台已保存
的非空语音配置优先于这里的环境变量；控制台留空的字段才继承环境变量。日常
CFT/TURN 调整建议直接用控制台，避免同时维护两套配置。

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `WEBSPEAK_VOICE_INGRESS_MODE` | `auto` | 接入方式：`auto`（受信代理头识别 Cloudflare）、`direct-dns`（正常 DNS 解析直连，忽略 CF 头并允许 Host 推断）或 `cloudflare-tunnel`（强制 Tunnel，禁用 Host 回退）。控制台“接入方式”设置优先。 |
| `WEBSPEAK_VOICE_PROFILE` | `auto` | `auto`（统一 `adaptive`；WebRTC 不可用时使用新版兼容 WebSocket 语音）、`adaptive` 或仅用于显式回滚的 `legacy`。 |
| `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY` | `all` | 浏览器 ICE 策略。直连优先保持 `all`；只有确认 UDP 完全不可用才设 `relay`。 |
| `WEBSPEAK_VOICE_GATEWAY_ICE_TRANSPORT_POLICY` | `all` | werift 网关侧策略。网关自身在 NAT 后才考虑 `relay`。 |
| `WEBSPEAK_VOICE_ICE_SERVERS` | 空 | 静态 ICE 列表，JSON 数组或逗号分隔的 STUN URL；最多 8 个。 |
| `WEBSPEAK_TURN_REST_URLS` | 空 | coturn REST 的 `turn:`/`turns:` URL，逗号分隔；最多 8 个。 |
| `WEBSPEAK_TURN_REST_SECRET` | 空 | 与 coturn `static-auth-secret` 相同的密钥，至少 16 字符才启用。 |
| `WEBSPEAK_TURN_REST_TTL_SECONDS` | `21600` | TURN 临时凭证有效期，范围 300–86400。 |
| `WEBSPEAK_VOICE_OPUS_WS` | `1` | 自适应模式是否允许浏览器用 WebCodecs 发 Opus；仅 `adaptive` 生效，默认开启：浏览器不支持时自动回退 PCM，`legacy` 固定使用 PCM。设为 `0` 可强制 PCM。 |
| `WEBSPEAK_VOICE_JITTER_MAX_MS` | `300` | 自适应 jitter buffer 的上限，范围 80–500；仅 `adaptive` 生效。 |
| `WEBSPEAK_VOICE_FRAME_MS` | `20` | 自适应 v3 批量帧长 `20` 或 `40`，仅在旧客户端回退到 v3 批量下行时生效；当前浏览器使用 v4 逐包下行且固定 20 ms。v3 下 40 ms 会把下行批量消息再减半，客户端上行 PCM 也按 40 ms 打包并由服务端拆回 20 ms；每个说话人最多多出 20 ms 等待。控制台“兼容链路调优”里的对应设置优先。 |
| `WEBSPEAK_VOICE_AUTO_RELAY_RETRY` | `1` | 设为 `0` 关闭首次直连失败后的自动 relay-only 重试；控制台开关优先。 |
| `WEBSPEAK_ASSUME_CLOUDFLARE` | 空 | 旧兼容变量：设为 `1` 等价于 `WEBSPEAK_VOICE_INGRESS_MODE=cloudflare-tunnel`，适用于代理清掉 `cf-ray` 等头但实际仍走 CFT 的部署；新部署建议使用新变量，控制台“接入方式”优先。 |

示例（直连优先 + TURN 后备）：

```bash
WEBSPEAK_VOICE_INGRESS_MODE=auto
WEBSPEAK_VOICE_PROFILE=auto
WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all
WEBSPEAK_VOICE_GATEWAY_ICE_TRANSPORT_POLICY=all
WEBSPEAK_TURN_REST_URLS='turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp'
WEBSPEAK_TURN_REST_SECRET='<与 coturn 相同的密钥>'
WEBSPEAK_TURN_REST_TTL_SECONDS=21600
```

`auto` 已统一使用自适应音频时序；只有需要回滚旧 80 ms 行为时才显式设置
`WEBSPEAK_VOICE_PROFILE=legacy`。直连部署可以在控制台“接入方式”选择
`正常 DNS 解析`，避免反向代理残留的 Cloudflare 头被误判。

`turn:` 的 UDP/TCP 3478 适合大多数场景；如已给 coturn 配好证书，可再加
`turns:turn.example.com:5349?transport=tcp`。TURN 的 relay 端口默认
`49160–49200/UDP`，与 WebRTC 的 `40000–40099/UDP` 分开，见
`deploy/coturn/`。

### 关于 werift 与 `turns:`

已核对 `werift` 源码：`parseIceServers` 会把 `turns:` 解析为
`turnTransport: "tls"`，`createTurnClient` 走 `TlsTransport`；
`iceUseTcp: false` 只影响 ICE-TCP host candidate 的收集，不会阻止 TURN 的
TLS 控制连接。因此 `turns:` 在 `iceUseTcp: false` 下仍可用。该结论是源码
级核实，未在真实 coturn 上做端到端联调。

## 3. WebSocket 兼容传输（PCM/Opus over WebSocket）

WebSocket 兼容传输不依赖 UDP，任何部署都可用。以下自适应 / Opus / pacer 只在
`voiceProfile=adaptive` 时生效；默认 `auto` 统一解析为 `adaptive`，只有显式
选择 `legacy` 才回到原来的 80 ms 固定窗口和旧帧路径，超过窗口会 `clear()`
解码器并重建，和旧版一致。

自适应分支在 WebRTC 不可用或协商期间使用独立的兼容音频连接
`/ws/compat-audio`：控制 WebSocket 签发一次性短效票据，音频下行不再与控制
消息混用；WebRTC 成功接管后客户端会关闭该连接，避免双路音频叠加。客户端对
该连接使用带抖动的指数退避重连（1s → 2s → 4s → 8s，上限 10s，每次随机
增加最多 20%；`4003/4004/4009` 等终止码不重连），并启用 25s 应用层心跳与
10s pong 超时；连续两个心跳周期未收到 pong 才主动重建连接，单个周期丢失
pong 不会立刻断开；服务端对 `ping` 回复 `pong`，并在 WebRTC 活跃或控制
连接关闭时拒绝/关闭兼容音频连接。

自适应分支的两种下行（由 `audioCaps` / `audioConfig` 协商，优先 v4）：

**v4 独立兼容音频下行（默认路径）**：协商到 `downlinkVersion: 4` 且
`voiceProfile=adaptive` 时，服务端通过控制连接签发一次性短效票据，客户端用它
打开 `/ws/compat-audio`，按 `[codec:u8][clientId:u16be][opus]` 单帧下行；上行
仍走控制连接。播放器基于 `AudioWorklet` 渲染线程：每个 speaker 独立 FIFO、
48 ms 启动缓冲、180–300 ms 有界积压，宿主侧只做 Opus 解码（WebCodecs 优先、
WASM 回退）并传输 planar PCM。该路径**不使用**发送端时钟锚点、p95 抖动估计、
PLC 或周期性插帧/跳帧，也不更新 v3 批量统计；`getStats()` 中
`bufferResets`/`concealedFrames` 恒为 0，`skippedFrames`/`lateFrames` 反映
worklet 队列丢弃与欠载。

**v3 批量下行 / v2 逐包（旧后端与回退路径）**：仅在协商结果为 3 或 2、或前端
未发 `audioCaps` 时生效。

- **v3 批量下行**：服务端按 20/40 ms tick 把同一时刻多个说话人的包合并成一条
  二进制消息（`0xF3` 头 + 音频时钟 + 每发言人 entry），消息数从“每包一条”降
  到“每 tick 一条”；旧前端不发 `audioCaps` 时自动保持 v2 逐包格式。
- **音频时钟调度**：播放器用批次里的 `audioStartMs` 作为锚点，而不是每个包
  各自用 `currentTime` 重排；隧道一次突发到达多包时，后续包仍落在连续时间线上。
- **p95 抖动目标**：2 秒 / 100 样本窗口的 95 分位，目标 `60 + p95`，下限
  80 ms、上限由 `audioJitterMaxMs` 控制；快升（每次最多 +40 ms）、慢降
  （每 2 秒 -2 ms），避免平均值把突发尾部吃掉后又反复欠载。
- **丢包隐藏 / 跳帧**：seq 连续缺 1–8 帧时用上一帧做线性衰减隐藏（PLC），最多
  3 帧；领先目标 60 ms 以上跳 1 帧，领先 300 ms 以上重锚；静音超过 200 ms
  只重置抖动窗口，播放头仍由音频时钟决定，时钟跳变时再重锚。
- 解码队列硬上限 12；只有极深积压才丢最新帧，不再因为 80 ms 窗口反复销毁
  解码器。
- 上行 20 ms pacer；新帧格式 `0x01 + PCM` 和 `0x02 + Opus`，旧 1920 字节
  PCM 仍兼容；服务端也接受 40 ms（3840 字节）PCM 并拆成两个 20 ms 帧。
- Opus 默认协商，24 kbps、`packetlossperc=10`、`useinbandfec=true`；浏览器
  没有 WebCodecs 或初始化失败时回退 PCM。

legacy 分支：

- 80ms 固定播放窗口；超限清空当前 speaker 的 source 和 decoder。
- 浏览器发送裸 1920 字节 PCM，不创建 Opus encoder。
- 服务端不启用 pacer；WebRTC 混音保持 4 帧队列和每包 marker。

验证：

1. 在 Chrome/Edge 打开 `chrome://webrtc-internals`：已下发 WebRTC offer 后
   若建连或传输失败，页面应留在当前 TeamSpeak/WebSocket 会话，自动恢复
   PCM/Opus over WebSocket 的上下行兼容音频（上行需要已有麦克风权限），
   同时显示 `WEBRTC_FAILED` 和“重新连接 WebRTC”。
2. 点击“重新连接 WebRTC”只重试 WebRTC，不重新连接 TeamSpeak，也不新建
   语音 WebSocket。重连协商期间保持兼容收发；只有 WebRTC 真正 ready 后才
   停止兼容传输、清除失败横幅和按钮。再次失败则继续兼容保通话，横幅和
   按钮保留。
3. 网关未 advertise WebRTC 的禁用、浏览器不支持或 `NO_MEDIA_PATH` 路径仍
   直接使用兼容模式，不显示这块 WebRTC 失败按钮。
4. 在管理台或日志看 `audio.opus` trace：`active` 表示 Opus 已启用，
   `pcm-fallback` 表示回退。
5. 连续说话 2–3 分钟，观察是否还有周期性“整段静音/重启”式卡顿；新
   逻辑不应再因 80ms 硬窗口反复 `clear()`。

## 4. 验收与回滚

**验收顺序**

1. 同一网络下先用直连 UDP：`chrome://webrtc-internals` 选中 pair 应为
   `host`/`srflx`，不是 `relay`。
2. 手机 4G/5G 或关 UDP 的 Wi-Fi 再测：没有直连时才会出现 `relay`，且
   音频可通。第一次直连失败后，页面会出现“正在通过 TURN 中继重试”，兼容
   音频不应中断；relay 成功后横幅消失。
3. 对未下发 WebRTC 的路径（关闭 WebRTC、无媒体路径或浏览器不支持）测
   2–3 分钟兼容模式。确认连接 `connected` 消息中的 `voiceProfile` 为
   `adaptive`，且 `audioDownlinkVersions` 包含 `3`（支持 v4 独立兼容音频
   连接时为 `[2,3,4]`）；浏览器应在发 `audioCaps` 后收到
   `audioConfig.downlinkVersion`。`bufferResets`
   不应持续增长、没有解码器反复重建；若为 `legacy`，看到旧 80ms 行为是
   预期的。
4. 若 `audioConfig.downlinkVersion` 为 `4`（默认），确认独立连接
   `/ws/compat-audio` 已建立并持续收到单帧，WebRTC 接管后该连接被关闭；
   此时 `bufferResets`/`concealedFrames` 应保持 0，统计不再更新
   `downlinkBatchMessages`/`downlinkBatchEntries`，`skippedFrames` 持续快速
   增长才说明 worklet 积压或网络异常。若协商结果为 v3（旧后端/回退），
   `downlinkBatchMessages` 应明显小于 `downlinkBatchEntries`（多人同时说话时
   约等于“tick 数”而不是“包数”），且 `skippedFrames`/`concealedFrames`
   偶发增长正常、持续快速增长才说明目标缓冲或网络异常。
5. 默认 `auto` 下无论直连还是 Tunnel，`connected` 都应报告
   `voiceProfile=adaptive`；只有显式选择 `兼容模式`（`legacy`）时才应看到
   80 ms 固定窗口、无 `audioDownlinkVersions` 的旧行为。

**回滚**

- 回滚旧音频时序：在管理台“服务器 → 语音 → 语音模式”选 `兼容模式`（`legacy`），
  或设置 `WEBSPEAK_VOICE_PROFILE=legacy`（没有控制台覆盖时）。legacy 会恢复
  80ms/`clear()`、裸 PCM、旧 WebRTC mixer；不需要回退前端构建。
- 调整接入方式：在管理台“服务器 → 网络”顶部切换 `自动识别` /
  `Cloudflare Tunnel` / `正常 DNS 解析`，或设置
  `WEBSPEAK_VOICE_INGRESS_MODE`。旧 `WEBSPEAK_ASSUME_CLOUDFLARE=1` 仍然兼容，
  映射为 `cloudflare-tunnel`；若代理清掉了 `cf-*` 头且无法用控制台切换，可临时
  使用旧变量。
- 关闭自适应模式 Opus：在管理台取消“自适应模式使用 Opus”，或设置
  `WEBSPEAK_VOICE_OPUS_WS=0`；注意只有 `adaptive` 会下发 Opus 能力。
- 回退 v3 批量下行：设置 `WEBSPEAK_VOICE_FRAME_MS=20` 只影响 tick，不会回退
  协议；要强制旧格式，可让前端不发送 `audioCaps`（回退前端构建），或临时在
  服务端禁用 v3 协商。回滚到 0.3.3 前端时，新服务端会自动走 v2。
- 限制 jitter 缓冲：管理台把“自适应 jitter 上限”调到 80，或设置
  `WEBSPEAK_VOICE_JITTER_MAX_MS=80`；这只是把上限压回 80ms，**不会恢复
  旧版“超过 80ms 就 `clear()` 解码器”的行为**。要完全回到旧行为，使用
  `兼容模式` / `legacy`。
- 关闭 TURN：在管理台清空 TURN URL（或移除密钥，会同时清空 URL），或删除
  `WEBSPEAK_TURN_REST_URLS` / `WEBSPEAK_TURN_REST_SECRET` 环境变量；浏览器
  只保留直连/STUN；不要为了“排障”把
  `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY` 改成 `relay`，那会掩盖直连问题。
- 媒体地址配置错误时，先清空管理台“公网媒体地址”，确认接入方式与入口一致
  （正常 DNS 解析允许 Host 推断；Cloudflare Tunnel 下留空会禁用直连，需要
  公网媒体地址或 TURN），再检查防火墙。
- 语音覆盖配置（含 `voiceIngressMode`）保存在现有 metadata 表，数据库保持
  schema 13；TURN 密钥仍加密。回退到 0.3.3 时旧程序会忽略新增元数据，不影响
  启动，也不会清除这些配置。自动更新失败时可以继续使用现有代码回滚流程，
  无需降级数据库。

## 5. 已知限制

- 本文的 coturn/cloudflared 模板未做真实端到端联调；部署前必须在
  目标网络验证 `3478/UDP`、`3478/TCP`、relay 端口和凭证一致性。
- Safari/Firefox 的 WebCodecs Opus 支持差异未在真实设备上逐一验证；
  不支持时会回退 PCM，但兼容模式的 CPU/带宽开销会更高。
- 兼容模式 WebCodecs 解码器与 worklet 调度按 48 kHz 约束；当前未做重采样或
  协议降级。目标 Android WebView 与桌面浏览器的 `AudioContext` 采样率实测
  仍待完成，若目标设备不是 48 kHz 再评估补重采样/降级方案。
- Cloudflare Tunnel 不承载本文的 WebRTC UDP 媒体；即使 HTTPS/WSS 正常，
  仍需要独立可达的公网媒体地址，或配置 TURN/使用兼容模式。

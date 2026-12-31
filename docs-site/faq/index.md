# 常见问题与故障排查

## 先看在哪一步失败 {#connection}

### 网页打不开或出现 `Failed to fetch` {#http}

在同一个浏览器访问站点的 `/health`。如果也失败，检查域名、证书和反向代理。若返回 `ok`，在开发者工具的网络面板中找出失败的请求。

### `GATEWAY_NETWORK_LOST` {#gateway}

浏览器到语音网关的连接断了。换网络重试，检查代理是否允许 `/ws/voice` 的 WebSocket 升级以及长连接。

### `SERVER_REJECTED` {#teamspeak}

网关已尝试连接 TeamSpeak。让管理员按发生时间核对目标服务器的日志，并确认[地址和语音端口](/guide/join-a-call#address)。

### 能进频道但没有声音 {#audio}

先做[麦克风回放与双向通话检查](/guide/join-a-call#test)。退出前保存诊断。

## 连接与防洪

### 加入房间提示“操作过于频繁”（`FLOOD_PROTECTION`） {#_1-加入房间提示-操作过于频繁-flood-protection}

- **原因**：多位成员通过同一台 WebSpeak 网关同时加入或网络抖动重连时，在 TeamSpeak 服务器看来所有请求都来自网关这一个出口 IP，容易触发客户端防洪限流。
- **处理**：
  1. 先暂停手动重连，等待临时限制解除。
  2. 如果该 TeamSpeak 服务器仅面向可信/亲友用户，请管理员**关闭客户端防洪**；如果是公开服务器，保留防洪并调高客户端防洪的 IP 封禁阈值。
  3. **注意**：修改 TeamSpeak 的 **ServerQuery 白名单** 对普通客户端语音连接无效。
  4. **0.3.8+** · [TeamSpeak 客户端防洪](/config/administration#client-antiflood)

### 公开模式下提示“连接目标被本地地址保护拦截” {#_2-公开模式下提示-连接目标被本地地址保护拦截}

- **原因**：公开模式为防止 SSRF，默认禁止访客填写回环地址（`127.0.0.1` / `::1`）和私网 IP。
- **处理**：
  - 如果要连接与 WebSpeak **同一台机器或内网**上的 TeamSpeak 服务器，请在 `/admin` 的「服务器」页切换为**固定服务器模式**并由管理员填写目标地址。
  - 如果保持公开模式，访客应填写公网实际可达的地址或域名。

### 同一浏览器多开标签页互相顶下线 {#_3-同一浏览器多开标签页互相顶下线}

- **原因**：开启「身份保持」后，同一个浏览器身份同时只允许保持一条活动连接。
- **处理**：需要并行多开测试时，请关闭第二个连接中的「身份保持」，或使用浏览器的无痕窗口 / 另一个配置文件。

## 语音、WebRTC 与 Cloudflare Tunnel

### 开启了 WebRTC，但连接后总是回退到兼容语音或报 `NO_MEDIA_PATH` {#_4-开启了-webrtc-但连接后总是回退到兼容语音或报-no-media-path}

请按顺序排查这 5 项：

1. **是否使用 HTTPS**：公网浏览器必须在 HTTPS 下才能完整协商 WebRTC 并授权麦克风。
2. **整段 UDP 防火墙是否放行**：确认宿主机防火墙（ufw / firewalld / iptables）和云厂商安全组同时放行了后台配置的整个 UDP 范围（默认 `40000–40099/UDP`）。若经过路由器 NAT，静态端口映射内外端口号必须一致。
3. **Cloudflare Tunnel 不能转发 UDP**：不要把 Cloudflare 代理域名填进「公网媒体地址」。请在 `/admin`「服务器 → 网络」将接入方式设为 `Cloudflare Tunnel`，并把「公网媒体地址」改为源站**裸公网 IP**（见 [WebRTC 与 Tunnel 指南](/config/webrtc-and-tunnel)）。
4. **手机流量 / 公司内网封锁 UDP**：这种场景下直连 UDP 本身不可达，请配置外部 `coturn` TURN 后备，并保持 `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all`（直连优先、失败自动回退 TURN）。
5. **查看诊断码**：在通话顶部打开「语音状态」面板，查看具体的 WebRTC 错误码和浏览器 `chrome://webrtc-internals` 中的 ICE 候选对。

### GTCRN / RNNoise 降噪自动回退到“浏览器降噪”或无法启动 {#_5-gtcrn-rnnoise-降噪自动回退到-浏览器降噪-或无法启动}

- **采样率或能力不符**：两个神经降噪模型均要求 `48 kHz` AudioContext 与 `AudioWorklet`，不支持时会自动回退到浏览器降噪并在音频设置页展示回退原因（`no-worklet` / `sample-rate` / `load-failed`）。
- **反向代理加了严格 CSP**：如果 Nginx / Caddy / Cloudflare 额外注入了 `Content-Security-Policy` 响应头，请确保允许 `wasm-unsafe-eval`（WASM 实例化）和 `worker-src 'self' blob:`（AudioWorklet），否则 `gtcrn.wasm` 和 `mic-agc-worklet.js` 会被浏览器拦截。

### 锁屏或切后台时掉线、听不到自己说话 {#_6-锁屏或切后台时掉线、听不到自己说话}

- 确认当前通话使用的是 **WebRTC**（兼容 WebSocket 依赖 JS/Web Audio，无法保证移动端后台持续采集）。
- 桌面端最小化会自动保留完整降噪与增益链路；移动端则自动切到原始麦克风轨。如果出现异常，在问题复现后返回前台直接打开顶部「语音状态」→ 点击**导出音频与后台通话诊断**（先别刷新页面或退房），再附带环境和步骤提交 Issue。

## 屏幕共享

### 语音正常，但屏幕共享一直转圈超时或黑屏 {#_7-语音正常-但屏幕共享一直转圈超时或黑屏}

- 屏幕共享使用**独立的 WebRTC 连接**，语音通畅不等于屏幕 P2P 一定能穿透双端 NAT。
- 先打开共享播放器的统计信息，检查当前线路（直连 / 观众互助 / 网关 SFU）、ICE 状态和编解码器。
- 确认管理员没有通过 `WEBSPEAK_SCREEN_SFU=0` 关闭网关 SFU 兜底且网关 WebRTC 媒体路径可用，或通过 `WEBSPEAK_SCREEN_SHARE_ICE_SERVERS` 配置合规的外部 TURN 服务。
- 若使用 **TeamSpeak 6 原生客户端** 观看，编码器优先选 `自动` 或 `VP8`。

## 皮肤与应用库 {#skins}

### 为什么改了默认皮肤，刷新后还是原来的样式？

手动选择的皮肤会保存在当前浏览器。要切换，请从菜单中直接选择新皮肤。管理员可以用新浏览器配置文件验证[默认皮肤](/extensions/skins#default)。

### 皮肤菜单消失了，如何恢复？

按 `Ctrl+Alt+Shift+R`，在 macOS 上按 `⌘+⌥+Shift+R`，再选择「使用内置皮肤」。快捷键会打开恢复菜单。不要为此清空站点数据，以免丢失保存在浏览器里的 TeamSpeak 身份。

### Pro 工作区里找不到应用库

桌面端展开右栏时，点击「管理固定应用」，再选择「打开应用库」。收起右栏后，应用库入口会移到顶部工具栏。

如果两个入口都没有，请先确认已连接到语音房间，并在皮肤菜单中检查第三方授权。再请管理员检查[插件是否启用](/extensions/plugins#setup)。

## 插件、升级与数据备份

### 插件启动时的错误码 {#plugins}

- `PLUGIN_PUBLIC_ORIGIN_REQUIRED` — 从非本机地址访问时，需要在 `/admin/plugins` 的**应用运行时**里填入浏览器能够访问的插件源，例如 `https://apps.example.com`。将这个域名反代到插件服务的 `3042` 端口。只填端口、内网回环地址或主站下的路径都不行。
- `PLUGIN_SEPARATE_ORIGIN_REQUIRED` — 插件源与主站同源。比较协议、主机名和端口，推荐使用单独的 HTTPS 子域名。
- `PLUGIN_START_FAILED` — 插件进程没有正常启动。核对插件的必填配置和作者的安装说明，查看同一时间的网关日志。报告问题时提供插件名、版本和脱敏后的错误信息。

[查看反向代理配置示例](/extensions/plugins)。代理需要支持 WebSocket 升级，并关闭 SSE 响应缓冲。

### 升级或迁移后原有设置丢失，或提示无法解密凭据 {#_9-升级或迁移后原有设置丢失-或提示无法解密凭据}

- **最常见误操作**：在 Docker 中执行了 `docker compose down -v`，直接删掉了 `webspeak-data` 卷。正确升级方式永远是 `docker compose pull && docker compose up -d`。
- **缺少 `master.key`**：迁移实例或恢复备份时，必须把 `webspeak.db` 和与之配对的 `master.key` **一起**拷贝过去；缺少原主密钥将无法解密 TS 管理凭据、TURN 密钥和插件私密配置。

### Linux 发布包在管理台无法点击“一键更新” {#_10-linux-发布包在管理台无法点击-一键更新}

- 控制台原地更新目前**仅开放给前台运行的官方 Linux `x64` 发布包**，并且强制校对 GitHub Releases 中的 `SHA256SUMS.txt`。
- 如果实例通过 `systemd`、`PM2`、`Supervisor` 托管，或者属于 Windows、Linux `ARM64`、Docker、源码部署，请按 [发布包与升级指南](/guide/release-and-source) 手动停止服务、替换程序文件（保留 `data/`、`config.json`、`certs/`）后再启动。

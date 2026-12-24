# Cloudflare Tunnel 语音兼容性说明

## 范围

> 历史实现记录：本文中的 `auto` 默认分流描述已被后续改动取代。当前
> `WEBSPEAK_VOICE_PROFILE=auto` 统一使用 `adaptive`，接入方式改由
> `WEBSPEAK_VOICE_INGRESS_MODE` / 管理台“接入方式”控制（`auto`、
> `direct-dns`、`cloudflare-tunnel`）；最新说明见
> [`CLOUDFLARE_TUNNEL_VOICE.md`](CLOUDFLARE_TUNNEL_VOICE.md)。

本文件说明网页/信令通过 Cloudflare Tunnel、WebRTC 媒体尽量直连 UDP 的兼容性
改动。

本文件是内部实现说明，不代表整体验收、发布或实际部署证明。

## 主要改动

### WebRTC、ICE 与回退

- `src/server/voice-ice-config.ts`：支持静态 ICE、TURN REST、浏览器/网关
  transport policy、语音 profile（默认 `auto`，统一解析为 `adaptive`）、
  Opus WebSocket 和 jitter 上限。
- `src/server/turn-credentials.ts`：按 coturn `use-auth-secret` 生成短期凭证。
- `src/server/voice-bridge.ts`：仅当直接相邻代理位于
  `WEBSPEAK_TRUSTED_PROXIES` 中时，才根据 `cf-ray`、`cf-connecting-ip` 或
  `cdn-loop` 判定 Cloudflare。直连客户端注入这些头不会改变 profile。
  `WEBSPEAK_ASSUME_CLOUDFLARE=1` 可覆盖反向代理清掉这些头的部署。
- Cloudflare 请求不再把 Tunnel `Host` 当作 ICE 媒体地址。未配置公网媒体
  地址且没有 TURN 时返回 `NO_MEDIA_PATH`，浏览器使用兼容传输。公网媒体
  地址可以直接填 IP 字面量，不要求域名或证书。
- 已下发 WebRTC 后建连或传输失败会自动恢复 PCM/Opus over WebSocket 的
  上下行兼容音频，页面留在当前 TeamSpeak/WebSocket 会话；上行需要已有
  麦克风权限。横幅继续使用 `WEBRTC_FAILED`，并保留“重新连接 WebRTC”。
- 第一次直连失败且配置了 TURN 时，自动做一次 relay-only 重试（约 3 秒后）；
  兼容音频在重试期间继续播放。第二次失败才显示 `WEBRTC_FAILED`。
- “重新连接 WebRTC”只重试 WebRTC，不调用整段连接流程、不新建语音
  WebSocket；手动重试会恢复配置的直连优先策略并清零自动重试计数。
- 重连期间保持兼容收发，等 `onReady` 后才停止兼容音频并清除失败横幅和
  按钮，避免双路音频或切换静音。
- `src/server/webrtc-audio.ts` 与 `web/src/voice/webrtc-transport.ts`：浏览器
  和网关使用完整 ICE 列表；relay 尝试的 ICE/answer/连接超时分别收敛为
  4/6/10 秒，直连为 6/8/15 秒；直连收到 host/srflx/prflx 后提前 300ms
  结束收集，减少隧道下的无效等待。
- 已从 werift 源码确认 `turns:` 使用 TLS 控制连接；未做真实 coturn 端到端
  联调。

### 兼容模式音频

- `legacy` 保留旧播放窗口、解码器重建、裸 PCM、4 帧 mixer 队列和每包
  marker；只有显式选择 `legacy` 才启用，`WEBSPEAK_VOICE_PROFILE=auto` 与
  `adaptive` 一致。
- `adaptive` 使用 v3 批量下行：服务端按 20/40ms tick 把多个说话人的包合并
  为一条二进制消息（`0xF3` 头 + `audioStartMs` + per-speaker seq），消息数
  从“每包一条”降到“每 tick 一条”。旧前端不发 `audioCaps` 时服务端保持
  v2 逐包格式。
- 迟到 tick 不再把整段积压压成一个时间戳：batcher 按原始 tick 分组，每组
  单独带音频时钟，客户端才能用 p95 抖动估计发现隧道停顿。
- `web/src/voice/jitter-buffer.ts` 使用 2 秒 / 100 样本窗口的 p95，目标
  `60 + p95`，下限 80ms、上限由 `audioJitterMaxMs` 控制；快升 +40ms/次，
  慢降 -2ms/2s。
- `web/src/voice/remote-playback.ts` 用音频时钟做锚点，保留 `AudioDecoder`；
  seq 缺口 1–8 时用 PLC 隐藏最多 3 帧，领先 60ms 跳帧，领先 300ms 重锚，
  落后 20ms 插一帧。解码队列硬上限 12，只有极深积压才丢最新帧。
- `web/src/voice/opus-uplink.ts` 使用 WebCodecs Opus，24kbps、
  `packetlossperc=10`、`useinbandfec=true`；不支持或失败时回退 PCM。
- 服务端接受 40ms（3840 字节）PCM，拆成两个 20ms 帧后分别 encode/pacer；
  40ms 帧消耗两个 rate token，不能借此翻倍上行速率。
- Safari/Firefox 的 Opus 行为未逐台真机验证。

### 管理台与持久化

- 管理台“服务器 → 网络”提供三种接入方式（`auto`、`direct-dns`、
  `cloudflare-tunnel`）；“服务器 → 语音”提供 profile、Opus、jitter 上限、
  TURN REST 配置，以及自适应 20/40ms v3 批量帧长和自动 TURN 重试。旧
  `voiceAssumeCloudflare` 表单字段不再种入；服务端仍兼容旧布尔入参和环境变量
  并映射到新的接入方式。
- 非空控制台值覆盖环境变量；未修改字段保持数据库 `NULL`，继续继承环境变量。
- 清空 TURN URL 或移除密钥会显式停用环境变量中的 TURN REST。
- TURN 密钥使用网关主密钥加密存储，API 只返回是否已配置。
- 无关设置保存不会把未修改的语音字段写成控制台覆盖值。

## 示例配置

```bash
WEBSPEAK_VOICE_PROFILE=auto
WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all
WEBSPEAK_VOICE_GATEWAY_ICE_TRANSPORT_POLICY=all
WEBSPEAK_VOICE_JITTER_MAX_MS=300
WEBSPEAK_VOICE_OPUS_WS=1
WEBSPEAK_VOICE_FRAME_MS=20
WEBSPEAK_VOICE_AUTO_RELAY_RETRY=1
WEBSPEAK_TURN_REST_URLS='turn:203.0.113.10:3478?transport=udp,turn:203.0.113.10:3478?transport=tcp'
WEBSPEAK_TURN_REST_SECRET='<replace-with-demo-secret>'
WEBSPEAK_TURN_REST_TTL_SECONDS=21600
```

公网媒体地址示例使用 `192.0.2.10`；实际部署必须替换为可直接通过 UDP 到达的
地址。Cloudflare Tunnel 不转发 WebRTC UDP，也不能作为媒体地址。

## 数据库与回滚

- 语音覆盖配置写入现有 metadata 表，数据库保持 schema 13；未设置的值继承
  环境变量，TURN 密钥继续加密保存。
- 0.3.3 会忽略并保留这些元数据，可以在自动更新健康检查失败后直接恢复旧代码。
- 恢复旧音频行为：显式选择 `legacy`，或确保没有控制台覆盖后设置
  `WEBSPEAK_VOICE_PROFILE=legacy`；`auto` 不再按入口回退旧时序。
- 关闭自适应模式 Opus：取消控制台选项或设置 `WEBSPEAK_VOICE_OPUS_WS=0`。
- 回退批量下行：v3 批量下行随 `adaptive` 生效，回退前端构建让浏览器不再发送
  `audioCaps` 时新服务端会自动走 v2；v4 独立兼容音频连接在能力协商后启用，
  回退到 0.3.3 前端时新服务端同样回退到控制连接上的 v2/v3 路径。
  `WEBSPEAK_VOICE_FRAME_MS=20` 只影响批量 tick，不会回退协议。
- 关闭 TURN：清空 TURN URL/移除密钥，或删除对应环境变量。

## 验证边界

- coturn/cloudflared 模板未在真实目标网络端到端联调。
- 公网 IP 的 `40000–40099/UDP` 入站、`443/TCP` 是否可分配给 coturn，需按
  实际云安全组和主机防火墙验证。
- TURN 的 UDP/TCP/TLS、relay 端口和凭证一致性仍需在目标网络验证。
- Safari/Firefox WebCodecs Opus 与真实浏览器 jitter 表现仍需设备测试。
- 自动化测试和构建结果以本次审查的测试记录为准；历史报告中的通过数量
  不应被视为本次独立复跑结果。

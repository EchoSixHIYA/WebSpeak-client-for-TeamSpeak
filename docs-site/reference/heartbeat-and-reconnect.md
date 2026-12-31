# 心跳、超时与断线重连

WebSocket 暂时中断时，WebRTC 语音可能仍在传输。对照心跳、媒体活动和关闭码，可以判断网关何时保留会话、浏览器何时重连。

[HEARTBEAT_AND_RECONNECT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/HEARTBEAT_AND_RECONNECT.md)

## 三层活性检测体系

| 层级 | 信号机制 | 负责方 | 捕获的故障类型 |
| --- | --- | --- | --- |
| **协议层** | WebSocket `ping` / `pong`，每 `30 s` 一次 | 网关（`voice-bridge.ts`） | TCP 或反向代理链路彻底中断 |
| **应用层** | 浏览器每 `20 s` 发 `clientPing`，网关回复 `commandCompleted` | 浏览器 + 网关 | 中间代理吞掉协议层 `pong` 但数据帧仍正常通过 |
| **媒体层** | 追踪 WebRTC RTP 上行计数与兼容 PCM 帧时间戳 | 媒体链路 | 证明用户仍在持续交换音频 |

网关同时跟踪上述三层信号：单个缺失的 `pong` 不再直接等同于“会话已死”，只要近期有任意入站帧或媒体上行，会话就进入宽限保护。

## 网关保活与媒体宽限策略

- `HEARTBEAT_INTERVAL_MS = 30_000`，`MAX_MISSED_HEARTBEATS = 2`：首次超时判定仍为 3 个心跳周期（距离最后一次入站帧约 `90 s`）。
- `HEARTBEAT_UPLINK_GRACE_MS = 15_000`：最近 `15 s` 内有媒体上行或 WebSocket 入站数据即视作存活，可覆盖单次 ICE 重绑、编码器短停顿或稀疏 RTP 静默段。
- **宽限无固定总时长上限**：只要媒体上行始终保持在 `15 s` 窗口内，即使控制面静默很久也不会误杀通话；一旦上行本身停止超过 `15 s`，网关立即以 `heartbeat-timeout` 清理会话。
- `MAX_HEARTBEAT_GRACE_MS = 180_000`：正值仅表示启用宽限机制；将其置为 `0` 可恢复旧版“丢两次 ping 直接断开”的行为。
- 任意入站 WebSocket 消息（音频帧、命令、`clientPing`）或 `pong` 都会清零 `missedHeartbeats`、`isAlive` 与宽限标记。
- 上行年龄取 `audio.ingressLastAt` 与 `webrtcIngressRtpLastAt` 中更新的一个（无 WebRTC 时仅看兼容入站时间）。
- 宽限保护绝不绕过 `100` 并发会话上限或身份租约；会话清理时必定释放名额与租约。

## 浏览器关闭码处理与退避策略

由 `web/src/voice/gateway-reconnect.ts` 统一维护分类与退避计划：

| 关闭信号 / 关闭码 | 分类动作 | 浏览器行为 |
| --- | --- | --- |
| 原因 `teamSpeak-kicked`、`teamSpeak-connect-failed`、`admin-terminated`、`session-replaced` | **终态（terminal）** | 停止自动重连，保留明确错误提示与手动重试入口 |
| `1008`、`4001`、`4002`、`4003`、`4004`、`4006` | **终态（terminal）** | 停止自动重连；已建立会话后置 `reconnectFailed = true` |
| `4005`（身份占用） | **identity-in-use** | 约每 `2.5 s` 重试最多 **3 次**，仍失败转终态 |
| 无终态原因的 `1000`，以及 `1005`、`1006`、`1011`、`1015` | **自动重连** | 有界指数退避，保留原服务器、频道与昵称 |
| 未列入终态表的其他关闭码（含未映射 `4xxx`） | **自动重连** | 有界指数退避，预算耗尽后收敛到终态 |
| 用户主动调用 `disconnect()` | **无动作** | 关闭前先解绑事件处理器，不触发重连 |

### 退避节奏与票据错误分类

- **指数退避序列**：`1 s → 2 s → 4 s → 8 s → 15 s`（封顶），在封顶前施加 `±20%` 随机抖动（保证 `15 s` 为真实硬上限），最多尝试 **10 次**；成功收到 `connected` 后重置预算。
- **入场票据请求失败分类**：
  - 仅传输层错误允许自动重试：`REQUEST_FAILED`、`REQUEST_TIMEOUT`、`VOICE_GATEWAY_UNAVAILABLE`、`CONNECTION_FAILED`。
  - 策略与配置类错误立即终止自动重试并保留手动按钮：`ORIGIN_REJECTED`、`NOT_INITIALIZED`、`RATE_LIMITED`、`INVITE_INVALID`、`TARGET_NOT_ALLOWED`、`HOST_NOT_FOUND`、`INVALID_NICKNAME` 等。
  - 中断的邀请会话需通过原邀请链接手动重连（不自动重放一次性票据，也不用表单目标替代邀请目标）。

## 前台恢复探活（`visibilitychange` / `pageshow`）

切回前台时运行防抖（每 `3 s` 最多一次）探活逻辑；切后台会作废旧探活请求：

1. **切到后台（Hidden / `pagehide`）**：尽力发送一次 `clientPing { visibility: "hidden" }`，便于网关日志记录页面前后台状态。
2. **退避等待中切回前台**：立即触发一次待执行重连（若预算已耗尽仍需手动重试）；若 TeamSpeak 正在同一活连接上恢复，则探活该连接并等待网关恢复完成。
3. **已连接但 Socket 非 `OPEN`**：强制立即重连。
4. **已连接且 Socket 看似 `OPEN`**：发送带 **`4 s` 超时**的 `clientPing { visibility: "visible" }`；超时即强制重连，覆盖系统冻结页面后产生的半开死连接。

## 诊断事件与服务端日志字段

- **客户端轨迹事件**：`gateway.socket`（`connecting`/`open`/`closed`）、`gateway.close`（`action`/`code`/`established`）、`gateway.connection.failed`、`gateway.reconnect`（`scheduled`/`attempting`/`restored`/`failed`/`forced`）、`gateway.probe`（`sent`/`ok`/`timeout`）、`teamspeak.session`、`teamspeak.reconnect`。
- **网关关键日志**：`WebSocket heartbeat missed`、`heartbeat grace`、`heartbeat timed out`、`WebSocket closed`、`Client session torn down`，附带字段：`uplinkAgeMs`、`graceMs`、`missedHeartbeats`、`clientVisibility`、`transport`（`webrtc`/`websocket`）、`lastClientActivityAt`、`ingressLastAt`、`webrtcIngressRtpLastAt`、`webrtcIngressRtpMaxGapMs`。

查看 Docker 网关保活与断线日志：

```bash
docker logs webspeak-webspeak-1 2>&1 | grep -E "heartbeat grace|heartbeat timed out|Client session torn down"
```

典型正常宽限后最终真断线的日志轨迹：

```text
WebSocket heartbeat missed         uplinkAgeMs=412     clientVisibility="hidden"
WebSocket heartbeat grace: media uplink active  uplinkAgeMs=8  graceMs=0
WebSocket heartbeat timed out      uplinkAgeMs=64000  graceMs=240000  graceExpired=false
Client session torn down  reason=heartbeat-timeout  uplinkAgeMs=64004
```

## 回归测试与手工验证命令

```bash
node --import tsx --test src/shared/client-commands.test.ts src/server/voice-bridge.integration.test.ts
node --import tsx --test src/server/voice-bridge.test.ts
node --import tsx --test web/src/voice/gateway-reconnect.test.ts
node --import tsx --test web/test/voice-session.test.mjs
```

手工验收重点：全屏游戏 3–5 分钟应出现 `heartbeat grace` 而非断线；模拟拦截 ping 超过 `180 s` 且保持通话不掉线，随后停止上行超过 `15 s` 应在约 `1 s` 内自动重连回原频道；正常退出或管理员踢出不应自动重连。

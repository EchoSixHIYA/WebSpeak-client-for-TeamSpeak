# 计划（v4.1）：桌面版最小化保持降噪 · 安卓锁屏行为不变

状态：**E1 已实测通过（Windows Chromium 系）→ 允许进入 P1 实施** · 目标分支 dev
范围：`web/src/composables/useVoiceWebSocket.ts`、`web/src/voice/accompaniment.ts`、新增平台判定模块
前身：v3（评审见 `docs/PLAN_BACKGROUND_DENOISE_REVIEW.md`）、v4
依据：`docs/E1_BACKGROUND_DENOISE_REPORT.md`

## 0. 硬约束（不可谈判，优先级高于本文其余一切）

**0.0 前置门禁：E1 实测必须先于任何产品代码。** E1 未通过前不写产品代码。E1 已通过，结论与数据见 `docs/E1_BACKGROUND_DENOISE_REPORT.md`（Chrome 158.0.8127.108 / Edge 158.0.4370.61，hidden 58 s，ctx 比值与 worklet 帧比值均为 1.000）。E1 覆盖不到的组合（macOS Safari、Firefox 桌面、5/15 min 长窗口）仍按 §7 E1 补跑；若其中任一失败，本方案退化为"检测 + 降级"，即只做 §3.4 的事后校验，不默认保持处理链。

1. **移动端/壳端锁屏语音与今天完全一致。** 任何桌面优化都不得改变移动分支的 `backgrounded()` 返回值、`setBackgrounded` 入参、`replaceTrack` 目标轨、起链 native 判定。移动路径的调用序列、参数、回调、时序逐字不动。
2. 桌面最小化可以降级为"丢降噪"，但不能降级为"对方听不到"。两者冲突时一律选择"对方能听到"。
3. 移动端不读写本计划新增的任何偏好、不产生 `call.health` 记录。这些只存在于桌面分支。
3.1 自愈状态**只在本会话内存里存在**，不落盘、不跨会话、不外推为"这台机器永久不行"。复测正常即解除。
3.2 平台判定**纯前端推断**，不引入服务端 `clientShell` 字段，不改 `shared/server-messages.ts` 协议。
4. 不重开麦克风、不自动解除静音、不重建连接 —— 任何可见性切换路径都保持这条。
5. `docs/EXPERIMENTAL_BACKGROUND_CALLS.md` 里的历史验收记录（上海 TS6 beta14 40/40 包、0.3.4-dev.3 复测）逐字保留，不得因描述改写而抹平可追溯性。

## 1. 现状与根因（行号已按当前代码核对）

| 位置 | 行为 |
| --- | --- |
| `useVoiceWebSocket.ts:412` | `backgrounded: () => document.visibilityState !== "visible"`，桌面和手机共用；**全仓库只有 `webrtc-transport.ts:197` 读它，且只在起链时读一次** |
| `useVoiceWebSocket.ts:578-592` | `syncAutomaticCallInput(hidden)`：580 `setBackgrounded(true)`、585 恢复时 `setBackgrounded(false)`、589 context 非 running 时再 `setBackgrounded(true)` |
| `useVoiceWebSocket.ts:452 / 596 / 603` | 三个入口都调 `syncAutomaticCallInput`：`onReady`、`resumeVisibleCall`、`backgroundPageHide`（**显式写死 `true`**）；监听注册在 604（visibilitychange）、605（pageshow）、606（pagehide） |
| `webrtc-transport.ts:197` | `native = !context \|\| options.backgrounded?.() === true`，起链判定 |
| `webrtc-transport.ts:201` | `background: track`，`track` 来自 165 行 `stream.getAudioTracks()[0]` —— 原始麦克风轨 |
| `webrtc-transport.ts:274` | `setBackgrounded(v)` → `inputRoute.setNative(v)`，**不再回看 `backgrounded()` 回调** |
| `webrtc-input-route.ts:21 / 24` | 21 行按 `requested` 选 `options.background`；24 行 `await options.sender.replaceTrack(track)` —— 降噪链被整体旁路 |
| `noise-suppression.ts:60` | 神经引擎档 `requestBrowserNs: false`；约束落点在 `useVoiceWebSocket.ts:846`（843 行 `echoCancellation: true` 仍开着） |

根因有两条，v3 只识别出第一条：

- 起链时把 `backgrounded()` 读成 true → 起链即 native；
- 运行时由 `syncAutomaticCallInput` 的三个入口直接推动换轨，**与 412 行回调无关**。

结论：桌面最小化同样命中这条为手机设计的降级路径 → GTCRN/RNNoise 全丢，且原始轨没有任何浏览器降噪（只是 `echoCancellation` 还开着）。

## 2. 桌面为什么可以保持处理链（结论有保留）

1. Chromium 的冻结/丢弃把"正在采集麦克风""正在捕获屏幕"列在 opt-out 名单（[Chromium freezing opt-out](https://chromium.googlesource.com/chromium/src/+/HEAD/chrome/browser/performance_manager/docs/freezing_opt_out_opt_in.md)）；"带 open RTCDataChannel 或 live MediaStreamTrack 的 RTCPeerConnection"这条只在 Energy Saver 冻结文档里明写（[Freezing on Energy Saver](https://developer.chrome.google.cn/blog/freezing-on-energy-saver)）。
2. 定时器分级：WebRTC 在用 → 1 次/秒档；1 次/分钟 intensive 档要求 WebRTC 未在使用（[Chrome 88 timer throttling](https://developer.chrome.google.cn/blog/timer-throttling-in-chrome-88)）。只约束 JS 定时器，不约束音频线程。
3. AudioWorklet 跑在音频渲染线程，主线程节流不影响它 —— **但它的生命周期绑在 AudioContext 上，context 被挂起或页面被冻结时 worklet 一并停**。这是 v3 漏写的前提。
4. 反证要收口：已知停摆场景是 Firefox Android 和 iOS Safari；**macOS Safari 有前科** —— [WebKit bug 231105](https://bugs.webkit.org/show_bug.cgi?id=231105) 的复现路径正是 `MediaStreamAudioSourceNode → MediaStreamAudioDestinationNode`，最小化后 AudioContext 停播。

**必须承认的不确定度**：本项目的组合场景（麦克风采集 + live RTCPeerConnection + 处理链只进 `MediaStreamAudioDestinationNode`，另有一条零增益支路连到 `ctx.destination`，见 `microphone-capture.ts:225`）下，Chrome/Edge/macOS Safari 是否会挂起或降权该 AudioContext，**没有任何官方结论**。而且我们的输出是静音的，拿不到"正在播放音频"的定时器豁免（[Chrome background tabs](https://developer.chrome.google.cn/blog/background_tabs?hl=en)）。

### 2.5 E1 实测结果（2026-12-11，Windows）

按 0.0 的门禁要求先做了实测，**原语级复现、不加载业务代码**，完整数据见 `docs/E1_BACKGROUND_DENOISE_REPORT.md`：

| 浏览器 | hidden 时长 | ctxTime 比值（实验/对照） | worklet 帧 / 理论帧 | packetsSent（实验/对照） | 判定 |
| --- | --- | --- | --- | --- | --- |
| Chrome 158.0.8127.108 | 58.00 s | 1.000 / 1.000 | 2,784,000 / 2,784,000 | 2,936 / 2,936 | PASS |
| Edge 158.0.4370.61 | 57.99 s | 1.000 / 1.000 | 2,783,616 / ≈2,783,520 | 2,935 / 2,935 | PASS |

三条附带结论（已并入下文，勿忽略）：

1. **`totalSamplesDuration` / `totalAudioEnergy` 不在 `outbound-rtp` 上**，只在 `media-source` 上（122 个样本里 `outbound-rtp` 的这两项恒为 null）。§3.4 的判据已按此修正。
2. Edge 在 hidden 期间把主线程 `setInterval` 从 1 拍/秒压到 **1 拍/2 秒**，而同一窗口 worklet 帧一秒不差 —— 定时器闸门 ≠ 音频线程闸门（印证 §2.2 / §2.3）。
3. 无 worklet 的对照组比值同样是 1.000，说明保活来自"live 采集轨 + 被 live PC 消费"，**不是 worklet 的特权**。

因此：

> 桌面不换轨是**默认行为**，且在 Windows Chromium 系上已被实测证实；但与浏览器/系统版本强相关，仍必须配 §3.4 的事后校验作为退路。macOS Safari、Firefox 桌面、5/15 min 长窗口未覆盖前，不得把本结论外推。

## 3. 方案

### 3.1 平台判定：反向兜底，不能证实是桌面就按移动处理

新增纯函数模块 `web/src/services/platform-profile.ts`：

```
resolvePlatform(input) → "desktop" | "mobile" | "shell"
input: { userAgent, platform, maxTouchPoints, userAgentDataMobile,
         host, port, capacitorNative, publicConfigMobile }
```

所有输入都由前端自己读（`navigator` / `location` / 已下发的 public-config / Capacitor 运行时）。**不接受、也不新增任何服务端 shell/client 平台字段**，`shared/server-messages.ts` 的 `connected` 消息保持原样。

判定顺序（短路，前面的优先）：

1. **壳**：`host === "127.0.0.1" && port === "3040"`（`platform/bootstrap.ts:3-5`、`android-gateway.ts:86`）→ shell。这是 WebView 重载后仍然可见的信号，最可靠。
   - 次选 `Capacitor.isNativePlatform()`（`bootstrap.ts:8`）、`publicConfigMobile`（`src/mobile/index.ts:45` → `useWebClientPublicConfig.ts:71`）、UA 含 `; wv)`。
   - 注：**`window.__WEBSPEAK_SHELL__` 不存在**，v3 引用的这个全局变量在仓库里零代码命中，本版删除，不再使用。
2. **移动 UA**：`/Android|iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS|Mobile|HarmonyOS|OpenHarmony/i`。
3. **iPad 桌面站指纹**：`platform === "MacIntel" && maxTouchPoints >= 1` → mobile。iPadOS 13+ 默认上报 `Macintosh; Intel Mac OS X ...`，UA 里既无 `iPad` 也无 `Mobile`，这是唯一可用的前端指纹。
4. **其他移动指纹**：`userAgentDataMobile === true`，或 `platform ∈ {iPhone, iPad, Android, Linux armv7l, Linux aarch64}`。
5. **兜底：判定失败 → mobile。** 只有明确命中"桌面 UA（Windows / Linux x86_64 / CrOS）+ `maxTouchPoints` 不足以判平板"时才返回 desktop。

反向约束（防止把桌面误判成移动，那只是白丢降噪，可接受但没必要）：

- `maxTouchPoints` **不得单独**作为移动依据 —— 带触摸屏的 Windows 桌面会被误伤；
- 纯 `MacIntel` 且 `maxTouchPoints === 0` → desktop（macOS Safari）；
- 现有 740px 视口口径 `isMobileViewport`（`WebClient.vue:1179`，供 mobile-away 使用，`WebClient.vue:2240`）**不得**被复用或替换成本判定的依据。

判定必须可注入（测试直接传 input 对象，不读全局），且纯函数、无副作用。

### 3.2 门控下沉到 `syncAutomaticCallInput`

**不是"改 `backgrounded()` 一个回调"。** 412 行回调还是要按平台给出 —— 但它的作用只有一个：决定**起链时**用哪条轨（`webrtc-transport.ts:197` 读一次）。运行时的换轨完全由 `syncAutomaticCallInput` 推进，所以门控必须写在这个函数内部，让三个入口统一受控。

改成三段语义：

```
syncAutomaticCallInput(hidden = document.visibilityState !== "visible")
  1. 前置守卫：未连接 / 无 backgroundCallAvailable / 无 peer → 直接返回（不变）
  2. 平台门控：platform !== "desktop" 或 会话 legacy 覆盖位为真
        → 走今天的分支，580 / 585 / 589 的入参与时序逐字不变（移动零回归）
  3. 桌面且未降级
        → hidden：不做 setBackgrounded(true)，保持 processed 轨；改为记录 RTP 基线 + 按「最小化时继续送出伴奏」偏好决定是否 setMixing(false)
        → visible：不做 setBackgrounded(false)（本来就没换过），改为健康校验 + setMixing(true)
```

必须覆盖的三个入口：

| 入口 | 位置 | 备注 |
| --- | --- | --- |
| `onReady` | `useVoiceWebSocket.ts:452` | WebRTC 就绪时立即同步一次，此时页面可能已 hidden |
| `resumeVisibleCall` | `:596`（监听 604 visibilitychange、605 pageshow） | 主路径 |
| `backgroundPageHide` | `:603`（监听 606 pagehide） | **显式传 `true`**，不看 `visibilityState`；门控若写在监听器上会漏掉这条，因此必须下沉到函数内部 |

需要新增一个**会话级 legacy 覆盖位**（内存变量，比如 `backgroundLegacyOverride`），供 §3.4 自愈写入：

- 现有 `backgroundInputFailed`（`282` / `416` / `423`）只记录失败、不参与选路，**不能**充当这个开关；
- 覆盖位为真时，桌面也走 1.2 的移动分支，即回到今天的行为；
- 585 的恢复分支要和它对齐：只在当前确实处于降级态时才回切，避免与自愈标记打架。

`webrtc-transport.ts` / `webrtc-input-route.ts` **不改**：能力保留，只是桌面默认不再请求降级。

### 3.3 伴奏：桌面最小化仍然不把音乐播给别人

现状是"后台切原始轨 → 伴奏自然不发送"。桌面不换轨后如果不处理，最小化时伴奏会继续混进麦克风轨发给别人，属于回归。

`accompaniment.ts` 新增 `setMixing(enabled: boolean)`，三条守卫缺一不可：

1. **必须在 `createAccompaniment` 闭包内实现**。`current.stream` 不对外暴露（`accompaniment.ts:124` 只导出 `start/stop`），只能在闭包内取 `current`；断/接 source 节点不会停采集流（`release`/`stopTracks` 在 33-38 行，只有 `stop()` 触发），重挂同一 stream 可行（`webrtc-input.ts:72-87` 重建 source 节点）。
2. **native 目标下不得传非 null 流**。`createNativeWebRtcInput.setAccompaniment`（`webrtc-input.ts:18-20`）传非 null 直接抛 `NotSupportedError`；`setMixing(true)` 必须先判目标类型，native 目标下按"伴奏已停"处理而不是抛错。`getTarget()` 在无 peer / 未 active 时返回 null（`useVoiceWebSocket.ts:289`），同样要判空 no-op。
3. **采集已 ended 后不得假重挂**。`accompaniment.ts:98-101` 的 ended 监听会触发 `stop()`，`current` 变 null；此时 `setMixing(true)` 必须呈现为"伴奏已停"（清 `accompanimentActive` 并发 `setAccompanimentActive {active:false}`），不能拿旧 stream 硬挂回去装作恢复。

行为（**做成设置项，不是写死的策略**）：

- 设置项「最小化时继续送出伴奏」（桌面可见，默认**关闭** = 默认停发）。关闭时桌面 hidden → `setMixing(false)` + 现有 `sendCmd("setAccompanimentActive", { active: false })`；打开时 hidden 期间保持混音（伴奏继续送出，与前台一致）。
- 无论开关如何，visible → 先复查采集轨仍 `live` 再 `setMixing(true)`；已 ended 则按第 3 条守卫呈现"伴奏已停"。
- `setMixing` 不调用 `onActive`，`accompanimentActive` ref 由调用方手动发信保持镜像（现有发信点在 `293` / `420`）。
- 这个偏好是本计划**唯一**需要持久化的状态：走 `LocalPreferences`（`local-persistence.ts:142-163` + `651-665` 保存 / `675-691` 回填），键按平台命名空间隔离。**自愈降级不持久化**（见 §3.4）。
- **移动端不新增任何 accompaniment 调用、也不显示该设置项**，继续由 native 轨天然阻断（`EXPERIMENTAL_BACKGROUND_CALLS.md:13`），保留"后台保留采集、返回前台恢复"的现有行为。

### 3.4 自愈判据：改用 RTP，不用时钟比例

v3 的 `ΔcontextTime < 0.5 × Δwall` 弃用。理由：合盖睡眠/系统挂起时两个时钟必然分化（`performance.now()` 在 Windows 上继续走、WebKit 系列不走，见 [MDN performance.now()](https://developer.mozilla.org/en-US/docs/Web/API/Performance/now)）；context 关闭重建后 `currentTime` 从 0 起算，跨实例比较无意义；而且网络断了它检测不到（假阴性）。

改用 RTP 采样，复用 `recordBackgroundCapture`（`useVoiceWebSocket.ts:550-577`）。**注意 E1 实测发现的字段归属**：`packetsSent` / `bytesSent` 在 `outbound-rtp` 上，而 `totalSamplesDuration` / `totalAudioEnergy` **只出现在 `media-source` 上**（Chromium 的 `outbound-rtp` 上这两项恒为 null，122 个样本无一例外）。现有采样同时遍历两类并用 `source` 字段区分，正是为此，不要简化为只读 `outbound-rtp`。

1. hidden 时对当前 peer 取一次基线样本（复用现有采样链路，不新增线程、不新增轮询）。
2. visible 时再取一次，比较增量，并交叉检查 `ctx.state === "running"`、`track.readyState === "live"`、`!track.muted`。

判定语义（两类失败严格区分）：

```
net(k) = after[k] - before[k]
contextAlive = ctx.state === "running" && track.readyState === "live" && !track.muted

!contextAlive                → reason = "context-or-track"   → 唯一允许降级的条件
contextAlive && net(packetsSent) === 0                              // outbound-rtp
                             → reason = "no-rtp"             → 只标网络可疑，不降级
contextAlive && net(packetsSent) > 0 && net(totalSamplesDuration) === 0   // media-source
                             → reason = "no-samples"          → 记录，不降级
正常                          → 清除可疑标记
```

处置：

- `context-or-track` → 记 `call.health`，横幅提示一次「后台音频处理未在运行，已切回系统原始输入」，并置**会话级** legacy 覆盖位（本次通话内后续 hidden 走 legacy，不再重复提示）。
- `no-rtp` → 只记 `call.health { reason: "no-rtp" }`，**不动降噪**，按网络问题处理（现有 WebRTC 失败回退逻辑接管）。

**自愈状态只存在于本会话内存，不持久化**：

- 不写 `LocalPreferences`、不写 `localStorage`、不进 IndexedDB；
- 会话结束即遗忘，下次进语音重新从 `desktop-keep` 开始；
- 每次 hidden→visible 复测，一旦判定正常就**立即清除** legacy 覆盖位并回到 processed 轨（不需要用户操作）；
- 不做"记住这台机器不行"的推断：一次误报只影响一次通话的后续部分，不会演变成长期降级。

采样密度约束（来自 E1）：Edge 在 hidden 期间会把主线程定时器压到约 1 拍/2 秒，判据必须容忍稀疏采样，不能假设"每秒一条"。

不做 hidden 期间的轮询探针：一旦渲染真的停，页面里的定时逻辑同样不可靠，事后校验足够定位并自愈。

### 3.5 诊断

新增 `call.health { reason, deltaMs, wallMs, contextState, packetsSent, samplesDuration }`；沿用现有 `call.input`、`call.uplink`、`audio.context`。

- `session-trace.ts:18-28` 的 `record()` 只做字符清洗和类型过滤，没有事件名白名单，**不需要注册新事件**。
- `call.health` 只在桌面分支产生，移动端零记录。
- 是否要在性能面板上屏（`VoicePerformancePanel.vue` / `useWebClientPerformance.ts:116-122`）未定，默认只进 trace 导出，不上屏。

## 4. 不变量

1. **移动/壳端零回归**：`backgrounded()` 返回值、`syncAutomaticCallInput` 三处 `setBackgrounded` 的入参与时序、起链 native 判定、`replaceTrack` 目标轨与今天逐字一致；`docs/EXPERIMENTAL_BACKGROUND_CALLS.md` 记录的锁屏验收路径不变。
2. 平台判定失败时一律倒向 mobile（见 3.1 第 5 条），壳信号优先于 UA 文本。
3. 桌面换轨只可能发生在 3.4 的 `context-or-track` 自愈分支，且不重开麦克风、不解除静音、不重建连接。
4. `replaceTrack` 串行、最新意图优先、失败保留当前轨、旧会话隔离（`webrtc-input-route.ts` 语义不动）。
5. 桌面最小化**默认停发伴奏**；用户可在音频设置里显式放开（默认值 `false`）。恢复前复查采集轨仍 live，已 ended 则呈现"伴奏已停"。
5.1 自愈不产生任何持久化写入：`localStorage` / `LocalPreferences` 里不得出现 legacy 或 `context-or-track` 相关键值。
6. 静音与输入音量语义不变。注意 processed 轨上 `track.enabled` 不会被翻转（`webrtc-input.ts:89` 只写 GainNode），静音走的是增益而非轨 enabled —— 桌面 keep 链后这是期望行为，需在测试里按轨类型分别断言。
7. WebRTC 失败仍回落 PCM 兼容链路（`useVoiceWebSocket.ts:1115-1130` 保持）；TeamSpeak 在线策略不变。
8. `call-media-session.ts` 不改：快照字段不含 native 标志（`1-7`），媒体会话由现有 `onInputRoute` → `417` → `syncCallMediaSession` 覆盖，桌面 legacy 自愈时复用同一条链路，不另起同步。
9. 移动端 away 逻辑不动（`mobile-away.ts:34` 仍按 `isMobileClient`，即 740px 视口口径 `WebClient.vue:1179`/`2240`，不得替换为新平台判定）。

## 5. 改动清单

| 文件 | 改动 |
| --- | --- |
| `web/src/services/platform-profile.ts`（新） | `resolvePlatform`，纯函数、可注入；兜底方向 = mobile；覆盖 iPad 桌面 UA / 鸿蒙 / DeX / TBS 内核 |
| `web/src/composables/useVoiceWebSocket.ts` | ① 平台判定接入（可注入）；② 门控下沉 `syncAutomaticCallInput`，覆盖 452 / 596 / 603 三个入口；③ 新增**内存态**会话级 legacy 覆盖位，与 585 恢复分支对齐；④ 桌面 hidden/visible 挂 `setMixing`（按设置项）；⑤ hidden 记 RTP 基线、visible 校验并落 `call.health`；⑥ 读取伴奏偏好（仅桌面） |
| `web/src/voice/accompaniment.ts` | 新增 `setMixing(enabled)`，带 3.3 的三条守卫 |
| `web/src/services/local-persistence.ts` | **只为伴奏偏好服务**：`LocalPreferences` 加 `accompanimentWhileHidden?: boolean`（默认 `false` = 停发）+ `version`（`142-163`）；接回填（`651-665` / `675-691`）。**不存任何自愈/legacy 状态** |
| `web/src/components/web-client/AudioSettingsDialog.vue` | 新设置项「最小化时继续送出伴奏」（默认关）；桌面后台状态文案位（现有 `29-33` 提示行、`56-132` 按 `backgroundCallActive` 禁用降噪档位、`132` 显示"系统原生语音"）；桌面 keep 链下 `backgroundCallActive` 恒 false、这批控件保持启用态，属期望行为。**不新增"后台保持降噪"开关**（不是用户可选策略） |
| `web/src/components/web-client/AudioDock.vue` | 同上口径（`50`/`56`/`59-60` 的禁用态、`117-120` 伴奏按钮态）；如无新状态位可只复核不改 |
| `web/src/i18n/web-client.ts` | **五个语言块**都要改：zh(`4`) / en(`463`) / de(`924`) / ru(`1375`) / ja(`1621`)。现有 `backgroundCallTitle/Hint/ProcessingHint/Native/Interrupted`（`372-376` / `831-835` / `1283-1287` / `1483-1487` / `1729-1733`）目前写的是"后台切换到原始麦克风音轨"，**在桌面场景下会变成假话，必须改成按平台表述**；另加 1 条健康降级提示 + 设置项标题/说明。de/ru/ja 靠 en 展开兜底，漏译会静默露英文 |
| `docs/EXPERIMENTAL_BACKGROUND_CALLS.md` | 行为描述按「现状 / 计划后」分段；历史验收记录**逐字保留**；保留 APK 后台双向语音未独立验收的声明（`:23`、`:37`） |
| `docs/MICROPHONE_DENOISE.md` | 信号链后补一行桌面后台行为；不得覆盖 Android WebView 待测行 |
| `web/src/voice/webrtc-transport.ts`、`webrtc-input-route.ts`、`call-media-session.ts` | **不改**（能力保留；媒体会话已被现有链路覆盖） |

## 6. 测试

前置：测试环境当前没有平台桩 —— `web/test/voice-session.test.mjs:285-289` 的 `navigator` 桩只有 `mediaDevices`，`window` 桩（`261-268`）也没有壳标记，全文件无 `userAgent`/`platform` 赋值。平台判定必须做成可注入参数，在用例里显式传；无头环境的缺省值要明确锁死，不能让"读全局拿到 undefined"决定分支。

### 6.1 会直接失败的现有用例（9 个，需按平台拆成两条）

| 行号 | 用例 | 断在哪 |
| --- | --- | --- |
| 870-891 | background calls automatically send the existing raw mic and preserve mute | `876` active=true、`877` sender.track===raw、`885-886` 伴奏 `backgroundMode` |
| 952-976 | calls automatically exchange processed and native input on one live peer | `965`/`966` |
| 978-989 | native input at zero gain stays silent… | `982`/`985` 原生轨 `enabled`（processed 轨不翻 enabled，见 `webrtc-input.ts:89`） |
| 991-1015 | a delayed foreground context resume cannot override… | `1004`/`1010`/`1014` |
| 1017-1039 | background capture bypasses but preserves foreground accompaniment… | `1026`/`1031` |
| 1041-1053 | failed automatic input replacement is reported… | `1051` 中断态永不置位（`422` 不触发） |
| 1070-1083 | native system microphone interruption is reported… | mute 监听绑在原始轨（`1030-1031`），processed 路由下派发不到 |
| 1085-1095 | OS acknowledgement of a user mute… | 同上 |
| 1097-1113 | automatic calls retire a processing preview… | `1111`/`1112` |

处理原则：这 9 条**保留为移动分支用例，断言一个字不改**，另加桌面分支用例。不允许把现有断言改写为桌面预期。

### 6.2 需实跑确认（4 个，断言未直接比轨但路由事件序列会变）

| 行号 | 用例 | 风险点 |
| --- | --- | --- |
| 893-911 | native capture selects play-and-record before permission… | `900`/`907`/`910` 的 `audioSession.type` 与 `setMicrophoneActive` 意图 |
| 913-935 | native background snapshots preserve mute and report real uplink counters | `924-926` 的 `call.capture`/`call.uplink` trace 序列 |
| 1055-1068 | a replaced call cannot be changed by an older input-switch completion | `1065`/`1066` 陈旧完成语义 |
| 1115-1130 | WebRTC failure reuses the retained processed capture… | `1123`/`1125`/`1127`，无 WebRTC 回退路径 |

### 6.3 新增用例

| 层 | 文件 | 用例 |
| --- | --- | --- |
| 单元 | `web/src/services/platform-profile.test.ts`（新） | Windows/macOS/Linux 桌面 → desktop；Android/iPad UA/`; wv)` → mobile；**iPad 桌面 UA（`Macintosh` + `maxTouchPoints>=1`）→ mobile**；`HarmonyOS`/`OpenHarmony` → mobile；`127.0.0.1:3040` → shell（优先于 UA）；`publicConfigMobile` → shell；`MacIntel` + `maxTouchPoints=0` → desktop；**输入缺失/无法判定 → mobile** |
| 单元 | `web/src/voice/accompaniment.test.ts`（新） | `setMixing(false)` 只清混音、保留采集与 `active`；`true` 恢复同一 stream；**native 目标下 `setMixing(true)` 不抛错、按已停处理**；**target 为 null 时 no-op**；**采集 ended 后 `setMixing(true)` 不重挂旧流、正确报已停**；采集结束后不再回调 |
| 集成 | `web/test/voice-session.test.mjs` | ①桌面 hidden → `peer.sender.track` 仍为 processed、`backgroundCallActive=false`；②移动 UA hidden → 仍为原始轨（复用 6.1 的 9 条）；③桌面 `onReady` 时已 hidden → 不换轨（入口 452）；④桌面 `pagehide` → 不换轨（入口 603，显式 true）；⑤桌面 hidden 停伴奏（偏好默认 `false`）、visible 恢复；⑤' 偏好为 `true` 时 hidden 保持混音；⑥**自愈**：注入 `getStats` 使 `packetsSent` 增量 0 且 `ctx.state` 非 running → `call.health reason=context-or-track`、提示出现、本会话后续 hidden 走原始轨；⑦**no-rtp 不降级**：`packetsSent` 0 但 context/track 正常 → 只记 `call.health reason=no-rtp`，轨不换；⑧`context` suspended 时移动端仍降级；⑨**自愈后不落盘**：触发 `context-or-track` 后断言 `LocalPreferences` 与 `localStorage` 无新增键；⑩自愈后 visible 复测正常 → 覆盖位清除、回到 processed 轨 |

## 7. 验收

| 编号 | 场景 | 通过标准 |
| --- | --- | --- |
| E1 | **前置门禁**：Windows Chrome/Edge + macOS Chrome/Safari + Firefox 桌面，最小化 60 s / 5 min / 15 min | 判定阈值（hidden 窗口内，三条同时满足）：① `Δctx.currentTime ≥ 0.9 × Δ墙钟`；② worklet 帧计数持续增长；③ `packetsSent` 持续增长。任一停滞即 FAIL。辅助观察：`ctx.state` 全程 `running`、轨 `live` 且 `muted=false`、`media-source` 的 `totalSamplesDuration` 同步增长、第二客户端听感降噪仍在。**已测 2026-12-11**：Windows Chrome 158.0.8127.108 / Edge 158.0.4370.61，60 s 档 **PASS**，三项比值均 1.000（数据见 `docs/E1_BACKGROUND_DENOISE_REPORT.md`）。**待测**：5/15 min 长窗口（跨 Energy Saver 与 intensive 节流门槛）、macOS Chrome/Safari、Firefox 桌面 |
| E2 | 安卓真机锁屏 1/5/15 min | 与今天一致：锁屏能收音；`call.input` 仍在 hidden 时记录 native 切换；away 行为不变 |
| E3 | 自愈分支（**自动化，不用手动 Freeze**） | 注入 `AudioContext.currentTime` / `state` / `peer.getStats()` 驱动判定，断言 `call.health` 记录、提示出现、该会话后续 hidden 走 legacy、`visible` 后复测正常能自动解除。真机侧只做辅助观察：`chrome://discards` 的 Freeze 按钮对正在采集麦克风的标签是否可点（预期不可用，因此不作为验收门槛） |
| E4 | iPad（含"请求桌面网站"）、鸿蒙、DeX、折叠屏、微信/QQ 内置浏览器 | 全部判为 mobile/shell；锁屏行为与今天一致，不得出现 processed 轨驻留 |
| E5 | 桌面虚拟桌面切换 / 窗口被其他全屏应用遮挡 | 可能出现 `visibilityState` 不变的情况：验证此时不误判、不产生 `call.health` 噪声、音频不受影响 |
| E6 | 合盖睡眠 30 s 后恢复（Windows 与 macOS 各一次） | 不得因时钟/状态变化被判 `context-or-track` 而降级；若确有降级，必须能在下一次 visible 复测时自动恢复 |

E1 若在某桌面环境不通过（确实停摆），3.4 的 `context-or-track` 自愈会把它自动切回今天的行为，不需要回滚构建。

## 8. 风险与回滚

| 风险 | 处置 |
| --- | --- |
| 平台误判把移动设备当桌面 → 锁屏静音 | 3.1 反向兜底（判定失败 = mobile）；壳信号优先；E4 真机 UA 清单验收 |
| 误判桌面为移动 → 白丢降噪 | 可接受（代价不对称），E1 覆盖 |
| 某桌面环境后台真停摆 → 对方听不到 | 3.4 事后校验 + 提示 + 会话级 legacy；`no-rtp` 与 `context-or-track` 严格区分，避免把网络问题算到降噪头上 |
| 自愈误报导致降级 | 只在会话内存里生效、不持久化；每次 hidden→visible 复测正常即自动解除；一次误报最多影响一次通话的后续部分 |
| 桌面最小化伴奏外泄 | 3.3 显式 `setMixing(false)`，含 native 目标与 ended 两条守卫，并有集成用例 |
| 移动端回归 | 移动分支代码不动，现有 9 条用例断言不改；6.2 的 4 条实跑确认 |
| 文档改写抹平验收可追溯性 | 历史记录逐字保留，行为描述分段 |

回滚方式：内存态 `backgroundLegacyOverride` 置真即回到今天的行为（会话内生效、无需重启构建）；如要全局关闭，直接回退 P1 提交。**不引入任何持久化的回滚开关**。移动端不读该变量。

## 9. 交付切分

| 阶段 | 内容 |
| --- | --- |
| P0（已完成） | **E1 实测**：原语级复现，Chrome 158 / Edge 158 × 实验组/对照组，hidden 60 s。判定 PASS。产物 `docs/E1_BACKGROUND_DENOISE_REPORT.md`，**零产品代码改动** |
| P1 | 平台判定 + 门控下沉（三个入口）+ 桌面保持处理链 + 伴奏 `setMixing` 与设置项 + 测试 + 文档（一个 PR，可验收 E2/E4） |
| P2 | RTP 自愈 + `call.health` + 会话级 legacy 覆盖位 + 提示（可与 P1 同 PR，独立提交，验收 E3/E5/E6） |
| P3 | E1 补测：5/15 min 长窗口、macOS Safari、Firefox 桌面（不阻塞 P1，但阻塞"全平台结论"） |

## 10. 未确证事项（实施前必须补齐，不得当成已知）

1. ~~本项目组合场景下 Chrome/Edge 是否挂起或降权该 AudioContext~~ —— **已由 E1 回答**：Windows Chrome 158 / Edge 158 在 hidden 58 s 内未停摆，比值 1.000。**未覆盖部分仍未知**：5/15 min 长窗口、macOS Safari、Firefox 桌面。若其中任一失败，方案退化为"检测 + 降级"（只做 §3.4，不默认保持处理链）。
2. macOS Safari 后台/遮挡时 AudioContext 与麦克风的实际行为 —— WebKit 有历史缺陷（231105），现状未确证。
3. iPadOS 桌面站的真实 `navigator.platform` / `maxTouchPoints` / `userAgentData` 取值；iPad 微信/QQ 内置浏览器 UA 变体。
4. 鸿蒙原生浏览器、Samsung DeX、折叠屏展开态、TBS/X5 WebView 的真实 UA 及是否带 `; wv)`。
5. `location.replace("http://127.0.0.1:3040/")` 重载后 `Capacitor.isNativePlatform()` 是否仍可用（`127.0.0.1:3040` 那条 location 判定不受影响，仍是主信号）。
6. `chrome://discards` 手动 Freeze 对 opted-out 标签的按钮行为（不作为验收门槛）。
7. 桌面浏览器与 APK 是否同源部署 —— 决定伴奏偏好键是否需要平台命名空间隔离，按需要隔离实现。

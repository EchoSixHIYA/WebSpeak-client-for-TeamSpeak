# E1 实测报告：桌面最小化后的降噪处理链是否继续渲染

日期：2026-12-11
目的：回答 `docs/PLAN_BACKGROUND_DENOISE.md` §10 未确证项第 1 条 —— 桌面浏览器标签页 hidden 时，麦克风处理链（AudioWorklet + GTCRN）是否继续渲染。**这是 v4.1 计划"先实测、后动代码"的门禁。**
被测产品代码：**未使用**。本文只测原语行为，不加载业务代码。

---

## 1. 结论

**Chrome 158 与 Edge 158 在 Windows 11 上双双通过 E1，且不是勉强通过 —— 三条判据的比值全部等于 1.000。**

hidden 58 秒期间：

- `ctx.currentTime` 推进 58.00 s / 墙钟 58.00 s（比值 **1.000**）；
- GTCRN 链上的 worklet 帧计数推进 **2,784,000** 帧 = 58.00 s × 48 kHz（比值 **1.000**，与理论值分毫不差）；
- `outbound-rtp` 增长 **2936** 包 / 125 KB，`media-source` 的 `totalSamplesDuration` 增长 **58.00 s**；
- `ctx.state` 全程 `running`，轨全程 `live` 且 `muted === false`。

对照组（同页、同一时刻、无 worklet 的 `MediaStreamSource → Destination`）走势完全一致，说明这不是 worklet 的特权，而是**整张 Web Audio 图在 hidden 期间照常渲染**。

顺带测出一个对计划有直接影响的事实：**Chromium 的 `outbound-rtp` 上 `totalSamplesDuration` 与 `totalAudioEnergy` 恒为 null，这两项只出现在 `media-source` 上**（详见 §5）。

---

## 2. 环境

| 项 | 值 |
| --- | --- |
| OS | Windows（用户本机） |
| Chrome | `158.0.8127.108`（`C:\Program Files\Google\Chrome\Application\chrome.exe`） |
| Edge | `158.0.4370.61`（`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`） |
| Chrome UA | `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36` |
| Edge UA | 同上 + ` Edg/158.0.0.0` |
| `navigator.platform` / `maxTouchPoints` / 核数 | `Win32` / `0` / `20` |
| 采集 | `getUserMedia`，`--use-fake-device-for-media-stream`，48000 Hz / 1ch / `echoCancellation:true` / **`noiseSuppression:false`** / `autoGainControl:false`（`ns:false` 与生产神经引擎档一致，避免浏览器 NS 叠在 GTCRN 前） |
| AudioContext | `new AudioContext({ sampleRate: 48000, latencyHint: "interactive" })`，`baseLatency = 0.01` |
| GTCRN | `@sapphi-red/web-noise-suppressor@0.4.0`（`web/node_modules`），`gtcrn.wasm` 196,884 B，worklet 注册名 `@sapphi-red/web-noise-suppressor/gtcrn` |
| 浏览器启动参数 | `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream --autoplay-policy=no-user-gesture-required --remote-debugging-port=0`（**未加** 任何 `--disable-background-timer-throttling` / `--disable-features` 之类会改变被测行为的开关） |
| 模式 | **有头窗口**（headless 恒报 visible，无法制造真实 hidden） |

---

## 3. 方法

### 3.1 两条链路（同页并行，互为对照）

**实验组 A（worklet 链，等价于生产降噪链）**

```
getUserMedia(48k, NS=false)
  → AudioContext(48000)
  → MediaStreamAudioSourceNode
  → BiquadFilter(highpass, 80 Hz)          // 生产用的同一个拐点
  → AudioWorkletNode(GTCRN, maxChannels:1, wasmBinary)
  → AudioWorkletNode(e1-meter)             // 探针：透传 + 帧计数
  → MediaStreamAudioDestinationNode(channelCount=1)
  → RTCPeerConnection(addTransceiver sendonly) → 同页对端接收
```

**对照组 B（无 worklet）**

```
getUserMedia(48k, NS=false)
  → AudioContext(48000)
  → MediaStreamAudioSourceNode
  → MediaStreamAudioDestinationNode(channelCount=1)
  → RTCPeerConnection(addTransceiver sendonly) → 同页对端接收
```

两条链各自独立的 AudioContext，同一页面、同一时刻、同一 hidden 窗口。

设计取舍（如实披露）：

- 探针 `e1-meter` 是额外的一个 worklet，串在 GTCRN 之后。它让"音频渲染线程是否推进"变成可读整数；副作用是实验组比生产多一个 worklet 节点，图结构仍属同一类。
- 计数放在 **SharedArrayBuffer**（`Atomics.load`）而不是 `postMessage`，因此读数不依赖主线程消息投递 —— 主线程被冻结时读数依然可信。为此 harness 静态服务带 `COOP: same-origin` + `COEP: require-corp`。
- 对端 `ontrack` **故意不挂 `<audio>` 播放**，避免页面被判定为"正在播放音频"而拿到额外豁免，污染结论。

### 3.2 制造 hidden

CDP 驱动（Node 原生 `WebSocket`，无第三方库）：

1. `Target.createTarget(page.html)` → 附到 session，等 `window.__E1.ready`；
2. 预热 6 s 取稳定基线；
3. `Target.createTarget(about:blank)` 开第二个标签 → **`Target.activateTarget(第二个)`**；
4. 轮询被测页 `document.visibilityState`，确认变为 `hidden`（Chrome/Edge 均在 1 s 内确认）；
5. 保持 **60 s**；
6. `Target.activateTarget(第一个)`，确认回到 `visible`；
7. 再测 **10 s**，取全部样本。

### 3.3 采样

页面内 `setInterval(1000)`，每拍记录：`ctx.currentTime`、`ctx.state`、worklet 帧/调用计数、`track.readyState`/`muted`、两条 PC 的 `getStats()`。

`getStats()` 同时读 `outbound-rtp` 与 `media-source` 两类（原因见 §5）。

### 3.4 判定阈值（按老大给的规则）

hidden 窗口内同时满足即 PASS：

- `Δctx.currentTime ≥ 0.9 × Δ墙钟`；
- worklet 帧计数持续增长（`Δframes > 0`）；
- outbound 包持续增长（`ΔpacketsSent > 0`）。

任一停滞即 FAIL。

---

## 4. 结果

### 4.1 Chrome 158.0.8127.108

| 窗口 | 时长 | ctxTime 比值（实验/对照） | worklet 帧（实验） | 帧/墙钟比 | packetsSent（实验/对照） | bytesSent | media-source 时长 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 前台预热 | 5.00 s | 1.000 / 1.000 | 240,000 | 1.000 | 254 / 253 | 10,669 | 5.00 s |
| **hidden** | **58.00 s** | **1.000 / 1.000** | **2,784,000** | **1.000** | **2,936 / 2,936** | 125,103 | **58.00 s** |
| 恢复前台 | 9.45 s | 1.001 / 1.001 | 454,144 | 1.001 | 479 / 479 | 20,220 | 9.46 s |

- hidden 采样 59 拍 / 58 s，相邻间隔 **985–1015 ms**（1 拍/秒的定时器节流档位未被突破）。
- `ctx.state` 全程 `running`；轨全程 `live`、`muted=false`。
- 2,784,000 = 58 s × 48,000，与理论帧数完全相等。

**判定：PASS**

### 4.2 Edge 158.0.4370.61

| 窗口 | 时长 | ctxTime 比值（实验/对照） | worklet 帧（实验） | 帧/墙钟比 | packetsSent（实验/对照） | bytesSent | media-source 时长 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 前台预热 | 5.00 s | 1.000 / 1.000 | 240,000 | 1.000 | 253 / 253 | 10,750 | 5.00 s |
| **hidden** | **57.99 s** | **1.000 / 1.000** | **2,783,616** | **1.000** | **2,935 / 2,935** | 124,405 | **57.99 s** |
| 恢复前台 | 9.00 s | 1.000 / 1.000 | 432,000 | 1.000 | 456 / 456 | 19,275 | 9.00 s |

- hidden 采样 30 拍 / 57.99 s，相邻间隔 **1986–2013 ms** —— **Edge 把主线程定时器节流放宽到约 1 拍/2 秒**，但 worklet 帧计数照常推进（2,783,616 = 2,784,000 − 384，只差 3 个 128 帧 quantum）。
- `ctx.state` 全程 `running`；轨全程 `live`、`muted=false`。

**判定：PASS**

---

## 5. 关键发现（会改计划）

### 5.1 `totalSamplesDuration` / `totalAudioEnergy` 不在 `outbound-rtp` 上

两台浏览器、全部 122 个样本中，`outbound-rtp` 的 `totalSamplesDuration` 与 `totalAudioEnergy` **恒为 null**；同一次 `getStats()` 的 `media-source` 上两者都有值（`totalSamplesDuration` 从 1.05 s 增长到 76.05 s，`totalAudioEnergy` 从 1.1e-4 增长到 1.7e-3）。

后果：v4 计划 §3.4 把这三项并列当作"outbound-rtp 三指标"是错的。实施时必须：

- `packetsSent` / `bytesSent` → 读 `outbound-rtp`；
- `totalSamplesDuration` / `totalAudioEnergy` → 读 `media-source`。

这也解释了仓库里 `recordBackgroundCapture`（`useVoiceWebSocket.ts:550-577`）为什么要同时遍历 `outbound-rtp` 和 `media-source` 并用 `source` 字段区分 —— 不是冗余，是必须。

### 5.2 主线程定时器确实被节流，音频线程不受影响

Edge 在 hidden 期间把 `setInterval` 从 1 拍/秒压到 1 拍/2 秒，而同一窗口的 worklet 帧计数一秒不差。这正好验证了 v4 §2.2/§2.3 的分层描述：**定时器闸门 ≠ 音频线程闸门**。

同时也是一个实现约束：自愈校验若依赖主线程 `setInterval` 采样，在 Edge 上采样密度只有 1 拍/2 秒，判据必须能容忍这种稀疏度，不能假设"每秒一条"。

### 5.3 保活不是 worklet 的特权

对照组（无 worklet、纯 `Source → Destination`）在 hidden 期间比值同样是 1.000、包数增长同样是 2936/2935。所以 hidden 期间的保活来自**整张图有 live 采集轨 + 被 live PC 消费**，而不是"用了 AudioWorklet"这一件事。

对本计划的意义是好的：即使将来把 GTCRN 换成 ScriptProcessor 或直通，桌面后台也不会因此停摆；但反过来也说明，一旦整图被挂起，换 worklet 实现救不了，只能靠事后校验。

### 5.4 60 秒没有跨过任何省电门槛

本次 hidden 只 60 s，没有进入 Chrome 的 Energy Saver 静默门槛（约 5 min）与 intensive 定时器档（hidden > 5 min 且 5 层 chained timer）。**因此 E1 通过不等于 5/15 分钟通过**，长窗口仍需复测（见 §6）。

---

## 6. 本次未覆盖

1. **长窗口**：5 min / 15 min 未测（会跨过 Energy Saver 与 intensive 节流门槛）。计划 §7 的 E1 仍要求补跑。
2. **macOS Safari / Firefox 桌面**：仅 Windows Chromium 系两例。macOS Safari 有历史缺陷（WebKit bug 231105，`MediaStreamSource → Destination` 最小化后停播），必须单独验收。
3. **Energy Saver / Memory Saver 显式开启**、系统睡眠/合盖、蓝牙与耳机插拔：未测。
4. **业务代码路径**：本测试是原语级复现，不含 `useVoiceWebSocket` 的 `replaceTrack`、伴奏混音、`call.health`。E1 通过只说明"桌面不需要换轨"这个前提成立，不验证实现。
5. **多显示器/虚拟桌面切换、窗口被全屏应用遮挡**：这些场景可能 `visibilityState` 不变，本测试未涉及（对应计划 E5）。
6. 本次未测 `--disable-features=CalculateNativeWinOcclusion` 等 CI 常见开关的影响；测试窗口保持前台可见。

---

## 7. 复现

harness 在临时目录（**未入库**，不属产品代码）：

`C:\Users\27218\AppData\Local\Temp\webspeak-e1\`

| 文件 | 作用 |
| --- | --- |
| `page.html` | 两条链路 + 采样 + `window.__E1` |
| `meter-worklet.js` | 透传探针，SAB 帧计数 |
| `gtcrn-worklet.js`、`gtcrn.wasm` | 从 `web/node_modules/@sapphi-red/web-noise-suppressor/dist/` 直接复制 |
| `run.mjs` | 静态服务 + CDP 驱动 + 判定；`node run.mjs <label> <exe> <out.json>` |
| `chrome.json`、`edge.json` | 原始逐拍样本（含每个样本的全部字段） |

单次运行约 100 s（6 s 预热 + 60 s hidden + 10 s 恢复 + 启动与收尾）。

复现要点（若 harness 丢失）：

1. 复制 `dist/gtcrn/workletProcessor.js` 与 `dist/gtcrn.wasm` 到同一目录，静态服务加 `COOP: same-origin` + `COEP: require-corp`；
2. `addModule` 两个 worklet，`new AudioWorkletNode(ctx, "@sapphi-red/web-noise-suppressor/gtcrn", { processorOptions: { maxChannels: 1, wasmBinary } })`；
3. 有头窗口启动，`Target.activateTarget` 切到另一个标签制造 hidden，**不要**用 headless；
4. 判定阈值见 §3.4，读数优先取 SAB 帧计数而不是 `postMessage`。

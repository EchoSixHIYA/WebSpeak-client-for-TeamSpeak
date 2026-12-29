# AI 降噪、AGC、后台通话与重连

WebSpeak 在浏览器端构建了完整的端侧语音前处理链、多平台后台通话策略以及三层保活重连机制，全部音频处理均在本地完成，不上传录音、不依赖外部 CDN。

## 完整麦克风处理信号链

```text
getUserMedia (EC=on, AGC=off, NS=按模式互斥)
  → MediaStreamSource
  → [模型模式] BiquadFilter (高通 80 Hz, Q=0.707)
  → [模型模式] GTCRN / RNNoise (AudioWorklet, 48 kHz)
  → mic-agc-worklet (端侧自适应自动增益, 目标 -20 dBFS)
  ├→ MediaStreamDestination (WebRTC 发送轨 + 电平表)
  └→ GainNode (手动输入音量) → mic-capture-worklet (兼容 PCM 20 ms 帧)
```

## 1. 四档麦克风降噪（GTCRN / RNNoise）

| 档位 | 模型与体积 | 帧长与附加延迟 | 说明 |
| --- | --- | --- | --- |
| **GTCRN（默认，强效）** | 23.7K 参数，`gtcrn.wasm` ≈ 197 KB（gzip ≈ 116 KB） | 768 样本 ≈ `16 ms` @48 kHz | ICASSP 2024 轻量神经降噪模型，同量级音质优于 RNNoise |
| **RNNoise（轻量）** | ≈ 85 KB（SIMD 版 ≈ 157 KB） | 480 样本 ≈ `10 ms` @48 kHz | 适合低配设备与兼容兜底 |
| **浏览器内置（标准）** | 浏览器 APM | 浏览器内部控制 | 使用 `noiseSuppression: true` |
| **关闭** | — | `0 ms` | 不做任何降噪处理 |

设计细节与回退规则：

- **互斥设计**：启用 GTCRN / RNNoise 时自动关闭浏览器降噪，避免双重削波伤音质，并前置 `80 Hz` 高通滤波器消除风扇、桌面震动等低频底噪。
- **自动回退**：神经降噪模型依赖 `AudioWorklet` 与 `48 kHz` 音频上下文；若设备采样率不符、缺少 AudioWorklet 或 WASM 预加载失败，会**在申请麦克风前**自动回退到浏览器降噪，避免二次弹权限框，并在设置页如实显示**当前实际生效引擎与回退原因**。
- **A/B 双轨试听**：麦克风测试从同一段 5 秒采集里同时保留「原始干声」和「降噪 + AGC 后」两条录音，方便直接对比键盘声与环境噪音抑制效果。
- **CSP 反向代理提示**：如果反代层额外加了严格的 `Content-Security-Policy`，需允许 `wasm-unsafe-eval` 与 `worker-src 'self' blob:`。

详细技术文档见 [docs/MICROPHONE_DENOISE.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/MICROPHONE_DENOISE.md)。

## 2. 麦克风自动增益（AGC）

自 `v0.3.6` 起默认开启独立的 `mic-agc-worklet`（可在音频设置里关闭），在发送端自动将不同用户的说话响度拉平到约 **`-20 dBFS`**，解决房间里“有人太小声、有人炸麦”的问题：

- **零额外延迟**：按 128 样本渲染量子实时处理并输出，不做前瞻攒帧；峰值瞬态由软膝限幅（`-3 dBFS` 天花板）接住。
- **不放大底噪**：通过谱平坦度估计噪声底并约束最大增益上限（`-50 dBFS` 噪声门限），停顿短挂起后正增益平滑回落，不会把风扇底噪拉满。
- **保留手动音量**：AGC 位于手动输入音量之前，用户手动调低输入音量或拉到 `0%` 静音依然完全生效。
- **故障绕过**：若 AudioWorklet 加载或运行失败，自动绕过 AGC 而不影响正常开麦与降噪。

详细算法说明见 [docs/MICROPHONE_AGC.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/MICROPHONE_AGC.md)。

## 3. 后台与锁屏通话

自 `v0.3.4` 起自动启用（无独立开关，需 WebRTC 支持），并针对桌面与移动端采用不同策略（`v0.3.5` 起进一步优化桌面端）：

- **桌面浏览器最小化**：最小化或切标签页后**继续保留完整前台处理链**（GTCRN / RNNoise 降噪、AGC、输入增益与 VOX 持续生效）。返回前台时自动比对 RTP 与采集基线，仅当检测到处理链确实停滞时才在本次通话内兜底切回原始轨。桌面音频设置还提供专属开关「最小化时保持伴奏」（默认关闭）。
- **移动浏览器 / PWA / 锁屏**：切后台或锁屏时，自动将同一 WebRTC 发送器无缝替换为原始麦克风音轨（绕过可能被系统挂起的 Web Audio 处理图），回到前台且 AudioContext 恢复后再切回处理链。整个切换过程不重弹权限、不自动取消静音，且后台不再误发 TeamSpeak「离开」状态导致语音被丢弃。

::: info 后台通话边界说明
后台收音受操作系统省电策略与浏览器限制，WebSpeak 不会使用播放静音文件或轮询强行保活等 hack 手段。如需排查异常，请在通话中打开顶部「语音状态」点击**导出音频与后台通话诊断**（不包含任何录音或聊天内容）。
:::

详见 [docs/EXPERIMENTAL_BACKGROUND_CALLS.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/EXPERIMENTAL_BACKGROUND_CALLS.md)。

## 4. 三层保活宽限与断线重连

WebSpeak 通过三层信号共同判定会话活性，避免 WSS 控制面短暂无响应时误杀仍在正常通话的 WebRTC 会话：

| 保活层级 | 机制 | 作用 |
| --- | --- | --- |
| **协议层** | 网关每 `30 s` 发送 WebSocket `ping` / `pong` | 捕获彻底断开的 TCP / 代理链路 |
| **应用层** | 浏览器每 `20 s` 发送 `clientPing`，切前台时带 `4 s` 探活超时 | 捕获中间代理吞掉 `pong` 或页面被系统冻结后的半开连接 |
| **媒体层** | 追踪最近 `15 s` 内的 WebRTC RTP 或兼容 PCM 上行 | 只要语音仍在持续流入，即保留宽限期不误断线 |

当网关连接意外中断时，浏览器自动执行带抖动的指数退避重连（`1s → 2s → 4s → 8s → 15s`，最多 10 次），自动保留原服务器、频道、昵称与邀请目标；对于主动退出、被踢出（`teamSpeak-kicked`）、管理员终止、配置/权限错误或目标拒绝等终态关闭码则立即停止重试，避免刷屏触发防洪。

详见 [docs/HEARTBEAT_AND_RECONNECT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/HEARTBEAT_AND_RECONNECT.md)。

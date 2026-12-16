# 麦克风侧 AGC（收听响度统一）

WebSpeak 在发送端把每个说话人的麦克风电平自动拉平到约 -20 dBFS（10 ms 短时 RMS），这样其他成员听到的响度自然一致：小声的人不再听不清，大声的人不炸耳。

AGC 是一条独立的 AudioWorklet，位于采集链分叉点之前，同时服务 WebRTC 与兼容模式；服务端、协议和接收侧播放都不参与。默认开启，可在音频设置里关闭。

## 信号链

```
getUserMedia (EC=on, AGC=off, NS=按模式)
  → MediaStreamSource
  → [模型模式] BiquadFilter(highpass, 80 Hz, Q=0.707)
  → [模型模式] GTCRN / RNNoise (AudioWorklet)
  → mic-agc-worklet (128 样本块，10 ms 控制窗口)
  ├→ MediaStreamDestination (WebRTC) + 电平表
  └→ GainNode(inputVolume) → mic-capture-worklet (兼容 PCM)
```

- AGC 在 `inputVolume` 之前；手动输入音量仍是整体 trim，0% 仍然静音。
- 干声抽头（`dryStream`）仍在高通/降噪/AGC 之前，麦克风测试的“原始”不受 AGC 影响，“降噪后”会体现 AGC 效果。
- 浏览器自带 AGC 继续关闭（`autoGainControl:false`）。Windows 上系统效果可能把 AEC/NS/AGC 打包开启，设置页会读取实际 `autoGainControl` 并提示可能叠加。

## 算法

结构参考 WebRTC AGC2 的自适应数字增益，只做接收侧不需要的“可衰减”：

| 步骤 | 规则 |
| --- | --- |
| 控制窗口 | 约 10 ms，按 128 样本渲染量子对齐：48 kHz 为 512 样本（10.67 ms），44.1 kHz 为 512，96 kHz 为 1024，8 kHz 为 128 |
| 噪声底 | 仅“噪声样”窗口参与：静音（≤ -80 dBFS）或谱平坦度 ≥ 0.35；观测值不低于 -84 dBFS；5 秒周期内取最小值，首个周期立即收敛，之后下降立即、上升按 0.5 加权；当前可闻噪声可立即收紧提升上限 |
| 目标 | `clamp(-20 - rmsDb, -12, +30)` dB |
| 噪声上限 | 提升不超过 `max(0, -50 - noiseFloorDb)` dB；只限制提升，不额外衰减 |
| 语音置信 | 高于噪声底 6 dB 且连续 3 个窗口才允许升增益；单个咔哒声不会启动提升 |
| 峰值兜底 | 当前块峰值若会超过 -3 dBFS，目标增益夹到 `ceiling / peak`；块首沿用前一块末增益，不再块首硬跳 |
| 增益曲线 | 攻击用 `(1-t)^8` 快速压到目标；释放限制 120 dB/s 并线性爬升；逐样本应用，避免阶跃爆音 |
| 软膝限幅 | 0.6 × ceiling 以下直通，以上用 `tanh` 渐进到 ceiling，保证输出绝对值低于 -3 dBFS |
| 增益速率 | 升 12 dB/s、降 60 dB/s，按实际控制窗长折算（48 kHz 每窗约 0.128 / 0.64 dB） |

关键取舍：

- **不做前瞻**：峰值兜底读的是当前 128 样本块，块首沿用前一块末增益，软膝限幅先接住瞬态，增益曲线在同一块内追上，因此没有限幅器延迟。
- **不攒帧**：worklet 不聚合 20 ms 帧；兼容 PCM 的 20 ms 聚合仍由 `mic-capture-worklet` 负责，本节点不叠加。
- **不放大底噪**：噪声样窗口只用来估计噪声底，不触发提升；稳态语音不会被当成噪声把噪声底抬高。说话结束后有短挂起，随后正增益以中等速度回落到 0 dB，避免停顿里的房间底噪被留在高增益上。数字静音不会把噪声底拉到 -inf。
- **快降慢升**：喊叫会在几十毫秒内被压下来，正常说话在 2–3 秒内收敛；短挂起（约 320 ms）后正增益以约 16 dB/s 回落到 0，避免停顿抬底噪。
- **零额外延迟**：块首不再为了限幅一步跳到目标增益，瞬态由软膝接住，因此不需要 2.67 ms 预读。

## 延迟预算

| 环节 | 附加延迟 |
| --- | --- |
| AGC worklet | 0 帧（128 样本块内处理并输出，不累计） |
| 控制窗口 | 10.67 ms（48 kHz 512 样本）只决定增益更新频率，不进入音频路径 |
| 峰值兜底 | 0 样本（读当前块，无前瞻） |
| 兼容 PCM | 原有 20 ms 聚合不变 |
| WebRTC | 原有 20 ms 混音 tick 不变 |

## 行为与交互

- **VOX**：WebRTC 电平表已改接 AGC 之后的输入流，兼容 PCM 也读 AGC 之后的帧，两条链路阈值基准一致；同样的话更“顶”，升级后建议重新校准一次阈值。
- **麦克风测试**：`processed` 与 `dry` 的差异现在包含 AGC；可直接听出“别人听到的响度”。
- **后台通话**：发送器切到原始麦克风轨时与整条处理链一样绕过 AGC；回到处理轨后继续沿用同一开关。
- **音乐/伴奏**：AGC 按语音设计，持续音乐可能被轻微抽吸；需要时关闭开关。
- **弱麦克风**：最多 +30 dB；受 -50 dBFS 噪声上限约束，嘈杂房间不会无限放大。
- **不可用**：没有 `AudioWorklet` 或模块加载失败时退回无 AGC 直连，`microphoneProcessing.agcActive` 为 `false`，麦克风功能不受影响。

## 参考项目

| 项目 | 采用点 |
| --- | --- |
| WebRTC AGC2 | 10 ms 帧、噪声底最小统计、-50 dBFS 噪声上限、连续语音帧才升、逐样本限幅与软膝；本实现把 10 ms 对齐到 128 样本量子 |
| Speex AGC | 20 ms 帧与参考电平，证明短控制窗口足够 |
| Mumble | 输入侧 AGC：喊叫立即下压、几秒回到正常 |
| TeamTalk | AGC 放在采集链（SpeexDSP → WebRTC），不是服务端 |
| Discord | 输入侧 AGC 的反例：安静段抬底噪、抽吸；对应噪声上限、语音挂起后增益回落 |
| Zoom | “Automatically adjust microphone volume” 与手动输入音量互斥；本实现保留手动 trim |
| Chromium `getUserMedia` | `autoGainControl:false` 同时关闭 APM AGC1/AGC2，避免双 AGC |
| Jitsi | 音频处理放 AudioWorklet，避免主线程影响 |

## 手工验证记录

自动化测试只验证算法行为，不声称真实音质。每次改动后在 `web/` 下 `npm run build` 并记录：

| 环境 | 采样率 | AGC | 附加延迟 | 结论 |
| --- | --- | --- | --- | --- |
| Chromium（无头） | 48 kHz | 开 | 0 帧 | 待测 |
| Chrome / Edge（Windows，真实麦克风） | 48 kHz | 开 | 0 帧 | 待听感复测 |
| Firefox（Windows） | 48 kHz | 开 | 0 帧 | 待测 |
| Android WebView | 48 kHz | 开 | 0 帧 | 待测 |

验证项：

1. 两台客户端，一人近讲、一人远讲，开启 AGC 后对方听到的响度差明显缩小；关闭后恢复。
2. WebRTC 与兼容模式各测一次，听感一致（同一 worklet）。
3. 麦克风测试页确认没有明显抽吸、没有底噪被抬高。
4. VOX 重新校准后不会因增益提升而误触发。
5. 音乐/伴奏对着麦克风时无明显“呼吸感”；必要时关闭开关对比。
6. 开关前后主观口型延迟与 WebRTC jitter buffer 指标无可感知变化。

## 部署注意

- 新增静态资源 `mic-agc-worklet.js`，随 `web/public` 一起部署，不需要环境变量或服务端配置。
- 若反向代理额外添加 CSP，继续允许 `worker-src 'self' blob:`（AudioWorklet）。

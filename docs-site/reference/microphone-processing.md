# 麦克风降噪与自动增益

浏览器在发送语音前处理麦克风信号。以下介绍降噪模式的选择、回退条件，以及自动增益控制（AGC）对音量和延迟的影响。

[MICROPHONE_DENOISE.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/MICROPHONE_DENOISE.md) · [MICROPHONE_AGC.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/MICROPHONE_AGC.md)

## 统一信号链

```text
getUserMedia (EC=on, AGC=off, NS=按模式互斥)
  → MediaStreamSource
  → [模型模式] BiquadFilter (highpass, 80 Hz, Q=0.707)
  → [模型模式] GTCRN / RNNoise (AudioWorklet, 48 kHz)
  → mic-agc-worklet (128 样本块, 10 ms 控制窗口, 目标 -20 dBFS)
  ├→ MediaStreamDestination (WebRTC 发送轨 + 电平表)
  └→ GainNode (手动输入音量) → mic-capture-worklet (兼容 PCM 20 ms 聚合)
```

- **模型降噪与浏览器降噪严格互斥**：同时开启会双重削波损伤人声且浪费 CPU；80 Hz 高通仅加在模型链上，用于切掉风扇与桌面低频震动。
- **不做干湿混合、不叠噪声门**：GTCRN 无衰减上限 API（干声需 768 样本精确对齐否则产生梳状滤波），静音门控统一交给现有 VOX 防止切字头。
- **AGC 位置**：位于分叉点之前、`inputVolume` 之前，同时服务 WebRTC 与兼容模式；手动输入音量 `0%` 依然完全静音。干声抽头 `dryStream` 位于高通/降噪/AGC 之前，因此麦克风测试的「原始」完全未处理，「降噪后」同时体现降噪与 AGC 效果（不含手动音量与伴奏）。

## 四档麦克风降噪对比与回退 {#_1-四档麦克风降噪对比与回退}

| 引擎 | 模型与体积 | 帧长与附加延迟 | 说明 |
| --- | --- | --- | --- |
| **GTCRN（默认，强效）** | 23.7K 参数，`gtcrn.wasm` ≈ 197 KB（gzip ≈ 116 KB） | 768 样本 ≈ `16 ms` @48 kHz | ICASSP 2024 轻量模型，MIT 许可，同量级质量高于 RNNoise |
| **RNNoise（轻量）** | 85 KB（SIMD 版 ≈ 157 KB） | 480 样本 ≈ `10 ms` @48 kHz | 低配设备与兼容兜底 |
| **浏览器 APM（标准）** | 浏览器内置 | 浏览器内部 | `noiseSuppression: true`（Chrome 默认约 12 dB，档位不可编程） |
| **关闭** | — | `0 ms` | 不做降噪 |

### 预加载回退与状态汇报

神经降噪在申请麦克风前完成模型预加载，避免加载失败后触发第二次权限弹窗，并在音频设置页如实展示**实际生效引擎与回退原因**：

| 触发条件 | 实际生效引擎 | 回退原因码 | 表现说明 |
| --- | --- | --- | --- |
| 浏览器无 `AudioWorklet` | `browser` | `no-worklet` | 自动退回浏览器内置降噪 |
| `AudioContext` 采样率非 `48 kHz` | `browser` | `sample-rate` | 两款神经模型均按 48 kHz 设计 |
| WASM / worklet 预加载失败 | `browser` | `load-failed` | 仍可正常开麦 |
| 预加载成功但节点构造失败 | `off` | `load-failed` | 本次不挂模型并提示“模型未能启动，本次不降噪”，下次重连重试 |
| 浏览器/系统强制忽略 `noiseSuppression:false` | 按所选运行 | 状态提示可能叠加 | 常见于 Windows 系统音频增强打包开启 AEC/NS/AGC |

## 端侧 AGC 完整算法规格（WebRTC AGC2 启发） {#_2-端侧-agc-完整算法规格-webrtc-agc2-启发}

`mic-agc-worklet` 在发送端将不同说话人的 10 ms 短时 RMS 拉平至约 **`-20 dBFS`**（默认开启，可在音频设置关闭），服务端与接收端零改动：

| 算法环节 | 具体规则与参数 |
| --- | --- |
| **控制窗口** | 约 `10 ms`，对齐 128 样本渲染量子：`48 kHz` 为 512 样本（`10.67 ms`）、`44.1 kHz` 为 512、`96 kHz` 为 1024、`8 kHz` 为 128 |
| **噪声底估计** | 仅静音（`≤ -80 dBFS`）或谱平坦度 `≥ 0.35` 的“噪声样”窗口参与；下限 `-84 dBFS`；5 秒周期取最小统计（首周期立即收敛，之后下降立即、上升 0.5 加权） |
| **目标增益** | `clamp(-20 - rmsDb, -12, +30)` dB（弱麦克风最多提升 `+30 dB`，喊叫可压低 `-12 dB`） |
| **噪声提升上限** | 增益提升不超过 `max(0, -50 - noiseFloorDb)` dB，嘈杂环境不无限拉大底噪 |
| **语音置信门控** | 高于噪声底 `6 dB` 且连续 **3 个窗口** 才允许升增益，过滤单个键盘咔哒声 |
| **增益速率与挂起** | 升 `12 dB/s`、降 `60 dB/s`（喊叫几十毫秒压住、正常说话 2–3 秒收敛）；说话结束后短挂起约 `320 ms`，随后正增益以约 `16 dB/s` 平滑回落至 `0 dB` |
| **块内峰值兜底与软膝限幅** | 当前 128 样本块峰值若超 `-3 dBFS`，目标夹到 `ceiling / peak`；攻击用 `(1-t)^8`、释放上限 `120 dB/s` 逐样本应用；`0.6 × ceiling` 以上用 `tanh` 软膝渐进，保证输出严格低于 `-3 dBFS` |

### 延迟预算

| 环节 | 附加延迟 |
| --- | --- |
| AGC worklet | **`0` 帧**（128 样本块内直接输出，不做前瞻攒帧） |
| AGC 控制窗口 | `10.67 ms` 仅控制增益更新频率，不引入音频路径延迟 |
| 峰值兜底 | `0` 样本（读当前块 + 软膝接瞬态） |
| GTCRN / RNNoise | `16 ms` / `10 ms`（仅模型模式） |
| 兼容 PCM / WebRTC | 保持原有 `20 ms` 聚合 / 混音 tick |

### 故障恢复与适用提示

- 浏览器无 `AudioWorklet`、模块加载失败或运行异常时，自动绕过本地 AGC，完整保留降噪与手动输入音量，并在音频设置提示 AGC 不可用。
- AGC 专为语音设计；若直接用麦克风采集持续音乐可能出现轻微抽吸感，按需关闭开关即可。
- 后台切原始麦克风轨时（移动端）自动绕过 AGC 与降噪，回前台后沿用原开关恢复。

## 架构调研参考对照 {#_3-架构调研参考对照}

| 参考项目 | 借鉴要点 / 取舍原因 |
| --- | --- |
| **WebRTC AGC2 / APM** | 10 ms 窗口、噪声底最小统计、`-50 dBFS` 噪声上限、连续语音置信、80 Hz 高通与逐样本软膝限幅 |
| **Jitsi Meet / Element Call** | AudioWorklet 离主线程运行、`@sapphi-red/web-noise-suppressor` 生命周期管理、模型降噪与浏览器降噪互斥 |
| **Mumble / OBS Studio** | 引擎可选 + 本地回环对比试听、RNNoise 低配档、降噪与噪声门分离 |
| **WorkAdventure / DeepFilterNet3** | 双引擎与 48 kHz 约束；DFN3 因 11 MB 体积和 30–71 ms 延迟暂留作后续可选 |
| **LiveKit / Krisp** | 商业模型体积与授权不适配开源自托管，未采用 |

## 部署注意点与手工验收清单 {#_4-部署注意点与手工验收清单}

- **静态产物**：`gtcrn-*.wasm`、`workletProcessor-*.js` 随 `web/dist/assets` 打包，`mic-agc-worklet.js` 随 `web/public` 发布，**不需要任何额外环境变量**。
- **反向代理 CSP**：如反代注入自定义 `Content-Security-Policy`，必须放行 `wasm-unsafe-eval` 与 `worker-src 'self' blob:`。
- **手工验收要点**：
  1. 设置页显示实际生效引擎（如 `GTCRN`），四档热切换不中断语音。
  2. 麦克风测试「原始 / 降噪后」来自同一段 5 秒采集，稳态噪声衰减 `≥ 12 dB` 且语音电平变化 `≤ 3 dB`，键盘声不“抽真空”。
  3. 阻断 `gtcrn.wasm` 后重连能自动回退浏览器降噪并正常开麦。
  4. 近讲/远讲双客户端对比开启 AGC 后响度差明显缩小，VOX 不因增益提升误触发。

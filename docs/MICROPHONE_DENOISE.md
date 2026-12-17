# 麦克风降噪（GTCRN / RNNoise）

WebSpeak 的麦克风链提供四档降噪：关闭、标准（浏览器）、轻量（RNNoise）、强效（GTCRN）。默认使用 GTCRN，全部在浏览器本地运行，不上传音频、不依赖 CDN。

## 引擎对比

| 引擎 | 模型/体积 | 帧长与延迟 | 说明 |
| --- | --- | --- | --- |
| GTCRN（默认） | 23.7K 参数，`gtcrn.wasm` ≈ 197 KB（gzip ≈ 116 KB） | 768 样本 ≈ 16 ms @48 kHz | ICASSP 2024，同量级质量高于 RNNoise；MIT |
| RNNoise | 85 KB，SIMD 版本 ≈ 157 KB | 480 样本 ≈ 10 ms @48 kHz | 低配设备与兼容兜底 |
| 浏览器 APM | 浏览器内置 | 浏览器内部 | `noiseSuppression: true`；Chrome 默认约 12 dB，档位不可从 `getUserMedia` 选择 |
| 关闭 | — | 0 | 不做任何处理 |

两个神经引擎都按 48 kHz 设计。音频上下文不是 48 kHz、没有 `AudioWorklet`，或 WASM 预加载失败时，自动回退到浏览器降噪。

## 信号链

```
getUserMedia (EC=on, AGC=off, NS=按模式)
  → MediaStreamSource
  → [模型模式] BiquadFilter(highpass, 80 Hz, Q=0.707)
  → [模型模式] GTCRN / RNNoise (AudioWorklet)
  → mic-agc-worklet (AGC，见 MICROPHONE_AGC.md)
  → GainNode
  → MediaStreamDestination (WebRTC) + capture worklet (兼容 PCM)
```

- 模型模式与浏览器降噪**互斥**。浏览器先削语音、模型再处理会损伤音质，也会浪费 CPU。
- 80 Hz 高通只加在模型链上，去掉风扇、桌面震动和手持低频隆隆声。
- 不做干湿混合：GTCRN 没有衰减上限 API，干声需精确延迟 768 样本才能对齐，否则产生梳状滤波。
- 不新增噪声门：现有 VOX 已负责静音门控，模型后再叠 gate 容易切掉字头。
- 后台：移动浏览器与壳（Capacitor / Android WebView、127.0.0.1:3040 重载）隐藏时把发送器换成 `getUserMedia` 的原始麦克风轨，上面的整条链不再参与发送（图本身保留，回前台恢复）；桌面浏览器隐藏时链路继续运行、发送器一直持处理轨，只有返回前台的健康判定确认处理链真的停了，才在本次通话内降级到原始轨。平台判定与降级细节见 `EXPERIMENTAL_BACKGROUND_CALLS.md` 的“桌面浏览器最小化”。

## 回退与状态

| 条件 | 结果 |
| --- | --- |
| 无 `AudioWorklet` | `browser`，原因 `no-worklet` |
| 音频上下文非 48 kHz | `browser`，原因 `sample-rate` |
| WASM / worklet 预加载失败 | `browser`，原因 `load-failed` |
| 预加载成功但节点构造失败 | 本次不挂模型，`off` + `load-failed`，设置页显示“模型未能启动，本次不降噪”，下次重连重试 |
| 浏览器忽略 `noiseSuppression:false` | 照常运行，状态显示可能叠加 |

设置页会显示实际生效引擎与回退原因，而不是只显示用户选择。`microphoneProcessing` 同时向皮肤暴露 `noiseSuppressionEnabled` 布尔值，旧契约不变。

## 参考项目

| 项目 | 采用点 |
| --- | --- |
| Jitsi Meet | RNNoise 跑在 AudioWorklet；模型降噪开启时关闭浏览器降噪 |
| Element Call / matrix-js-sdk | `@sapphi-red/web-noise-suppressor` 的 worklet 生命周期管理 |
| WorkAdventure | 双引擎可切换、48 kHz 上下文要求；其 DFN3 方案因 71 ms 延迟未采用 |
| Mumble | 引擎选择 + 本地回环试听 |
| OBS Studio | RNNoise 作低配档、降噪与噪声门分离 |
| WebRTC APM | NS 档位与 80 Hz 高通；浏览器档位不可编程，只作兜底 |
| LiveKit / Krisp | 商业模型体积与授权不适合自托管，未采用 |
| DeepFilterNet3 | 质量更高但模型 + WASM 约 11 MB、附加 30–71 ms，留作后续可选 |

## 手工验证记录

自动化测试不声称真实音质。每次改动采集链后，在 `web/` 下 `npm run build` 并记录：

| 环境 | 采样率 | 实际引擎 | 附加延迟 | CPU | 结论 |
| --- | --- | --- | --- | --- | --- |
| Chromium（无头 Chrome，`--autoplay-policy=no-user-gesture-required`，220 Hz 测试音） | 48 kHz | GTCRN | 16 ms | 未测 | 通过：`engine=gtcrn`、`fallback=null`；700 ms 收到 35 帧 PCM，稳态音被模型明显衰减 |
| Chrome / Edge（Windows，真实麦克风） | 48 kHz | GTCRN | 16 ms | 待测 | 待听感与 CPU 复测 |
| Firefox（Windows） | 48 kHz | 待测 | 16 ms | 待测 | 待测 |
| Android WebView | 48 kHz | 待测 | 16 ms | 待测 | 待测 |

验证项：

1. 设置页显示“当前生效：GTCRN”，切换四档均能重建采集且不中断语音。
2. 麦克风测试的“原始 / 降噪后”来自同一段 5 秒采集，能听出风扇/键盘差异。
3. 稳态噪声段衰减 ≥12 dB，语音电平变化 ≤3 dB；键盘声不出现“抽真空”或字头被切。
4. 阻断 `gtcrn.wasm` 请求后重新连接，状态回退到浏览器降噪且仍能开麦。

## 部署注意

- 资源由 Vite 打包进 `web/dist/assets`（`gtcrn-*.wasm`、`workletProcessor-*.js`），随现有静态资源一起部署。
- 若反向代理额外添加 CSP，需要允许 `wasm-unsafe-eval`（WASM 实例化）与 `worker-src 'self' blob:`（AudioWorklet）。
- 不需要新增环境变量或服务端配置。

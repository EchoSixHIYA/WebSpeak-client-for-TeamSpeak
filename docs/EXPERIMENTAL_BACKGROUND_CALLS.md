# 后台与锁屏通话 / Background and lock-screen calls

自 v0.3.4 起自动启用，无独立开关。前台保留原有的降噪、输入增益和伴奏；切到后台时将同一 WebRTC 发送器改为发送原始麦克风音轨，返回前台后恢复处理路径。后台收音需要网关和浏览器支持 WebRTC，结果仍取决于浏览器、系统和省电策略。

平台差异：以下“使用与状态”“系统控制与生命周期”描述的是移动浏览器、PWA 与壳（Capacitor / Android WebView、127.0.0.1:3040 重载）的行为，本章节之后不再改变；桌面浏览器的最小化行为见“桌面浏览器最小化”。

## 使用与状态

进入语音房间即可使用。音频设置中的“后台通话”为状态说明，不是设置开关。旧版本保存的 backgroundCallEnabled 不再控制通话行为。

- 前台继续使用所选的浏览器、RNNoise 或 GTCRN 降噪及原有的音量和伴奏设置。
- 后台使用同一采集的原始麦克风音轨，绕过 Web Audio、强降噪、软件增益、客户端音量计、语音阈值和伴奏混音。浏览器采集处理由当前麦克风约束决定。
- 返回前台且处理 AudioContext 恢复运行后，再切回保留的处理和混音输出；恢复被阻止时保留原生音轨，不让未恢复的处理图截断通话。旧恢复请求不能覆盖新的后台状态。
- 手动静音与输入音量 0% 同时禁止原始麦克风发送。非零软件增益不在后台原始音轨上缩放声音。切换不会重新申请麦克风权限、自动取消静音或重建连接。
- 伴奏采集和混音图在后台保留，但不作为后台原始音轨的内容发送；返回前台后恢复混音。浏览器仍可能自行停止屏幕或伴奏采集。
- WebRTC 通话保持在线，避免 TeamSpeak“离开”状态阻断语音。用户手动离开仍有效，TeamSpeak 可能因此停止转发其语音。
- WebRTC 不可用或失败时保留兼容传输，复用已有处理图恢复 PCM 采集。此路径依赖 JavaScript 和 Web Audio，不保证后台持续收音。

## 桌面浏览器最小化

桌面浏览器（Windows / macOS / Linux 桌面 UA）的标签页隐藏时不再照搬上面那套“换原始麦克风轨”的路径，而是默认保持前台处理链：降噪（浏览器 / RNNoise / GTCRN）、输入增益、音量计与语音阈值继续运行，WebRTC 发送器一直持有处理轨，不做 replaceTrack 往返。

依据是 Windows 上的实测（见 `E1_BACKGROUND_DENOISE_REPORT.md`）：Chrome 158 与 Edge 158 在 hidden 58 秒内 AudioContext 时钟按 1:1 推进、GTCRN worklet 帧数等于 秒数×48000、outbound RTP 包持续增长，音频线程不受主线程节流影响；主线程定时器会被压到约 2 秒一拍，但音频链路不依赖它。macOS/Linux 桌面未纳入本次实测，行为按同一实现推定。

- 平台判定纯前端、不向服务端新增字段：壳标志优先（127.0.0.1:3040 重载、Capacitor 原生、UA 里的 `; wv)`），其次按 UA / maxTouchPoints 识别移动；iPadOS 的桌面 UA 归移动；信号缺失或无法识别时一律按移动处理，因此任何漏判都落在安全侧。`/api/public-config` 里既有的 `mobile` 标记会并入设置页使用的平台档案，决定“最小化时保持伴奏”这个桌面专属项是否显示；通话门控本身只看浏览器信号，未知同样按移动。
- 兜底降级：最小化期间不做事后健康判定，返回前台时才用 RTP 与采集计数器对比基线，判定处理链是否真的停了。只有“AudioContext 时钟停滞或处理轨已中断”这类明确异常才触发降级，然后在本次通话内改走原始麦克风轨（与移动端同一路径），并给出一次性提示；网络可疑、包计数缺失等不确定情形不降级。
- 降级只记在本次会话内存里，不落盘、不跨会话、刷新即恢复默认；降级后本次通话不会再自动回到“保持处理链”。
- 伴奏：音频设置里新增“最小化时保持伴奏”（仅桌面可见，默认关闭）。关闭时隐藏期间停发伴奏（发送 `setAccompanimentActive=false`），采集与混音图保留，回前台恢复混音；开启时隐藏期间继续发送伴奏混音。
- 移动端、PWA 与壳不显示该设置项，判定、切换与提示与本文件前文完全一致。

## 系统控制与生命周期

在请求麦克风前同步声明 play-and-record（平台支持时），采集建立后再同步系统麦克风状态。支持的浏览器可显示系统媒体控制：Pause 同时静音麦克风和接收；Play 仅恢复接收。只有明确的麦克风操作才取消静音；Stop/Hang up 结束连接并释放采集。

发送器的 replaceTrack 操作串行处理并采用最新的可见性意图。操作被拒绝时保留当前音轨并记录错误；断开、重新连接或更换采集后，旧请求不能更改新会话。播放使用原生 audio srcObject，不等待采集 AudioContext 恢复。

Media Session 是系统控制接口，不是后台录音权限。PWA、Service Worker 或屏幕常亮不能绕过系统限制。本功能不通过静音文件、伪造播放、轮询重新开麦或自动解除静音进行保活。APK 复用网页实现，但尚未加入原生 Android 前台音频服务，APK 后台双向语音需要独立验收。

## 诊断

通话中打开顶部语音状态面板，点击“导出音频与后台通话诊断”。复现后返回前台直接导出，不要先刷新或退出房间。

导出包含采集音轨状态、页面生命周期、系统媒体操作、call.input 路径切换、teamspeak.away.request 离开请求和浏览器真实 RTP/采集能量计数。高频样本保留两分钟，生命周期事件保留二十分钟，总量上限 240 条。只在当前页面内存中保留，导出不包含录音或聊天内容。

## 问题定位与验证记录

2026-12-09，Edge/158 原生通话诊断显示，后台持续 12.11 秒和 20.83 秒的两个区间，RTP 分别增长 605 和 1043 包，采集时长和能量也持续增加。音轨保持 live、enabled=true、muted=false，网关转发错误为零。

实际阻断来自后台自动发送 client_away=1。上海 TeamSpeak 6 beta14 双客户端在线、离开、恢复在线各发送 40 包，另一客户端收到 40、0、40 包。修复后的在线策略收到 40/40 包，并保留手动离开的抑制行为。

用户随后确认 0.3.4-dev.3 的后台收听与收音成功。该版本采用整场通话原生路径；随后按用户要求移除开关，改为前台保留处理、后台自动切原始音轨。随后用户在上海 0.3.4 候选版复测，确认前台、后台收音及解锁恢复均正常。该反馈不等于所有 Android/iOS 设备均已验收。

自动化回归覆盖同一麦克风及连接的前后台切换、增益与静音、伴奏保留和恢复、快速切换、延迟的 AudioContext 恢复、替换失败、旧会话隔离、WebRTC 失败回退、系统控制和诊断保留。桌面模拟移动视口或单元测试不代表手机锁屏验收。

真机验证应使用第二个独立 TeamSpeak 客户端监听，比较前台、切应用、锁屏各 1/5/15 分钟的双向音频，并记录浏览器、系统、网络和省电设置。另行检查静音、输入 0%、蓝牙切换、电话打断、权限撤销和断开后的麦克风释放。

## References

- [Media Session capture-state algorithm](https://www.w3.org/TR/mediasession/#dom-mediasession-setmicrophoneactive).
- [Audio Session proactive play-and-record example](https://www.w3.org/TR/audio-session/#proactive-play-and-record-example).
- [RTCRtpSender.replaceTrack](https://www.w3.org/TR/webrtc/#dom-rtcrtpsender-replacetrack).
- HollyMusic [useAudioPlayer.ts](https://github.com/redcatH/HollyMusic/blob/abbae61d4ee7a7ac53a417c4da6802ff70b10717/hooks/useAudioPlayer.ts) and [audio-analysis.ts](https://github.com/redcatH/HollyMusic/blob/abbae61d4ee7a7ac53a417c4da6802ff70b10717/lib/client/audio-analysis.ts): native playback separated from optional Web Audio processing. The original experiment used the same architectural idea; no HollyMusic source was copied.

Background calling is automatic in v0.3.4. Foreground denoising, input gain and accompaniment remain available; the existing WebRTC sender uses the raw microphone while hidden and restores the retained processing graph once the foreground AudioContext is running. Visibility changes neither reacquire the microphone nor unmute it. User testing on Shanghai confirmed both the original all-native route and the final automatic foreground/background transitions, including foreground audio, background microphone transmission and restoration after unlocking. Broader device compatibility and APK behavior still need independent validation. Browser/OS restrictions still apply.

Desktop browsers follow a separate path added after v0.3.4: while the tab is hidden the sender keeps the processed track, so denoising, input gain, the level meter and the voice threshold keep running; accompaniment can be kept or dropped per the new desktop-only setting. An automated in-browser measurement on Windows confirmed that AudioContext time, GTCRN worklet frames and outbound RTP all advance 1:1 during 58 s hidden in Chrome 158 and Edge 158. The tap only degrades to the raw microphone within the current call when a foreground health check finds the processing chain actually stalled, remembers that decision in memory for this session only, and shows a one-time notice. Mobile, PWA and shell builds keep the raw-microphone behavior documented above unchanged. macOS and Linux desktop behavior follows the same implementation but was not measured.

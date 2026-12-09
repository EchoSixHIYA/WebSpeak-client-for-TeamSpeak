# 锁屏通话 / Lock-screen calls

此功能自 v0.3.4 起随正式版提供，仍为默认关闭的实验选项。2026-12-09，用户在上海真实 TeamSpeak 房间确认后台收听与收音正常。该反馈不等于所有 Android/iOS 设备均已验收；浏览器、系统和省电策略仍会影响结果。

## 使用

在音频配置中开启“锁屏通话（实验性）”，然后断开并重新进入语音房间。设置只在下次连接生效，通话中修改不会突然更换麦克风路径。需要网关及浏览器支持 WebRTC。没有 WebRTC 或协商失败时，回退到原有兼容传输，音频配置中的原生模式提示会消失。

原生模式直接发送系统麦克风音轨，并用浏览器原生 `<audio srcObject>` 接收。浏览器的回声消除、标准降噪仍可使用；RNNoise 强降噪、软件输入增益、客户端音量计、语音阈值和伴奏不参与这条路径。非零输入增益不会缩放声音，0% 仍禁止发送。此模式持续发送未静音的麦克风，请在不需要说话时静音。静音同时控制音轨与网关的麦克风状态。关闭实验选项并重新连接可恢复普通处理。

支持的浏览器会显示系统媒体控制。Pause 同时静音麦克风及接收声音；Play 只恢复接收，不解除麦克风静音。麦克风切换需要明确操作，Stop/Hang up 会结束连接并释放采集。在支持 Audio Session API 的平台上声明 `play-and-record`，离开时恢复之前的类型。系统暂停或结束音轨时，音频配置会显示中断提示。

## 实现与边界

- 普通模式保留现有 Web Audio、WebRTC 与 PCM 回退。原生模式不创建麦克风的 AudioContext、AudioWorklet、分析器或混音节点。
- 远端原生音频的 `play()` 不再等待采集 AudioContext 的 `resume()`；未完成的恢复请求不会连带阻塞收听。
- 返回前台和系统 Play 只重试当前会话的播放。它们不会重新申请麦克风、取消静音或重新建立已结束的通话。
- Media Session 是系统控制接口，不是后台保活权限。PWA、Service Worker、屏幕常亮都不能绕过系统限制；不播放静音文件或伪造音乐来保活。
- WebSocket 兼容模式仍依赖 JavaScript 解码与 Web Audio，不作锁屏持续通话保证。真实语音需要持续网络连接，不能像音乐文件那样提前缓冲。
- Android APK 目前仍为 WebView 与嵌入式网关。这次未添加原生前台音频服务，也未完成 APK 后台双向语音验收。

## 验证

自动化测试覆盖原始音轨发送、静音、权限请求取消、WebRTC 失败/缺失后的回退、系统 API 缺失/部分支持、旧系统动作隔离、采集恢复不阻塞播放，以及前台恢复不自动开麦。

2026-11-24 本地验证：`npm run verify` 的 1023 项测试全部通过，前后端构建成功。Windows Edge 使用模拟麦克风、两个真实浏览器 RTCPeerConnection 做回环，确认原生轨道收发 RTP、播放不等待采集恢复、静音切换及资源释放；1440px 与 390px 视口检查了全部五种语言的设置界面。该回环未连接 TeamSpeak，移动视口也不是手机系统锁屏测试。

真机验收应连接真实 TeamSpeak 房间，用第二个独立客户端双向监听，并分别记录：

1. Android Chrome、iPhone Safari、已安装 PWA 和 APK 的版本、系统版本、网络与省电设置。
2. 普通模式与实验模式下，前台、切应用、锁屏各 1/5/15 分钟的收听和发送；每次恢复说话前后都检查第二端实际听感及媒体收发计数。
3. 开麦/静音/输入音量 0%、系统 Play/Pause/麦克风控制、蓝牙切换、电话打断、网络切换和网关重连。
4. 断开或撤销权限后系统录音指示消失；旧权限请求或系统按钮不能重新启动采集。关闭实验并重连后强降噪、伴奏和普通音量控制恢复。

桌面模拟移动视口、无头浏览器和单元测试不代表通过真机锁屏验收。

### 0.3.4-dev.2：网页端第二轮实验

2026-12-09 用户反馈：Android 与 iPhone 均可在息屏/后台收听，但后台麦克风上行仍有中断。该反馈不代表下面的新版本已经通过手机验收。

- 在请求麦克风之前同步声明 `play-and-record`，采集建立后及 WebRTC 可用时再同步系统麦克风状态。权限尚未完成时不声明麦克风已启用。
- 串行处理可返回 Promise 的 `setMicrophoneActive()`，容纳平台拒绝，并取消过期会话的待处理状态。该 API 可能改变页面内所有麦克风音轨的静音状态，结束旧会话时不再用它进行页面级静音；实际采集仍由本会话的 track teardown 释放。
- 原生通话的接收播放不再恢复可选的 Web Audio 图；进入前台时重新确认通话音频类别和当前用户的静音意图，不重新申请麦克风、不自动取消用户静音。
- 诊断导出新增 `audio.session`、`media.action`、`media.microphone`、`call.capture`、`call.uplink`，区分系统中断、应用主动静音、采集音轨暂停/结束和 RTP 上行停滞。声音电平和累计能量来自浏览器统计，不保存声音内容。
- 高频音频样本保留两分钟，生命周期事件保留二十分钟，总记录仍限制为 240 条，并优先保留生命周期事件，供息屏 1/5/15 分钟后导出分析。记录仅在当前页面内存中，点击导出后才生成本地 JSON。

手机实测：刷新上海预览站并确认 `0.3.4-dev.2`，开启实验选项后重新进入房间。用另一客户端监听，息屏一分钟后返回前台，打开语音状态面板导出诊断。先确认接入为 WebRTC，再分别测试静音、开麦、锁屏和切应用。共享网页代码会进入 APK；WebView 的系统后台策略仍需要独立验证。

本轮只完成可复现的初始化时序/异步状态修复与诊断增强，后台持续收音的最终结果以 Android/iPhone 真机测试为准。

### 0.3.4-dev.3：后台自动离开阻断语音

2026-12-09 收到 Edge/158 的真实通话诊断，确认原生模式在两次后台区间均继续采集和发送：

| 后台区间（UTC） | 时长 | RTP 包增量 | 采集时长增量 | 采集能量增量 |
| --- | --- | --- | --- | --- |
| 14:35:56.817–14:36:08.927 | 12.11 秒 | 605 | 12.10 秒 | 非零 |
| 14:36:13.629–14:36:34.454 | 20.83 秒 | 1043 | 20.86 秒 | 非零 |

期间音轨保持 `live`、`enabled=true`、`muted=false`，网关向 TeamSpeak 发送计数持续增长，转发错误为零。这份记录不支持将此次故障归因为系统停止麦克风。

实际阻断来自移动端自动离开：页面切后台会发送 `client_away=1`。上海 TeamSpeak 6 beta14 的双客户端实测中，在线、离开、恢复在线各发送 40 个 Opus 包，另一客户端分别收到 40、0、40 个。包仍送到 TeamSpeak 不代表其他成员能收到。

- 原生锁屏通话启用期间保持在线，不因 `visibilitychange` 或 `pagehide` 自动设置 TeamSpeak 离开。
- 如果原生模式接替已有的自动离开状态，只撤销由自动策略设置的离开。用户手动离开的状态保留。
- 普通模式及回退后的移动端自动离开行为保留；连接和原生路径变化时重新同步策略。
- 诊断补充 `teamspeak.away.request`，记录请求的离开状态，不记录离开消息。

回归测试覆盖切后台、页面生命周期、后台重连、模式切换和手动状态归属。修复后的策略使用同一台真实 TeamSpeak 服务端做收发验证；该验证不替代 Android/iPhone 真机锁屏验收。刷新上海预览站并确认 `0.3.4-dev.3`，重新进入房间后继续手机测试。

## v0.3.4 发布验收

2026-12-09，用户确认 `0.3.4-dev.3` 已能后台收音，锁屏通话相关改动据此合入正式版。1269 项自动化测试、前后端构建及容器健康检查通过；上海真实 TeamSpeak 双客户端已验证自动离开修复。未收集到完整的机型与浏览器版本矩阵，APK 后台双向通话仍需单独验收。

## References

- [Media Session capture-state algorithm](https://www.w3.org/TR/mediasession/#dom-mediasession-setmicrophoneactive): activation can reject and may update microphone track mute state.
- [Audio Session proactive play-and-record example](https://www.w3.org/TR/audio-session/#proactive-play-and-record-example).

- HollyMusic [`useAudioPlayer.ts`](https://github.com/redcatH/HollyMusic/blob/abbae61d4ee7a7ac53a417c4da6802ff70b10717/hooks/useAudioPlayer.ts) and [`audio-analysis.ts`](https://github.com/redcatH/HollyMusic/blob/abbae61d4ee7a7ac53a417c4da6802ff70b10717/lib/client/audio-analysis.ts): native playback separated from optional Web Audio processing. This implementation uses the same architectural idea; no HollyMusic source was copied.
- [Media Session API](https://web.dev/articles/media-session) and [Audio Session draft](https://www.w3.org/TR/audio-session/).
- [Android foreground service types](https://developer.android.com/develop/background-work/services/fgs/service-types).

Available in v0.3.4, the experimental option is off by default and applies on the next connection. It uses native WebRTC microphone tracks and native remote playback, while keeping mute, hangup and compatibility fallback. Optional Web Audio processing and accompaniment are unavailable in the native route. OS playback controls never unmute the microphone implicitly. User testing on the Shanghai instance confirmed background listening and microphone transmission. Broader device compatibility and APK background calling still require separate validation; native Android foreground audio services remain unimplemented.

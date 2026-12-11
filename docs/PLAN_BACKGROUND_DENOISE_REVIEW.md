# 评审：PLAN_BACKGROUND_DENOISE.md（v3）· 桌面最小化保持降噪

评审对象：`docs/PLAN_BACKGROUND_DENOISE.md`（v3，未实施）
评审方式：三路独立并行评审（代码事实核对 / 移动端零回归 / 桌面平台与自愈），由主评审汇总去重、消解冲突
代码基线：仓库当前工作区（未做任何修改）
最高约束：**安卓/移动端锁屏语音必须与现状逐字一致**

---

## 0. 结论

**方向是对的，但不能按 v3 实施。** 「桌面最小化保留处理链」这个判断本身成立，v3 也确实找对了根因；但方案里有三处会直接让计划失效或让移动端锁屏静音，其中两处属于代码事实层面的错误，不是表述问题。

| # | 阻断项 | 性质 |
| --- | --- | --- |
| P0-1 | §3.1「只改一个回调」不成立，换轨由三个入口驱动，与 `backgrounded()` 回调无关 | 方案失效 |
| P0-2 | 平台判定会误判 iPad/鸿蒙/DeX 为桌面，且依赖一个不存在的壳标记 | 违背硬约束 |
| P0-3 | 自愈用时钟比例判定 + 7 天自动降级，误报代价是全裸底噪一周且用户无感 | 设计缺陷 |

修掉这三条，v3 的骨架（桌面起链即 processed、移动不动、伴奏停混、事后自愈）是可以直接沿用并实施的。

---

## 1. P0 阻断项

### P0-1　§3.1「只改 `backgrounded()` 一个回调」不成立

计划原文（`:43`）：「桌面：`backgrounded()` 恒为 false → `webrtc-transport` 起链即 processed，`visibilitychange` 也不会触发 `replaceTrack`」。

**前半句对，后半句错。** 全仓库只有一处读 `backgrounded()`，就是起链时那一次：

- `web/src/voice/webrtc-transport.ts:197` `const native = !context || options.backgrounded?.() === true;`

运行时换轨根本不经过这个回调，而是 `syncAutomaticCallInput` 里直接调 `setBackgrounded`：

- `web/src/composables/useVoiceWebSocket.ts:580` `if (hidden) { void webrtc.setBackgrounded(true); return; }`
- `web/src/composables/useVoiceWebSocket.ts:589` `void webrtc.setBackgrounded(true);`（context 非 running 的降级分支）
- `web/src/voice/webrtc-transport.ts:274` `setBackgrounded(value) { return current?.inputRoute?.setNative(value) ... }`
- `web/src/voice/webrtc-input-route.ts:24` `await options.sender.replaceTrack(track)`（`track` 在 21 行按 `requested` 选 `options.background`，即原始轨）

**三个入口**都会走到这条链，且全部与 412 行回调无关：

| 入口 | 位置 | 触发 |
| --- | --- | --- |
| `onReady` | `useVoiceWebSocket.ts:452` | WebRTC 就绪时立即同步一次（此时若页面已 hidden，直接降级） |
| `resumeVisibleCall` | `useVoiceWebSocket.ts:596`，监听在 `604`（visibilitychange）、`605`（pageshow） | 切前台/切后台 |
| `backgroundPageHide` | `useVoiceWebSocket.ts:603` `() => syncAutomaticCallInput(true)`，监听在 `606`（pagehide） | **显式传 `true`**，不看 `visibilityState` |

后果分两种，都不可接受：

- 只改 412：桌面最小化时 580 照样命中 → `replaceTrack(原始轨)` 照样发生 → **计划要修的问题一个字没修**。
- 顺手把 580/589 也按平台分流：这时 P0-2 的误判设备会留在 processed 轨上 → **锁屏静音**。

**修正**：门控必须下沉到 `syncAutomaticCallInput` 函数内部（不是散在监听器上），让 452 / 596 / 603 三个入口统一受控；`pagehide` 那条显式 `true` 不许漏。同时需要新增一个**显式的 legacy 覆盖位**——现有 `backgroundInputFailed`（`282`/`416`/`423`）只记失败、不参与选路，不能当这个开关用。585 的恢复分支要与此对齐，只在当前确实处于降级态时才回切。

### P0-2　平台判定会误判 iPad，且壳标记是虚构的

**（a）iPad 必落桌面分支。** 计划 §8（`:117`）只写「UA 同时匹配 `Android/iPhone/iPad/Mobile` 一律按移动处理」。但 iPadOS 13+ Safari 默认就是桌面 UA：

```
Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.x Safari/605.1.15
```

串里既没有 `iPad` 也没有 `Mobile`，`navigator.platform` 是 `MacIntel` → 四条正则全部不命中 → 判成桌面。同类风险：鸿蒙原生浏览器（`HarmonyOS`/`OpenHarmony`，不含 `Android`）、Samsung DeX、折叠屏展开态、微信/QQ 的 TBS/X5 内核 WebView（可能缺 `; wv)`）。

误判后果正是老大最在意的那件事：iPad 留在 processed 轨，iOS 锁屏时 AudioContext 被 `interrupted`、麦克风轨被 muted（v3 自己在 `:24` 承认这个机制）→ **锁屏对方听不到**。

**（b）`window.__WEBSPEAK_SHELL__` 不存在。** 全仓 grep 只在这份计划文档本身命中，`web/src` 零代码引用。按 v3 写 `shellFlag = window.__WEBSPEAK_SHELL__`，APK 里恒为 `undefined`，壳分支永远拿不到 true，§6 的壳单测绿了也不代表线上成立。

仓库里**真实可用**的信号（按可靠性排序）：

| 信号 | 位置 | 说明 |
| --- | --- | --- |
| `location.hostname === "127.0.0.1" && location.port === "3040"` | `web/src/platform/bootstrap.ts:3-5`、`android-gateway.ts:86` | 重载后仍可见，最可靠 |
| `Capacitor.isNativePlatform()` | `web/src/platform/bootstrap.ts:8` | 重载后全局是否仍在，**未验证** |
| `/api/public-config` 的 `mobile: true` | `src/mobile/index.ts:45` → `web/src/composables/useWebClientPublicConfig.ts:71` | 目前已下发给头部，未进语音链路，可复用 |
| UA `; wv)` | 无代码引用 | 只能当补充信号，不可作为唯一依据 |

**修正**：判定方向必须反过来——**不能证实是桌面，就按移动处理**。两侧代价不对称：误判移动为桌面 = 锁屏静音（不可接受）；误判桌面为移动 = 只是白丢降噪（可自愈、可回退）。组合判定建议：壳信号优先 → UA 正则扩到 `Android|iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS|Mobile|HarmonyOS|OpenHarmony` → 交叉 `navigator.maxTouchPoints > 0`、`navigator.platform`、`userAgentData.mobile`。注意两条反向约束：

- `maxTouchPoints` 不能单独用（带触摸屏的 Windows 桌面会被误伤）；
- `maxTouchPoints >= 1` + `MacIntel` 应判**移动**（这就是 iPad 桌面站的唯一可用指纹），而纯 `MacIntel` 且 `maxTouchPoints === 0` 判桌面（macOS Safari）。
- 现有 740px 视口口径 `isMobileViewport`（`WebClient.vue:1179`）是给 mobile-away 用的，**不要**拿来当平台判定。

### P0-3　自愈判据不可靠，误报代价是一周全裸底噪

计划 §3.3 用 `ΔcontextTime < 0.5 × Δwall` 判定「后台没渲染」，命中就写 7 天降级。问题：

1. **睡眠/挂起必修误报。** 合盖或系统挂起时 AudioContext 停、`performance.now()` 在 Windows 上继续走（macOS/WebKit 又不走，平台分化），比例必然失调。通话中合盖是最常见的「最小化」形态之一。
2. **跨 context 实例比较无意义。** context 被 close 后重建，`currentTime` 从 0 起算；插拔耳机、蓝牙断连时浏览器可自行 suspend/interrupt。
3. **检测不到真正的故障。** 网络断了 contextTime 照常推进，比例正常，但对方已经听不到——这时它反而是坏的（假阴性）。
4. **代价不可接受。** 命中后按 v3 写 7 天 legacy，而神经档原始轨没有任何浏览器降噪（`noise-suppression.ts:60` `requestBrowserNs: false`，约束落点在 `useVoiceWebSocket.ts:846`），等于**这个用户此后一周在桌面最小化时都是全裸底噪，且无提示、无自动复测、无恢复路径**。

**修正**：

- 判据换成 RTP 增量，仓库已有现成采样：`recordBackgroundCapture`（`useVoiceWebSocket.ts:550-577`）已经记 `packetsSent` / `bytesSent` / `totalAudioEnergy` / `totalSamplesDuration`，直接比 hidden 前后两段增量。
- 区分两种失败：`context-or-track`（`ctx.state !== "running"` / 轨非 live / muted）才走降级；`no-rtp` 只标网络可疑，**不要**因此砍降噪。
- 降级**先只做会话内生效**；跨会话持久化必须用户确认，且每次 hidden→visible 复测，恢复正常就解除。
- 存储位置要用仓库现有的 IndexedDB 偏好体系（`local-persistence.ts:142-163` 的 `LocalPreferences`，`useVoiceWebSocket.ts:651-665` 保存、`675-691` 回填），不是裸 localStorage——v3 §3.3 写「localStorage 记住 7 天」与现有偏好架构不一致。

参考伪代码：

```js
// before/after：hidden 前后两次 peer.getStats() 的 outbound-rtp 样本
const net = k => (after[k] ?? 0) - (before[k] ?? 0);
const contextAlive = ctx.state === "running" && track.readyState === "live" && !track.muted;
if (!contextAlive) return { ok: false, reason: "context-or-track" };  // 只有这里才降级
if (net("packetsSent") === 0) return { ok: false, reason: "no-rtp", networkSuspect: true };
return { ok: true, audioAlive: net("totalAudioEnergy") > 0 };
```

---

## 2. P1 重要问题

### P1-1　测试影响面被低估一个数量级

§6 只点名 `voice-session.test.mjs:871-877` 需要参数化。实际静态核对出**至少 9 个用例直接失败、4 个需实跑确认**：

| 行号 | 用例 | 会断在哪 |
| --- | --- | --- |
| 870-891 | background calls automatically send the existing raw mic… | `876` active=true、`877` sender.track===raw、`885` 伴奏 backgroundMode |
| 952-976 | calls automatically exchange processed and native input… | `965`/`966` |
| 978-989 | native input at zero gain stays silent… | `982`/`985` 原生轨 `track.enabled`（processed 只写 GainNode，见 `webrtc-input.ts:89`） |
| 991-1015 | a delayed foreground context resume… | `1004`/`1010`/`1014` |
| 1017-1039 | background capture bypasses but preserves… | `1026`/`1031` |
| 1041-1053 | failed automatic input replacement… | `1051` 中断态永不置位（`422` 不触发） |
| 1070-1083 | native system microphone interruption… | mute 监听绑在原始轨（`1030-1031`），processed 路由下派发不到 |
| 1085-1095 | OS acknowledgement of a user mute… | 同上 |
| 1097-1113 | automatic calls retire a processing preview… | `1111`/`1112` |

根因：测试桩里 `navigator` 只有 `mediaDevices`（`voice-session.test.mjs:285-289`），没有 `userAgent`/`platform`，`window` 桩也没有壳标记。新判定读全局会拿到 `undefined`——默认判桌面则上面全红，默认判移动则新桌面路径零覆盖、现有用例「假绿」。

**修正**：平台判定做成可注入参数（与 §3.1「可注入」一致），测试显式传；缺省值在无头环境必须明确锁死。上述用例保留为移动分支，另加桌面分支断言。

### P1-2　伴奏 `setMixing` 可行，但有三个守卫没写

- 必须在 `createAccompaniment` 闭包内实现（`accompaniment.ts:124` 只暴露 `start/stop`，`current.stream` 不对外）；断/接 source 节点不会停采集流（`release`/`stopTracks` 在 33-38 行，只有 `stop()` 触发），重挂同一 stream 可行（`webrtc-input.ts:72-87` 重建 source 节点）。
- **native 目标会抛错**：`createNativeWebRtcInput.setAccompaniment`（`webrtc-input.ts:18-20`）传非 null 直接抛 `NotSupportedError`。`setMixing(true)` 必须先判目标类型。
- `getTarget()` 在无 peer/无 active 时返回 null（`useVoiceWebSocket.ts:289`），要判空。
- 绕过 `onActive` 后 `accompanimentActive` ref 保持 true，靠手动发 `setAccompanimentActive` 补偿可以，但 hidden 期间采集流若 ended（`accompaniment.ts:98-101` 会触发 `stop()`，`current` 变 null）就没法重挂——此时应呈现为「伴奏已停」而不是假装恢复。

### P1-3　§5 改动清单漏三个文件、i18n 是五个语言块

- 漏 `web/src/services/local-persistence.ts`：新偏好字段要在 `LocalPreferences`（142-163）声明并接回填。
- 漏 `AudioSettingsDialog.vue`（`29-33` 状态行、`56-132` 按 `backgroundCallActive` 禁用降噪档位、`132` 显示「系统原生语音」）和 `AudioDock.vue`（`50/56/59/60`）。桌面 keep 链后 `backgroundCallActive` 恒 false，这批 UI 会一直停在前台态——需要明确这是期望行为。
- i18n 不是「一条文案」：`web-client.ts` 的 zh(`4`)/en(`463`)/de(`924`)/ru(`1375`)/ja(`1621`) 五块各有一份 `backgroundCallTitle/Hint/ProcessingHint/Native/Interrupted`（`372-376`/`831-835`/`1283-1287`/`1483-1487`/`1729-1733`）。这些文案现在描述的是「后台切原始轨」，桌面场景下会变成假话，五块都要改。de/ru/ja 靠 en 展开兜底，漏译会静默露英文。
- 反过来，`call-media-session.ts` 和 `call.health` 的注册**不需要改**：trace 没有事件白名单（`session-trace.ts:18-28` 只做字符清洗），media session 快照也不含 native 标志。§5 不用列它，但最好注明「已确认无需改动」。

### P1-4　§2 的论证不够干净

- 「Chromium 冻结/丢弃排除麦克风采集」有官方依据（[Chromium freezing opt-out](https://chromium.googlesource.com/chromium/src/+/HEAD/chrome/browser/performance_manager/docs/freezing_opt_out_opt_in.md)、[Freezing on Energy Saver](https://developer.chrome.google.cn/blog/freezing-on-energy-saver)），但「存在 live RTCPeerConnection 就排除冻结」只在 Energy Saver 那篇明写，常规冻结 opt-out 列表没有，表述要收。
- discard 有例外：「除非极端资源约束」仍可能被丢弃并重载（[Page Lifecycle API](https://developer.chrome.google.cn/docs/web-platform/page-lifecycle-api)）。
- **macOS Safari 有前科**：[WebKit bug 231105](https://bugs.webkit.org/show_bug.cgi?id=231105) 的复现路径正是 `MediaStreamAudioSourceNode → MediaStreamAudioDestinationNode`，最小化后 AudioContext 停播，修复方式是给采集页面豁免后台中断。v3 §2.4 把停摆只归给 Firefox Android 和 iOS Safari，漏了这条。
- 「静默流不给后台定时器豁免」是官方明写的（[Chrome background tabs](https://developer.chrome.google.cn/blog/background_tabs?hl=en)）——而我们的处理链输出只进 `MediaStreamAudioDestinationNode`，虽然另有一条零增益支路连到 `ctx.destination`（`microphone-capture.ts:225` `silent.connect(ctx.destination)`），但它是静音的，拿不到「正在播放音频」的豁免。
- 唯一的实测证据 `docs/EXPERIMENTAL_BACKGROUND_CALLS.md:33`（Edge/158，后台两段 12.11s/20.83s RTP 增 605/1043 包）只能证明「在发 RTP、轨是 live」，**不能证明 Web Audio 处理链在跑**——原始轨也发 RTP。单浏览器单点，不能外推成 §2 的全称结论。

### P1-5　E3 大概率跑不出来

E3「`chrome://discards` 冻结后恢复」：正在采集麦克风、持有 live WebRTC track 的标签页本身就在冻结 opt-out 名单里，手动 Freeze 按钮对这类标签是否可点，官方没有说明（无法确证）。如果按钮是灰的，这条验收永远执行不了，**自愈分支等于零覆盖就上线**。

**修正**：自愈分支改用可注入的自动化用例覆盖（stub `currentTime`/`state`/`getStats()`，复用 `voice-session.test.mjs:858-891` 现有的 `TestPeer` 和 `AudioContextStub`），真机只做「记录按钮是否可用 + 恢复后看 `call.health`」的辅助观察。

---

## 3. 移动端不变量清单（实施后的回归门槛）

| # | 不变量 | 现有保护 | 受威胁程度 |
| --- | --- | --- | --- |
| 1 | hidden 后发送轨 = 原始麦克风轨（`sender.track === micStream.track`） | `voice-session.test.mjs:870-877`、`952-976`；`webrtc-input-route.test.ts:16-24` | **高** |
| 2 | 回前台且 ctx running 后恢复 processed；陈旧 resume 不能覆盖更新的后台意图 | `991-1015`；`webrtc-input-route.test.ts:26-40` | 中 |
| 3 | `backgroundCallActive` 随换轨翻转，断连复位 false | 写 `415`，复位 `461`/`1492`；断言 `876`/`960`/`966` | **高** |
| 4 | 后台原始轨不发送伴奏，但采集保留、回前台恢复 | `1017-1039`；发信条件 `293`/`411`/`420` | 中 |
| 5 | 可见性切换不重开麦、不重建连接、不解除静音 | `973-975`（requests===1）、`1041-1053`、`1055-1068` | 中 |
| 6 | 诊断不变：hidden 写 `call.input {native:true,result:"applied"}`，失败写 `failed` | 写 `418`/`425`；测 `913-935` | 中 |
| 7 | 静音/零增益在原始轨上仍然静默，且不被可见性事件解除 | `978-989`、`1070-1095`、`1172-1193` | 低 |
| 8 | 移动端 hidden 自动 away、visible 恢复；`keepOnline` 时不发 away | `mobile-away.test.ts:32-43`/`114-127`；接线 `WebClient.vue:2243` | 低（不要复用 new 平台判定替换 740px 口径） |
| 9 | MediaSession：Pause 静音 mic+输出，Play 只恢复接收 | `call-media-session.ts:523-539`；测 `1172-1193` | 低 |
| 10 | 移动端不读写新偏好、不产生 `call.health`；二者仅桌面分支存在 | 计划 §3.3/§3.4 | 中（需平台隔离） |
| 11 | APK 壳可被识别（壳信号必须真实落地） | `bootstrap.ts:3-13`、`android-gateway.ts:74-101`、`src/mobile/index.ts:45` | **高** |

---

## 4. 修正后的改动清单（v4 骨架）

| 文件 | 改动 |
| --- | --- |
| `web/src/services/platform-profile.ts`（新） | `resolvePlatform({ userAgent, platform, maxTouchPoints, host, port, shellFlag, publicConfigMobile })` → `"desktop" \| "mobile" \| "shell"`；**默认失败方向 = mobile**；纯函数可注入 |
| `web/src/composables/useVoiceWebSocket.ts` | ① 平台判定接入（**可注入**）；② `syncAutomaticCallInput` 内部统一门控，覆盖 452 / 596 / 603 三个入口（含 `pagehide` 显式 true）；③ 新增 legacy 覆盖位（会话级），与 585 恢复分支对齐；④ 桌面 hidden→`setMixing(false)`、visible→`setMixing(true)`；⑤ hidden 记 RTP 基线、visible 用 packetsSent/energy 增量校验并落 `call.health`；⑥ 仅桌面分支读写该偏好 |
| `web/src/voice/accompaniment.ts` | 新增 `setMixing(enabled)`（闭包内实现；null 目标 no-op；native 目标不挂流；ended 后不重挂；不调 `onActive`） |
| `web/src/voice/webrtc-transport.ts` / `webrtc-input-route.ts` | **不改**（能力保留） |
| `web/src/services/local-persistence.ts` | `LocalPreferences` 加 `backgroundInput?: "desktop-keep" \| "legacy"` + 版本 + 时间戳；回填 |
| `web/src/components/web-client/AudioSettingsDialog.vue`、`AudioDock.vue` | 新开关（桌面可见）+ 后台状态说明；桌面 keep 链下 `backgroundCallActive` 恒 false 的 UI 语义要写明 |
| `web/src/i18n/web-client.ts` | **五块**（zh/en/de/ru/ja）：修 `backgroundCallHint`/`ProcessingHint` 的桌面描述 + 新增一条健康降级提示 + 设置项标题/说明 |
| `docs/EXPERIMENTAL_BACKGROUND_CALLS.md` | **历史验收记录逐字保留**；行为描述按「现状 / 计划后」分段；保留 APK 未独立验收的声明 |
| `docs/MICROPHONE_DENOISE.md` | 信号链后补桌面后台行为一行；不要覆盖 Android WebView 待测行 |

---

## 5. 修正后的验收表

| 编号 | 场景 | 通过标准 | 可执行性 |
| --- | --- | --- | --- |
| E1 | Windows Chrome/Edge **+ macOS Safari/Chrome + Firefox 桌面**，最小化 60s / 5min / 15min | 第二客户端听感降噪仍在；`packetsSent` **与** `totalSamplesDuration` 持续增长；`ctx.state` 全程 running；无 `call.health` 异常 | 可执行；原 60s 覆盖不到 5min 省电门槛，需加长 |
| E2 | 安卓真机锁屏 1/5/15min | 与今天一致：锁屏能收音；`call.input` 在 hidden 时记录 native 切换 | 可执行（现有路径，不受本计划影响） |
| E3 | 自愈分支 | **自动化注入** `currentTime`/`state`/`getStats()` 驱动，断言 `call.health` 记录 + 提示 + 该会话后续 hidden 走 legacy；真机只观察 Freeze 按钮是否可用 | 原 `chrome://discards` 手动冻结大概率不可执行 |
| E4（新） | iPad（含"请求桌面网站"）、鸿蒙、DeX、微信/QQ 内置浏览器 | 均判为 mobile/shell，锁屏行为与今天一致 | 需真机 UA 清单 |
| E5（新） | 桌面虚拟桌面切换 / 窗口被全屏应用遮挡 | `visibilityState` 可能不变，验证此时不产生误判、不影响音频 | 需真机 |
| E6（新） | 合盖睡眠 30s 后恢复 | 不得触发降级（`call.health` 不应出现 `context-or-track`）；或降级后能自动复测恢复 | 需真机 |

---

## 6. 未能确证的事项（不要当成已知）

1. 本项目组合场景（麦克风采集 + live RTCPeerConnection + 处理链只进 `MediaStreamAudioDestinationNode`）下，Chrome/Edge **是否**会挂起或降权该 AudioContext——无官方结论，只能真机采数据。
2. 当前 macOS Safari 后台/遮挡时 AudioContext 与麦克风的实际行为——WebKit 有历史缺陷，现状未确证。
3. iPadOS 桌面站的真实 `navigator.platform` / `maxTouchPoints` / `userAgentData` 取值，以及 iPad 微信/QQ 内置浏览器 UA 变体。
4. 鸿蒙原生浏览器、Samsung DeX、折叠屏展开态、TBS/X5 WebView 的真实 UA，以及是否带 `; wv)`。
5. `window.location.replace("http://127.0.0.1:3040/")` 重载后 `Capacitor.isNativePlatform()` 是否仍可用。
6. `chrome://discards` 手动 Freeze 对 opted-out 标签的按钮行为。
7. 桌面浏览器与 APK 是否同源部署（决定偏好键是否需要平台命名空间隔离）。

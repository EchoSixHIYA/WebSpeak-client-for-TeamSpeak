# 实施契约（P1+P2，对应 `PLAN_BACKGROUND_DENOISE.md` v4.1）

冻结时间：2026-12-11 · 依据：v4.1 计划 + `E1_BACKGROUND_DENOISE_REPORT.md`
本文件是并行实施的**唯一接口依据**。四个分区各自按本文件编码，不互相等实现；实现细节冲突以本文件为准。

## 1. 硬约束（违反即回滚）

1. 移动/壳分支四处**逐字保持不变**：① `backgrounded()` 对移动端的返回值；② `syncAutomaticCallInput` 内 `setBackgrounded` 的入参与时序；③ `replaceTrack` 目标轨（`webrtc-input-route.ts` 的 `background` 轨）；④ `webrtc-transport.ts:197` 起链 `native` 判定。
2. 测试里现有的移动端断言**一个字都不许改**（9 条，见 §7）。
3. 自愈状态**纯内存**：不写 `localStorage`、不写 `LocalPreferences`、不进 IndexedDB。
4. 平台判定**纯前端**：不新增服务端字段，不改 `src/shared/server-messages.ts`。
5. 不跑 `npm run build`（内存不足）；只允许跑 §8 列出的测试文件。
6. 不改 `web/src/voice/webrtc-transport.ts`、`web/src/voice/webrtc-input-route.ts`、`web/src/voice/call-media-session.ts`。

## 2. 文件所有权（严格互斥）

| 分区 | 独占文件 |
| --- | --- |
| A | `web/src/services/platform-profile.ts`、`web/src/voice/background-health.ts` |
| B | `web/src/composables/useVoiceWebSocket.ts` |
| C | `web/src/voice/accompaniment.ts`、`web/src/services/local-persistence.ts`、`web/src/components/web-client/AudioSettingsDialog.vue`、`web/src/views/WebClient.vue`、`web/src/i18n/web-client.ts` |
| D | `web/test/voice-session.test.mjs`、`web/src/services/platform-profile.test.ts`、`web/src/voice/background-health.test.ts`、`web/src/voice/accompaniment.test.ts` |

需要改别人分区里的文件时：**不要改**，在交付说明里写清楚「哪个文件、哪一行、需要什么」，由主控统一收口。

## 3. 分区 A：`platform-profile.ts`

```ts
export type PlatformProfile = "desktop" | "mobile" | "shell";

export interface PlatformSignals {
  userAgent?: string | null;
  platform?: string | null;
  maxTouchPoints?: number | null;
  locationHost?: string | null;        // 形如 "127.0.0.1:3040" 或 "127.0.0.1"
  capacitorNative?: boolean | null;
  publicConfigMobile?: boolean | null;
  userAgentDataMobile?: boolean | null;
}

export function resolvePlatform(signals: PlatformSignals): PlatformProfile;
export function readPlatformSignals(): PlatformSignals;   // 读 navigator/location，允许不纯
```

判定顺序（短路）：

| # | 条件 | 结果 |
| --- | --- | --- |
| 1 | `locationHost` 的主机部分是 `127.0.0.1` 且端口是 `3040`；或 `capacitorNative === true`；或 `publicConfigMobile === true`；或 `userAgent` 含 `; wv)` | `shell` |
| 2 | `userAgent` 匹配 `/Android\|iPhone\|iPad\|iPod\|CriOS\|FxiOS\|EdgiOS\|Mobile\|HarmonyOS\|OpenHarmony/i` | `mobile` |
| 3 | `platform === "MacIntel"` 且 `maxTouchPoints >= 1` | `mobile` |
| 4 | `userAgentDataMobile === true`；或 `platform ∈ {iPhone, iPad, Android, Linux armv7l, Linux aarch64}` | `mobile` |
| 5 | `userAgent` 匹配 `/Windows NT\|CrOS\|X11; Linux (x86_64\|i686)/` | `desktop` |
| 6 | 其他（含任何字段缺失） | `mobile`（兜底） |

禁止：`maxTouchPoints` 单独作为 mobile 依据；用 `isMobileViewport`（740px）替代本判定。

## 4. 分区 A：`background-health.ts`

```ts
export type BackgroundHealthReason = "healthy" | "context-or-track" | "no-rtp" | "no-samples";

export interface MediaCounters {
  packetsSent: number | null;            // 仅 outbound-rtp
  bytesSent: number | null;              // 仅 outbound-rtp
  totalSamplesDuration: number | null;   // 仅 media-source
  totalAudioEnergy: number | null;       // 仅 media-source
}

export interface BackgroundHealthInput {
  before: MediaCounters;
  after: MediaCounters;
  contextState?: string | null;
  trackState?: string | null;
  trackMuted?: boolean | null;
  wallMs?: number | null;
}

export interface BackgroundHealthReport {
  reason: BackgroundHealthReason;
  degrade: boolean;
  networkSuspect: boolean;
  delta: MediaCounters;
  wallMs: number | null;
}

export function summarizeStats(entries: Iterable<Record<string, unknown>>): MediaCounters;
export function evaluateBackgroundHealth(input: BackgroundHealthInput): BackgroundHealthReport;
```

`summarizeStats` 字段归属（E1 实测结论，不可交叉读取）：只处理 `(kind ?? mediaType) === "audio"` 的条目；`type === "outbound-rtp"` → `packetsSent`/`bytesSent`；`type === "media-source"` → `totalSamplesDuration`/`totalAudioEnergy`。缺失即 `null`，不臆造 0。

`evaluateBackgroundHealth` 判定：

| 条件 | reason | degrade | networkSuspect |
| --- | --- | --- | --- |
| `contextState !== "running"` 或 `trackState !== "live"` 或 `trackMuted === true` | `context-or-track` | **true** | false |
| 上下文字段缺失（`contextState`/`trackState` 为 null） | `healthy` | false | false |
| `ΔpacketsSent` 任一侧为 null | `healthy`（fail-open，不误降级） | false | false |
| `ΔpacketsSent === 0` | `no-rtp` | false | **true** |
| `ΔpacketsSent > 0` 且 `ΔtotalSamplesDuration` 可得且 `=== 0` | `no-samples` | false | false |
| 其他 | `healthy` | false | false |

## 5. 分区 B：`useVoiceWebSocket.ts`

新增对外字段（供 C 的设置项使用）：

```ts
accompanimentWhileHidden: Ref<boolean>   // 默认 false = 最小化时停发伴奏
```

内部新增（**不导出、不落盘**）：

```ts
let forceLegacyInput = false;            // 会话级 legacy 覆盖位；回前台复测 healthy 时置回 false
let backgroundBaseline: { rtp: MediaCounters; atMs: number } | null = null;
let backgroundStallNoticeShown = false;  // 提示只出一次
```

`backgrounded()` 回调改为：

```ts
backgrounded: () => (platform === "desktop" ? false : document.visibilityState !== "visible")
```
`platform` 在 composable 内用 `resolvePlatform(readPlatformSignals())` 取一次（可注入以便测试，注入方式自定但要能测）。

`syncAutomaticCallInput(hidden)` 三段结构（**门控在函数内部**，三个入口 `:452` / `:596` / `:603` 全部走它）：

1. 前置守卫原样保留（未连接 / 无 `backgroundCallAvailable` / 无 peer → return）。
2. `platform !== "desktop" || forceLegacyInput` → **今天的分支原样执行**（580/585/589 不动）。
3. 桌面且未降级：
   - `hidden` 为真 → **不调用** `setBackgrounded(true)`；取基线 `backgroundBaseline`；按 `accompanimentWhileHidden` 决定 `setMixing(false)`（默认关 → 停混）并 `sendCmd("setAccompanimentActive", { active: false })`。
   - `hidden` 为假 → **不调用** `setBackgrounded(false)`；用 `backgroundBaseline` + 当前 `getStats()` 调一次 `evaluateBackgroundHealth`；`degrade === true` 时置 `forceLegacyInput = true`、记 `call.health`、首次弹一次提示；`healthy` 时清 `forceLegacyInput`；随后 `setMixing(true)`。

`call.health` 记录字段（`sessionTrace.record`）：`reason`、`degrade`、`networkSuspect`、`packetsSent`、`bytesSent`、`samplesDuration`、`audioEnergy`、`wallMs`、`contextState`。仅在桌面分支产生。

提示：复用现有 `setAudioNotice`，notice code 固定为 `BACKGROUND_PROCESSING_STALLED`，文案 key `backgroundProcessingStalled`，**每会话最多一次**。

## 6. 分区 C

`accompaniment.ts` 新增：

```ts
setMixing(enabled: boolean): boolean   // 返回是否真的作用在 Web Audio 图上
```

- 闭包内实现（`current` 不外泄）；`enabled=false` → `target.setAccompaniment(null)`，`true` → `target.setAccompaniment(current.stream)`。
- 无 `current`、`current.disposed`、`getTarget()` 为 null → 返回 `false`（no-op）。
- 目标是 native 输入（`setAccompaniment` 抛 `NotSupportedError`）→ 捕获并返回 `false`，**不得抛出**。
- 采集已 ended（`current === null`）→ 返回 `false`，**不得**用旧 stream 重挂；"伴奏已停"由既有 `ended → stop() → onActive(false)` 传达。
- 不调用 `onActive`。

`local-persistence.ts`：`LocalPreferences` 增加 `accompanimentWhileHidden?: boolean`（默认 `false`），仅此一个字段。

`AudioSettingsDialog.vue`：设置项 label key `accompanimentWhileHidden`、hint key `accompanimentWhileHiddenHint`；开关双向绑定到 composable 的 `accompanimentWhileHidden`；仅桌面显示。`WebClient.vue` 只负责把该 ref 传进 `audioDockState` / 组件 model。

i18n 五个块（zh `:4` / en `:463` / de `:924` / ru `:1375` / ja `:1621`）**新增同名 key**：

| key | 说明 |
| --- | --- |
| `accompanimentWhileHidden` | 设置项标题 |
| `accompanimentWhileHiddenHint` | 设置项说明：默认关闭；打开后最小化期间伴奏继续送出 |
| `backgroundProcessingStalled` | 一次提示：后台音频处理未运行，已切回系统原始输入 |

同时**改写**现有 `backgroundCallHint` / `backgroundCallProcessingHint`（五块各一份：`372-376` / `831-835` / `1283-1287` / `1483-1487` / `1729-1733`）：原文案断言"后台一定切到原始麦克风音轨"，在桌面场景已成为假话，改成按平台表述（移动/壳：切原始轨；桌面：保持处理链，异常时才切回）。

## 7. 分区 D：测试

测试桩（`voice-session.test.mjs:285-289`）补 `userAgent` / `platform` / `maxTouchPoints`，并提供一个显式切换平台的 helper（名自定），默认值必须让**现有 9 条移动用例行为不变**。

**9 条断言原样保留、只做平台参数化**：`870` / `952` / `978` / `991` / `1017` / `1041` / `1070` / `1085` / `1097`。
**4 条跑真实路径不改写**：`893` / `913` / `1055` / `1115`。

新增桌面用例（至少）：hidden 后 `peer.sender.track` 仍为 processed 且 `backgroundCallActive === false`；三个入口（`onReady` 时已 hidden、`pagehide`、`resumeVisibleCall`）各自不换轨；伴奏默认停发 + 偏好打开时保持；`context-or-track` 触发降级并只提示一次；`no-rtp` 不降级；自愈后无落盘写入。

新增三个测试文件：`platform-profile.test.ts`（§3 全部分支，含 iPad 桌面 UA、鸿蒙、`127.0.0.1:3040` 优先于 UA、缺失输入 → mobile）、`background-health.test.ts`（§4 六种判定 + 字段归属不可交叉 + null fail-open）、`accompaniment.test.ts`（§6 三条守卫）。

## 8. 允许执行的验证命令

```
node --import tsx --test web/src/services/platform-profile.test.ts
node --import tsx --test web/src/voice/background-health.test.ts
node --import tsx --test web/src/voice/accompaniment.test.ts
node --import tsx --test web/test/voice-session.test.mjs
npx vue-tsc --noEmit          # 仅在主控收口时执行，分区内不要跑
```

不要跑 `npm run build`、不要跑全量 `npm test`。

## 9. 收口裁定与执行结果（实施后补记）

契约外的两处扩展，主控裁定**保留**：

1. §3 平台判定表原第 5 行只覆盖 Windows / CrOS / X11 桌面 UA，A 补了 `platform === "MacIntel" && maxTouchPoints === 0 → desktop`（`platform-profile.ts` 约 116–118 行）。依据是计划 §3.1 与 §7 要求纯 MacIntel 无触摸的 macOS Safari 走桌面分支；iPadOS 因 `maxTouchPoints > 1` 仍落移动。此分支已被 `platform-profile.test.ts` 覆盖。
2. C 给 `AudioSettingsDialog.vue` 新增必填 prop `platform: PlatformProfile`（:338），由 `WebClient.vue:1183` 的 `platformProfile` computed 传入。未采用"在组件内重新读平台信号"的写法，避免与 composable 的判定口径分叉。

收口时修正的一处缺陷：`AudioSettingsDialog.vue:41` 模板里写了 `accompanimentWhileHidden.value`，Vue 模板对 ref 自动解包后再取 `.value` 触发 `TS2551`；已改为 `:checked="accompanimentWhileHidden"`（脚本内 :387 的赋值仍为 `.value`，正确）。

验证结果（`D:\webspeak`，未跑 build）：

| 命令 | 结果 |
| --- | --- |
| `node --import tsx --test web/src/services/platform-profile.test.ts` | 26 pass / 0 fail |
| `node --import tsx --test web/src/voice/background-health.test.ts` | 12 pass / 0 fail |
| `node --import tsx --test web/src/voice/accompaniment.test.ts` | 7 pass / 0 fail |
| `node --import tsx --test web/test/voice-session.test.mjs` | 191 pass / 0 fail（182 存量 + 9 新增桌面） |
| `cd web && npx vue-tsc --noEmit` | exit 0，无错误 |

`BACKGROUND_PROCESSING_STALLED` 的展示文案由 `useWebClientI18n.ts:277–282` 补齐（en/de/ru/ja 四语），`WebClient.vue:597` 用 `voiceState.audioNoticeCode` 查表，key 与 `useVoiceWebSocket.ts:640` 的 code 一致。

收口补修（第二轮回填风险后落地）：

- `readPlatformSignals(overrides?)` 现在接受 `{ publicConfigMobile }` 覆盖，不再固定 null；`WebClient.vue` 的调用点合并 `/api/public-config` 的 `mobileMode`。非布尔值仍被忽略（`platform-profile.ts` 里 `typeof === "boolean"` 守卫），纯函数判定方向与兜底（`→ mobile`）未动。
- `AudioSettingsDialog` 的 `platform` 改为可选 prop + `withDefaults(…, { platform: "mobile" })`，漏传时走安全侧且不再有 prop 警告。
- `platformProfile` 从 `computed` 改为 `shallowRef` + 只监听 `mobileMode` 的 `watch`，信号静态时不重跑 `resolvePlatform`。
- 五语言静态核对：`web-client.ts` 五块各 470 key、集合完全相同、无重复 key；`backgroundCallHint`/`backgroundCallProcessingHint`/`accompanimentWhileHidden`/`accompanimentWhileHiddenHint`/`backgroundProcessingStalled` 五语占位符一致（均无插值）；`useWebClientI18n.ts` 的 `BACKGROUND_PROCESSING_STALLED` 四语无插值、`AUDIO_ENCODER_UNAVAILABLE` 四语均含 `${normalizedCode}`。



# 皮肤系统（`.wskin`）完整开发规格与示例参考

本页完整整合 `docs/SKIN_DEVELOPMENT.md`（1027 行全量规格）、仓库内全部 6 套官方示例说明以及 `webspeak-skin-development` Agent Skill 的交付规范。

## 1. 核心原则与包结构

`.wskin` 是标准 ZIP 压缩包，所有样式、文案、布局、图片、字体与有界 Wasm 逻辑均随包分发，**不修改 WebSpeak 核心前后端代码**，也**不涉及 `/admin/**` 管理后台**（管理台始终使用宿主固定样式）。

```text
manifest.json                   # 必需：身份、版本、schemaVersion 与入口
skin.css                        # 必需：皮肤样式（自动隔离在皮肤根作用域）
content.json                    # 可选：首页内容与多语言文案覆盖
layout.json                     # v2 必需 / v3-v4 可选：作者默认组件布局
components.json                 # v3 可选：声明式组件或完整页面 surface
chrome.json                     # v3/v4 可选：宿主装饰显隐、位图图标覆盖与恢复控件停靠
theme.json                      # v3/v4 可选：受限语义主题令牌
assets/                         # 包内图片（PNG/JPG/WebP/AVIF/GIF，禁 SVG）与 WOFF2 字体
plugins.json                    # v4 必需：插件清单（1–64 项）
plugins/<id>/index.wasm         # v4 有界 Wasm 入口（.js 仍仅校验缓存不执行）
plugins/<id>/style.css          # v4 可选：插件样式
plugins/<id>/assets/            # v4 插件专属本地素材
```

- 所有路径使用 `/`、区分大小写、相对包根；禁止外部 URL、绝对路径、符号链接或未声明的 `README.md`。
- **工作区接口 v1**：v3/v4 皮肤可在 `manifest.json` 声明 `"workspace": { "apiVersion": 1, "mode": "persistent" }`（主动断开或刷新后仍留在工作区，配合 `voice.connection-status` 与 `voice.connect`），以及 `"stage": "tabs"` 启用共享窗口标签。

### 分栏工作区与紧凑表单

v3/v4 皮肤可在 `manifest.json` 中使用以下配置。`layout` 需要 `stage` 设为 `tabs`。`joinForm` 可单独启用。省略这两个字段即可保留原布局。请先确认目标客户端支持新字段。

```json
{ "workspace": { "apiVersion": 1, "stage": "tabs", "layout": "split", "joinForm": "compact" } }
```

### `manifest.json` 核心规则

- `id`：最多 80 字符（小写字母、数字、`.`、`-`），禁止 `builtin.` 前缀，禁止占用受保护 ID（`builtin.light`、`builtin.dark`、`builtin.pro-light`、`builtin.pro-dark`、`community.illusia-voice`、`community.kaak-voice`、`community.ts3-classic-console`）。
- 必填：`schemaVersion`（`1` / `2` / `3` / `4`）、`id`、`name`、`author`、`license`、`version`、`minAppVersion`、`entry`；v2 固定 `packageType: "layout-skin"`，v3/v4 固定 `packageType: "open-skin"`。
- 版本要求参考：`voice.plugin-launcher` 需 `≥ 0.3.2`；`chrome.json` 的 `mode: "toolbar"` 与 `voice.plugin-rail` 需 `≥ 0.3.4-dev`；`theme.json` 与 `voice.stage` / `voice.stage-tabs` / `voice.stage-content` 需 `≥ 0.3.6`。

## 2. 四代 Schema 演进与硬性上限

| Schema | 能力定位 | CSS 规则边界 | 关键结构上限 |
| --- | --- | --- | --- |
| **v1** | 纯视觉与美术素材 | 仅视觉属性；禁止改布局、定位、尺寸、显示与交互区域 | ZIP ≤ 20 MiB，解压 ≤ 50 MiB，文件 ≤ 128 |
| **v2** | v1 + 声明式 `layout.json` | 同 v1；布局偏移/尺寸/显隐/`order`（`-100..100`）只走 `layout.json`（按 `desktop`/`tablet`/`mobile`） | 不可隐藏 `home.security-note`、连接状态等可信 UI |
| **v3** | 开放皮肤（`components.json`） | 允许公开页面完整 CSS 排版与响应式查询；受保护控件禁隐藏/移出/禁用 | `components.json` ≤ 256 KiB；schema v3 上限 128 组件 / 2048 节点 / 32 层 / 250 重复行 / 8192 实际渲染节点 / 64 本地状态与动作 |
| **v4** | v3 + `plugins.json` 有界 Wasm | 同 v3 + 插件独立隔离 CSS（单份 ≤ 512 KiB） | 1–64 插件；单 Wasm ≤ 256 KiB；单份数据投影 ≤ 48 KiB；单 UI 输出 ≤ 256 KiB；每页并发最多 2 Wasm Worker / 64 队列；**JS 不执行** |

### `theme.json` 语义令牌（v3 / v4）

支持 `color`（`canvas`、`surface`、`surfaceRaised`、`field`、`textPrimary`、`textSecondary`、`textTertiary`、`border`、`borderStrong`、`accent`、`accentHover`、`onAccent`、`accentSoft`、`success`、`warning`、`danger`、`info`）、`dimension`（`radiusControl`、`radiusCard`、`radiusOverlay`、`spaceBase`）与 `fontFamily`，由宿主自动编译并同时映射到新语义变量与历史别名。

### 常用公开宿主控件（v3 `components.json`）

- **首页控件**：`home.connection-form`、`home.connection-status`、`home.visitor-count`、`home.server-announcement`、`home.social-links`（支持 `options.communityLinks: false`）、`home.identity-provider`、`app.skin-switcher`、`app.language-switcher`。
- **语音页控件**：`voice.channel-panel`、`voice.channel-tree`（支持 `layout: "server-sidebar"`、`options.memberActions`、`options.memberDragDrop` 与 TS 频道分隔栏 `voice.channel-spacer`）、`voice.member-cards`（支持 `options.memberActions`、`options.screenShare`）、`voice.chat-panel`、`voice.audio-controls`、`voice.screen-share-player`、`voice.screen-share-start`（必须在可信点击内启动采集）、`voice.whisper-controls`、`voice.performance-panel`、`voice.connection-controls`、`voice.disconnect-control`、`voice.server-header`、`voice.server-banner`、`voice.server-switcher`。
- **插件与中央舞台控件**：`voice.plugin-launcher`（`options.pluginPresentation`: `dialog` / `drawer-below` / `drawer-side`）、`voice.plugin-rail`（停靠固定插件轨道）、组合舞台 `voice.stage` 或分离式 `voice.stage-tabs` + `voice.stage-content`（同一语音 surface 仅挂一套舞台，切勿与 `voice.screen-share-player` 同时挂载）。

## 3. 数据权限、本地偏好存储与宿主动作

服务端地址、密码、身份密钥、Cookie、私聊内容、原始音频与屏幕流**永不进入皮肤数据**。所有权限按皮肤/插件版本、页面与摘要绑定：

| 权限 | 公开内容 |
| --- | --- |
| `session.status.read` | 连接状态、频道与脱敏显示名（`serverLabel` 会过滤 IP/域名形态） |
| `session.channels.read` | 频道树、人数、`maxClients`、`displayName` / `isSpacer` / `spacerAlignment` / `spacerStyle` |
| `session.members.read` | 成员名、频道、说话/静音/离开、`screenSharing` / `screenShareStreamId` |
| `session.memberAvatars.read` | 允许可信控件在宿主内显示缓存头像（字节与 URL 不暴露给皮肤） |
| `chat.channel.read` / `chat.channel.send` | 当前公开文字频道消息读取与发送（不含私聊） |
| `favorites.read` / `servers.quickList.read` | 收藏/最近列表名称与不透明本地令牌（配合 `favorites.switch` / `servers.quickList.switch`） |
| `audio.status.read` / `audio.noise.control` / `audio.microphone.control` / `audio.output.control` | 静音、降噪、伴奏与音量控制 |
| `voice.whisper.status.read` / `voice.screenShare.status.read` / `voice.screenShare.read` / `voice.screenShare.control` | 耳语与屏幕共享状态、观看与控制 |
| `session.channel.join` / `session.invite.copy` / `voice.connect` / `voice.disconnect` | 切频道、打开限时邀请对话框（1–43200 分钟）、连接与断开 |
| `member.volume.control` / `ui.toast.show` / `diagnostics.export` | 本机调整他人音量、发纯文本 Toast、触发脱敏诊断导出 |
| `ui.surface.replace` / `ui.input.read` | 整页替换权限 / 读取皮肤自有输入框内容（密码/文件/隐藏输入始终拒绝） |
| `plugin.storage.local` | 隔离的小型界面偏好存储（每插件命名空间上限 64 键、单值 4 KiB、总计 16 KiB） |

v4 Wasm 本地偏好 KV ABI：同步函数 `storage_get` / `storage_set` / `storage_delete` 在任务内基于已提交快照读写，任务正常结束后批量原子提交（`ui-state:` 保留给声明式组件，禁止 Wasm 读写）。

## 4. 宿主外壳主题化、受保护控件与 `chrome.json`

### 闭合 Shadow DOM 与不可绕过的恢复路径

- `host.recovery`（恢复入口）、`app.skin-load-recovery`（加载失败横幅）与授权对话框渲染在**闭合 Shadow DOM + 顶层（`popover="manual"` / `<dialog>.showModal()`）**中，任何 `z-index: 2147483647` 或 `:root ~ *` 兄弟选择器都无法命中或遮挡。
- 随时按 **`Ctrl+Alt+Shift+R`**（macOS `⌘+⌥+⇧+R`，捕获阶段按物理键 `KeyR` 判定）可直接将完整恢复胶囊召唤到顶层并切回内置皮肤。
- 浮动态恢复胶囊内置运行时避让算法：自动避开可见交互控件、看穿 Toast 提示条并计入刘海屏安全区。

### `chrome.json` 完整配置（上限 32 KiB）

```json
{
  "schemaVersion": 1,
  "visibleParts": ["host.watermark", "host.hint", "host.voice-status-decoration"],
  "hiddenParts": ["home.footer.decoration"],
  "icons": {
    "language.trigger": "assets/icons/language.png",
    "skin.trigger": "assets/icons/skin.png",
    "host.plugins.launcher": "assets/icons/apps.png"
  },
  "slots": {
    "host.recovery": {
      "mode": "toolbar",
      "appearance": "icon",
      "anchor": ["home.header", "voice.header"],
      "align": "end"
    }
  }
}
```

- **`visibleParts` / `hiddenParts`**：仅允许操作装饰部件白名单（如 `host.watermark`、`host.hint`、`host.voice-status-decoration`、`host.plugins.launcher`、`home.footer.decoration`、`home.features`、`voice.activity.artwork` 等共 28 项）；30 个受保护控件严禁隐藏。网关还支持环境变量 `WEBSPEAK_HOST_CHROME_HIDDEN_PARTS` 设置实例级默认隐藏。
- **`icons`**：最多 16 项，覆盖 `host.plugins.launcher`、`language.trigger`、`skin.trigger`、`home.toolbar.settings`、`voice.performance` 五个图标槽，仅接受 `assets/icons/<name>` 位图（单张 ≤ 64 KiB、总计 ≤ 512 KiB，禁 SVG）。
- **`slots`**：支持整组 `host.recovery`（`capsule` 或 `toolbar`）或互斥的独立键 `host.recovery.built-in` + `host.recovery.library`（仅 `toolbar`）；`anchor` 可传 1–8 个候选部件名数组按页匹配；`mode: "toolbar"` 支持 `appearance: "label" | "icon" | "icon-and-label"` 并自动对普通 `host.plugins.launcher` 去重；锚点失效立即回退完整浮动胶囊。
- **受保护控件换肤令牌**：
  - 全局回退 `--skin-host-{accent,background,foreground,border,radius,font,size}`，可分别用 `--skin-recovery-*`、`--skin-permission-*`、`--skin-load-recovery-*` 覆盖；toolbar 模式另有 `--skin-recovery-toolbar-*` / `--skin-host-toolbar-*`（含 `hover-background`、`hover-border`、`surface`、`font-size`、`padding`、`height`、`shadow`、`gap`、`icon-size`）。
  - 宿主按 WCAG 自动检验对比度（正文 ≥ 4.5、强调/边框 ≥ 3.0）并禁用皮肤 `@font-face` 字形以防空白字欺骗，不达标自动整体回退宿主默认配色。

## 5. 包体积限额与本地编辑器

| 限额项 | 上限 | 限额项 | 上限 |
| --- | ---: | --- | ---: |
| `.wskin` ZIP | `20 MiB` | 单张图片（含预览） | `16 MiB` |
| 解压总大小 | `50 MiB` | 单个 WOFF2 字体 | `4 MiB` |
| ZIP 文件条目数 | `128` | 单份 CSS 文件 | `512 KiB` |
| `content.json` / `components.json` / `plugins.json` | `256 KiB` | 每实例皮肤数 / 总存储 | `50` 个 / `200 MiB` |

- 公开页在同浏览器登录 `/admin` 后可打开本地布局与组件结构编辑器，修改仅存本地覆盖且复用同一套 schema 校验，不改写原始皮肤包。

## 6. 官方示例皮肤对照表

仓库 `docs/examples/` 提供了可直接参考和重建的示例。

| 示例皮肤 | 协议与最低版本 | 核心演示能力 | 重建命令 |
| --- | --- | --- | --- |
| **日间模式Pro / 夜间模式Pro** | 内置（`builtin.pro-light` / `builtin.pro-dark`） | 桌面双侧调宽、聊天与语音互换、移动端切服 | `web/src/styles/pro-ui.css` |
| **Classic (`ts3-classic-console`)** | v3 / 内置官方皮肤 | 经典浅色风格、顶栏 `mode: "toolbar"` 恢复按钮、`drawer-below` 应用库与 `voice.plugin-rail` | `npm run skin:classic:build` |
| **ILLUSIA Voice** | v3 / 内置官方皮肤 | 轻透玻璃美术、本地吉祥物素材、频道状态卡与屏幕共享播放器黑边适配 | `npm run skin:illusia:build` |
| **KAAK Voice** | v3 / 内置示例皮肤 | 左侧 86px 服务器栏 + 290px 频道树 + 中央宽幅成员舞台 + 右侧可折聊天 + 绿色主题 | `npm run skin:kaak:build` |
| **Stage Surface** | v3 (`≥ 0.3.6`) | `theme.json` + 分离式 `voice.stage-tabs` 与 `voice.stage-content` 三栏舞台 | `npm run skin:stage:build` |
| **Host Chrome Toolbar** | v3 (`≥ 0.3.4-dev.0`) | 最小 `chrome.json` `mode: "toolbar"` + `appearance: "icon"` + 锚点候选与胶囊回退验证 | `npm run skin:host-chrome:build` |
| **Discord Voice** | v3 (`≥ 0.3.2`) | 社区独立分发标杆（`Huddle-Up-Forge/webspeak-skin-discord-voice`） | `node web/scripts/build-discord-voice-skin.mjs` |
| **Open Voice Surface / Harbor Voice** | v3 | 完整声明式页面脚手架与纯组件 surface 格式验证样例 | `npm run skin:open-voice:build` / `skin:harbor:build` |

## 7. 发布到皮肤商店与 Agent Skill 流程

1. 在独立公开 GitHub 仓库完成开发打包，分别用 WebSpeak 客户端和服务端导入器验证 `.wskin`（测试桌面/窄屏、5 种语言、暗色/对比度、键盘焦点、`prefers-reduced-motion` 及 `Ctrl+Alt+Shift+R` 恢复）。
2. 提交并推送 `.wskin`，计算原始字节 **64 位小写 SHA-256**，在默认分支根目录提交 `skin.json`（含 `schemaVersion: 1`、`id`、`name`、`version`、`author`、`license`、`description`、`minAppVersion` 及 `package: { ref, path, sha256 }`，其中 `ref` 固定为不可变 tag 或 40 位提交 SHA）。
3. 首次上架向 [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) 的 `index.json` 新增 `{ id, repository }` 提 PR；后续更新只需在自身仓库更新 `skin.json`。使用仓库内 `.agents/skills/webspeak-skin-development/SKILL.md` 可让 Coding Agent 自动走完校验与收录 PR 流程。

# 皮肤开发参考

本页介绍 `.wskin` 的文件结构、工作区选项和发布检查。第一次使用皮肤，请先看[选择和管理皮肤](/extensions/skins)。

[开发指南](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/SKIN_DEVELOPMENT.md) · [Pro 源码与构建命令]([两款 Pro 皮肤](/extensions/skins)更新到 1.0.2，排在选择器最上方。保留原皮肤 ID、个人选择和实例默认值。) · [Agent Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md)

## 核心原则与包结构 {#_1-核心原则与包结构}

`.wskin` 是 ZIP 文件。将 `manifest.json` 和入口样式表直接放在归档根目录。包内的样式只用于公开页面，管理控制台保持原样。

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

在 v3 或 v4 清单的 `workspace` 中设置 `"mode": "persistent"`，可让用户断开或刷新后留在工作区。提供 `voice.connection-status` 和 `voice.connect`，方便查看连接状态并重新加入。

### 从清单到第一个皮肤包 {#workspace}

把下列内容保存为 `manifest.json`，并在同一目录创建 `skin.css`。示例使用独立 ID，复用 [Pro 的工作区配置](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/examples/modern)。

```json
{
  "schemaVersion": 3,
  "packageType": "open-skin",
  "id": "sample.workspace",
  "name": "Sample Workspace",
  "version": "1.0.0",
  "minAppVersion": "0.3.8",
  "author": "Example",
  "license": "MIT",
  "entry": "skin.css",
  "workspace": {
    "apiVersion": 1,
    "stage": "tabs",
    "layout": "split",
    "joinForm": "compact"
  }
}
```

```css
:root [data-ws-part="home.join-card"] {
  border-radius: 20px;
}

[data-ws-part="host.plugins.stage"] {
  border-radius: 0 0 17px 17px;
}
```

`layout: "split"` 要求 `stage: "tabs"`。`joinForm: "compact"` 可以单独使用。视口宽度不超过 740 CSS 像素时，分栏会切换为移动导航。

将这两个文件压缩到 ZIP 根目录，文件名改为 `sample-workspace.wskin`。在测试实例的 `/admin/skins` 上传并启用，再回到首页切换皮肤。正式发布前请更换示例 ID、作者和许可证。

### 首次加载与停靠窗口 {#startup}

[尚未发布](/guide/changelog#unreleased) · [06cc76e](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/commit/06cc76ed2c8e286345a5fbc1fa776dd925fcf25c)

**首次加载。** WebSpeak 构建前端时，先校验发行包中登记的纯样式皮肤，再按包生成独立文件。浏览器会预加载可能用到的文件。如果文件不可用，仍会尝试读取已安装的包或下载 `.wskin`。第三方作者只需分发 `.wskin`，无需生成额外文件。

**停靠窗口。** 给 `[data-ws-part="host.plugins.stage"]` 设置 `border-radius`，宿主会把实际圆角同步到插件窗口和 `iframe`。浮窗保持原样。若右侧栏紧贴窗口，可只给左下角设置圆角。

**验证。** 禁用缓存，在慢速网络下分别用两种 Pro 皮肤加载首页和演示页。再用新的浏览器配置文件验证实例默认皮肤。首个可见的连接表单应当已经使用目标配色。

关闭浏览器缓存，分别在宽度 740 和 741 像素下刷新首页。进入房间，打开插件，切换聊天标签并收起、展开右栏。检查插件内容是否保留、圆角是否贴合，以及应用库是否始终可达。

### `manifest.json` 核心规则

- `id`：最多 80 字符（小写字母、数字、`.`、`-`），禁止 `builtin.` 前缀，禁止占用受保护 ID（`builtin.light`、`builtin.dark`、`community.illusia-voice`、`community.kaak-voice`、`community.ts3-classic-console`、`official.modern-light`、`official.modern-dark`）。
- 必填：`schemaVersion`（`1` / `2` / `3` / `4`）、`id`、`name`、`author`、`license`、`version`、`minAppVersion`、`entry`；v2 固定 `packageType: "layout-skin"`，v3/v4 固定 `packageType: "open-skin"`。
- 版本要求参考：`voice.plugin-launcher` 需 `≥ 0.3.2`；`chrome.json` 的 `mode: "toolbar"` 与 `voice.plugin-rail` 需 `≥ 0.3.4-dev`；`theme.json` 与 `voice.stage` / `voice.stage-tabs` / `voice.stage-content` 需 `≥ 0.3.6`。

## 清单版本与资源限制 {#_2-四代-schema-演进与硬性上限}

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

## 数据权限、本地偏好存储与宿主动作 {#_3-数据权限、本地偏好存储与宿主动作}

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

## 宿主外壳主题化、受保护控件与 `chrome.json` {#_4-宿主外壳主题化、受保护控件与-chrome-json}

### 闭合 Shadow DOM 与不可绕过的恢复路径

- WebSpeak 将恢复入口（`host.recovery`）、加载失败提示（`app.skin-load-recovery`）和授权对话框放在封闭的 Shadow DOM 中。它们通过 `popover="manual"` 或 `showModal()` 显示在浏览器顶层，页面内的 `z-index` 不会覆盖这些控件。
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

## 包体积限额与本地编辑器 {#_5-包体积限额与本地编辑器}

| 限额项 | 上限 | 限额项 | 上限 |
| --- | ---: | --- | ---: |
| `.wskin` ZIP | `20 MiB` | 单张图片（含预览） | `16 MiB` |
| 解压总大小 | `50 MiB` | 单个 WOFF2 字体 | `4 MiB` |
| ZIP 文件条目数 | `128` | 单份 CSS 文件 | `512 KiB` |
| `content.json` / `components.json` / `plugins.json` | `256 KiB` | 每实例皮肤数 / 总存储 | `50` 个 / `200 MiB` |

- 公开页在同浏览器登录 `/admin` 后可打开本地布局与组件结构编辑器，修改仅存本地覆盖且复用同一套 schema 校验，不改写原始皮肤包。

## 官方示例皮肤对照表 {#_6-官方示例皮肤对照表}

仓库 `docs/examples/` 提供了可直接参考和重建的示例。

| 示例皮肤 | 协议与最低版本 | 核心演示能力 | 重建命令 |
| --- | --- | --- | --- |
| **日间模式Pro / 夜间模式Pro** | v3 (`≥ 0.3.8`) | 桌面双侧调宽、聊天与语音互换、移动端切服 | `npm run skin:modern:build` |
| **Classic (`ts3-classic-console`)** | v3 / 内置官方皮肤 | 经典浅色风格、顶栏 `mode: "toolbar"` 恢复按钮、`drawer-below` 应用库与 `voice.plugin-rail` | `npm run skin:classic:build` |
| **ILLUSIA Voice** | v3 / 内置官方皮肤 | 轻透玻璃美术、本地吉祥物素材、频道状态卡与屏幕共享播放器黑边适配 | `npm run skin:illusia:build` |
| **KAAK Voice** | v3 / 内置示例皮肤 | 左侧 86px 服务器栏 + 290px 频道树 + 中央宽幅成员舞台 + 右侧可折聊天 + 绿色主题 | `npm run skin:kaak:build` |
| **Stage Surface** | v3 (`≥ 0.3.6`) | `theme.json` + 分离式 `voice.stage-tabs` 与 `voice.stage-content` 三栏舞台 | `npm run skin:stage:build` |
| **Host Chrome Toolbar** | v3 (`≥ 0.3.4-dev.0`) | 最小 `chrome.json` `mode: "toolbar"` + `appearance: "icon"` + 锚点候选与胶囊回退验证 | `npm run skin:host-chrome:build` |
| **Discord Voice** | v3 (`≥ 0.3.2`) | 社区独立分发示例（`Huddle-Up-Forge/webspeak-skin-discord-voice`） | `node web/scripts/build-discord-voice-skin.mjs` |
| **Open Voice Surface / Harbor Voice** | v3 | 完整声明式页面脚手架与纯组件 surface 格式验证样例 | `npm run skin:open-voice:build` / `npm run skin:harbor:build` |

## 发布到皮肤商店与 Agent Skill 流程 {#_7-发布到皮肤商店与-agent-skill-流程}

1. 在独立公开 GitHub 仓库完成开发打包，分别用 WebSpeak 客户端和服务端导入器验证 `.wskin`（测试桌面/窄屏、5 种语言、暗色/对比度、键盘焦点、`prefers-reduced-motion` 及 `Ctrl+Alt+Shift+R` 恢复）。
2. 将最终的包推送到仓库。对整个包文件计算 SHA-256，把结果以 64 个小写十六进制字符写入 `package.sha256`。在默认分支根目录发布 `skin.json`。将 `ref` 固定为发布标签或包含该包的 40 字符提交 ID。
   - 清单字段 · `schemaVersion: 1`, `id`, `name`, `version`, `author`, `license`, `description`, `minAppVersion`, `package: { ref, path, sha256 }`
3. 首次上架向 [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) 的 `index.json` 新增 `{ id, repository }` 提 PR；后续更新只需在自身仓库更新 `skin.json`。使用仓库内 `.agents/skills/webspeak-skin-development/SKILL.md` 可让 Coding Agent 自动走完校验与收录 PR 流程。

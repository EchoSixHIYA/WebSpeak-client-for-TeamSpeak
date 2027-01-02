# WebSpeak 0.2.8 皮肤系统开发指南

本文是 WebSpeak 0.3.0 的唯一皮肤开发说明，整合原皮肤开发规范与开放皮肤系统规格。它覆盖仍受支持的 v1/v2 兼容皮肤、v3 声明式开放皮肤和 v4 插件包，以及当前公开数据、宿主动作、授权、校验与开发流程。v4 有界 Wasm 已在生产构建开放；皮肤 JavaScript 仍只校验和缓存，不会执行。本文件是当前包格式和运行时接口的唯一文档来源。

## 目标：皮肤是可移植的外挂包

`.wskin` 是皮肤唯一的交付物。页面结构、样式、文案、布局、图片、字体和皮肤自己的组件/逻辑都应随包分发；导入皮肤不应要求为某款皮肤单独修改、部署或配置 WebSpeak 核心代码。宿主只提供稳定、通用且版本化的渲染和能力接口，皮肤包声明如何使用它们。

开发皮肤时，优先在包内完成工作：用 `skin.css` 和包内资源做视觉，用 `content.json` 提供皮肤文案，用 `layout.json` 提供默认排布，用 `components.json` 描述页面组件、数据绑定和已支持的交互；需要本地逻辑时，根据当前支持情况使用 v4 有界 Wasm。所有图片、字体、CSS 和插件文件都放进 `.wskin`，引用包内相对路径。不要为了单款皮肤给 `WebClient.vue`、宿主控件注册表、共享协议、服务端或其他核心运行时添加专用实现。

运行时数据和安全敏感的 TeamSpeak 行为仍由 WebSpeak 提供。皮肤只能读取当前协议明确公开的数据，并调用已支持、经用户授权和宿主复核的动作；包内 UI 消费这些输入并负责呈现。若多个皮肤确实缺少同一项通用数据或动作，应另立平台接口工作：先定义稳定字段/动作、权限和兼容版本，再由皮肤包使用。不要把平台接口改动伪装成某款皮肤的必要步骤，也不要为单个皮肤新增专用宿主控件。

可移植性由 WebSpeak 运行时与皮肤协议版本决定。清单的 `minAppVersion`、组件 schema、插件 `apiVersion` 必须对应实际使用的接口；兼容同一协议版本的 WebSpeak 实例应能导入并运行相同字节的 `.wskin`，无需单独部署该皮肤的前端代码。实例配置、公开服务器数据、屏幕尺寸和用户授权可以影响显示结果，但不改变包的实现。旧包继续遵循其声明的 schema 和宿主兼容规则。

兼容版本：`voice.plugin-rail` 从 WebSpeak `0.3.4-dev.1` 开始提供。使用该控件的包必须声明不低于此版本的 `minAppVersion`；不能仅因为包使用 schema v3 就标注为兼容 `0.3.3`。随包 Classic `4.1.22` 展示了可放置的固定插件栏、皮肤自有的 `voice.plugin-launcher`（`drawer-below`）应用库抽屉，以及仅保留「使用内置皮肤」的工具栏式恢复入口；相比 `4.1.21`，插件面板改为与官方皮肤一致的工具栏下抽屉，同时保留 Classic 的经典浅色样式。其源码位于 `docs/examples/ts3-classic-console/`，可用 `npm run skin:classic:build` 重建，两份发行包必须保持相同字节。

开发者 Skill：[WebSpeak Skin Development](../.agents/skills/webspeak-skin-development/SKILL.md)。它给 Agent 提供皮肤任务的决策和交付步骤；本文件是格式、接口与安全边界的事实来源。

示例展示公开皮肤接口的用法，不代表未记录的运行时接口也可依赖；发现、活动、广告、商城和管理后台不属于语音皮肤范围。

完整的 KOOK 语音端体验测试皮肤见 [KAAK](./examples/KAAK-VOICE.md)：它复用 WebSpeak 可信宿主控件和公开 TeamSpeak 会话数据，不包含站点素材、运营页面或后台。Harbor Voice 保留为通用 surface 格式验证样例。

v3 保留安全的标准元素和属性白名单；组件可通过完整页面 surface 自己构建界面，不需要把聊天、音频或成员 UI 锁在固定宿主面板里。条件可比较权限化公开数据、重复项和皮肤本地状态，也可判断已登记公开集合是否为空。表单输入先留在宿主渲染的本地状态；宿主动作不能在逐字输入时触发，可在已提交的 `change`、表单提交或显式点击上触发。作者自定义代码逻辑由 v4 有界 Wasm 路径提供。生产构建中的 v4 Wasm 运行时已接入本地摘要授权、页面生命周期、动态 HTML/SVG 节点渲染、插件 CSS、权限化只读数据投影、宿主动作桥、语义挂载槽位和全局 worker 资源治理；目前支持 `session.status.read`、频道/成员/聊天、收藏/最近列表和音频/共享状态读取权限，以及 `ui.surface.replace`、`ui.input.read`、`plugin.storage.local`。每份公开数据投影最多 48 KiB，只传清单准许的字段；Wasm 可生成自定义节点树、有限本地状态并响应命名 UI 事件。宿主动作只接受可信 UI 事件触发的同一轮输出中的单个请求，并重新检查插件权限、参数和当前会话；`dblclick` 可绑定到加入频道等已授权宿主动作。JavaScript 仍只校验和缓存，不执行。每个 v4 插件有独立布局根，用户可调整插件整体、组件根和 DOM 节点的位置、尺寸、显隐、安全外观及 Flex/Grid 同级显示顺序；`plugins.json` 可将 widget 放到公开页面的注册槽位，也可通过 surface 重做整页。这个边界能承载完整自定义客户端界面，但不等于已完成插件商城和作者管理平台；跨浏览器测试与独立安全审查尚未完成。

`.wskin` 包可为公开页面定制艺术表现。v1 提供 CSS 与美术资源；v2 另外携带受校验的布局 JSON；v3 可自由安排公开组件，并用 components.json 声明由宿主渲染的安全组件。所有版本均由 WebSpeak 保留基础组件的业务逻辑和 TeamSpeak 行为。

页面结构、必要控件和所有基础翻译均由 WebSpeak 提供。皮肤包不必携带文案；如果只包含样式与美术素材，所有界面文字仍由 WebSpeak 按当前语言显示。`content.json` 仅用于可选覆盖，缺少的语言或字段回退到 WebSpeak 的基础内容。皮肤不注入 HTML 或 JavaScript；授权后的交互只调用 WebSpeak 登记并校验过的 TeamSpeak 功能。**管理后台 `/admin/**` 不属于皮肤范围，始终使用 WebSpeak 自己的固定样式。**

可直接查看 [ILLUSIA 风示例源码](examples/illusia-voice/) 与 [示例说明](examples/ILLUSIA-VOICE.md)。它使用本地美术素材和 CSS 完整定制首页、语音房间、成员区、聊天空状态及播放器，同时沿用 WebSpeak 提供的基础翻译；也是管理控制台内置且不可移除的示例皮肤。

宿主外壳与恢复入口的 toolbar 停靠见 [Host Chrome Toolbar 示例](examples/HOST-CHROME-TOOLBAR.md)：它用最小包演示 `mode: "toolbar"`、按页候选锚点、工具栏令牌、应用库去重和坏锚点回退，不包含任何真实服务器或成员数据。

## 使用与发布

从 0.3.8 起，未指定实例默认皮肤时使用**日间模式Pro**。已保存的个人选择优先，其次是管理员指定的默认皮肤。可随时从皮肤选择器切回原日间或夜间模式。

指定深色主题时请同时设置 `theme.json` 中的 `field`、`surface`、`surfaceRaised`、`border` 和文本颜色。宿主将 `field` 同步到旧控件的 `--surface-2` 和 `--ws-surface-2`。在真实房间核对语音状态的指标与事件、麦克风开关和自动增益，避免新旧控件出现亮暗断层。

管理员在 `/admin/skins` 查看随 WebSpeak 提供的内置皮肤（日间模式、夜间模式、ILLUSIA 风、KAAK、Classic、日间模式Pro 和 夜间模式Pro），并可导入、替换、启用/停用或删除实例自定义皮肤；还可指定访客首次访问时使用的默认皮肤。这些随包内置皮肤均为受保护内置项，不可替换、停用或移除。访客手动选择的皮肤保存在该浏览器，后续实例默认值变更不会覆盖该明确选择；仅自动套用过旧默认值的浏览器会采用最新实例默认值。皮肤包会缓存在浏览器本地；页面启动时会查询实例目录，目录可用且版本更新时拉取新包。若网络不可用，已缓存的版本仍可使用。

选择器提供日间模式、夜间模式、内置 ILLUSIA 风和已启用的实例皮肤；没有“跟随系统”选项。停用的实例皮肤不向访客展示，也不能从服务端下载；若它是当前默认皮肤，系统会安全回退到默认日间。管理员设置的默认值只影响未手动选择皮肤的访客。自定义皮肤是独立的外观选择，不继承之前的日间或夜间模式；皮肤未覆盖的部件回退到浅色基础外观，避免一套组件混入另一套模式。自定义皮肤可自行声明 `color-scheme` 并定义深色外观；切换为日间或夜间时，会停用当前自定义包。文档级 `data-theme` 仍由 WebSpeak 保留给管理后台使用。

### GitHub 皮肤商店分发

从 0.3.8 起，未指定实例默认皮肤时使用**日间模式Pro**。已保存的个人选择优先，其次是管理员指定的默认皮肤。可随时从皮肤选择器切回原日间或夜间模式。

指定深色主题时请同时设置 `theme.json` 中的 `field`、`surface`、`surfaceRaised`、`border` 和文本颜色。宿主将 `field` 同步到旧控件的 `--surface-2` 和 `--ws-surface-2`。在真实房间核对语音状态的指标与事件、麦克风开关和自动增益，避免新旧控件出现亮暗断层。

管理员在 `/admin/skins` 的“皮肤商店”页安装仓库分发的皮肤；“实例皮肤”页负责导入、启停、删除和设置默认值。安装和更新不改变默认皮肤，更新保留原启停状态。商店网络故障不会影响已安装皮肤。访客仍需自行批准皮肤组件权限，管理员安装不能替访客授权。

官方索引为 [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) 的 `master/index.json`。索引仅登记稳定的皮肤 ID 和公开 GitHub 仓库地址，不包含皮肤实现：

```json
{
  "schemaVersion": 1,
  "skins": [{
    "id": "community.discord-voice",
    "repository": "https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice"
  }]
}
```

每个皮肤仓库的默认分支根目录提供 `skin.json`（位于 `.wskin` **之外**），例如：

```json
{
  "schemaVersion": 1,
  "id": "community.example-skin",
  "name": "Example skin",
  "version": "1.0.0",
  "author": "Example author",
  "license": "CC-BY-4.0",
  "description": "A portable WebSpeak skin.",
  "minAppVersion": "0.2.8",
  "package": {
    "ref": "v1.0.0",
    "path": "example.wskin",
    "sha256": "填写最终归档文件的 64 位小写 SHA-256"
  }
}
```

`package.ref` 使用已发布 tag 或完整提交 SHA，`path` 指向该 ref 中的 `.wskin` 文件。推荐 tag 一经发布不再移动。`skin.json` 必须与归档清单的 ID、版本和最低应用版本一致。商店展示 `skin.json` 中的名称、作者和许可证，安装后的实例皮肤展示归档清单中的值。版本和最低应用版本使用语义化版本；`description` 必须是字符串，可以留空。仓库无需提供 GitHub 令牌，实例优先从 GitHub Raw 读取，连接中断、限流或临时服务故障时会尝试 GitHub Contents API 的同一文件。不支持私有仓库、任意下载域名或重定向。普通浏览缓存 5 分钟，临时断网时最多沿用 30 分钟内的目录。手动刷新和安装会重新请求。

发布步骤：先构建并用客户端和服务端导入器验证最终归档；计算 SHA-256；提交源码、归档、许可证和 `skin.json`；为这个提交创建版本 tag；最后提交中央索引条目。后续更新只需在皮肤仓库发布新版本并更新默认分支的 `skin.json`，无需同步修改中央索引。安装时服务端重新检查索引及元数据，核对摘要并运行普通 `.wskin` 校验；校验失败不替换实例皮肤。同 ID 已安装且版本相同或更新时，不提供覆盖或降级操作。多个管理员同时修改实例皮肤时，过期的安装请求会被拒绝，需刷新后重试。

仓库地址限定为 `https://github.com/owner/repository`。索引最多 50 项；索引最大 128 KiB，单个 `skin.json` 最大 16 KiB，归档最大 20 MiB，下载有超时限制。商店不执行皮肤构建脚本，也不从仓库加载未打入归档的资源。

### 工作区接口 v1（WebSpeak 0.2.8 当前运行时）

v3/v4 开放皮肤可在 `manifest.json` 中声明 `"workspace": { "apiVersion": 1, "mode": "persistent" }`。未声明时保留原先的首页流程。该通用接口不识别皮肤 ID，也不授予额外网络或存储权限；皮肤包本身不能读写此偏好。旧运行时不认识该字段或权限时会拒绝导入，不能仅凭应用版本号认定支持；使用它的包需要 `minAppVersion: "0.2.8"` 及工作区接口 v1。

首次使用仍显示连接表单；只有成功连接才记录 `hasConnected`。旧的成功连接历史会迁移为已使用状态，只有昵称或失败尝试不算。启用此策略的皮肤在主动断开或刷新回访后仍进入工作区，但不会自动连接、采集麦克风或切换服务器。普通回访可由宿主恢复最近目标；显式邀请、目标或频道链接优先。切换到未声明策略的皮肤恢复其原有流程，清除本地数据会重置此记录。

可信控件 `voice.connection-status` 需要 `session.status.read` 与 `voice.connect`，显示本地化的连接/失败状态、可编辑昵称与重连按钮；忙碌时禁用重复提交，服务器密码和新增服务器对话框仍由宿主管理。公开部件为 `voice.connection-status`、`voice.connection-status.message`、`voice.connection-status.nickname`、`voice.connection-status.nickname.input`、`voice.connection-status.reconnect`。皮肤负责这些部件的位置、响应式布局和外观。

声明式动作 `voice.connect` 使用同名权限且不接受参数；它只在明确可信点击后连接宿主当前选定的目标，不能携带地址、密码、身份材料、邀请令牌或自动执行。服务器配置和身份未就绪、正在连接/重连、已经连接或对话框尚待处理时，宿主拒绝重复发起。它和既有的 `quickServers.switch`、服务器栏加号共用宿主连接流程；异步读取浏览器已保存密码不会被误判为连接失败。

## 包结构

`.wskin` 是标准 ZIP 容器，推荐把下列文件直接放在 ZIP 根目录：

```text
manifest.json                 # 必需：身份、版本与入口
skin.css                      # 必需：皮肤样式
content.json                  # 可选：首页内容与多语言界面文案
assets/preview.jpg            # 可选：管理后台显示的预览图，也可在 CSS 中使用
assets/background.webp        # 可选：页面艺术素材
assets/brand.woff2            # 可选：自带字体
components.json               # v3 可选：声明式组件或完整页面 surface
chrome.json                   # v3/v4 可选：宿主装饰、图标位图与可信控件停靠（见「chrome.json」章节）
theme.json                    # v3/v4 可选：受限语义主题令牌（见「theme.json」章节）
assets/icons/language.png     # v3/v4 可选：工具栏图标位图覆盖素材
plugins.json                  # v4 必需：插件入口、页面、模式、权限与包内文件
plugins/<plugin-id>/index.js  # v4 插件代码，目前只校验和缓存
plugins/<plugin-id>/index.wasm # v4 有界 Wasm 插件入口
plugins/<plugin-id>/style.css # v4 可选：插件样式，目前只校验和缓存
plugins/<plugin-id>/assets/   # v4 插件专属的本地图片或字体素材
```

所有资源路径使用 `/`，区分大小写，并相对于包根目录。CSS 的 `url()` 使用同样的包根相对路径，例如 `url("assets/background.webp")`。不得使用机器本地路径、站点绝对路径或远程 URL。说明文档放在源码目录旁边，不能打进 `.wskin`；导入器会拒绝 `README.md` 等未声明文件。

### `manifest.json`

```json
{
  "schemaVersion": 1,
  "id": "community.example-skin",
  "name": "Example skin",
  "version": "1.0.0",
  "author": "Example author",
  "license": "CC-BY-4.0",
  "description": "A visual-only art skin using the WebSpeak interface translations.",
  "entry": "skin.css",
  "preview": "assets/background-composite.webp",
  "minAppVersion": "0.2.7"
}
```

| 字段 | 规则 |
| --- | --- |
| `schemaVersion` | 当前必须为数字 `1`。 |
| `id` | 必需，最多 80 个字符；只允许小写字母、数字、点和连字符；不能以 `builtin.` 开头，也不能使用受保护 ID `builtin.light`、`builtin.dark`、`community.illusia-voice`、`community.kaak-voice`、`community.ts3-classic-console`、`official.modern-light` 或 `official.modern-dark`。发布后不要更改。 |
| `name`、`author`、`license` | 必需，各最多 80 个字符。资源授权由作者负责确认。 |
| `version`、`minAppVersion` | 必需，使用语义化版本号，例如 `1.2.0`。 |
| `entry` | 必需，包内 CSS 文件路径，最多 120 个字符。 |
| `content` | 可选，包内 JSON 文件路径，最多 120 个字符。 |
| `chrome` | v3/v4 可选，包内 `chrome.json` 路径，最多 120 个字符；v1/v2 声明该字段会被拒绝。 |
| `theme` | v3/v4 可选，包内 `theme.json` 路径，最多 120 个字符；只允许语义颜色、少量尺寸和本地字体族。 |
| `preview` | 可选，包内 PNG、JPG/JPEG、WebP、AVIF 或 GIF 图片路径，最多 120 个字符。 |
| `description` | 可选，最多 400 个字符。 |

清单不得重复声明同一个文件为 CSS、内容或预览入口。

### `theme.json`：受限语义主题令牌

v3/v4 皮肤可以额外声明一个小型 `theme.json`，让宿主把颜色、圆角和字体族编译成限定在当前皮肤根节点上的 CSS 变量。它不是另一份样式表：不能写选择器、布局属性、远程 URL、脚本、`@import` 或任意 CSS 函数。没有该文件的旧皮肤完全继续使用 `skin.css`，不会发生变量迁移。

```json
{
  "schemaVersion": 1,
  "color": {
    "canvas": "#F5F7F8",
    "surface": "#FFFFFF",
    "textPrimary": "#172024",
    "accent": "#0C766E",
    "onAccent": "#FFFFFF",
    "border": "#E3E8EA"
  },
  "dimension": {
    "radiusControl": "8px",
    "radiusCard": "12px"
  },
  "fontFamily": "'Segoe UI Variable', 'Microsoft YaHei UI', sans-serif"
}
```

支持的颜色键包括 `canvas`、`surface`、`surfaceRaised`、`field`、`textPrimary`、`textSecondary`、`textTertiary`、`border`、`borderStrong`、`accent`、`accentHover`、`onAccent`、`accentSoft`、`success`、`warning`、`danger`、`info`；尺寸键包括 `radiusControl`、`radiusCard`、`radiusOverlay`、`spaceBase`。宿主会同时写入新语义变量和常用旧变量别名（例如 `canvas` 映射到 `--ws-color-canvas`、`--ws-page-bg`、`--surface-0`），但第三方皮肤自身 CSS 仍可覆盖这些值。`theme.json` 编译结果追加在 `skin.css` 与宿主 chrome 样式之后，因此仅在作者显式提供令牌时形成统一默认主题。

### schemaVersion 2：声明式布局皮肤

v2 为 v1 增加一个必需布局文件。清单和布局 JSON 会在导入端及服务端分别验证；未知清单字段、权限、组件、布局字段及越界数值都会导致包被拒绝。v2 不支持 HTML、JavaScript、WebAssembly、远程资源或扩展插件代码。皮肤 CSS 仍使用当前解析器规则，不能控制几何布局和交互区域。

```json
{
  "schemaVersion": 2,
  "packageType": "layout-skin",
  "id": "community.example-layout",
  "name": "Example layout",
  "version": "1.0.0",
  "author": "Example author",
  "license": "CC-BY-4.0",
  "entry": "skin.css",
  "layout": "layout.json",
  "permissions": [],
  "minAppVersion": "0.2.7"
}
```

布局只引用 WebSpeak 登记的稳定组件 ID。当前支持 `home`、`voice`、`demo` 页面及 `desktop`、`tablet`、`mobile` 三种设备配置。组件位置使用有界的水平/垂直偏移，尺寸使用缩放、宽、高，外观字段只接受六位十六进制颜色和受限圆角；`visible` 控制显示状态；`order` 在 -100 到 100 之间，仅当父容器使用 Flex 或 Grid 时改变同级显示顺序，不改变 DOM 和键盘焦点顺序。`home.security-note`、身份安全提示、连接状态与屏幕共享错误属于可信宿主 UI，不允许布局隐藏或改写。

示例 `layout.json`：

```json
{
  "schemaVersion": 1,
  "pages": {
    "home": {
      "desktop": {
        "home.feature": { "x": 12, "y": 8, "scale": 1.05, "order": -1 },
        "home.features": { "visible": false }
      },
      "tablet": { "home.join-card": { "width": 680 } },
      "mobile": { "home.header": { "x": 0, "y": 4 } }
    }
  }
}
```

作者包中的布局是初始默认值。用户编辑内容单独存放在本地浏览器，覆盖作者默认值；支持撤销/重做、单个组件重置、整套布局恢复、导入和导出。更换设备宽度会选择对应设备配置，不会删除其他设备的值。恢复入口由宿主在皮肤根节点之外绘制，即使用户隐藏了页面组件，也能再次打开编辑器并恢复默认值。

v1 和 v2 都只支持公开页面。`/admin/**` 不加载布局、用户覆盖和皮肤组件编辑器。布局包没有数据/API 权限；后续插件必须另行设计独立沙箱与授权协议，不能通过增加 v2 清单字段取得能力。

### schemaVersion 3：开放皮肤和完整声明式页面

v3 清单的 packageType 固定为 open-skin，entry 指向 CSS，components 可选指向 components.json；与 v2 不同，v3 不声明 permissions，但可以可选声明 layout 指向作者默认布局 `layout.json`。组件文件可以省略。仅 v3 开放公开页面的 CSS 排版能力，v1/v2 仍按旧 CSS 规则校验。客户端导入和服务端登记使用同一共享组件 schema 与权限白名单。

components.json 顶层接受 schemaVersion 1、2 或 3 和 components 数组。schema v1 维持旧兼容；schema v2 引入 `mode: "widget"`（默认）或 `mode: "surface"`，并提供可选宿主控件节点；schema v3 保持这些能力，扩大声明式 UI 的节点/状态/动作边界，并增加用户操作事件和语音功能动作。v3 仍使用固定元素/属性、公开数据集合和宿主动作白名单，不是任意 HTML 或任意脚本。每个组件需声明 id、name、page、accessibleName、permissions、actions 和 root，可选 state。page 接受 home、voice、demo；surface 仅可用于 home 和 voice，并且必须请求 `ui.surface.replace`。用户批准前不会显示 surface，撤销后宿主立即恢复普通页面。所有皮肤组件根节点及其中的每个可见元素都以动态布局项加入本地布局编辑器，可独立移动、缩放、改尺寸、改外观或隐藏。按钮、输入框及显式用户操作节点保留 44 px 最小触控区域。为让用户覆盖在树结构调整后仍能指向同一元素，请给重要节点设置稳定的 `part` 名称；未设置时按组件树位置生成标识。v4 插件格式与运行时见本指南的 v4 章节；Wasm 生产运行已开启，作者 JavaScript 仍关闭。

普通节点使用白名单 HTML/SVG 元素。节点可包含 text、part、className、受限 attributes、包内图片 asset、bindValue、本地 repeat/when、events 和 children。文本与属性支持简单的双大括号数据路径；不支持表达式、HTML 字符串或脚本。重复列表可使用注册的公开集合；频道重复项仅能再重复其 `channel.members`，并且需要额外批准 `session.members.read`。宿主每个组件的实际渲染节点最多 8192 个，防止嵌套集合放大界面。v3/v4 的作者默认布局使用与 v2 相同的有界 layout schema；可通过 `skin.<page>.<component-id>` 指定声明式自定义组件，通过 `skin.<page>.runtime_plugin_root_<plugin-id>` 指定 v4 插件根。用户的本地布局覆盖优先于包默认值。schema v2 另允许固定宿主控件节点，例如：

申请 `session.channels.read` 的 `session.channels` 列表还提供 `memberCount`、两位数显示用的 `memberCountLabel`、`maxClients` 和 `maxClientsLimited`。后两个字段仅在 TeamSpeak 返回有效上限数据时出现；`maxClientsLimited: false` 表示频道不限人数。它们与频道树一起属于公开只读数据，不会授予服务器写入能力。

频道显示接口增补（0.2.8）：同一权限下新增 `displayName`、`isSpacer`、`spacerAlignment` 与 `spacerStyle`，声明式 v3 和 Wasm v4 均可读取。`name` 始终保留服务器原名，`displayName` 仅对永久、顶层且名称以 `[spacer…]`、`[lspacer…]`、`[cspacer…]`、`[rspacer…]` 或 `[*spacer…]` 开头的频道移除前缀（大小写不敏感，省略或自定义标识均可）。分隔栏的 `spacerAlignment` 为 `left`、`center`、`right` 或 `repeat`；`spacerStyle` 为 `text`、`solid`、`dashed`、`dotted`、`dash-dot` 或 `dash-dot-dot`，五种线型对应 `___`、`---`、`...`、`-.-`、`-..`。普通频道的 `displayName` 等于 `name`、`isSpacer: false`、两个格式字段为空字符串。旧运行时可能不含新增字段；兼容包应回退到 `name`，不能只凭相同的 0.2.8 版本号推断字段存在。分隔栏仍为真实 TS 频道，不增加加入限制，不隐藏其中的成员或子频道；管理编辑继续使用原名。

宿主 `voice.channel-tree` 与 `voice.channel-panel` 自动使用上述显示规则；分隔栏隐藏普通频道图标和人数，不显示空成员提示。新增稳定部件 `voice.channel-spacer`，提供 `data-alignment` 与 `data-spacer-style` 属性；频道树行 `voice.channel-tree.row` 和成员面板标题 `voice.channel-group.heading` 在分隔栏上提供 `data-spacer="true"`。颜色和字体继承皮肤，文字及重复填充在可用宽度内裁剪，空文本保留分隔间距。皮肤无需新增权限或修改传输逻辑。

```json
{
  "schemaVersion": 2,
  "components": [{
    "id": "example-voice-surface",
    "name": "Example voice surface",
    "page": "voice",
    "mode": "surface",
    "accessibleName": "Example voice workspace",
    "permissions": ["ui.surface.replace"],
    "actions": {},
    "root": {
      "tag": "main",
      "children": [
        { "widget": "voice.channel-panel" },
        { "widget": "voice.member-cards" },
        { "widget": "voice.chat-panel" },
        { "widget": "voice.audio-controls" },
        { "widget": "voice.disconnect-control" }
      ]
    }
  }]
}
```

当前可选宿主控件 ID：`home.connection-form`、`home.connection-status`、`home.visitor-count`、`home.server-announcement`、`home.social-links`、`home.identity-provider`、`app.skin-switcher`、`app.language-switcher`、`voice.channel-panel`、`voice.member-cards`、`voice.chat-panel`、`voice.audio-controls`、`voice.screen-share-player`、`voice.screen-share-start`、`voice.whisper-controls`、`voice.performance-panel`、`voice.connection-controls`、`voice.disconnect-control`、`voice.plugin-launcher`、`voice.plugin-rail`、`voice.server-header`、`voice.server-banner`、`voice.server-switcher`、`voice.channel-tree`。未知控件和同页重复控件会被拒绝；每个控件的状态和业务动作仍由 WebSpeak 内部处理。`home.identity-provider` 是通用身份提供方入口，需用 `options.identityProviderId` 和 `options.identityProviderLabel` 指定稳定提供方标识与显示名；宿主会把点击转交给应用代码的 `registerIdentityProviderAdapter` 分发接口，皮肤只能发起请求、不能注册适配器。当前没有 MyTS 适配器，所以 MyTS 入口仍提示开发中；这不代表已经实现登录认证。schema v3 会检查受保护控件所需权限：音频控件需 `audio.status.read`、`audio.microphone.control` 和 `audio.output.control`；聊天需 `chat.channel.read` 与 `chat.channel.send`；成员卡片始终需 `session.members.read` 和 `session.memberAvatars.read`；schema v3 可为成员卡片设置 `options.memberActions: true`，在非本人卡片上显示可信宿主成员操作入口（包含现有个人音量控件）；也可为 `voice.channel-tree` 设置该选项，在非本人频道树成员行上启用右键菜单；菜单仍由 WebSpeak 宿主处理，皮肤不获得额外动作或数据接口。频道树还可单独设置 `options.memberDragDrop: true`，将非本人成员拖到另一频道行时复用 WebSpeak 现有移动成员操作；悬停和拖入高亮由皮肤样式控制，此选项默认关闭，仅适用于桌面端频道树，手机端保留原生滚动手势。成员卡片或性能卡片可设置 `options.screenShare: false`，同时隐藏共享 UI/指标并免除成员卡片所需的屏幕共享权限；默认成员共享操作仍需屏幕共享读取/控制权限；头像只在可信宿主控件内显示，不暴露给皮肤代码；屏幕共享播放器需 `voice.screenShare.read` 与 `voice.screenShare.control`；悄悄话控件需对应状态读取和控制权限；断开/连接控件需 `voice.disconnect`。既有 v2 包维持旧校验行为，`voice.screen-share-start` 仍像此前一样要求 `voice.screenShare.control`。该控件仅能放在语音页；宿主按钮在可信点击处理器内直接启动屏幕采集，避免异步 Wasm 回调丢失浏览器瞬时用户激活。自定义 UI 可以完全用普通声明式节点搭建，不需要采用这些控件。只显示收藏时可用 `favorites.items` 和 `favorites.switch`；若要将收藏与最近连接放在同一自定义栏，可用 `servers.quickList` 数据与 `quickServers.switch` 动作。服务器目标始终使用本机生成的不透明令牌，不把地址、密码或身份材料交给组件。频道行也可把 `voice.joinChannel` 绑定到双击事件，切房继续走 TeamSpeak 原有权限和密码流程。v3 还提供经独立权限保护的麦克风/扬声器、输出音量、噪声抑制、伴奏、离开状态、悄悄话、断开连接和屏幕共享动作；噪声抑制使用 `audio.toggleNoiseSuppression`，新皮肤可只申请细粒度 `audio.noise.control`；为兼容旧皮肤，已授权 `audio.microphone.control` 的旧清单仍可调用该动作。伴奏使用 `audio.toggleAccompaniment` 与 `audio.output.control`。它们只调用 WebSpeak 已有操作，屏幕采集仍由浏览器或操作系统询问用户。`ui.showToast` 需要 `ui.toast.show`，消息必须是静态文案或已授权数据绑定，宿主会折叠空白并截断长度，不解析 HTML；`diagnostics.exportTrace` 需要 `diagnostics.export`，只触发当前用户手势下已有的脱敏诊断导出；`member.setVolume` 需要 `member.volume.control`，且只能调整当前可见的其他成员在本机的音量，不能修改服务端或他人设置。运行时插件还可挂载到 `voice.diagnostics.before` 和 `voice.diagnostics.after` 两个诊断面板相邻插槽。

从 WebSpeak 0.3.2 起，完整语音布局可以放置宿主小组件 `voice.plugin-launcher`。组件 schema v3 支持 `options.pluginPresentation`，省略时使用 `dialog`。保留宿主语音布局的皮肤沿用宿主工具栏的下拉抽屉。可选 `drawer-below` 在按钮下方展开，或用 `drawer-side` 在侧栏内展开。在管理后台固定的应用会排在抽屉列表前面，并在默认左侧栏或皮肤自建轨道（见下）或非 `drawer-side` 的皮肤顶栏入口（`voice.plugin-launcher.shortcut`）提供一键打开与最小化/恢复开关，未固定的可用应用仍可搜索。WebSpeak 管理插件授权、可用性与应用窗口，皮肤只声明入口的位置和呈现方式。

```json
{ "widget": "voice.plugin-launcher", "part": "plugin-launcher", "options": { "pluginPresentation": "drawer-side" } }
```

换壳皮肤还可额外放置宿主小组件 `voice.plugin-rail`（仅语音页），在自己的布局里挂载官方侧栏固定插件轨道。宿主会把已固定应用的一键入口传送到该挂载点；样式部件为 `voice.plugin-rail`（挂载容器）、`voice.plugin-rail.list`（轨道列表）和 `voice.plugin-rail.app`（单个应用按钮）。若皮肤提供了轨道挂载点，宿主优先使用它；只有官方默认左侧收藏栏仍在显示、且皮肤没有自己的轨道挂载点时，才回退到默认 `#webspeak-plugin-rail`。放置 `voice.plugin-launcher` 本身不会清空轨道。藏掉 `host.plugins.launcher`，或通过 chrome 把应用库并进恢复入口，也不会再连带关掉轨道；有轨道时顶栏快捷（`voice.plugin-launcher.shortcut`）仍不重复显示。

```json
{
  "tag": "aside",
  "part": "app-rail",
  "children": [
    { "widget": "voice.plugin-rail", "part": "plugin-rail" },
    { "widget": "voice.plugin-launcher", "part": "plugin-launcher", "options": { "pluginPresentation": "drawer-side" } }
  ]
}
```

```css
[data-ws-part="voice.plugin-rail"] { display: flex; flex-direction: column; gap: 8px; }
[data-ws-part="voice.plugin-rail.list"] { display: flex; flex-direction: column; gap: 6px; }
[data-ws-part="voice.plugin-rail.app"] { width: 40px; height: 40px; border-radius: 10px; }
```

皮肤可用 `voice.plugin-launcher`、`voice.plugin-drawer`、`voice.plugin-drawer.app`、`voice.plugin-rail`、`voice.plugin-rail.list` 和 `voice.plugin-rail.app` 调整外观。没有放置应用库入口的完整语音布局会获得默认应用库入口。可为 `home.social-links` 设置 `options.communityLinks: false`，只保留管理控制台入口。

应用库将固定插件与其他插件分组，新增 `voice.plugin-drawer.group` 标题钩子。插件图标通过 `voice.plugin-icon` 提供（内部为由功能插件包提供的静态 PNG 或名称首字母）；可调整容器尺寸、圆角和图片适配方式。内置侧栏另外使用 `voice.plugin-rail.heading`、`voice.favorite-servers.rail.heading` 分组标题。采用宿主标准侧栏时，固定插件列表独立滚动；完整自定义 surface 仍可通过 `voice.plugin-rail` 小部件决定自己的布局和滚动规则。用户固定/取消固定与拖拽排序只改变本机侧栏的呈现，不改变应用可用性；管理员默认值仅在用户未显式覆盖时生效。


首页访客统计使用公开宿主控件 `home.visitor-count`：它展示当前访客序号与累计访客数，文本跟随当前界面语言，并在统计数据尚不可用时隐藏；不需声明权限。该控件复用 WebSpeak 日间首页的同一结构与基础样式，皮肤通过包内 CSS 定位，不需要自建统计逻辑。组件节点可用稳定的 `part` 名称（例如 `visitor-stats`）控制位置；内部 `home.visitors`、`home.visitors.orbit`、`home.visitors.icon`、`home.visitors.label`、`home.visitors.divider`、`home.visitors.total` 和 `home.visitors.spark` 是稳定样式部件。控件只能放在 `home` 页面。

可信语音导航控件包括 `voice.channel-tree`、`voice.server-switcher` 和 `voice.server-header`。频道树要求 `session.channels.read`、`session.members.read`、`session.memberAvatars.read` 与 `session.channel.join`；头像只由宿主读取并在频道树中绘制。它可选 `layout: "server-sidebar"` 展示频道成员并让频道行与成员行分别控制折叠；未指定时保留默认呈现。独立服务器切换器要求 `servers.quickList.read` 与 `servers.quickList.switch`。服务器头部还要求 `session.status.read`，并在同一可信部件中组合服务器身份、状态、频道搜索和快速切换。两种入口都只接收不透明本地标识，点击后复用 WebSpeak 当前连接流程。v3 还可用 `session.invite.copy` 授权 `session.copyInviteLink`，让宿主打开当前会话的邀请对话框，生成限时票据链接；皮肤不能读取票据或连接凭据。语音状态投影中的 `serverLabel` 会在看起来像 IP、域名或连接目标时省略，避免把地址显示为服务器名称。

示例包见 [KAAK voice 示例](./examples/KAAK-VOICE.md)，其 components.json 使用完整首页与语音工作区 surface，展示收藏服务器、频道树、在线成员、聊天和可信语音控制的组合；[Open Voice Surface](./examples/OPEN-VOICE-SURFACE.md) 保留为通用格式验证脚手架。KAAK 的语音视觉参考来自用户授权进入的前两个语音房间；只记录布局，不保留服务器/房间标识、成员名或聊天内容。组件按本地用户授权后才渲染；权限对每个皮肤版本、页面和组件分别保存，可在宿主权限入口撤销。页面替换时，宿主会额外显示“返回标准界面”和“恢复内置皮肤”入口；拒绝授权或离开 surface 后，普通页面可立即恢复。

组件树有硬上限：components.json 256 KiB。schema v1/v2 上限为 32 个组件、每组件 256 个模板节点、16 层深度和 100 条重复记录；schema v3 上限为 128 个组件、每组件 2048 个模板节点、32 层深度和 250 个重复行，并允许 64 个本地标量状态与 64 个动作。Wasm 动态 UI 输出的 schema v4/v5/v6 有 256 KiB 总输出上限、最多 64 个组件、每个节点最多 64 个属性和 256 个子节点，并沿用每组件节点/深度限制；渲染器接受标准 HTML/SVG 元素及普通属性，而不是由元素/属性展示白名单限制。脚本、嵌入式浏览器、网络/导航属性、事件属性和行内 style 仍拒绝；样式通过经过隔离校验的插件 CSS 提供。包内图片通过专用资源字段引用，自定义元素映射为惰性 `div`。宿主只通过 `isTrusted` 用户事件发出剥离 DOM/Event 对象后的 `extension-event`，Wasm 侧只能经 `env.ui_input_read` 一次读取最多 64 KiB 的 JSON，包含插件本地状态、安全事件和宿主按插件读取权限投影的数据。每份数据投影最多 48 KiB，只含公开字段；地址、凭据、SDK 对象和未声明字段不会进入 guest。输入字段限长；生成界面中的 password/file/hidden 类型输入会拒绝。UI 循环已经接入 WebClient 授权生命周期，可把可信事件或最新数据快照作为下一次独立 Wasm 调用输入，最多串行排队 8 项并验证回调/状态归属；动作桥复核清单权限和会话状态。单个页面实例最多并发运行 2 个 Wasm worker，并限制最多排队 64 项。

图片资源只能从包内引用，CSS 不能读取外部 URL、脚本或浏览器存储。宿主动作需显式权限，并只能绑定可信的用户事件；输入或 change 事件不能触发宿主动作。focus/blur、hover 和 drag-start/over 等被动事件只可改动组件本地状态，不能触发语音操作。

注意：v3 CSS 和 surface 可以隐藏或遮挡普通语音控件。权限和返回标准界面提示由宿主在皮肤根之外绘制；其他界面控件仍受皮肤排版影响。测试时务必确保麦克风、设置、退出语音、屏幕共享操作和移动端导航仍有可达路径。组件演示页 /demo 使用合成数据，加入频道和聊天动作只更新演示状态；它不支持宿主控件或整页替换。

### 本地组件结构编辑器

公开客户端页可打开“组件结构”编辑器，直接管理当前皮肤版本的声明式组件树。它支持创建、复制、删除组件和节点、添加子节点或同级节点、调整顺序、编辑组件元数据与节点 JSON、撤销/重做，以及导入/导出 components.json。该编辑器不属于管理员面板，不加载到 /admin/**。

编辑器只保存本地 authoring 覆盖，键按皮肤 ID 和版本隔离；原始皮肤包不会被改写。导入及每次提交都会走 parseSkinPluginDocument 的同一 schema 和权限校验，运行时也再次验证从本地存储读出的文档。不能通过编辑器新增任意脚本、事件处理器属性、外部资源、未知数据路径、宿主保留的 data-ws-* 属性、未授权宿主动作或未登记的宿主控件。旧 v2 组件首次升级到 v3 时，编辑器会为受保护的内置宿主控件补齐对应权限声明；这不会自动批准权限，控件继续等待宿主授权 UI 明确确认。

旧 schema v1/v2 皮肤可以保持原样使用，第一次结构编辑时会把已验证的数据规范化为 schema v3；旧包自身不被升级或覆盖。schema v3 允许 components 为空：删除最后一个皮肤组件会恢复基础 WebSpeak 页面，宿主授权与恢复控件始终在皮肤内容之外。节点不能脱离组件根单独删除；重要节点应设置稳定 part 名称，避免树顺序变化后基于路径生成的布局覆盖指向其他节点。

### schemaVersion 4：插件包描述与有界 Wasm 运行时

v4 在 open-skin 包中增加必需的 `plugins` 路径，并允许沿用可选 `layout` 路径提供插件根和节点的作者默认布局。服务端登记和客户端导入共用 `plugins.json` schema v1 校验器；校验插件 ID、页面、模式、权限、文件归属、路径唯一性和包内文件大小，并将插件文件与普通皮肤素材分别缓存。客户端还会对 Wasm 入口执行固定导入/导出 ABI 预检。SHA-256 授权基础会绑定插件描述、入口、样式和全部素材；本机授权记录还会绑定皮肤/插件版本、API 版本和权限策略版本。摘要只能发现已授权内容被替换，不能证明发布者身份。WebClient 有本地授权对话框和 Wasm 运行生命周期；目前支持安全 UI 输出、可信 UI 事件回调、插件专属 CSS、按清单权限过滤的公开数据投影（单份最多 48 KiB）和首版单动作宿主桥。支持的数据读取权限包括 `session.status.read`、`session.channels.read`、`session.members.read`、`chat.channel.read`、`favorites.read`、`servers.quickList.read`、`audio.status.read`、`voice.whisper.status.read`、`voice.screenShare.status.read` 和 `voice.screenShare.read`，另支持 `ui.surface.replace` 和 `plugin.storage.local`。`ui.input.read` 单独控制插件是否能收到用户在插件自有输入框中输入或被浏览器自动填入的值；未获授权时仍可收到事件类型，但不会收到文本或勾选值。密码、文件和隐藏输入始终拒绝。宿主动作仅可由可信 UI 事件触发，按清单权限、动作参数和会话状态再次校验；生产构建也有全局 worker 上限。跨浏览器验证和独立安全审查仍待完成。

```json
{
  "schemaVersion": 4,
  "packageType": "open-skin",
  "id": "community.example-plugin-skin",
  "name": "Example plugin skin",
  "version": "1.0.0",
  "author": "Example author",
  "license": "MIT",
  "entry": "skin.css",
  "plugins": "plugins.json",
  "minAppVersion": "0.2.7"
}
```

`plugins.json` 顶层 `schemaVersion` 当前为 `1`，并包含 1–64 个插件。每个插件声明 `id`、`name`、`version`、`apiVersion: 1`、`page`（`home` 或 `voice`）、`mode`（`widget` 或 `surface`）、必需的 `entry`、可选的 `mount`、`runtime`、`style`、素材路径数组 `assets` 和 `permissions`。入口扩展名 `.js` 默认对应 `javascript`，`.wasm` 默认对应 `wasm`；显式 `runtime` 必须与入口扩展名一致。入口及样式必须位于 `plugins/<id>/`；素材必须位于该插件自己的 `assets/` 子目录，只能是本地图片或 woff2 字体。插件不能共享文件；同一公开页面最多有一个 `surface`，且必须申请 `ui.surface.replace`。surface 不能声明 `mount`；widget 可选声明一个与 page 相符的宿主槽位。未指定时放在页面级插件宿主中。`ui.input.read` 是单独的输入值读取权限，授权提示会说明浏览器自动填入的值也可能被读取；不得让用户在皮肤输入框中输入密码或其他秘密。其余权限只能从 `src/shared/skin-plugin.ts` 的现有权限表中选择。

`plugins.json` 不超过 256 KiB；每个入口 JS 或 Wasm 不超过 256 KiB，每个样式 CSS 不超过 512 KiB；每个插件最多声明 32 个素材。客户端导入会拒绝不符合固定内存、导入、导出和 Wasm 模块结构限制的入口。皮肤包整体仍受通用 ZIP 文件数、展开大小、图像和字体限额约束。v1–v3 不接受插件代码。v4 JavaScript 仍只校验、缓存，不执行。生产 Wasm 仅在用户显式授权、摘要匹配时通过有界解释器启动一次性任务；它已支持上述权限化只读投影、安全 UI 更新和首版宿主动作桥。动作由可信 UI 事件引发、由宿主按插件权限和会话状态复核；浏览器瞬时手势不会跨越异步 Wasm 执行，因此屏幕采集必须通过可信宿主控件直接开始。数据变化会触发一轮新的有界执行。不要将有 DOM 的 iframe 当作网络沙箱：sandbox 不阻止 iframe 自己导航，`navigate-to` 也不能作为跨浏览器安全保证。

widget 的可选 `mount` 只接受这些公开锚点：`home.header.after`、`home.content.before`、`home.content.after`、`home.footer.before`、`voice.server-rail.before`、`voice.server-rail.after`、`voice.header.before`、`voice.header.after`、`voice.activity.before`、`voice.activity.after`、`voice.chat.before`、`voice.chat.after`、`voice.diagnostics.before`、`voice.diagnostics.after`、`voice.channel-panel.before`、`voice.channel-panel.after`、`voice.audio-dock.before`、`voice.audio-dock.after`、`voice.mobile-nav.before`、`voice.mobile-nav.after` 和 `voice.workspace.overlay`。它们提供初始语义位置；作者仍可用插件 CSS 和本地布局编辑器自由调整位置、尺寸、显隐、安全外观及同级顺序。surface 替换内置页面时，如果声明的槽位不存在，插件会回退到页面级宿主，避免 UI 丢失。专用的插件挂载管理界面仍未实现。布局权限只覆盖当前皮肤中实际渲染的插件节点，不能越过自身节点调整其他插件或宿主恢复控件。生产 v4 宿主已按 descriptor 管理当前页 widget/surface、授权、输出、事件循环、样式和清理。

### 可选分栏工作区与紧凑连接表单 / Split workspace and compact join form

[日间模式Pro 和 夜间模式Pro 的源码](./examples/modern/README.md) 演示如何复用宿主交互并独立打包外观。原日间、夜间和已有皮肤继续使用自己的布局。在包含这些字段的 WebSpeak 版本中，schemaVersion 3 或 4 的开放皮肤可在 `manifest.json` 中声明以下策略。

```json
{
  "workspace": {
    "apiVersion": 1,
    "stage": "tabs",
    "layout": "split",
    "joinForm": "compact"
  }
}
```

- `layout: "split"` 要求 `stage: "tabs"`。桌面端左侧是频道树，中间是聊天或当前窗口，右侧是可收起的语音面板。可拖动分隔线，或聚焦后按方向键调整宽度。双击语音标题可交换聊天和语音的位置。分栏宽度单独保存。自定义语音 surface 生效时由作者负责布局。
- `joinForm: "compact"` 可单独配合 `apiVersion: 1` 使用。紧凑表单保留 `home.field` 和宿主身份、密码、收藏及连接逻辑。折叠的选项不会收到键盘焦点。仅需要分栏时可省略此字段。
- 分栏与标准内置工作区共用原生头像渲染。无头像或加载失败时，首字母底色按昵称与皮肤表面色混合，个人头像使用固定的首个色值。
- 宿主在根节点标记 `data-ws-layout="split"` 和 `data-ws-form="compact"`。宽度不超过 740px 时，分栏改用移动导航。可通过 `voice.mobile-server-trigger`、`voice.mobile-server-sheet`、`voice.mobile-server-sheet-backdrop` 分别设置服务器入口、面板和遮罩的外观。
- 视觉规则、颜色与素材保存在包内。宿主控制插件授权、布局状态和音视频会话。保持共享错误、音频缺失和降档提示可见，切回其他皮肤时检查菜单、窗口、默认表单与原有面板宽度。
- 早期导入器会拒绝未知策略字段。请用目标版本导入并测试，发行时把 `minAppVersion` 设为实际支持这些字段的最低发行版本。开发版可能与旧版共用版本号。

### 中央舞台与窗口标签 / Voice stage

开放皮肤（schemaVersion 3 或 4）可以复用 WebSpeak 的语音、屏幕共享、本地共享预览和功能插件窗口管理。旧皮肤不声明新能力时，保留原有布局和浮窗。此能力需要包含本次舞台 API 的 WebSpeak 版本。

**方式一：保留宿主语音布局，使用 CSS 自定义。** 在 manifest.json 的 workspace 中设置 stage：

```json
{ "workspace": { "apiVersion": 1, "stage": "tabs" } }
```

可与原有 `"mode": "persistent"` 同时使用；stage 不会改变首页或连接策略。桌面端在 `voice.header` 中显示窗口标签。移动端取消顶栏，语音页仅在有多个窗口时显示标签，`voice.header.before`、`voice.header.after` 和两个 `voice.diagnostics` 挂载点移至“更多”面板。共享舞台位于 `voice.activity`。各区域的尺寸、排列、配色和装饰仍由皮肤 CSS 决定。

**方式二：完全自定义语音 surface。** 在 components.json 的 voice surface 中声明下列二者之一：

```json
{ "widget": "voice.stage", "part": "stage" }
```

或将标签栏和内容区分开，放在同一语音 surface 的不同位置：

```json
{ "widget": "voice.stage-tabs", "part": "window-tabs" }
{ "widget": "voice.stage-content", "part": "central-stage" }
```

组合方式需要拥有 `session.members.read`、`session.memberAvatars.read`、`voice.screenShare.read`、`voice.screenShare.control` 权限；独立标签组件仅需要后两项，内容组件需要全部四项。完整 surface 仍需 `ui.surface.replace`。插件打开及 RPC 授权维持现有规则，应用入口仍使用 `voice.plugin-launcher` 或 `voice.plugin-rail`。

每个语音 surface 只挂载一套舞台。使用组合组件或完整的分离组件对；不要同时挂载额外的 voice.screen-share-player，避免多个播放器竞争同一媒体流。舞台组件不可重复渲染或条件挂载，选中状态的可见性由宿主控制。可以按需要独立放置聊天、音频、耳语及频道树等已有组件。当前舞台同时保留一个功能插件应用。

内置皮肤在宽度至少 981px 的三栏工作区中选中插件标签后，会将现有语音控制条移到频道树下方；切回语音或屏幕共享标签时恢复中央控制条。窄屏保留原有布局。这属于内置皮肤的布局行为，不会强制改变开放皮肤；开放皮肤可将 `voice.audio-controls` 放在频道树下方并独立设置样式，相关权限及 `voice.audio-dock` 部件保持不变。

同一宽屏工作区中，内置皮肤的频道树保持固定宽度，不提供拖拽调整；右侧聊天栏可拖拽改变宽度，缩窄到最小宽度以下时完全收起，并在顶栏右侧操作区显示 `#` 图标按钮（`voice.chat.expand`）用于重新展开。向左拉宽聊天栏超过工作区一半（或达到上限）时，会切换为旧版纵向布局：聊天栏移到语音活动下方并占满内容宽度，底部语音控制条自动停靠到频道树底部；此时聊天标题提供 `voice.chat.restore` 还原按钮，点击回到右侧可调宽布局。聊天标题中的 `voice.chat.collapse` 始终可一键收起聊天栏；双击聊天分隔条恢复默认宽度。上下分栏时，打开插件、观看屏幕共享或查看自己的共享预览都会让对应舞台临时占满整个工作区，切回语音标签后恢复下方的聊天栏。这些行为仅作用于内置皮肤，公开的聊天部件与开放皮肤布局不受影响。

可用的样式钩子：

| 部件 | 用途 |
| --- | --- |
| `voice.stage-header` | 包含标签和关闭按钮的容器 |
| `voice.stage-tabs` | 可横向滚动的标签栏 |
| `voice.stage-tab` | 窗口标签，`data-ws-state="active"` 表示已选中 |
| `voice.stage-close` | 位于插件标签内的宿主关闭按钮（包括未选中的插件标签） |
| `voice.stage` | 整个内容舞台 |
| `voice.stage-panel` | 单个面板，`data-ws-stage` 为 voice、preview、screen 或 plugin |
| `host.plugins.stage` | 插件预留的内容区域，由宿主对齐 iframe。工作区 v1 的停靠窗口跟随此区域的 CSS `border-radius`，默认直角。旧客户端只同步位置和尺寸。浮窗不受影响。 |
| `[data-ws-part="host.plugins.overlay"][data-ws-state="docked"]` | 嵌入式插件内容宿主，仍遵循宿主外壳样式约束 |

标签按钮仍是标签列表的直接子元素，关闭按钮是独立的相邻按钮。如果自定义标签间距或关闭按钮大小，可在 `voice.stage-tabs` 上设置 `--stage-tab-gap` 和 `--stage-close-size` 以保持关闭按钮与标签对齐。

例如：

```css
[data-ws-part="voice.stage-tab"][data-ws-state="active"] {
  background: #322d4f;
  color: #b7a3ff;
}
[data-ws-plugin-widget="voice.stage-content"] {
  min-height: 0;
  display: flex;
  flex-direction: column;
}
[data-ws-part="voice.stage-panel"][data-ws-stage="voice"] { padding: 20px; }
```

为内容组件提供实际可用的宽高（例如 CSS Grid 的 minmax(0, 1fr) 单元格），可用横向或纵向布局。插件 iframe 保持在宿主 body 下，宿主按舞台矩形定位并随父级的滚动和尺寸变化裁剪，切换标签或皮肤不移动 iframe。不要用 CSS 覆盖已选面板的显隐或用高层级元素遮住舞台；插件内部的 HTML 和 CSS 仍归功能插件作者所有。

Stage Surface 的最低版本为 `0.3.6`，`0.3.5` 的导入器不支持其主题字段和舞台组件。可查看 [Stage Surface 源码](examples/stage-surface/) 和 [stage-surface.wskin](examples/stage-surface.wskin)。修改源码后运行 `npm run skin:stage:build` 重新打包。示例使用独立的顶部标签和三栏工作区。现有运行时 Wasm 输出的 host widget 白名单维持原样，舞台通过声明式 components.json 提供。

## 当前运行时数据与权限

以下数据权限按组件或插件单独声明。授权按皮肤/插件版本、页面、组件和权限策略绑定；拒绝或撤销后，相应组件不再渲染或调用动作。服务端地址、密码、身份密钥、访问令牌、Cookie、私聊内容、原始音频和屏幕流不会传给皮肤。

| 权限 | 公开内容 |
| --- | --- |
| `session.status.read` | 当前连接状态、频道和显示名称。 |
| `session.channels.read` | 可见频道树、名称、层级、当前人数、服务器公布的人数上限和当前频道标记；不包含密码或服务器地址。 |
| `session.members.read` | 可见成员名称、频道、在线/说话状态及本人标记；不含头像图像。 |
| `session.memberAvatars.read` | 允许可信 `voice.member-cards` 控件在宿主内显示已缓存头像，图像字节和 URL 不进入皮肤数据。 |
| `chat.channel.read` | 当前公开文字频道中可见的消息，不含私聊。 |
| `favorites.read` | 收藏名称、类型、当前标记和不透明本地令牌，不含地址或凭据。 |
| `servers.quickList.read` | 收藏与最近服务器的名称、类型、当前标记和不透明本地令牌，不含地址或凭据。 |
| `audio.status.read` | 用户自己的麦克风/扬声器静音、降噪和伴奏状态，不含音频。 |
| `voice.whisper.status.read` | 悄悄话状态和已配置目标数量。 |
| `voice.screenShare.status.read` | 用户自己的屏幕共享状态。 |
| `voice.screenShare.read` | 当前可见共享的名称、来源、所有者名称、音频标记和观看人数，不含媒体流。 |

`ui.surface.replace` 授权公开首页或语音页的整页替换。`ui.input.read` 是独立的输入读取权限；用户同意后，插件可读取其输入框文本或浏览器自动填入值。v4 Wasm 模块导入 `ui_input_read` 同样需要该授权，未授权导入会在执行前被拒绝。密码、文件和隐藏输入始终不提供给插件。不要在插件输入框中要求用户输入密码或其他秘密。

`plugin.storage.local` 是隔离的小型界面偏好存储权限。v3 声明式组件授权后，宿主会将其有界本地 `state` 按“皮肤 → 插件/命名空间 → 组件 → stateScope”持久化到当前浏览器。宿主仅合并已修改的作用域，切换频道时会保留其他频道的配置。v4 有界 Wasm 插件则可通过宿主导入函数读写同一插件命名空间中的插件自有键。宿主保留 `ui-state:` 前缀作为声明式组件状态，不会注入 Wasm 快照，也拒绝 Wasm 读取、覆盖或删除这些键。插件不能取得原始 `localStorage`、其他皮肤/插件命名空间、Cookie、服务器地址或身份材料。单个插件命名空间最多 64 个键、单值 4 KiB、序列化总量 16 KiB；损坏或超限额的数据按安全迁移规则丢弃或拒绝写入，不影响宿主和其他插件。

v4 Wasm ABI 为同步、一次性任务内的 KV 桥：`storage_get(keyPtr, keyLen, outPtr, outCapacity)` 返回 UTF-8 JSON 值字节数，键不存在、键非法或输出缓冲不足时返回 `-1`；`storage_set(keyPtr, keyLen, valuePtr, valueLen)` 与 `storage_delete(keyPtr, keyLen)` 成功返回 `1`，配额、键长或值长不合法时返回 `-1`。宿主在每次任务开始时注入已提交快照（不含 `ui-state:` 保留键），任务内写入可立即被后续 `storage_get` 读到；只有任务成功结束后，最终脏键才会作为一次批量 KV 提交写入浏览器，任一键校验或总配额失败时整批不写入。执行超时、燃料耗尽、校验失败或 trap 的任务不会提交本轮存储变更；提交失败不会把已生成的 UI 输出伪造成执行失败，而会在沙箱结果中返回 `storagePersisted: false` 和错误原因。该桥不是异步数据库、网络存储或跨设备同步，也不提供枚举、原始 Storage 对象或其他插件命名空间。

访客授权界面按“界面与输入、频道与成员、聊天与服务器、音频与音量、通话与共享、诊断导出、本地偏好存储”分组展示；皮肤/插件版本或摘要变化导致重新授权时，会对比上一次本机授权并单独列出新增或不再申请的能力。该差异仅用于提示，旧授权的摘要、版本和权限策略校验仍然是唯一放行依据。

宿主动作只允许从公开运行时 API 中选择，并在调用时重新核对权限、参数和当前会话：

- `session.copyInviteLink`（`session.invite.copy`）打开宿主邀请对话框，生成并复制当前服务器/频道的限时票据链接。有效期为 1–43200 分钟；服务器密码及已成功使用的频道密码仅由服务端加密保存和使用，不传给皮肤或受邀浏览器。若本次会话尚未提供所需服务器密码或当前上锁频道密码，由宿主对话框向创建者收集。邀请凭据失效时提示受邀者联系创建者，不要求受邀者补输服务器密码。受邀者只需输入昵称，不能用链接参数覆盖票据绑定的服务器和频道。
  邀请对话框公开样式部件：`voice.invite.backdrop`、`voice.invite.dialog`、`voice.invite.form`、`voice.invite.create`、`voice.invite.copy`。这些钩子仅用于外观；输入值与票据不进入皮肤数据投影。
- `voice.joinChannel`（`session.channel.join`）仅请求加入当前公开可见的频道，继续使用宿主的频道密码和权限流程。
- `favorites.switch`（`favorites.switch`）与 `quickServers.switch`（`servers.quickList.switch`）使用不透明令牌选择本机已有目标，并复用宿主连接流程。
- `chat.sendMessage`（`chat.channel.send`）只向当前公开文字频道发送消息，不包括私聊。
- `ui.setState` 和 schema v3 的 `ui.toggleState` 只修改该组件隔离的本地状态。
- schema v3 还支持经相应权限验证的本人麦克风/扬声器静音、降噪、伴奏、输出音量、音频设置、断开连接、离开状态、悄悄话和屏幕共享操作。`voice.startScreenShare` 必须通过可信宿主控件触发，以保留浏览器的用户操作授权。
- 屏幕共享成员标记可读取 `session.members` 中的 `screenSharing` 和 `screenShareStreamId`；观看操作 `voice.joinScreenShare` 还需 `voice.screenShare.control`。

控件节点将 WebSpeak 原生控件放进皮肤布局，但不会暴露其内部状态或数据对象。事件可包含 click、dblclick、键盘、焦点、指针和拖放等受限类型；被动事件只能改动组件本地状态，敏感动作必须由可信的明确用户操作触发。宿主再次校验目标、令牌、共享 ID 和当前权限。

## v4 Wasm 运行限制与恢复

每个 v4 插件使用按皮肤、插件、版本、API、文件摘要和权限策略绑定的本地授权。安装不等于运行；内容或权限变化后须重新授权。运行时通过宿主过滤权限字段后提供结构化快照，不传递 DOM、原生 TeamSpeak 对象或网络/持久化 API。

| 资源 | 当前上限 |
| --- | ---: |
| 单份插件数据快照 | 48 KiB |
| 单次 UI 输入 | 64 KiB |
| 单次动态 UI 输出 | 256 KiB |
| Wasm 客体线性内存 | 4 MiB |
| Wasm 指令燃料 | 10,000,000 |
| 每个页面实例并发运行 | 2 个 worker |
| 等待队列 | 64 个任务；等待 120 秒后拒绝 |

Wasm 每轮最多读取一次输入并提交一个 UI 输出；首版宿主动作桥只接受可信 UI 事件同一轮执行提出的一个动作。共享屏幕采集不允许从异步动作启动，必须走可信宿主按钮。动态输出由宿主校验后创建安全 HTML/SVG 节点，不按 HTML 字符串执行；作者 CSS 限定在皮肤或插件容器中。切页、撤权、超时或插件错误会停止相应任务并恢复宿主界面。插件不能创建 DOM iframe、调用外部资源、导航页面或读写未授权的浏览器存储；`plugin.storage.local` 仅开放上述按插件隔离、有配额且由宿主提交的 KV ABI。

## 首页内容和文案

`content.json` 完全可选。WebSpeak 自带中文、英语、德语、俄语和日语的基础内容，因此纯美术皮肤无需复制翻译文件。若希望为皮肤定制部分文案，可按 locale 覆盖连接首页内容和公开界面文案；未定义的语言、字段或翻译键会回退到 WebSpeak 内容，不要求皮肤重复提供整套文字。当前允许 1–20 个 locale，locale 写作 `en`、`zh-CN`、`ja-JP` 等形式。`defaultLocale` 必须指向一个已定义的 locale。示例：

声明式 `components.json` 也可以显示皮肤自己的多语言文案。文本节点、字符串属性，以及组件 `name` / `accessibleName` 可使用 `{{skin.messages.<key>}}` 绑定。WebSpeak 会把皮肤 `content.json` 中 `defaultLocale`、当前语言代码和完整语言代码的 `messages` 合并到 `skin.messages`，当前语言内容覆盖默认文案；这个绑定适用于首页、语音页和 Demo 页的声明式组件。没有匹配的 key 会显示为空字符串，因此组件引用的 key 应在默认语言中提供。该本地化路径只提供皮肤包自身的文案，不会扩展 Wasm 插件的权限化运行时数据。

```json
{
  "defaultLocale": "en",
  "locales": {
    "en": {
      "home": {
        "eyebrow": "A room of your own",
        "title": "Talk",
        "titleAccent": "together",
        "description": "Join a voice room from your browser.",
        "welcomeTitle": "Join the room",
        "welcomeDescription": "Choose a name and connect.",
        "features": [
          { "title": "Clear voice", "description": "Low-latency Opus audio." }
        ]
      },
      "messages": {
        "home.connect": "Enter the room",
        "voice.activity-heading": "Voice activity",
        "demo.heroLead": "A preview customized by this skin."
      }
    }
  }
}
```

`home` 支持 `brandName`、`eyebrow`、`title`、`titleAccent`、`description`、`welcomeTitle`、`welcomeDescription` 和 `features`。普通文字最多 500 个字符；`features` 最多 8 项，每项的 `title` 最多 80 个字符、`description` 最多 240 个字符。功能卡片图标和状态由应用提供，皮肤不能通过 JSON 注入节点。

`messages` 的键是公开页面中翻译调用使用的键；首页/语音页键可在 `web/src/i18n/web-client.ts` 查找，演示页键使用 `demo.` 前缀加字段名（例如 `demo.heroLead`、`demo.speakingNow`）。每个 locale 最多覆盖 200 条，每条文案最多 500 个字符。键只能由小写字母开头，并包含字母、数字或点。语言回退顺序为默认 locale、当前语言和更具体的 locale；之后回退到 WebSpeak 原文。

管理后台的文字不读取皮肤包，不能通过 `messages` 修改。

## CSS 皮肤接口

### 自动隔离

运行时把 `skin.css` 的每个选择器限定在皮肤自己的公开页面根节点内：

```css
/* 选择器必须使用公开的页面/部件钩子；运行时再加上皮肤根作用域。 */
[data-ws-page="voice"] [data-ws-part="voice.member.avatar"] {
  outline: 2px solid var(--skin-accent);
  outline-offset: 4px;
}
```

实际规则会被限定在类似下面的根节点内，不会匹配 `/admin/**`：

```css
[data-ws-page="voice"] [data-ws-part="voice.member.avatar"]
```

也可以写 `:root { --skin-accent: ... }` 设置皮肤自己的变量；`:root` 会被转换成当前皮肤根。选择器必须包含 `:root`、`[data-ws-page]` 或 `[data-ws-part]`。不要写 `:global()`、`html`、`body` 或 Vue 内部 class 作为公开接口。组件 class 可能随版本调整，`data-ws-part` 才是皮肤作者接口。自定义变量名必须使用 `--skin-` 前缀，不能覆盖 WebSpeak 的内部令牌。

页面根节点使用 `data-ws-page` 区分 `home`、`voice` 和 `demo`。使用 `data-ws-state` 选择明确状态，如 `active`、`idle`、`current`、`open`、`closed`、`drag-over`、`dragging`、`speaking`、`connected`、`self`、`mine` 或 `other`。语音成员还提供 `data-ws-speaking="true|false"` 和 `data-ws-self="true|false"`。交互元素会带有 `data-ws-critical="true"`；没有专属部件名称的按钮、链接、输入框、滑块和可拖动成员会使用通用部件 `data-ws-part="control"`，并以 `data-ws-control-kind` 标出 `button`、`link`、`input`、`checkbox`、`range`、`select`、`textarea`、`menuitem` 或 `draggable`。

### 已发布的部件名称

下列名称来自当前前端模板。对新功能，作者可以先用通用 `control` 部件。新增公开的 `data-ws-part` 名称时，须同步登记在 `src/shared/skin-layout.ts` 中并更新本目录。宿主操作控件应具备 `host-action` 语义，交互控件的最小触控范围为 44 × 44 px。

服务器和频道密码弹窗共用 `auth.password.backdrop`、`auth.password.dialog`、`auth.password.decoration`、`auth.password.eyebrow`、`auth.password.title`、`auth.password.lead`、`auth.password.form`、`auth.password.label`、`auth.password.field`、`auth.password.field-icon`、`auth.password.error` 和 `auth.password.actions`。

服务器和频道密码弹窗共用 `auth.password.backdrop`、`auth.password.dialog`、`auth.password.close`、`auth.password.close-icon`、`auth.password.decoration`、`auth.password.eyebrow`、`auth.password.title`、`auth.password.lead`、`auth.password.form`、`auth.password.label`、`auth.password.field`、`auth.password.field-icon`、`auth.password.input`、`auth.password.error`、`auth.password.actions`、`auth.password.cancel`、`auth.password.submit`、`auth.password.spinner` 和 `auth.password.submit-icon`。

| 页面区域 | `data-ws-part` |
| --- | --- |
| 通用 | `app`、`app.toast`、`control`、`skin.trigger`、`skin.menu`、`skin.option`、`language.trigger`、`language.menu`、`language.option` |
| 首页 | `home`、`home.header`、`home.brand`、`home.header-tools`、`home.gateway-status`、`home.content`、`home.hero`、`home.hero.eyebrow`、`home.hero.title`、`home.hero.description`、`home.features`、`home.feature`、`home.visitors`、`home.visitors.orbit`、`home.visitors.icon`、`home.visitors.label`、`home.visitors.divider`、`home.visitors.total`、`home.visitors.spark`、`home.join-card`、`home.join-card.waveform`、`home.join-card.sonar`、`home.join-title`、`home.join-description`、`home.notice`、`home.form`、`home.server-target`、`home.field-label`、`home.field`、`home.relay-choice`、`home.relay-choice.copy`、`home.server-history`、`home.server-history.group`、`home.server-history.item`、`home.server-history.select`、`home.server-history.favorite-toggle`、`home.favorite-toggle`、`home.identity`、`home.identity-actions`、`home.identity-provider.button`、`home.identity-provider.label`、`home.identity-import.open`、`home.identity-export.button`、`home.identity-import-dialog`、`home.identity-import.header`、`home.identity-import.close`、`home.identity-import.textarea`、`home.identity-import.drop-zone`、`home.identity-import.file-button`、`home.identity-import.error`、`home.identity-import.security`、`home.identity-import.footer`、`home.identity-import.cancel`、`home.identity-import.submit`、`home.server-announcement`、`home.server-announcement.title`、`home.server-announcement.body`、`home.social-links`、`home.connection-status`、`home.connect`、`home.security-note`、`home.footer`、`home.community-dialog` |
| 语音工作区 | `voice.shell`、`voice.workspace`、`voice.header`、`voice.header-actions`、`voice.admin-console`、`voice.mobile-admin-console`、`voice.plugin-toolbar`、`voice.plugin-launcher`、`voice.plugin-launcher.shortcut`、`voice.plugin-rail`、`voice.plugin-rail.heading`、`voice.plugin-rail.list`、`voice.plugin-rail.app`、`voice.plugin-pin-toggle`、`voice.plugin-pin-button`、`voice.plugin-drawer`、`voice.plugin-drawer.group`、`voice.plugin-drawer.app`、`voice.breadcrumbs`、`voice.performance`、`voice.performance.panel`、`voice.performance.route`、`voice.performance.tabs`、`voice.performance.tab`、`voice.performance.metrics`、`voice.performance.status`、`voice.performance.webrtc-stats`、`voice.performance.events`、`voice.performance.event-filter`、`voice.performance.event-copy`、`voice.performance.trace-list`、`voice.performance.trace-row`、`voice.connection-status`、`voice.audio-status`、`voice.microphone-recovery`、`voice.microphone-recovery.retry`、`voice.poke`、`voice.scroll`、`voice.content`、`voice.activity`、`voice.activity.artwork`、`voice.activity-heading`、`voice.stage`、`voice.stage-header`、`voice.stage-tabs`、`voice.stage-tab`、`voice.stage-close`、`voice.stage-panel`、`voice.screen-share-error`、`voice.members`、`voice.members.empty`、`voice.member`、`voice.member.action-trigger`、`voice.member.avatar-wrap`、`voice.member.avatar`、`voice.member.mic-status`、`voice.member.name`、`voice.member.status`、`voice.member.live-indicator`、`voice.member.stop-share`、`voice.member.share-actions`、`voice.member-panel`、`voice.member-panel.heading`、`voice.member-panel.search`、`voice.member-panel.channels`、`voice.channel-group`、`voice.channel-group.heading`、`voice.channel-group.members`、`voice.member-row`、`voice.member-row.avatar`、`voice.member-row.copy`、`voice.member-row.flags`、`voice.member-row.volume`、`voice.whisper-strip`、`voice.audio-dock`、`voice.audio-dock.microphone`、`voice.audio-dock.microphone-panel`、`voice.audio-dock.output`、`voice.audio-dock.output-panel`、`voice.audio-settings`、`voice.audio-settings.device-select`、`voice.audio-settings.device-select-trigger`、`voice.audio-settings.device-select-chevron`、`voice.audio-settings.device-select-menu`、`voice.audio-settings.device-select-option`、`voice.mobile-more`、`voice.mobile-nav`、`voice.mobile-plugin-library` |
| KOOK 频道树与服务器切换 | `voice.server-switcher`、`voice.server-switcher.trigger`、`voice.server-switcher.menu`、`voice.server-switcher.item`、`voice.server-switcher.icon`、`voice.server-switcher.label`、`voice.server-switcher.current`、`voice.server-switcher.empty`、`voice.channel-tree.list`、`voice.channel-tree.empty`、`voice.channel-tree.node`、`voice.channel-tree.line`、`voice.channel-tree.expander`、`voice.channel-tree.row`、`voice.channel-tree.icon`、`voice.channel-tree.join-hint`、`voice.channel-tree.name`、`voice.channel-tree.count`、`voice.channel-tree.branch`、`voice.channel-tree.member`、`voice.channel-tree.avatar`、`voice.channel-tree.member-name`、`voice.channel-tree.member-muted`、`voice.channel-tree.member-screen-share`、`voice.channel-tree.member-speaking`、`voice.channel-tree.member-away` |
| 快速服务器 | `voice.favorite-servers.rail`、`voice.favorite-servers.rail.heading`、`voice.favorite-servers.rail.list`、`voice.favorite-servers.rail.item`、`voice.favorite-servers.server`、`voice.favorite-servers.avatar`、`voice.favorite-servers.tooltip`、`voice.favorite-servers.favorite-toggle`、`voice.favorite-servers.add`、`voice.favorite-servers.manage`、`voice.favorite-servers.strip`、`voice.favorite-servers.strip.item`、`voice.favorite-servers.strip.server`、`voice.favorite-servers.strip.favorite-toggle`、`voice.favorite-servers.strip.add`、`voice.favorite-servers.strip.manage`、`voice.favorite-servers.switch-status`、`voice.favorite-servers.current-toggle`、`voice.favorite-servers.dialog-backdrop`、`voice.favorite-servers.dialog`、`voice.favorite-servers.dialog.header`、`voice.favorite-servers.dialog.close`、`voice.favorite-servers.dialog.form`、`voice.favorite-servers.dialog.field`、`voice.favorite-servers.dialog.input`、`voice.favorite-servers.dialog.target`、`voice.favorite-servers.dialog.hint`、`voice.favorite-servers.dialog.actions`、`voice.favorite-servers.dialog.cancel`、`voice.favorite-servers.dialog.submit` |
| 语音传输方式 | `voice.performance.transport-mode` |
| 侧栏自定义与管理 | `voice.rail-context-menu.backdrop`、`voice.rail-context-menu`、`voice.rail-context-menu.header`、`voice.rail-context-menu.item`、`voice.rail-manage.backdrop`、`voice.rail-manage.dialog`、`voice.rail-manage.header`、`voice.rail-manage.close`、`voice.rail-manage.body`、`voice.rail-manage.servers`、`voice.rail-manage.add-server`、`voice.rail-manage.empty-servers`、`voice.rail-manage.server-list`、`voice.rail-manage.server`、`voice.rail-manage.recent-heading`、`voice.rail-manage.recent-list`、`voice.rail-manage.recent`、`voice.rail-manage.plugins`、`voice.rail-manage.open-library`、`voice.rail-manage.pinned-heading`、`voice.rail-manage.empty-plugins`、`voice.rail-manage.plugin-list`、`voice.rail-manage.plugin`、`voice.rail-manage.other-heading`、`voice.rail-manage.other-list`、`voice.rail-manage.other-plugin`、`voice.rail-manage.footer`、`voice.rail-manage.reset-cancel`、`voice.rail-manage.reset-confirm`、`voice.rail-manage.reset`、`voice.rail-manage.done` |
| 聊天与菜单 | `voice.chat`、`voice.chat.tabs`、`voice.chat.tab`、`voice.chat.heading`、`voice.chat.collapse`、`voice.chat.expand`、`voice.chat.restore`、`voice.chat.messages`、`voice.chat.event`、`voice.chat.message`、`voice.chat.message-avatar`、`voice.chat.message-body`、`voice.chat.message-bubble`、`voice.chat.empty`、`voice.chat.composer`、`voice.chat.status`、`voice.context-menu-backdrop`、`voice.context-menu`、`voice.context-menu.header`、`voice.context-menu.move-submenu` |
| 屏幕共享 | `voice.screen-share-status`、`voice.screen-share-settings`、`voice.screen-share-settings.heading`、`voice.screen-share-settings.fields`、`voice.screen-share-settings.note`、`voice.screen-share-settings.actions`、`voice.screen-player`、`voice.screen-player.stage`、`voice.screen-player.video`、`voice.screen-player.placeholder`、`voice.screen-player.exit`、`voice.screen-player.viewers`、`voice.screen-player.viewer-avatar`、`voice.screen-player.live`、`voice.screen-player.source`、`voice.screen-player.controls`、`voice.screen-player.assist`、`voice.screen-player.volume`、`voice.screen-player.fullscreen`、`voice.screen-preview.fullscreen`、`voice.screen-preview.settings`、`voice.screen-preview.stop` |
| `/demo` 演示页 | `demo.header`、`demo.brand`、`demo.header-tools`、`demo.badge`、`demo.skin-switcher`、`demo.language-switcher`、`demo.home-link`、`demo.reconnect`、`demo.reconnect.restore`、`demo.layout`、`demo.channels`、`demo.channels.heading`、`demo.channel`、`demo.channel.select`、`demo.channel.members`、`demo.main`、`demo.hero`、`demo.live`、`demo.hero.title`、`demo.hero.description`、`demo.hero.online`、`demo.wave`、`demo.voice-heading`、`demo.voice-grid`、`demo.voice-card`、`demo.avatar`、`demo.member-name`、`demo.member-status`、`demo.chat.heading`、`demo.chat.tabs`、`demo.chat.tab`、`demo.chat.messages`、`demo.chat.message`、`demo.chat.empty`、`demo.chat.composer`、`demo.chat.input`、`demo.chat.send`、`demo.actions`、`demo.actions.heading`、`demo.action.speaking`、`demo.action.poke`、`demo.action.reconnect`、`demo.note`、`demo.user`、`demo.poke-notification`、`demo.poke.dismiss` |
| 宿主外壳（皮肤根之外 / 宿主固定绘制） | 可主题化：`host.plugins.launcher`、`host.plugins.overlay`、`host.plugins.stage`、`host.watermark`、`host.hint`、`host.voice-status-decoration`；`host.recovery`（可经 `chrome.json#slots` 以胶囊或 `mode: "toolbar"` 的宿主按钮停靠，并可用 `--skin-recovery-*` / `--skin-host-*` 以及 `--skin-recovery-toolbar-*` / `--skin-host-toolbar-*` 令牌换肤）/ `host.permission` 与 `app.skin-load-recovery`（无 CSS 钩子；分别用 `--skin-permission-*` / `--skin-load-recovery-*` 令牌换肤，见下文）；`skin.library` 是皮肤菜单里的应用库入口 |
| 首页页脚拆分 | `home.footer`（容器，不可隐藏）、`home.footer.decoration`（装饰文案，可隐藏）、`home.footer.clear`（必要链接，受保护） |

`voice.member.avatar` 是语音活动区头像；`voice.member.mic-status` 在成员麦克风静音时显示，状态值为 `muted`；`voice.member.action-trigger` 是打开宿主成员操作菜单的按钮，由成员卡片小组件的 `options.memberActions` 控制；`voice.member-row.avatar` 是右侧成员树头像。语音成员列表的动态项提供 `.ws-voice-member-enter-active`、`.ws-voice-member-leave-active`、`.ws-voice-member-enter-from`、`.ws-voice-member-leave-to` 和 `.ws-voice-member-move` 动效钩子，可分别设置加入、离开和排序变化的过渡。状态属性还会使用 `current`、`drag-over`、`dragging`、`self`、`events-empty` 和 `messages-empty`。当前根节点以及屏幕共享播放器、弹窗、菜单都属于同一皮肤作用域。

`voice.channel-tree`、`voice.server-switcher`、`voice.server-header` 和 `voice.server-banner` 是 WebSpeak 可信宿主控件。频道树按 TeamSpeak 返回的层级展示语音频道与成员；展开按钮只改变本地显示。手机端轻触频道即可加入，桌面端可双击或聚焦后按 Enter 加入。切换期间，`voice.channel-tree.row` 和 `voice.channel-group.heading` 用 `data-ws-state="switching"` 标记目标频道。服务器栏布局让频道成员保持可见，折叠按钮只收起子频道。成员头像和语音状态只在宿主渲染的频道树中出现，不会传给皮肤插件。服务器头部在宿主中展示状态并按频道名筛选；切换入口只列出本机收藏和最近连接，可用不透明本地标识触发既有连接流程；地址、密码和身份材料不会传给皮肤组件。服务器欢迎区需 `session.status.read`，从 TeamSpeak `serverinfo` 读取横幅 URL 和欢迎语；没有可用内容时隐藏。欢迎语作为纯文本渲染；`voice.server-banner.image`、`voice.server-banner.welcome`、`voice.server-banner.icon`、`voice.server-banner.title` 与 `voice.server-banner.body` 可由布局编辑器调整。

首页快速连接、语音工作区的服务器切换器继续共用“收藏 + 最近连接”的完整列表；但左侧栏与移动端频道页的顶部快捷条只显示用户固定（收藏）的服务器，并按用户本机顺序排列，最近连接不会自动塞进侧栏。侧栏每项的星标按钮用于移除固定，移除不会删除最近连接；最近连接可在侧栏管理器中重新固定，或继续从首页、服务器切换器连接。皮肤可通过 `data-ws-state="favorite|recent"` 区分首页条目，通过 `data-ws-server-kind="favorite|recent"` 区分快捷条条目；默认侧栏中的条目均为 `favorite`。

侧栏服务器顺序和插件固定/排序只保存在当前浏览器（`webspeak:rail-layout:v1`），不会修改管理员设置、其他用户或服务端插件安装状态。插件默认显隐仍由管理员的 `toolbarPinned` 决定；用户显式固定或取消固定后以本机选择为准，取消固定只移出侧栏，不会关闭、卸载或禁用应用。未操作过的访客看到与旧版一致的固定插件列表和顺序。新增的 `voice.plugin-pin-toggle`（应用库抽屉）、`voice.plugin-pin-button`（应用库网格）以及 `voice.favorite-servers.manage` / `voice.favorite-servers.strip.manage`（管理侧栏入口）只用于外观；拖拽排序通过 `data-rail-drag-id` 和 `.dragging` 标记呈现，触屏长按与桌面右键共用 `voice.rail-context-menu*` 菜单。侧栏管理器和管理控制台新标签页链接同样只提供样式钩子：`voice.admin-console`（桌面通话页顶栏）、`voice.mobile-admin-console`（移动端“更多”面板）。内嵌移动网关（`mobileMode` 开启，`/api/public-config` 返回 `mobile: true`）没有管理控制台，因此管理控制台入口不渲染。

移动端“更多”面板中的 `voice.mobile-plugin-library` 是应用库入口。语音已连接且存在可用插件会话时可操作；如尚未授权第三方功能，点击会打开实例授权界面。该部件的布局语义为 `host-action`，最小触控尺寸为 44 × 44 px。

首页身份选项支持导入 TeamSpeak `.ini` 或身份字段，并可导出为 TeamSpeak `.ini`；导入弹窗解析身份的过程在浏览器本地完成。自定义皮肤可以分别调整身份操作按钮、粘贴区、拖放区域、安全提示和弹窗按钮，但不得隐藏或弱化权限继承与私钥安全提示。

`voice.performance.transport-mode` 是“语音状态”面板中的语音模式选择框。皮肤可调整其外观，布局编辑器按 `host-action` 保留至少 44 × 44 px 的触控范围。用户的选择保存在本机，切换时留在当前频道。自动模式先尝试 WebRTC，失败后回退至 WebSocket。WebRTC 优先模式在因临时连接故障回退后，等待 10 秒再额外重试一次。WebSocket 兼容模式只使用 WebSocket 传输语音。实际传输方式显示在 `voice.performance.route` 中。

`voice.activity.artwork` 是位于语音活动区内容上方的固定装饰平面。皮肤可以在其上绘制带透明背景的立绘，让角色压住成员卡片或直播画面的边缘；平面本身不占布局空间、不拦截点击，成员和播放器控件仍保持可交互。只通过背景图及背景定位/缩放来适配素材，不改变其定位和层级。

`voice.member-panel` 的 `::before` 是成员栏耳机/场景插画层，宿主已固定它的尺寸、位置、透视和前后层级；皮肤只需提供透明背景素材并调整背景显示、滤镜或阴影，不能自行定位或改变尺寸。消息空状态的 `::before` / `::after` 预留给气泡等小型装饰，宿主负责形状位置；皮肤可以绘制边框、底色和点状背景，但标题和说明文字仍由 WebSpeak 翻译并保持可见。

皮肤与语言选择器的触发按钮、菜单和每个选项都提供上述通用部件钩子。`skin.option` 另带有 `data-ws-skin-id`（内置项为 `builtin.light`、`builtin.dark` 和 `community.illusia-voice`，实例皮肤项为其清单 ID）；`language.option` 带有 `data-ws-language`。皮肤可以据此只装饰自己的选择项，而不影响其他皮肤、语言选项或选择器交互。例如：

```css
[data-ws-part="skin.option"][data-ws-skin-id="community.illusia-voice"][role="option"] {
  background-image: linear-gradient(110deg, #efffff, #c8f3f2);
}
```

### 宿主外壳主题化（v3 / v4 开放皮肤）

应用库窗口、水印、非关键提示与空状态装饰绘制在皮肤根之外；插件入口保留在语音工作区顶部工具栏。宿主提供第二个文档级作用域来主题化这些部件：

- 皮肤激活时，宿主在 `documentElement` 上设置 `data-ws-host-skin="<皮肤 ID>"`；停用或回退到内置皮肤时立即移除。
- 编译 `skin.css` 时，**只**命中下列宿主部件的单个选择器会被限定到 `:root[data-ws-host-skin="<皮肤 ID>"] …`，其余规则仍限定到 `.ws-skin-root[data-ws-skin="…"]`。宿主部件的选择器必须**以可主题化的 `[data-ws-part="host.…"]` 开头**，不能把 `:root`、`html`、`body` 或 `*:has(…)` 作为规则主体；`:root:has([data-ws-part="host.watermark"])` 一类写法会被拒绝。皮肤作者不能自己写 `html`、`body`、`data-ws-host-skin`、`data-ws-route`、`data-theme` 或 `data-ws-skin` 选择器，也不能在同一选择器里混用宿主部件与页面部件；宿主部件只对 schema v3/v4 开放皮肤生效。
- 宿主外壳的布局与层级：应用库外壳 `host.plugins.overlay` 仍由 WebSpeak 拥有——皮肤可改颜色、边框、圆角、阴影和素材，但不能用 `position`、`inset`、`z-index`、`transform`、尺寸等把它或其子元素变成全屏遮罩。装饰性宿主部件（`host.watermark`、`host.hint`、`host.voice-status-decoration`、`host.plugins.launcher`）可以被重定位、改变尺寸和动画化；恢复路径不依赖它们。
- 自定义变量仍必须使用 `--skin-` 前缀（不能覆盖宿主内部令牌），`@import`、脚本、`expression()`、`javascript:` 等仍被拒绝。
- 皮肤根作用域只在根内部向下生效。编译器会拒绝任何以 `:root` 开头、紧跟兄弟组合符（`+` / `~`）的选择器，例如 `:root ~ *`、`:root ~ [data-ws-host-layer]` 或 `:root:hover + div`；这类规则会被改写为皮肤根的兄弟选择器，从而够到 body 上的宿主层。`:root [data-ws-part="home.header"]`、`:root > [data-ws-part=…]` 这类后代/子代写法仍然可用。
- 宿主自有层的属性 `data-ws-host-layer`、`data-ws-host-recovery`、`data-ws-host-recovery-toolbar`、`data-ws-host-layer-content` 与 `data-ws-recovery-action` **不是皮肤钩子**：它们不在公开部件表中，编译器会按名称拒绝引用它们的皮肤选择器（包括 `:root [data-ws-host-layer]`、`:root [data-ws-part="home.header"] [data-ws-host-recovery-toolbar]` 这类带公开钩子的混合写法）。
- 无 Popover API 或顶层提升被拒绝时，恢复胶囊会退回固定宿主层并使用 32 位最大 `z-index: 2147483647`。宿主层在 `#app` 之后追加到 `document.body`；与树内皮肤层同为最大层级时，后绘制的宿主层仍在上面。顶层（top layer）路径的 `showPopover()` / `showModal()` 仍高于两者。

可主题化的宿主部件：

| 部件 | 内容 |
| --- | --- |
| `host.plugins.launcher` | 语音工作区顶部的插件按钮（颜色、尺寸、圆角、背景图均可改；也可声明式隐藏） |
| `host.plugins.overlay` | 应用库浮层窗口外壳；**不含**权限对话框里的批准/拒绝（`host.permission`） |
| `host.plugins.stage` | 内置或主动启用舞台的开放皮肤中承载嵌入式插件的区域。桌面三栏布局下位于中栏，窄屏下位于语音页。切换标签保留正在运行的应用。 |
| `host.watermark` | 页面大淡 WebSpeak 品牌水印 |
| `host.hint` | 非关键提示文案（「音频控制始终保留…」一类） |
| `host.voice-status-decoration` | 右栏空的 Voice status 装饰条；与必要状态 `voice.connection-status`、`voice.audio-status` 完全分开 |

### 恢复入口与授权对话框：结构上不可被皮肤触及

`host.recovery`（恢复入口）与 `host.permission`（授权对话框）是可信宿主控件。它们**不是**可供皮肤选择或直接改写的 CSS 钩子；当前客户端把两者渲染在 `Teleport` 到 `body` 的宿主层里，该层满足下面三条，编译后的皮肤 CSS 无法命中、遮挡或禁用它们。皮肤可以通过下文「受保护控件的主题化」中的受控令牌让它们融入外观，`host.recovery` 还可以通过 `chrome.json#slots` 停靠到皮肤布局，或声明 `mode: "toolbar"` 后以无胶囊壳的宿主按钮并入皮肤顶栏（见下文「工具栏模式」）：

1. **闭合 Shadow DOM**：内容位于 `attachShadow({ mode: "closed" })` 的根内。作者 CSS（无论影子根开或闭）不能跨越 shadow 边界；宿主层元素本身也不带任何 `data-ws-part`，因此连文档级宿主作用域（`:root[data-ws-host-skin="…"] [data-ws-part="host.…"]`）也匹配不到。
2. **顶层（top layer）**：恢复入口是 `popover="manual"`，授权对话框是 `<dialog>` + `showModal()`。顶层绘制高于所有普通层叠上下文，包括皮肤把某个公开部件写成 `position: fixed; inset: 0; z-index: 2147483647` 的全屏层。
3. **不依赖可主题化浮层**：恢复面板的「使用内置皮肤」直接重置到内置 Day/Night 皮肤，不经过 `host.plugins.overlay`；即使皮肤把该浮层写成 `display: none !important` 或 `pointer-events: none`，重置仍然生效。「应用库」按钮只是一条便利路径，会走常规应用库浮层，因此不是兜底路径。

**显示规则**：替换页面布局、声明恢复插槽或隐藏皮肤选择器时，宿主会显示恢复入口。可以通过 `chrome.json#slots` 停靠到皮肤锚点，或通过 `mode: "toolbar"` 使用宿主工具栏按钮。已连接时，如果应用库可用且没有可达的启动器，宿主会显示恢复入口作为备用。只要应用库可用，恢复快捷键就会同时显示「使用内置皮肤」和「应用库」。

**键盘快捷键**：第三方皮肤被允许时，`Ctrl+Alt+Shift+R`（macOS 为 `⌘+⌥+⇧+R`）随时把同一宿主层恢复入口召唤到顶层并聚焦第一个按钮；无论胶囊是停靠、浮动还是被 `mode: "toolbar"` 替换，快捷键都会临时隐藏工具栏并显示完整胶囊。macOS 上 ⌥ 会把字母键变成派生字符（美式为 `®`），宿主同时按物理键码 `KeyR` 判定，所以该组合键仍然生效。它不与 WebSpeak 现有快捷键或浏览器常用快捷键冲突。监听器运行在捕获阶段，皮肤或插件脚本提前调用 `preventDefault()` 不会吞掉该组合键。

`host.recovery` 与 `host.permission` 这两个名称仅保留为文档/布局元数据中的概念标识，**不对应可被皮肤命中的 DOM 钩子**。当前客户端没有渲染 `host.permission` 元素；授权界面由宿主自己的 `InstanceAuthorization` 对话框绘制，它和恢复胶囊一样位于闭合 Shadow DOM 的顶层。皮肤加载失败的横幅保留 `app.skin-load-recovery` 部件标识（「切换到内置皮肤」），它同样运行在闭合 Shadow DOM 宿主层中。三者都只能通过受保护控件令牌间接换肤，编译后的皮肤 CSS 无法命中或改写它们。`skin.library` 是皮肤菜单里的应用库快捷入口，可作辅助路径，但**不是**兜底。

恢复入口的宿主层与授权对话框的宿主层各自独立；两者都不与装饰同父，因此 `[data-ws-part="host.watermark"] ~ *` 一类兄弟选择器也碰不到它们。

#### 将恢复入口停靠到皮肤布局（`chrome.json#slots`）

第三方皮肤可以在 `chrome.json` 中用 `slots` 声明一个自己已经拥有的布局锚点，让恢复入口停靠在皮肤界面里，而不是固定盖在左下角。默认仍是带胶囊壳的恢复胶囊；显式写 `mode: "toolbar"` 时改为无胶囊壳的宿主按钮，可直接并入皮肤顶栏。两种形态都是宿主控件：皮肤只提供锚点部件名和视觉令牌，无法取得它们的 DOM、点击处理或 CSS 选择器；未知的 `data-ws-*` 属性仍由生成界面拒绝。内置/官方皮肤通常没有 `chrome.json`，行为完全不变；Classic 例外，它用 `chrome.json` 把「使用内置皮肤」恢复按钮停靠到顶栏。

```json
"slots": {
  "host.recovery": { "anchor": "voice.audio-dock", "align": "start", "compact": true }
}
```

| 字段 | 规则 |
| --- | --- |
| 键名 | `host.recovery` 表示整组恢复入口（胶囊或 toolbar 组合）；`host.recovery.built-in` 与 `host.recovery.library` 表示两个独立按钮，只接受 toolbar 形态。同一份 `chrome.json` 只能二选一：声明了 `host.recovery` 就不能再声明独立按钮键，反之亦然。未知键或未开放控件会被拒绝，错误码为 `SKIN_CHROME_SLOT_INVALID`。 |
| `anchor` | 必填，必须是 `.ws-skin-root` 内已存在的 `data-ws-part` 名称，或 1–8 个候选名称组成的数组（按页面/组件变体排列，重复项自动去重）；宿主按顺序取第一个可见匹配，因此同一份声明可同时覆盖首页和语音页。每个候选名最长 240 字符，不能是 `host.*`，也不能是任何可信宿主部件（如 `app`、`voice.connection-status`、`auth.password.*`）。锚点不存在、`display:none`、`visibility:hidden`、完全透明、被裁剪、尺寸过小或大部分移出视口时都会回退。 |
| `align` | 可选，`start`、`center` 或 `end`，默认 `end`；控件在锚点矩形内按此水平对齐，并垂直居中。 |
| `compact` | 可选布尔值；为 `true` 时停靠后的胶囊折叠为 ◈ 标记，悬停或聚焦后展开。仅胶囊模式可用；`mode: "toolbar"` 与 `compact: true` 同时出现会被拒绝。 |
| `mode` | 可选，`"capsule"` 或 `"toolbar"`。`host.recovery` 省略时保持历史默认 `"capsule"`（旧皮肤无需改动）；`host.recovery.built-in` / `host.recovery.library` 省略时为 `"toolbar"`，且显式写 `"capsule"` 会被拒绝。模式必须显式声明，宿主不会从 `compact` 或其他字段推断。 |
| `appearance` | 可选，`"label"`（默认）、`"icon"` 或 `"icon-and-label"`，只接受 toolbar 模式。`label` 保持旧文字按钮；`icon` 使用宿主 16px 图标、24px 宽按钮和零内边距；`icon-and-label` 同时显示图标和本地化文字。三种形态都保留 `aria-label` / `title`。胶囊只接受 `label`；未知值或胶囊中的图标形态会以 `SKIN_CHROME_SLOT_INVALID` 拒绝。 |

`anchor` 写的是宿主渲染后的完整部件名，而不是组件 id：

- v3 `components.json` 组件根：`skin.<page>.<componentId>`。
- v3 组件中带 `part` 的节点：`skin.<page>.<componentId>.part-<part>`；按钮、链接、输入、`role="button"` 或绑定了用户事件的可交互节点会渲染为 `skin.<page>.<componentId>.control-part-<part>`。推荐在 surface 里放一个专门的非交互空节点并设置稳定的 `part`（例如 `skin.voice.harbor-dock.part-anchor`），避免名称随交互语义变化。
- v4 运行时插件生成的节点：`skin.<page>.runtime_plugin_<pluginId>__<componentId>.part-<part>`（同样有 `control-` 变体）。插件 UI 与 `data-ws-skin-mount` 挂载点都位于 `.ws-skin-root` 内，因此也能作为锚点。

**这不是编译期限制。** `skin.css` 校验器不会因为是否声明 `slots` 而改变，也不会生成额外的隐藏或定位规则；停靠完全由宿主运行时完成。胶囊或 toolbar 按钮位于顶层，会挡住它下面的一切，因此宿主还会检查控件的占位（按观察到的最大尺寸计算，紧凑模式展开后的宽度也算在内）是否压到了可见的受保护控件（`PROTECTED_PART_IDS`，例如 `voice.audio-dock.microphone`、`voice.audio-dock.output`、`home.footer.clear`、`voice.connection-status.reconnect`）；锚点的祖先容器（如包住专用锚点的 `voice.audio-dock`）不算，锚点自身只有在它是或包含可交互控件时才算。压到时同样回退。示例 `host-chrome-demo` 因此把胶囊靠 `start` 对齐在音频栏左侧的说明文字上，避开右侧的麦克风/输出按钮。锚点一旦不可用，胶囊立即回到默认左下角（仍在闭合 Shadow DOM 和顶层，皮肤无法遮挡或隐藏）。为避免闪烁，回退后需要连续 2 次检查都通过才会重新停靠；停靠期间约每 400 ms 复查一次，浮动态保持原来的 1 s 节奏。窗口缩放、滚动和锚点/胶囊尺寸变化都会触发复查。

**浮动位置的运行时避让。** 没有停靠（未声明 `slots`，或锚点回退）时，恢复胶囊默认在左下角；宿主约每 400 ms（以及每次点击后约 150 ms）检查一次它是否盖住了皮肤里可见、处于最上层的可交互控件（按钮、链接、输入框、`[tabindex]` 自定义按钮、iframe 等；禁用的“发送”按钮也算，透明度为 0 的不算；受保护部件权重最高，其次是打开的对话框/底部弹层里的控件；只因位于皮肤根 `app` 之内的普通按钮不算受保护）。盖住时，胶囊会换到左下、右下、左上、右上、左中、右中、底部居中、顶部居中里遮挡最少的位置，但不会换到鼠标最后所在的位置或当前聚焦的控件上；只有收起能至少让出一个控件时，才收成只显示 ◈ 的紧凑形态（悬停、聚焦或点按展开）。鼠标悬停（触屏上不算残留的悬停）或焦点在胶囊内时不会移动。为避免闪动：遮挡要持续约 250 ms 才移动，两次移动至少相隔 1 s，10 s 内移动超过 6 次就停在默认角落 10 s（期间若默认角落盖住了控件，最多再挪开一次，之后保持不动）；判断某个控件是否被盖住时会“看穿”短暂出现的提示条（`app.toast`）和另一个宿主浮动控件，提示条暂时挡住的控件仍按存在计算，不会因此把那个角落误判为空闲；同一页面内，当前位置不遮挡时不会为了回到默认角落而移动（默认角落“看起来空”可能只是被模态对话框的遮罩或提示条暂时挡住）；进入或离开语音页、切换皮肤时，宿主会在约 1.5 s 内跳过确认等待和最短间隔、连续复查几次，并在默认角落和当前位置都空闲（鼠标也不在那里）时回到默认角落，免得为上一屏选的位置盖住下一屏新出现的控件。位置计算和 CSS 一样计入 `env(safe-area-inset-*)`（刘海屏、底部手势条）。宿主自带的应用库悬浮按钮（皮肤没有提供 `voice.plugin-launcher` 挂载点时出现在右下角）使用同一套避让，两者也互相避开。这同样只是运行时行为，不新增任何 `skin.css` 编译期限制；皮肤作者无需为它做任何事，但如果希望胶囊固定在设计好的位置，仍建议用 `slots` 停靠。

**样式令牌**：皮肤可在皮肤根（`:root`）、锚点或锚点的祖先上设置下列普通 `--skin-*` 变量；宿主从锚点（存在时）或活动皮肤根的计算样式读取、校验，再写入闭合 Shadow DOM 内部的宿主变量。没有声明 `slots` 的皮肤也能用这些令牌给浮动态胶囊换肤；锚点仍在 DOM 中时，停靠态和浮动态都会继续使用这些令牌；锚点被移除或隐藏时，宿主读取皮肤根上可继承的值，否则使用默认值。每个 `--skin-recovery-*` 都有全局回退 `--skin-host-<同名>`，`--skin-recovery-*` 优先；只有颜色对比度不达标时整组颜色才回退到宿主默认值。声明了插槽但没写颜色令牌时，胶囊使用不透明的宿主默认色（白底），而不是无插槽时的半透明底。这些胶囊令牌也是 toolbar 颜色的最终回退；toolbar 的圆角、内边距、高度和阴影使用下一节自己的默认值，不会继承胶囊的 999px 圆角或浮动阴影。

| 令牌 | 规则 |
| --- | --- |
| `--skin-recovery-accent` | 强调色，用于紧凑模式焦点框和「使用内置皮肤」按钮的边框。与背景的对比度必须 ≥ 3，否则整组颜色回退。该按钮自身固定为浅色底 `#fff7ed`，如果强调色在这块浅底上对比度不足 3，只有这个按钮的边框改用宿主默认 `#b45309`，其余位置仍用皮肤强调色。 |
| `--skin-recovery-background` | 胶囊和按钮背景。宿主强制不透明（alpha 视为 1）。 |
| `--skin-recovery-foreground` | 文字色。与背景的对比度必须 ≥ 4.5。 |
| `--skin-recovery-border` | 胶囊和普通按钮的边框色。与背景的对比度必须 ≥ 3，否则使用宿主默认边框；不影响固定浅色底的「使用内置皮肤」按钮。 |
| `--skin-recovery-radius` | 圆角，只接受 px 长度并限制在 0–999；其他值使用宿主默认 999px。 |
| `--skin-recovery-font` | 字体族列表，只允许字母、数字、空格、逗号、引号和连字符，最长 120 字符；列表中只要出现皮肤用 `@font-face` 注册的字体就整项忽略（只认系统已安装字体和通用族名）；其他值使用宿主默认字体。 |
| `--skin-recovery-size` | `small`（默认）、`medium` 或 `large`。宿主映射为固定指标：按钮最小命中高度 28 / 32 / 36 px，最小字号 11 / 12 / 13 px；皮肤不能把这些值降到宿主下限以下。 |

颜色建议使用 `#rgb`、`#rrggbb`、`rgb()` 或 `rgba()`；宿主通过影子根内的探针元素让浏览器解析颜色，再按 WCAG 相对亮度检查对比度。无效、缺失或无法解析的值使用宿主默认颜色（强调色 `#b45309`、背景 `#ffffff`、文字 `#31524f`）。

**紧凑模式**：`compact: true` 且成功停靠时，胶囊只显示 ◈ 标记；标记本身达到当前尺寸档位的最小命中区域，区域保留可访问名称，鼠标悬停、键盘聚焦或点按/轻触 ◈ 时展开为完整按钮；点按展开会保持到焦点离开胶囊、在胶囊外按下指针或按 Escape。新皮肤激活后、胶囊首次成功停靠起的约 5 秒内始终显示完整胶囊（从停靠时刻开始计时，皮肤加载慢也不会提前收起），避免用户找不到恢复入口；用快捷键召唤时也始终完整显示。展开/收起不使用动画，`prefers-reduced-motion` 下同样没有过渡。

**键盘快捷键**：`Ctrl+Alt+Shift+R`（macOS 为 `⌘+⌥+⇧+R`）在停靠、浮动态和紧凑模式下行为一致：显示完整胶囊并聚焦第一个按钮，焦点离开胶囊后紧凑模式重新生效；它仍在捕获阶段处理，皮肤或插件的 `preventDefault()` 无法吞掉。

#### 工具栏模式：把恢复按钮并进皮肤顶栏（`mode: "toolbar"`）

默认的恢复入口是带胶囊壳的浮动/停靠胶囊。若皮肤顶栏已有自己的按钮风格，可以在 `chrome.json` 中显式声明 `mode: "toolbar"`，让宿主在锚点位置绘制**无胶囊壳的真实宿主按钮**。按钮仍由宿主创建、标注、聚焦和点击，位于闭合 Shadow DOM 的顶层；皮肤只提供锚点、`appearance` 形态声明和 `--skin-recovery-toolbar-*` 令牌，不能替换宿主图标、文案、顺序、点击处理或取得 DOM。`.ws-host-toolbar`、`data-ws-host-recovery-toolbar` 与 `data-ws-recovery-action` 都不是公开钩子，皮肤选择器引用它们会被拒绝。

两种声明方式互斥，同一份 `chrome.json` 只能选一种：

**组合式**（两个动作共用一个锚点，并排成一组，顺序为先「使用内置皮肤」、后「应用库」）：

```json
"slots": {
  "host.recovery": {
    "mode": "toolbar",
    "appearance": "icon",
    "anchor": ["home.header", "voice.header"],
    "align": "end"
  }
}
```

**独立式**（每个动作有自己的锚点，可放在顶栏两侧或不同部件上）：

```json
"slots": {
  "host.recovery.built-in": {
    "mode": "toolbar",
    "appearance": "icon-and-label",
    "anchor": ["home.header-tools", "voice.header-actions"],
    "align": "end"
  },
  "host.recovery.library": {
    "mode": "toolbar",
    "appearance": "icon",
    "anchor": ["home.header-tools", "voice.header-actions"],
    "align": "start"
  }
}
```

上面只是示意：两个独立按钮若使用同一锚点，应选不同的 `align` 或不同锚点，否则会互相覆盖。

规则：

- `mode` 省略时，`host.recovery` 仍是 `capsule`，旧皮肤行为不变；独立按钮键省略时是 `toolbar`，显式写 `capsule` 会被拒绝。模式必须显式声明，宿主不会从 `compact` 或其他字段推断。
- `compact` 只适用于胶囊；toolbar 配 `compact` 会被拒绝。toolbar 不会折叠成 ◈；`appearance` 省略时仍显示完整文字按钮。
- `appearance: "icon"` 只改变 toolbar 的可见内容，不移除按钮的可访问名称。宿主图标为内联 SVG，`aria-hidden="true"`；按钮保留当前语言的 `aria-label`，`title` 仍说明动作/快捷键。`icon-and-label` 同时显示图标和文字。快捷键与失败回退始终使用完整文字胶囊，不受 toolbar 外观影响。
- 组合式下「应用库」按钮只在应用库可用（已连接且插件会话就绪）时渲染；「使用内置皮肤」始终渲染。
- 独立式下每个动作独立停靠：一个锚点失效只把该动作放回浮动胶囊，另一个仍留在工具栏；两个都失效时显示完整浮动胶囊。toolbar 模式下的胶囊永不折叠，因为它是兜底入口而不是设计目标。
- 回退、抗抖动和复查节奏与胶囊相同：锚点失效立即回退；恢复后需连续 2 次检查通过才重新停靠；停靠时约 400 ms 复查，浮动时约 1 s。
- 锚点候选数组按顺序取第一个可见项；页面切换、皮肤重载或锚点显隐后会重新解析，不要求重新绑定。
- 快捷键 `Ctrl+Alt+Shift+R` / `⌘+⌥+⇧+R` 会隐藏工具栏并召唤完整胶囊；关闭（Escape 或焦点离开）后，锚点仍有效的 toolbar 自动恢复。快捷键仍在捕获阶段处理。
- 按钮的最小命中高度、可见图标/文字、焦点环和指针/键盘操作都由宿主保证；皮肤不能通过选择器隐藏 toolbar、移除可访问名称或把按钮变成零尺寸。`appearance` 只能选择宿主提供的三种形态。

**应用库去重**：只要皮肤声明了 toolbar 形式的恢复入口（组合式的 `host.recovery`，或独立式的 `host.recovery.library`），并且应用库可用，宿主就把工具栏里的「应用库」按钮当作该页唯一的应用库入口，并隐藏普通的 `host.plugins.launcher`。即使锚点失效、入口退回浮动胶囊，启动器仍保持隐藏（胶囊继续提供应用库按钮），避免同一页出现两个入口；应用库不可用时启动器照常显示，工具栏也不渲染该按钮。这个去重只影响 toolbar 声明，不改变普通胶囊皮肤或内置皮肤。

**工具栏令牌**：皮肤在皮肤根、锚点或锚点祖先上声明下列普通变量；宿主从每个按钮当前锚点的计算样式读取、校验，再写入闭合 Shadow DOM。每个 `--skin-recovery-toolbar-*` 都有全局回退 `--skin-host-toolbar-*`，前者优先。组合式和独立式按钮共用同一组变量名；由于值按锚点继承，不同页面或不同锚点可以给同一变量不同的值。

| 令牌 | 默认与规则 |
| --- | --- |
| `--skin-recovery-toolbar-background` | 按钮背景。省略时沿用已解析的胶囊底色（`--skin-recovery-background` / `--skin-host-background` / 宿主白色）。完全透明（`transparent` 或 alpha 0）会保留；非零 alpha 仍按旧规则转为不透明 RGB。 |
| `--skin-recovery-toolbar-foreground` | 图标/文字色。与不透明按钮背景的对比度必须 ≥ 4.5；背景透明时改与 `surface` 令牌或宿主采样的锚点/祖先不透明底色比较。整组颜色不可读时，背景和文字一起回退到已解析的胶囊配色。 |
| `--skin-recovery-toolbar-border` | 边框色。完全不透明时与有效背景的对比度必须 ≥ 3，否则使用已解析的胶囊边框；完全透明边框有效。 |
| `--skin-recovery-toolbar-hover-background` | 悬停背景，默认使用正常背景；宿主独立检查悬停后的文字对比度，不合格时回退到正常背景。 |
| `--skin-recovery-toolbar-hover-border` | 悬停边框，默认使用正常边框；校验颜色语法，允许 Classic 的 subtle `#b8cfe8` 边缘，不强制 3:1。 |
| `--skin-recovery-toolbar-surface` | 可选的完全不透明底色，仅用于透明按钮/悬停背景的文字对比度检查，不绘制按钮本身。优先级为 per-part、global、锚点/祖先计算背景采样、宿主白色。渐变或图片顶栏应显式提供该令牌。 |
| `--skin-recovery-toolbar-radius` | 圆角，px 长度，限制 0–24，默认 6；胶囊的 999px 不会带入 toolbar。 |
| `--skin-recovery-toolbar-font` | 字体族列表，规则与胶囊相同：只接受已安装字体或通用族名，皮肤 `@font-face`（包括 `ws-` 前缀）整项忽略。 |
| `--skin-recovery-toolbar-font-size` | 字号，px，默认沿用当前尺寸档位的宿主字号（≥ 11/12/13 px），限制 11–20 px；不能低于宿主下限。 |
| `--skin-recovery-toolbar-padding` | 一个或两个长度值（`上下 左右`，或一个值表示四边相同），默认 `6px 12px`，每个方向限制 0–48 px；接受 px 和无单位 `0`。`appearance: "icon"` 时宿主强制零内边距。 |
| `--skin-recovery-toolbar-height` | 最小高度，px。省略时保持当前尺寸档位的 28/32/36 px；显式值限制 22–72 px，因此 Classic 22px 仅在 toolbar 生效。胶囊仍保持 28/32/36 px。 |
| `--skin-recovery-toolbar-shadow` | `none` 或单个简单 `box-shadow`（2–4 个 px 偏移/尺寸加一个颜色，最长 160 字符），默认 `none`。`url()`、`var()`、多个阴影和额外声明一律忽略为 `none`，胶囊阴影不会带入。 |
| `--skin-recovery-toolbar-gap` | 组合式两个宿主按钮之间的间距，px，默认 4，限制 0–16；Classic 可设 `1px`。独立式各自只有一个按钮。 |
| `--skin-recovery-toolbar-icon-size` | 宿主图标边长，px，默认 16，限制 12–24。`appearance: "icon"` 时按钮宽度为 `max(24px, icon-size + 8px)`，16px 图标对应 Classic 24px 按钮。 |

无效、不可读的颜色，越界的字号/高度/内边距/间距/图标尺寸，皮肤字体和非法阴影都只会回退到可见的宿主默认值，不会隐藏按钮。toolbar 文案由宿主按当前界面语言本地化，长文本换行而不是裁掉；`prefers-reduced-motion` 下同样没有过渡。

**Classic 麦克风按钮对齐示例**（22px 高、透明底、1px 边框、2px 圆角、11px 字号、16px 图标、1px 组间距）：

```css
:root {
  --skin-host-toolbar-background: transparent;
  --skin-host-toolbar-foreground: #1a1a1a;
  --skin-host-toolbar-border: transparent;
  --skin-host-toolbar-hover-background: #eaf2fd;
  --skin-host-toolbar-hover-border: #b8cfe8;
  --skin-host-toolbar-radius: 2px;
  --skin-host-toolbar-font-size: 11px;
  --skin-host-toolbar-padding: 0 4px;
  --skin-host-toolbar-height: 22px;
  --skin-host-toolbar-gap: 1px;
  --skin-host-toolbar-icon-size: 16px;
  --skin-host-toolbar-surface: #ffffff;
}
```

配合 `"appearance": "icon"` 使用。`surface` 只参与可读性计算；顶栏实际不是白色时应改成真实不透明底色。图标按钮的零内边距由宿主强制执行，`padding` 令牌仍用于 `label` / `icon-and-label`。

**旧 slots 兼容**：旧包里的 `{ "anchor": ..., "align": ..., "compact": ... }` 没有 `mode`，仍按胶囊停靠，行为不变；`chrome.json` 的其它字段（`visibleParts`、`hiddenParts`、`icons`）不受影响。只有显式写 `mode: "toolbar"` 才会切换形态。

**不影响其它宿主控件**：工具栏令牌只作用于恢复按钮。授权对话框（`--skin-permission-*`）和皮肤加载失败横幅（`--skin-load-recovery-*`）继续使用各自令牌与默认外观；本节的变量不会改变它们。

#### 受保护控件的主题化

30 个受保护部件里，`host.recovery`、`app.skin-load-recovery` 和授权对话框由宿主在闭合 Shadow DOM 中绘制，`host.permission` 目前没有渲染点；其余 27 个都渲染在 `.ws-skin-root` 内（服务器/频道密码弹窗也在根内，不是 `Teleport`）。开放皮肤（schemaVersion 3/4）可以直接用 `skin.css` 给它们换肤；宿主只保留「不能隐藏 / 不能移出视口 / 不能禁用 / 使用内置皮肤的路径不能被切断」四条底线。

**应用 DOM 内的受保护控件。** 颜色、`var()` 颜色、纯色/渐变/包内位图背景、边框、圆角、`font-family`/`font-size`、内边距、宽高、`box-shadow`、`text-shadow`、`filter`（字面值）、`outline` 等纯视觉属性都可以写：

```css
[data-ws-part="voice.audio-dock.microphone"],
[data-ws-part="auth.password.dialog"],
[data-ws-part="home.footer.clear"] {
  color: var(--skin-ink);
  background: linear-gradient(135deg, #0f172a, #1e3a5f);
  border: 2px solid var(--skin-accent);
  border-radius: 16px;
  font: 600 14px/1.4 Tahoma, "Segoe UI", sans-serif;
  padding: 10px 16px;
  min-width: 56px;
  min-height: 56px;
  box-shadow: 0 8px 24px #0006;
}
```

以下规则仍会被拒绝，因为它们会隐藏、禁用或把控件移出视口：`display:none`、`visibility:hidden/collapse`、`opacity:0`、`pointer-events:none`、使 `clip`/`clip-path`/`mask` 完全裁掉内容、`transform`/`scale` 缩到 0、`inset`/`top`/`left`/`margin` 等把控件推到视口外，以及在这些隐藏/移动属性上使用 `var()`/`attr()`。`margin` 仍算移动属性，所以 `margin: var(--skin-gap)` 会被拒绝；普通的小 `margin` 数值可以写。自定义变量仍然只能使用 `--skin-` 前缀。

个别受保护部件的子元素（例如音频面板和音频设置里的 `<input type="range">`）由 Vue 写入内联 `style`；要给滑轨本身换肤，用视觉属性的 `!important` 覆盖即可，受保护的外壳不受影响。

**宿主自有的受保护控件。** `host.recovery`、`app.skin-load-recovery` 横幅和授权对话框在闭合 Shadow DOM 内，皮肤 CSS 不能命中。宿主提供一组统一的令牌；皮肤把变量写在活动皮肤根（`:root`，编译后就是皮肤根）上即可，恢复胶囊也接受写在锚点或其祖先上的值：

| 控件 | 每部件前缀 | 说明 |
| --- | --- | --- |
| `host.recovery` | `--skin-recovery-*` | 兼容原有令牌；写到锚点、锚点祖先或皮肤根上都有效 |
| `app.skin-load-recovery` | `--skin-load-recovery-*` | 皮肤加载失败时出现的顶部横幅；只换肤，不参与停靠。令牌取自横幅出现时的**活动**皮肤：加载失败后宿主会退回内置皮肤（内置皮肤不声明令牌），所以失败皮肤自己的值通常不会作用在自己的横幅上，横幅保持默认琥珀色 |
| 授权对话框（`host.permission` 概念） | `--skin-permission-*` | `host.permission` 没有 DOM 渲染点；令牌作用于宿主自己的授权对话框 |

每个每部件令牌都有全局回退：`--skin-host-accent`、`--skin-host-background`、`--skin-host-foreground`、`--skin-host-border`、`--skin-host-radius`、`--skin-host-font`、`--skin-host-size`。每部件值优先于全局值。例如：

```css
:root {
  --skin-host-accent: #47dcc4;
  --skin-host-background: #0b1418;
  --skin-host-foreground: #edf8f5;
  --skin-host-border: #2a5a54;
  --skin-host-radius: 10px;
  --skin-host-font: Tahoma, "Segoe UI", sans-serif;
  --skin-host-size: medium;

  /* 只覆盖恢复胶囊，其他宿主控件继续使用全局值 */
  --skin-recovery-background: #102030;
}
```

宿主从计算样式读取这些变量，通过影子根内的探针解析颜色（`oklch()`、`color-mix()` 等现代写法会先换算成 sRGB 再检查对比度），再写入控件自己的 `--ws-control-*` 变量；皮肤样式晚于皮肤 ID 加载、运行时插件追加样式、窗口尺寸变化让 `@media` 里的令牌生效时，宿主会自动重新读取，不需要刷新页面。皮肤不能写入 Shadow DOM 内部，也不能替换结构令牌。安全底线与其他受保护控件一致：

- 背景强制不透明（alpha 视为 1）。
- 文字与背景对比度必须 ≥ 4.5，强调色与背景 ≥ 3；任一不达标时整组颜色回退到宿主默认，而不是只改一项。
- 边框与背景对比度 ≥ 3，否则使用宿主默认边框。
- 圆角只接受 px 并限制上限（恢复胶囊 999px，横幅和授权对话框 64px）。
- 字体族只允许字母、数字、空格、逗号、引号和连字符，最长 120 字符；只认系统已安装字体和通用族名（`sans-serif` 等）。列表里只要有一个族名来自文档里的 `@font-face`，或带有编译器给皮肤字体加的 `ws-` 作用域前缀（包括放在暂未生效的 `@media` 里的字体），整项令牌就被忽略，因为自带字体可以把字形做成空白，让宿主控件的文字消失。应用 DOM 内的受保护控件不受此限制，照常可以在 `skin.css` 里用皮肤字体。
- `size` 只接受 `small`、`medium`、`large`，并且只能把命中区域/字号调大；恢复胶囊为 28/32/36px 命中区域、11/12/13px 字号，横幅和授权对话框以自身更大的内置尺寸为下限。
- 授权对话框的主按钮文字色由宿主根据强调色自动选择黑/白；如果黑白两种文字在强调色上都达不到 4.5，这组颜色同样整体回退到宿主默认。
- 恢复胶囊停靠后如果锚点消失、被遮挡或压到其他受保护控件，仍会回退到默认位置；横幅固定在顶部，授权对话框始终是顶层模态框，二者不参与停靠，因此不会因为皮肤布局而找不到。

`Ctrl+Alt+Shift+R`（macOS 为 `⌘+⌥+⇧+R`）和「使用内置皮肤」的重置路径完全不受令牌影响。旧皮肤继续写 `--skin-recovery-*` 也能工作；新皮肤建议优先使用全局 `--skin-host-*`，只在需要区分具体控件时写每部件覆盖。

`host.watermark`、`host.hint` 与 `host.voice-status-decoration` 属于默认隐藏的装饰：官方/内置皮肤（Day、Night、ILLUSIA、KAAK、Classic）不会渲染它们，外观与生产版一致。主题化宿主外壳的皮肤需在 `chrome.json` 中用 `visibleParts` 明确开启；`chrome.json` 的 `hiddenParts` 仍然优先。

示例（v3 `skin.css`）：

```css
/* 只命中宿主部件，编译后进入文档级宿主作用域 */
[data-ws-part="host.plugins.launcher"] {
  background: #1d4f9c;
  color: #fff;
  border-radius: 4px;
  padding: 8px 12px;
  font-size: 12px;
}
[data-ws-part="host.watermark"] { color: #dbe8f7; opacity: .08; }
[data-ws-part="host.hint"] { display: none; }
```

宿主图标槽用 `data-ws-icon-slot` 标记，槽名即部件名，可在 CSS 中直接换背景位图；也可用下面的 `chrome.json` 声明式覆盖。可用槽名：

| 槽名 | 位置 |
| --- | --- |
| `host.plugins.launcher` | 顶部工具栏插件按钮图标 |
| `language.trigger` | 语言下拉触发器图标 |
| `skin.trigger` | 皮肤下拉触发器图标 |
| `home.toolbar.settings` | 首页工具栏设置图标 |
| `voice.performance` | 语音页 Voice status / 性能触发器图标 |

### `chrome.json`：声明式显示 / 隐藏、图标位图覆盖与控件停靠

v3/v4 清单可增加可选字段 `"chrome": "chrome.json"`，文件位于包根目录，最多 32 KiB：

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
    "host.recovery": { "anchor": "voice.audio-dock", "align": "start", "compact": true }
  }
}
```

| 字段 | 规则 |
| --- | --- |
| `visibleParts` | 可选，最多 32 项，只能是本文档「可隐藏的装饰部件」白名单中的宿主装饰名。`host.watermark`、`host.hint`、`host.voice-status-decoration` 默认隐藏；皮肤需在这里明确列出才会渲染。省略该字段时装饰保持隐藏，即使包内已有 `hiddenParts` 或 `icons`（宿主不再根据生成的 CSS 猜测旧包意图）。内置皮肤没有 `chrome.json`，因此始终不显示这些装饰。实例级 `hiddenParts` 与皮肤 `hiddenParts` 仍然优先。 |
| `hiddenParts` | 最多 32 项，只能是本文档「可隐藏的装饰部件」白名单中的名字；编译成 `display:none` 并写入皮肤 CSS。可信控件、恢复入口与必要音频路径（如 `voice.audio-dock`、`voice.connection-status`、`home.footer.clear`）永不允许出现，皮肤 CSS 直接隐藏它们也会被拒绝。 |
| `icons` | 最多 16 项；键必须是上表的图标槽名；值必须是包内 `assets/icons/<文件名>` 的位图相对路径。 |
| `slots` | 可选，最多 8 项；键名只能是 `host.recovery`（整组）或 `host.recovery.built-in` / `host.recovery.library`（独立 toolbar 按钮），两种写法互斥。值只能包含 `anchor`、`align`、`compact`、`mode`、`appearance`；`anchor` 可以是单个部件名或最多 8 个候选名的数组。详见上文「将恢复入口停靠到皮肤布局」与「工具栏模式」。未知键、指向 `host.*` 或可信宿主部件的锚点、`toolbar` 配 `compact`、非法 `appearance` 或胶囊中的图标形态都会被拒绝。 |

工具栏形态只需在 `host.recovery` 上写 `"mode": "toolbar"`（两个按钮共用一个锚点）：

```json
"slots": {
  "host.recovery": {
    "mode": "toolbar",
    "anchor": ["home.header", "voice.header"],
    "align": "end"
  }
}
```

也可以改用独立按钮键，让两个动作各自停靠：

```json
"slots": {
  "host.recovery.built-in": { "anchor": ["home.header-tools", "voice.header-actions"], "align": "end" },
  "host.recovery.library": { "anchor": ["home.header-tools", "voice.header-actions"], "align": "start" }
}
```

图标文件约定：仅 PNG / JPG / WebP / AVIF / GIF（**不接受 SVG**），路径必须位于 `assets/icons/` 下且只有一层文件名（不允许 `..`、绝对路径、`\`、`%`、空格或外部 URL）。导入端与服务端登记时都会校验路径、文件是否存在、MIME 是否为位图、单张不超过 64 KiB、总量不超过 512 KiB。宿主把位图编译进皮肤 CSS 的 `background-image`，并隐藏槽内的矢量图形；`url()` 仍走包内资源解析，无法引用外部地址。

实例级默认值：启动网关时设置环境变量 `WEBSPEAK_HOST_CHROME_HIDDEN_PARTS`（逗号或空格分隔，例如 `host.watermark,host.hint`）。`/api/public-config` 会返回校验后的 `hiddenHostParts`，宿主据此默认折叠这些非关键装饰；未知或受保护的名字会被忽略。宿主的三个装饰部件默认就是隐藏的；皮肤通过 `chrome.json` 的 `visibleParts` 开启，实例默认值与皮肤 `hiddenParts` 取并集并优先于 `visibleParts`。

`home.footer` 是容器，包含必要的「清除本地数据」链接 `home.footer.clear`，因此**不在**可隐藏列表；纯装饰文案被拆分为 `home.footer.decoration`，只隐藏它不会破坏恢复路径。

### 令牌、字体、动效和图片

皮肤只负责“画什么样”，不负责“放在哪里”。可用的视觉规则包括文字/背景颜色、背景图片及其裁切、圆角、轮廓、阴影、滤镜和动画；边框可用不占空间的内阴影绘制。推荐先定义皮肤变量，再为公开部件编写视觉规则：

```css
:root {
  --skin-page-bg: #091317;
  --skin-panel: #142329;
  --skin-text: #edf8f5;
  --skin-muted: #9db5af;
  --skin-accent: #47dcc4;
  --skin-card-radius: 20px;
}

[data-ws-part="voice.screen-player"] {
  border-radius: var(--skin-card-radius);
  box-shadow: 0 18px 50px #0008, inset 0 0 0 1px color-mix(in srgb, var(--skin-accent) 50%, transparent);
}
```

`url()` 只允许引用包内图片或 WOFF2 字体。支持 PNG、JPG/JPEG、WebP、AVIF、GIF 和 WOFF2；SVG 不接受。自带字体示例：

```css
@font-face {
  font-family: "ILLUSIA Sans";
  src: url("assets/illusia-sans.woff2") format("woff2");
  font-display: swap;
}

[data-ws-page="voice"] { font-family: "ILLUSIA Sans", sans-serif; }
```

字体必须随包附带并拥有可再分发许可。自定义字体可能改变不同语言的字宽，因此校验器会给出提示；发布前必须检查中文、英语、德语、俄语和日语下的标题、按钮和长文案是否仍完整可读。字体族名和 `@keyframes` / `@layer` 名称会自动隔离，避免与其他皮肤冲突。请支持 `prefers-reduced-motion`，并确保焦点、错误、静音、正在说话等状态仍容易辨认。

### 固定布局与交互边界

以下 CSS 限制适用于 v1 和 v2：校验器会拒绝改变布局、定位、尺寸、文字流向/换行或交互命中区域的声明，包括 display、position、inset、z-index、宽高、内外边距、网格/弹性布局、间距、溢出裁切、变换、指针事件和字号等。v2 的位置和尺寸只从经过 schema 校验的 layout.json 生效。v3 为支持自由布局而允许这些声明，但仍限制皮肤根作用域、公开钩子、危险值和外部资源；只通过 CSS 隔离不能阻止皮肤作者遮挡控件。

因此，v1/v2 CSS 可以更换艺术素材、颜色和表面风格，但不能重排组件。v3 可以用 CSS 重新安排界面和组件盒子，也能隐藏普通界面部分；基础组件由宿主继续创建，宿主的恢复和权限 UI 位于皮肤作用域外。所有版本都应确保焦点、文字、键盘和触屏操作可用。

v1/v2 外观可以因窄屏而更换图片裁切或装饰，但 @media 规则也受固定布局限制。v2 应在布局数据中分别设置桌面、平板和手机配置；v3 可用媒体查询构建响应式 CSS。上线前仍需预览各设备尺寸、所有五种语言、键盘焦点、减少动效偏好，并确认必要控件可用、文字未被裁切。

## 安全边界和限制

校验在上传端和服务端执行；服务端只登记有效皮肤包，访客只能下载登记的包。当前限制如下：

| 项目 | 上限 |
| --- | ---: |
| ZIP `.wskin` | 20 MiB |
| 解压总大小 | 50 MiB |
| ZIP 条目数 | 128 |
| 单个 CSS 文件 | 512 KiB |
| `content.json` / `components.json` | 256 KiB |
| 单张图片（包括预览） | 16 MiB |
| 单个 WOFF2 字体 | 4 MiB |
| 每实例皮肤数 | 50 |
| 每实例皮肤包总存储 | 200 MiB |

压缩包路径穿越、重复/冲突路径、符号链接、异常 ZIP 元数据和本地文件头/目录不一致都会被拒绝。仅允许受支持的 CSS at-rule：`@media`、`@supports`、`@container`、具名 `@layer`、`@font-face` 和 keyframes。`@import`、脚本、HTML、外部网络资源会被拒绝；`!important` 可用于皮肤作用域内的样式。字体 `local()` 也会拒绝，避免绕过包内字体来源。

v1/v2 校验器会阻止隐藏必要操作控件和其容器。v3 可改变显示状态，因此皮肤开发者必须保留语音操作路径；授权界面、皮肤选择和恢复入口由宿主在皮肤作用域之外提供。以下选择器是旧格式对可选装饰部件的透明度白名单：

下面这份清单是**唯一**的可隐藏装饰部件白名单，由 `src/shared/skin-visual-parts.ts` 的 `DECORATIVE_PART_IDS` 定义；CSS 校验器（`OPTIONAL_VISUAL_PARTS`）、布局编辑器（`DECORATIVE_PART_IDS`）与 `chrome.json` 的 `hiddenParts` 共用它，三者永远一致：

```css
[data-ws-part="demo.avatar"]
[data-ws-part="demo.badge"]
[data-ws-part="demo.note"]
[data-ws-part="demo.poke-notification"]
[data-ws-part="demo.wave"]
[data-ws-part="demo.member-status"]
[data-ws-part="home.feature"]
[data-ws-part="home.features"]
[data-ws-part="home.footer.decoration"]
[data-ws-part="home.hero.eyebrow"]
[data-ws-part="home.gateway-status"]
[data-ws-part="home.join-card.sonar"]
[data-ws-part="home.join-card.waveform"]
[data-ws-part="home.visitors"]
[data-ws-part="voice.activity.artwork"]
[data-ws-part="voice.activity-heading"]
[data-ws-part="voice.member.avatar"]
[data-ws-part="voice.member.avatar-wrap"]
[data-ws-part="voice.member.live-indicator"]
[data-ws-part="voice.member-row.avatar"]
[data-ws-part="voice.performance.metrics"]
[data-ws-part="voice.performance.webrtc-stats"]
[data-ws-part="voice.screen-player.viewer-avatar"]
[data-ws-part="voice.screen-player.live"]
[data-ws-part="host.watermark"]
[data-ws-part="host.hint"]
[data-ws-part="host.voice-status-decoration"]
[data-ws-part="host.plugins.launcher"]
```

上面必须使用单独的精确属性选择器；不能通过父容器、组合选择器或子元素间接隐藏/重置内容。`host.watermark`、`host.hint`、`host.voice-status-decoration` 默认不渲染，`chrome.json#visibleParts` 才是它们的开启开关。

关键帧与普通声明遵循同一套受保护控件检查，但只检查动画能够**停留**的帧：`to` / `100%` 始终检查；`from` / `0%` 仅在引用它的声明（含同一主体上另一条规则的方向 / 填充 / 播放状态长属性）使用 `reverse`、`alternate`、`alternate-reverse` 方向、`backwards` / `both` 填充模式或 `paused` 播放状态时检查；转义的 `to` / `from` 与 `1e2%` 这类写法按停留帧识别；`50%` 等中间帧不会因为过渡状态被拒绝，缺少 `to` / `100%` 时结束状态回到元素自身样式（`paused` 配合负延迟、或超长动画停在中间帧属于已知残留，由闭合 Shadow DOM 的恢复胶囊兜底）。受保护控件上被拒绝的写法包括 `display: none`、`visibility: hidden|collapse`、`opacity` ≤ 0.01（含 `0`、`0%`、`0e0`、`calc(0)` 等）、`pointer-events: none`、`filter` / `-webkit-filter` 的 `opacity(≤0.01)` / `brightness(0)`、`transform` / `scale` 的零缩放、`content-visibility: hidden`、`clip-path` 的 `inset(...)`（任一边对合计 ≥ 100%）、`circle(0)` / `ellipse(0 …)`、`clip: rect(0,0,0,0)`，以及 `mask` / `mask-image` 的 `alpha(0)` / `luminance(0)` 或全透明渐变色标；`polygon()` 等装饰性裁切不受限制。受保护主体的判定会展开 `:is()` / `:where()` 参数、双重否定 `:not(:not(X))` 与 `:nth-child(An+B of S)` / `:nth-last-child(...)` 的 `S`，`[data-ws-part="…" i]` 按不区分大小写匹配。把控件移出视口只在明显越界时拒绝：负向 ≤ -1000px 或 ≤ -100%，正向 ≥ 2000px 或 ≥ 200%（`margin` / `inset` / `left` / `right` / `top` / `bottom` / `translate` / `transform`，含简单 `calc()` 与 `matrix()` 平移）；`scale`、`rotate` 和小幅平移不受影响。`host.plugins.overlay` 的布局锁在关键帧中复用普通声明的属性锁：停留帧里的定位、变换等锁定属性只能取中性或单位变换（`none`、`auto`、`static`、`0`、`scale(1)`、`translateY(0)`、`rotate(0deg)` 或 CSS 全局关键字），尺寸属性仅在达到视口尺寸时拒绝（含 `calc(50vw * 2)`）；入场动画停在这些值时通过。受保护控件和 `host.plugins.overlay` 上的 `animation` / `animation-name` 也不能用 `var()` / `attr()` 间接指定动画名；受保护控件上的 `filter` / `-webkit-filter`、`clip` 与 `content-visibility` 同样只接受字面值，不能用 `var()` / `attr()`（否则变量可以绕过上面的隐藏检查），其他部件不受影响。只被可选/装饰部件引用的关键帧仍可隐藏它们，v3 对非受保护部件的隐藏只给出警告。校验器是恢复路径的最后一道安全网，不是布局或视觉质量检查；自定义字体、复杂背景和高对比特效仍需人工检查文字可读性与控件辨识度。

皮肤可以重画控制外观。v1/v2 不能重新布置必要操作；v3 可以，因此须人工实测加入/退出、麦克风状态、设置、菜单、屏幕共享退出、音量、全屏等操作的可达性。v3 也不能用大的负 `margin*`、`inset`/`translate` 等把受保护控件移出视口，或把 `host.plugins.overlay` 及其后代改成定位全屏、放大到覆盖视口（`zoom` 等）；这些写法会在导入时被拒绝。装饰性宿主外壳（`host.watermark`、`host.hint`、`host.voice-status-decoration`、`host.plugins.launcher`）和普通页面部件不受布局锁限制，可以自由使用 flex/grid、重定位、自定义尺寸、大背景和动画；固定定位或极端 `z-index` 只会给出提示。开放皮肤（v3/v4）的布局与视觉质量由官方库的人工审核保证，编译器不会阻止一般性的布局回归。校验成功不代表设计质量合格；提交前要逐页实测窄屏和桌面尺寸、所有界面语言、键盘焦点与减少动效设置。

CSS 被限定在 `.ws-skin-root` 内，管理员页面不会继承皮肤。删除实例里的包会停止从服务器提供该包；已经下载过的浏览器副本会保留在本地存储，因此仍可能在该浏览器的选择器中出现。清除该站点的浏览器数据可移除本地副本。

## 制作与验收

1. 选择最接近目标的 `docs/examples/` 示例，复制其皮肤源码目录，并修改 `manifest.json` 的唯一 `id`、名称、作者、版本和授权。ILLUSIA 是美术参考，不要求沿用它的角色或配色。
2. 先查本文件和系统规格中已经发布的公开钩子、数据、控件和动作。不要依赖 Vue 内部 class、未公开的数据路径或某个实例的本地文件。
3. 将皮肤的页面/组件结构、样式、文案、布局及所有资源放在包目录中：CSS/图片/字体写入 `skin.css` 和 `assets/`，可选多语言文案写入 `content.json`，声明式组件写入 `components.json`，作者默认布局写入 `layout.json`，当前支持的插件逻辑和资源放进 v4 `plugins/`。运行时动态数据使用公开上下文；TeamSpeak 行为使用已发布的宿主动作。
4. 皮肤任务中不要修改 WebSpeak 核心客户端、服务端、共享协议或宿主控件。若没有足够的通用公开接口，先写明需要的数据/动作、权限和兼容性，再将它作为独立的平台工作处理；不要给某款皮肤增加专用核心分支。
5. 在包根目录生成 ZIP，再改扩展名为 `.wskin`，只包含 manifest 声明的文件。PowerShell 示例：

   ```powershell
   Compress-Archive -Path .\docs\examples\illusia-voice\* -DestinationPath .\illusia-voice.zip -Force
   Rename-Item .\illusia-voice.zip illusia-voice.wskin
   ```

6. 使用皮肤导入器验证生成的 `.wskin`，再在 `/admin/skins` 导入这个确切文件。用访客浏览器分别检查连接首页、语音页和 `/demo`；测试自定义图片、交互控件、会话状态、成员、聊天、屏幕共享及设置。v1/v2 检查固定布局；v2 检查作者默认布局和用户本地覆盖；v3/v4 检查授权拒绝/撤销、数据边界和失效恢复。
7. 检查窄屏与桌面、所有支持的语言、长文案、键盘焦点、对比度和减少动效偏好，并确认素材可再分发。若声称跨实例可移植，应在两个兼容版本的实例导入同一份 `.wskin`，记录并比较文件 SHA-256；不要为第二个实例复制核心代码改动。

当前自动化回归涵盖 ZIP/清单验证、资源路径、CSS 隔离与拒绝规则、文案结构和服务端皮肤目录读写。视觉排版、内容遮挡和浏览器间表现仍须人工预览。

自绘成员列表时，`session.members` 可读取 `screenSharing` 与 `screenShareStreamId`；这两个成员字段和 `screenShare.streams` 一样要求 `voice.screenShare.read`。用 `member.screenSharing` 显示共享标记，再将 `member.screenShareStreamId` 绑定到 `voice.joinScreenShare`（还需 `voice.screenShare.control`）即可让用户观看。未声明/未获共享读取权限的皮肤不会收到这两个字段；整页替换皮肤仍须在自己的成员列表中绘制标记或观看入口。

\n

## 实例级用户授权（v0.3.0）

用户首次访问公开页面时，由宿主统一询问是否允许当前实例的第三方皮肤和功能插件使用已公开的频道/成员/聊天等上下文；不包含连接凭据。不再逐个皮肤弹窗确认。选择按浏览器源（协议、域名、端口）保存，旧版本的逐包授权记录不会自动替代这次选择。管理员对应用的审核与信任仍单独保留。

未作选择或拒绝时，可用的六款官方皮肤为 `builtin.light`、`builtin.dark`、`community.illusia-voice`、`community.ts3-classic-console`、`official.modern-light` 和 `official.modern-dark`。KAAK 即使随包分发也不在免授权名单中，其他第三方皮肤及功能插件入口隐藏。缓存、直接激活、进行中的加载也必须经过同一授权检查，不能仅过滤菜单。皮肤菜单末尾的“授权”可以随时修改选择。撤回时立即停止第三方皮肤组件/worker，并关闭与撤销当前功能应用会话；当前皮肤已不在免授权名单中时退回内置皮肤，Classic 等官方皮肤保持不动。服务端由管理员启用的后台应用不因此停机。

清单权限、数据投影、宿主动作校验和 Wasm 文件摘要校验继续保留，统一授权不是扩大皮肤 API 的理由。作者不应再自行增加重复授权弹窗。原文中的逐包授权记录与 SHA-256 绑定描述指内部校验记录，其创建必须在实例授权允许之后（或固定官方皮肤之内）。

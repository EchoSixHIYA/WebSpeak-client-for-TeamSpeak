# 插件开发参考

开发 `.wplugin` 时，先确定应用的运行范围、所需权限和配置项。只想安装现有插件，请看[安装和配置插件](/extensions/plugins)。

[PLUGIN_DEVELOPMENT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/PLUGIN_DEVELOPMENT.md) · [Agent Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md)

## 运行模型与部署要求 {#_1-运行模型与部署要求}

功能插件是作者完全自主实现的 Web 应用（HTML/CSS/JS 前端 + 可选 Node.js 后端），与 `.wskin` 皮肤彻底解耦；宿主不提供按音乐、文件、视频划分的业务 API，也不提供 `room.read/write` 权限表。

### 独立应用源与反向代理

运行时默认监听 `0.0.0.0:3042`，支持三个启动变量：

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `WEBSPEAK_PLUGIN_PORT` | `3042` | 应用运行时监听端口（修改需重启） |
| `WEBSPEAK_PLUGIN_HOST` | `0.0.0.0` | 监听地址（修改需重启） |
| `WEBSPEAK_PLUGIN_PUBLIC_ORIGIN` | 空 | 初始公开 HTTPS 源（如 `https://apps.example.com`）；后台 `/admin/plugins`「应用运行时」保存值优先 |

- **强制源分离**：公网必须给应用配置**不同于主站的独立 HTTPS 域名**（配成主站源会直接拒绝打开）；本地开发 `127.0.0.1` 自动配对 `localhost:3042`（反向亦然）。
- **代理要求**：转发全部路径至 `:3042`，支持 WebSocket 升级与 SSE 长连接并关闭 SSE 缓冲；**勿记录 `/apps/...` 中的临时凭证**，勿与主站共用父域 Cookie。
- **独立容错**：若应用端口监听失败，主站和语音服务继续正常运行，后台显示运行时不可用；若所有应用报 `PLUGIN_PUBLIC_ORIGIN_REQUIRED`，先检查公开源配置、DNS、证书与反代。

### 信任边界与审核准入

- 前端运行在独立源 iframe；同一应用源下的多个插件共享浏览器源存储，请按插件 ID 命名本地键（该隔离不能防御互不信任插件）。
- Node 后端运行在独立子进程，拥有 **WebSpeak 服务账户的操作系统权限**，可访问该账户可达的网络和文件系统；进程隔离、目录与 `256 MiB` JS 堆上限属于生命周期/故障控制，**不是恶意代码安全沙箱**。
- 管理员每次安装、更新插件都会自动撤销信任并禁用，需人工审查代码与依赖后重新信任启用。

## 作用域（`server` / `instance`）与身份 {#_2-作用域-server-instance-与身份}

- **`server`**：按管理员配置的真实 TS 目标（`host:port`、`host#port`、`[IPv6]:port`，SRV/Nickname 按实际解析目标校验）和当前频道生成作用域标识；切换频道需重开面板。
- **`instance`**：同一语音网关的所有已连接访客共享实例标识；切换频道通过上下文实时推送更新。
- 作用域仅提供宿主准入与分组键 `scope.key`，**不替应用创建共享房间或同步数据**。后端应以宿主校验注入的 `req.webspeak.scope.key` 为唯一鉴权/分组依据，切勿直接将 `scope.key` 当作文件路径。
- 断开、重连、更新、禁用、重启、改配置或卸载均会立即撤销旧凭证并关闭所有相关 HTTP / SSE / WS 连接。

## 包格式、图标、体积上限与打包脚本 {#_3-包格式、图标、体积上限与打包脚本}

目录模板位于仓库 `docs/templates/plugin-app/`：

```text
my-app/
  manifest.json
  client/index.html
  client/main.js
  client/style.css
  client/assets/icon.png  # 可选：静态 PNG，建议 128×128，≤ 64 KiB，宽高 ≤ 512px
  server/main.mjs         # 可选（.mjs / .cjs）
  server/node_modules/    # 可选：已审核运行依赖（宿主不跑 npm install / 编译）
```

- 前端静态资源必须使用**相对路径**（不能假设根路径为 `/`）。
- 图标仅接受静态 PNG（禁止远程 URL、SVG、APNG、路径越界）。
- 打包命令（脚本独立无依赖，可复制到插件仓库使用）：

```bash
node scripts/build-plugin.mjs docs/templates/plugin-app /tmp/application.wplugin
```

- `.wplugin` 实际为 UTF-8 JSON `{ manifest, files }`，其中 `files` 映射到 `{ encoding: "utf8" | "base64", data }`。
- **资源限制**：归档封装 `≤ 48 MiB`、解码总内容 `≤ 32 MiB`、单文件 `≤ 16 MiB`、最多 `4096` 个文件、单实例最多安装 `50` 个插件；禁止路径穿越、符号链接、Windows 设备名与大小写冲突；入口文件必须 UTF-8；宿主 Node 要求 `22.12+`。

## 浏览器上下文与 API v2 / v3 {#_4-浏览器上下文与-api-v2-v3}

宿主在入口 HTML 自动注入脚本提供 `window.webspeak`：

| 字段 | API v2 行为 | API v3 行为 |
| --- | --- | --- |
| `apiVersion` | `2` | `3`（显式声明最多 32 项 `capabilities`；拒绝旧 `permissions` 字段） |
| `capabilities` | 空（不提供 `invoke` 授权） | 清单声明并通过宿主校验的能力数组 |
| `plugin` | manifest 对象 | 同左 |
| `self` | 公开 `id` / `nickname` / `uid?` | `id`/`nickname` 需 `host.session.read`，`uid` 需 `host.directory.read` |
| `connection` | 含 `target`、`channelId`、频道公开 `members` | 按能力仅提供 `channelId` 与 `members`，**不下发 `target`** |
| `scope` | `{ type, key }` | `server` 范围使用进程内不透明 `scope.key`（网关重启会变） |
| `config` | 管理员公开 JSON | 同左 |
| `theme` / `language` | `light/dark` 与 `zh/en/de/ru/ja`，同步至 `<html>` | 同左 |
| `appId` | 本次打开的公开标识（非长期凭据） | 同左 |
| `serverUrl` / `socketUrl` / `contextUrl` | 本会话后端根 URL（纯前端为 `null`）与上下文地址 | 同左（含临时凭证，**严禁持久化、广播或写入日志**） |

### API v3 稳定宿主 RPC 能力

通过 `await window.webspeak.invoke(capability, args)` 调用，宿主逐次校验 iframe 源、窗口 source、运行实例、清单能力、参数形状与限流：

| 能力 | 参数 / 返回 | 打开时弹确认 |
| --- | --- | --- |
| `host.theme.read` | 无参 → `{ theme, language, tokens }`，并在切肤时实时推送新 tokens | 否 |
| `host.window.control` | `{ action: "minimize" \| "maximize" \| "close" }` | 否 |
| `host.session.read` | 无参 → 连接状态与当前 `channelId`（不含凭据或服务器地址） | 否 |
| `host.directory.read` | 允许上下文包含当前频道成员公开列表与 `uid` | 否 |
| `host.audio.read` | 无参 → 连接、麦克风与输出静音状态 | 否 |
| `host.audio.control` | `{ action: "toggleMicrophone" \| "toggleOutputMute" \| "openSettings" }` | **是** |
| `host.chat.send` | `{ text }` 以当前用户向当前频道发普通文本 | **是** |

## 可选 Node 后端接口与资源上限 {#_5-可选-node-后端接口与资源上限}

`server/main.mjs` 默认导出 `activate({ dataDir, config, publicConfig, events, signal, log })`，返回 `{ handle(req, res), upgrade(req, socket, head), stop() }`（也可直接返回 `(req, res) => ...`）：

- `req.webspeak` 由宿主校验注入（含 `apiVersion`/`appId`/`self`/`connection`/`scope`，无管理凭据）；代理自动剥离主站 Cookie、`Authorization` 与伪造的 `x-webspeak-*` 头。
- `dataDir` 为插件持久数据目录（更新/重启/卸载均保留）；临时解包代码目录会被清理，不可写持久数据。
- `config` 为加密落盘的后端私密 JSON（切勿写入响应或日志），`publicConfig` 为公开 JSON。
- `events`（`EventEmitter`）派发 `participantJoined`、`contextChanged`、`participantLeft`（`{ appId, selfId, scopeKey }`），代表打开/离开应用面板而非全频道成员。
- `signal` 在插件停止或撤销时中止；`log(level, message)` 写入限流日志。

| 运行资源项 | 限制 |
| --- | --- |
| 每实例同时运行后端子进程数 | 默认最多 `8` 个 |
| 启动超时 / 停止宽限 | `10 s` / `2 s` |
| 单后端 JS 堆上限 | `256 MiB`（非总 RSS 限额；崩溃不无限重启，需后台手动重启） |
| 每语音连接 / 全局同时打开会话 | 最多 `8` 个 / 全局 `800` 个 |
| 单会话并发代理连接 / 上下文 SSE | 最多 `32` 条 / `4` 条 |
| HTTP 空闲超时 / 无 SSE 会话回收 | `120 s` / `90 s` |

## 应用窗口、共享中央舞台与管理员配置 {#_6-应用窗口、共享中央舞台与管理员配置}

- 切回聊天或最小化时，宿主会保留当前应用的 `iframe`。用户关闭应用、打开另一款应用或撤销授权时，应用应清理会话资源。
- 用 `ResizeObserver` 监听可用空间。停靠时，宿主按[皮肤定义的圆角](/reference/skin-development#startup)裁切窗口。展开和收起侧栏时都要检查控件是否可见，避免重复绘制标题栏。
- **后台配置建议**：在插件仓库提供带占位符的 `config.example.json`（拆分 `config` 公开项与 `serverConfig` 私密项）；`/admin/plugins` 为 P2P 文件传输、视频同看和 TSMusicBot 内置专用表单，其余应用使用通用类型编辑器。

## 商店分发与自动收录 PR 工作流 {#_7-商店分发与自动收录-pr-工作流}

官方目录为 [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin)（schemaVersion `2`）：

1. 在独立公开 GitHub 仓库维护源码、测试、许可证与 `.wplugin` 包（支持带版本号文件名，如 `dist/community.my-app-1.2.0.wplugin`，目录仅用字母数字下划线短横线，路径 `≤ 160` 字符）。
2. 将最终的包推送到仓库。对整个包文件计算 SHA-256，把结果以 64 个小写十六进制字符写入 `package.sha256`。在默认分支发布 `plugin.json`，包含 `manifest` 和 `package: { ref, path, sha256 }`。将 `ref` 固定为包含该包的 40 字符提交 ID。
3. 商店优先拉取 GitHub Raw，遇限流/断连自动回退 GitHub Contents API（普通缓存 5 分钟，断网兜底 30 分钟）。
4. 首次上架时向目录 `index.json` 的 `plugins` 新增 `{ id, repository, metadataPath: "plugin.json" }` 并运行目录自带校验（`npm run verify` 与 `npm run verify:remote`）后提 PR；后续纯版本更新只需更新自己仓库的 `plugin.json`，无需提空 PR。

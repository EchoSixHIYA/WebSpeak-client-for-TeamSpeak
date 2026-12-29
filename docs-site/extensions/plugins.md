# 功能插件与 `.wplugin` 开发

功能插件（`.wplugin`）是与皮肤完全解耦的**独立应用系统**，采用标准浏览器前端（HTML / CSS / JS，可用任意现代框架）加可选 Node.js 后端，用于承载点歌控制台、P2P 文件传输、视频同看、协作白板等业务应用。

## 1. 部署要求：配置独立 HTTPS 应用源

插件前端默认由独立应用运行时提供服务（监听 `0.0.0.0:3042`），**公网部署时必须为主站与插件配置两个不同的 HTTPS 域名**，不能共用同一个源，以隔离浏览器 DOM、存储与主站 Cookie。

```txt
# 主站
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}

# 插件独立应用源（转发所有路径，支持 WebSocket 与 SSE 且关闭缓冲）
apps.example.com {
  reverse_proxy 127.0.0.1:3042
}
```

然后在 `/admin/plugins` 的「应用运行时」中填写并保存公开源（如 `https://apps.example.com`），该设置优先于环境变量 `WEBSPEAK_PLUGIN_PUBLIC_ORIGIN`（修改公开源会自动撤销旧应用会话）。本地调试时主站用 `127.0.0.1` 则应用源自动用 `localhost:3042`，反向亦然。

::: danger 安全与信任边界
- **前端**：运行在独立源的 iframe 中，与语音工作台 DOM 隔离。
- **可选 Node 后端**：运行在独立子进程，拥有 **WebSpeak 服务账户的操作系统权限**，能够访问该账户可达的网络和文件。独立进程、工作目录与 256 MiB JS 堆上限用于生命周期和故障隔离，**不是恶意代码安全沙箱**。
- **人工审核准入**：管理员在 `/admin/plugins` 安装或导入插件后，必须先审查代码与依赖、配置作用域并手动标记为「信任」才能启用；**每次更新插件包都会自动撤销信任并停用**，必须重新审核。
:::

## 2. 管理员安装、配置与用户使用

1. 进入 `/admin/plugins`，从官方插件商店 [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) 安装或本地上传 `.wplugin` 包。
2. 查看插件仓库与请求的权限/能力，选择作用域：
   - **`server`（服务器作用域）**：按实际连接的 TeamSpeak `host:port` 与频道隔离分组，切频道后需重开。
   - **`instance`（实例作用域）**：同一语音网关的已连接用户共享同一实例上下文，切频道实时更新上下文。
3. 填写公开配置或**私密配置**（如第三方 API 地址或令牌）：
   - 展开高级配置选择「替换私密配置」，根类型保持 `object`，逐项添加字段名与值（替换时需重新填齐全部私密字段；只改公开配置时保持「保留」即可）。私密配置使用 `master.key` 加密落盘，仅明文传给已启用的插件后端。
   - 常用生态插件（P2P 文件传输、视频同看、TSMusicBot）在后台内置专用表单，其他插件使用通用字段编辑器。
4. 可勾选「固定到语音工具栏」将插件置顶到快捷侧栏与「常用插件」组；标记信任并启用。
5. 访客进入对应范围的语音频道后，从应用库或快捷栏打开插件：
   - **共享中央舞台**：在内置日间/夜间皮肤或支持舞台的开放皮肤中，插件直接以标签页形式填满中央工作区；切回语音标签页不会销毁插件 iframe，关闭标签页才结束会话。
   - **API v3 敏感能力确认**：若插件通过 API v3 申请了 `host.audio.control` 或 `host.chat.send`，每次打开应用时都会向当前用户弹出独立授权确认。

## 3. 插件包结构与 API v2 / v3

复制仓库内的起步模板 [docs/templates/plugin-app/](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/templates/plugin-app) 即可快速开始：

```text
my-app/
  manifest.json
  client/
    index.html
    main.js
    style.css
    assets/icon.png     # 可选：静态 PNG，建议 128×128，≤ 64 KiB
  server/               # 可选：纯前端插件省略此目录
    main.mjs
    node_modules/       # 可选：已审核的纯运行依赖（宿主不执行 npm install）
```

最小 `manifest.json`（API v3 显式声明能力示例）：

```json
{
  "apiVersion": 3,
  "id": "community.my-app",
  "name": "My Application",
  "version": "1.0.0",
  "author": "Author",
  "license": "MIT",
  "description": "An independently implemented WebSpeak application",
  "scopes": ["server", "instance"],
  "capabilities": ["host.theme.read", "host.window.control"],
  "client": { "entry": "client/index.html" },
  "server": { "entry": "server/main.mjs" }
}
```

### API v3 稳定宿主能力一览

旧版 `apiVersion: 2` 包完全向后兼容；`apiVersion: 3` 默认最小权限，按清单显式声明（最多 32 项）并通过 `await webspeak.invoke(capability, args)` 调用宿主桥：

| 能力 | 行为说明 | 是否需打开确认 |
| --- | --- | --- |
| `host.theme.read` | 获取当前 `{theme, language, tokens}` 语义 CSS 变量，并接收切肤实时推送 | 否 |
| `host.window.control` | 执行 `{action: "minimize" \| "maximize" \| "close"}` | 否 |
| `host.session.read` | 读取连接状态、自身公开 `id`/`nickname` 与当前 `channelId`（不含凭据与服务器地址） | 否 |
| `host.directory.read` | 允许上下文包含当前频道成员公开列表与 `uid` | 否 |
| `host.audio.read` | 读取连接、麦克风静音与输出静音状态 | 否 |
| `host.audio.control` | 控制 `{action: "toggleMicrophone" \| "toggleOutputMute" \| "openSettings"}` | **是** |
| `host.chat.send` | 以当前用户向当前频道发送普通文本消息 `{text}` | **是** |

### 前端上下文与可选后端示例

::: code-group

```js [client/main.js（浏览器端）]
const ctx = await window.webspeak.ready
const unsubscribe = window.webspeak.onContextChange((next) => {
  // 响应主题、语言、频道或成员变化
})

// 调用自带后端路由（纯前端应用 ctx.serverUrl 为 null）
const res = await fetch(`${ctx.serverUrl}/ping`, {
  signal: window.webspeak.signal,
})

// 调用已声明的 v3 宿主能力
if (window.webspeak.capabilities.includes('host.window.control')) {
  await window.webspeak.invoke('host.window.control', { action: 'minimize' })
}
```

```js [server/main.mjs（可选 Node 后端）]
export default async function activate({ dataDir, config, publicConfig, events, signal, log }) {
  return {
    handle(req, res) {
      // req.webspeak 由宿主校验注入，包含 self / connection / scope
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ ok: true, user: req.webspeak.self.id }))
    },
    upgrade(req, socket, head) {
      // 可自定义 WebSocket 协议
    },
    async stop() {
      // 刷盘并释放资源
    },
  }
}
```

:::

### 打包与开发者资源

使用仓库自带的无依赖构建脚本打包为 `.wplugin`（支持复制到你自己的插件仓库使用）：

```bash
node scripts/build-plugin.mjs docs/templates/plugin-app /tmp/application.wplugin
```

- **完整开发规格（站内）**：[功能插件（`.wplugin`）完整开发规格](/reference/plugin-development)（仓库原文：[docs/PLUGIN_DEVELOPMENT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/PLUGIN_DEVELOPMENT.md)）
- **AI 辅助开发 Skill**：[.agents/skills/webspeak-plugin-development/SKILL.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md)
- **官方分发目录**：[Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin)（要求 `package.ref` 为 40 位完整提交 SHA 并附 64 位 SHA-256 校验和）

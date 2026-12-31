# 安装和配置插件

插件为语音房间添加文件传输、同步观影等应用。管理员安装 `.wplugin` 包并配置运行环境，成员在应用库中打开应用。开发者可查看[插件开发参考](/reference/plugin-development)。

## 配置独立的 HTTPS 应用源 {#_1-部署要求-配置独立-https-应用源}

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

## 安装、配置和打开插件 {#setup}

1. 进入 `/admin/plugins`，从官方插件商店 [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) 安装或本地上传 `.wplugin` 包。
2. 查看插件仓库与请求的权限/能力，选择作用域：
   - **`server`（服务器作用域）**：按实际连接的 TeamSpeak `host:port` 与频道隔离分组，切频道后需重开。
   - **`instance`（实例作用域）**：同一语音网关的已连接用户共享同一实例上下文，切频道实时更新上下文。
3. 填写公开配置或**私密配置**（如第三方 API 地址或令牌）：
   - 展开高级配置选择「替换私密配置」，根类型保持 `object`，逐项添加字段名与值（替换时需重新填齐全部私密字段；只改公开配置时保持「保留」即可）。私密配置使用 `master.key` 加密落盘，仅明文传给已启用的插件后端。
   - 常用生态插件（P2P 文件传输、视频同看、TSMusicBot）在后台内置专用表单，其他插件使用通用字段编辑器。
4. 可勾选「固定到语音工具栏」将插件置顶到快捷侧栏与「常用插件」组；标记信任并启用。
5. 访客进入对应范围的语音频道后，从应用库或快捷栏打开插件：
   - [Pro](/extensions/skins#apps) · 桌面端展开右栏时，点击「管理固定应用」，再选择「打开应用库」。收起右栏后，应用库入口会移到顶部工具栏。
   - 打开已启用的应用后，可以切回聊天标签。展开或收起侧栏不会重新加载已停靠的应用。
   - **API v3 敏感能力确认**：若插件通过 API v3 申请了 `host.audio.control` 或 `host.chat.send`，每次打开应用时都会向当前用户弹出独立授权确认。

## 插件包结构与 API v2 / v3 {#_3-插件包结构与-api-v2-v3}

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
  "capabilities": ["host.window.control"],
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

在 `my-app` 目录中保存上面的 `manifest.json` 和以下三个文件。使用纯前端模式时，删除清单中的 `server` 字段并省略 `server/main.mjs`。此时检查后端的按钮会停用。

::: code-group

```html [client/index.html]
<!doctype html>
<html lang="zh">
  <meta charset="utf-8">
  <title>My Application</title>
  <button id="check" disabled>检查后端</button>
  <button id="minimize" disabled>最小化</button>
  <output id="result"></output>
  <script type="module" src="./main.js"></script>
</html>
```

```js [client/main.js]
const host = window.webspeak
const context = await host.ready
const check = document.querySelector('#check')
const minimize = document.querySelector('#minimize')
const result = document.querySelector('#result')

function render(ctx) {
  check.disabled = !ctx.serverUrl
  result.textContent = ctx.self.nickname
}

render(context)
const unsubscribe = host.onContextChange(render)
host.signal.addEventListener('abort', unsubscribe, { once: true })

check.onclick = async () => {
  const { serverUrl } = host.getContext()
  if (!serverUrl) return
  try {
    const response = await fetch(serverUrl + '/ping', { signal: host.signal })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    result.textContent = (await response.json()).user
  } catch (error) {
    if (!host.signal.aborted) result.textContent = error.message
  }
}

minimize.disabled = !host.capabilities.includes('host.window.control')
minimize.onclick = async () => {
  try {
    await host.invoke('host.window.control', { action: 'minimize' })
  } catch (error) {
    result.textContent = error.message
  }
}
```

```js [server/main.mjs]
export default function activate() {
  return {
    handle(req, res) {
      if (req.method !== 'GET' || req.url !== '/ping') {
        res.writeHead(404)
        return res.end()
      }
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ user: req.webspeak.self.id }))
    },
  }
}
```

:::

### 打包与开发者资源

在 WebSpeak 仓库根目录执行以下命令。把 `my-app` 换成你的插件目录。

```bash
node scripts/build-plugin.mjs my-app application.wplugin
```

- [插件开发参考](/reference/plugin-development) · [docs/PLUGIN_DEVELOPMENT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/PLUGIN_DEVELOPMENT.md)
- **AI 辅助开发 Skill**：[.agents/skills/webspeak-plugin-development/SKILL.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md)
- [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin)

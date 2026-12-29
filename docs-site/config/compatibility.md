# 兼容性、端口矩阵与限制

本页集中说明 WebSpeak 对 TeamSpeak 版本的支持范围、核心上游依赖、网络端口矩阵以及部署前需要知晓的系统约束。

## TeamSpeak 版本兼容性

普通语音连接走标准 TeamSpeak 客户端协议，**不需要任何 Query 凭据**；可选的 `/admin/ts-admin` 管理功能使用独立的 WebQuery / ServerQuery 凭据。

- **TeamSpeak 3**：协议自动识别以 `3.x` 开头的版本号。由于历史 TS3 版本众多，并非每个古老小版本都经过单独验收，部署旧版服务端前请实际连通测试。
- **TeamSpeak 6**：完整支持，包括与原生 TeamSpeak 6 客户端之间的跨端屏幕共享与频道分隔栏显示。
- **自动探测**：网关读取服务端 `version` 响应，并在连接诊断信息中记录识别到的协议类型。

### 上游核心依赖与归属

| 组件 | 依赖 | 说明 |
| --- | --- | --- |
| **TeamSpeak 协议客户端** | [`@honeybbq/teamspeak`](https://github.com/HoneyBBQ/teamspeak-js) `1.0.0-beta.24` | 由上游 npm 包直接安装，无需自行编译 SDK Fork |
| **服务端 WebRTC** | [`werift`](https://github.com/shinyoshiaki/werift-webrtc) `0.24.4`（MIT） | 纯 TypeScript WebRTC 实现，内嵌在网关中 |
| **Opus 音频编解码** | 服务端 `@discordjs/opus` / Android `opusscript` | 服务端使用原生绑定，移动端使用 JS/WASM 实现 |
| **分布式中继** | WebSpeak 自研（Node.js 标准库） | 不依赖 GOST、sing-box 等第三方代理框架 |

## 端口与协议矩阵

| 端口 / 协议 | 方向 | 所属组件 | 用途与暴露建议 |
| --- | --- | --- | --- |
| `3040/TCP` | 入站 | 主网关 | 网页前端、管理后台 `/admin` 与语音控制面 WebSocket；公网建议前置 HTTPS 反向代理 |
| `40000–40099/UDP` | 双向 | 主网关 / 中继 | WebRTC 语音媒体默认范围（后台可调）；启用 WebRTC 时必须在宿主机与安全组全段放行 |
| `3042/TCP` | 入站 | 插件运行时 | 功能插件独立应用服务端口；公网启用插件时必须通过**独立 HTTPS 域名**反代到此端口 |
| `3041/TCP` | 入站 | 中继节点 | 中继独立语音网关（默认监听 `127.0.0.1:3041`）；需通过 HTTPS 反向代理暴露 WSS |
| `39087/UDP` | 双向 | 中继节点 | 旧版 UDP 兼容转发端口（环境变量 `WEBSPEAK_RELAY_PORT` 可改） |
| `3478/UDP+TCP`、`49160–49200/UDP` | 双向 | 可选 coturn | 仅在自建外部 TURN 后备时需要放行；中继端口段切勿与 WebRTC `40000–40099` 重叠 |
| 目标 `9987/UDP`（或 SRV 指定端口） | 出站 | 主网关 / 中继 | 网关主动连接目标 TeamSpeak 服务器的语音端口 |

## 系统要求与已知限制

| 项目 | 要求与说明 |
| --- | --- |
| **浏览器** | 推荐最新版 Chrome、Edge、Firefox 或 Safari 等现代浏览器。麦克风采集、降噪、窗口音频与屏幕共享通常要求 **HTTPS 安全上下文** |
| **服务端 Node.js** | 源码运行需要 **Node.js `22.12+`**（官方 Docker 镜像与发布包已内置运行时） |
| **单实例会话上限** | 单个 WebSpeak 网关默认准入上限为 **`100` 个并发网页会话**（定义于 `src/constants.ts`）。这是应用级准入上限，不代表硬件性能保证或 TeamSpeak 许可证槽位 |
| **IPv6 支持** | IPv6 字面量目标写作 `[2001:db8::1]#9987`。需宿主机/容器具备可路由 IPv6、操作系统与 Node.js 开启 IPv6 并放行对应防火墙规则 |
| **身份保持** | 同一个浏览器身份同一时间只能保持一条活跃连接；若需多开并行连接，请关闭第二条的身份保持或使用不同浏览器配置文件 |
| **桌面端伴奏** | 仅桌面浏览器可用，且要求已建立 **WebRTC** 语音；选择共享窗口或标签页时须勾选共享音频 |
| **数据与密钥** | Docker 数据在 `webspeak-data` volume，发布包/源码在 `data/`；迁移和恢复必须同时携带 `webspeak.db` 与 `master.key` |
| **界面语言** | 前端与管理台完整支持 5 种语言：简体中文、English、Deutsch、Русский、日本語 |

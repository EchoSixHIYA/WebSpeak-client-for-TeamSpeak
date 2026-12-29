# 系统架构与数据流

WebSpeak 采用清晰的**浏览器端 + Node.js 语音网关**双层架构：每个已连接的浏览器标签页在网关侧拥有一个独立的 TeamSpeak 客户端实例，前端与后台共享强类型通信契约，语音控制面与媒体面清晰解耦。

## 整体架构图

```mermaid
flowchart LR
  Browser["访客浏览器 / Vue 3 SPA<br/>(GTCRN / RNNoise / AGC / 皮肤 / 插件)"] -->|"1. POST /api/join-ticket"| Http["WebSpeak HTTP / HTTPS (:3040)<br/>静态前端 · 管理后台 · 皮肤与票据"]
  Browser <-->|"2. WSS /ws/voice<br/>JSON 控制 · 聊天 · 屏幕信令 · 兼容音频"| Bridge["VoiceBridge & SessionManager<br/>(最多 100 并发会话)"]
  Browser <-->|"3. 可选 WebRTC UDP 40000-40099<br/>低延迟语音 & 桌面伴奏"| Werift["werift WebRTC 混音与 Opus"]
  Browser <-.->|"4. 可选独立 HTTPS 源 (:3042)"| PluginRT["插件运行时<br/>独立前端源 + 可选 Node 子进程"]

  subgraph Gateway["WebSpeak Node.js 网关 (Node 22.12+)"]
    Http --> DB[("SQLite webspeak.db + master.key")]
    Bridge <--> Werift
    Bridge <--> Adapter["TS Client Adapter<br/>(@honeybbq/teamspeak)"]
    Http -.->|"可选 /admin/ts-admin"| TSAdmin["QueryClient<br/>(WebQuery / SSH / TCP)"]
  end

  Adapter <-->|"标准 TS 客户端协议 UDP"| TS["TeamSpeak 3 / 6 服务器"]
  TSAdmin -.->|"可选独立管理连接"| TS
```

## 连接与控制协议流程

1. **申请一次性入场票据**：浏览器向 `POST /api/join-ticket` 提交目标与身份信息；网关按当前访问策略（固定目标 / 公开目标本地地址保护 / 邀请链接）校验后签发短时效、一次性票据（浏览器侧 15 秒超时）。
2. **建立语音会话**：浏览器携带票据连接 `/ws/voice`，网关完成准入检查（上限 100 会话）、获取身份租约并创建独立的 TeamSpeak 客户端实例。
3. **文本帧与二进制帧分离**：WebSocket 文本帧承载 JSON 指令、目录/频道事件、WebRTC 协商以及跨端屏幕共享信令；二进制帧（`isBinary`）专用于兼容音频传输。
4. **先监听、后握手**：服务端在发起 TeamSpeak 连接前先注册事件订阅，由 `DirectorySynchronizer` 融合初始快照与实时成员事件——全程走客户端协议，**不依赖 WebQuery 或 API Key**。

## 核心模块边界

| 目录 / 模块 | 职责 |
| --- | --- |
| `src/index.ts` | 网关启动入口、SQLite 初始化、主密钥加载、管理服务与优雅退出；同时支持 `WEBSPEAK_MODE=relay` 独立中继模式 |
| `src/server/server.ts` | HTTP/HTTPS 监听、公开配置、皮肤分发、入场票据、`/admin` 路由与静态前端托管 |
| `src/server/voice-bridge.ts` | `/ws/voice` 生命周期、准入控制、重连编排与语音传输装配 |
| `src/server/ts-client.ts` & `teamspeak-adapter.ts` | 上游 `@honeybbq/teamspeak` 适配、TS3/TS6 协商、身份、聊天、语音与头像下载 |
| `src/server/webrtc-audio.ts` & `session-audio.ts` | `werift` WebRTC 混音、Opus 编解码、WebRTC 与兼容 WebSocket 互斥路由、耳语分发与有界缓冲 |
| `src/server/screen-share-coordinator.ts` | 服务器/频道作用域内的屏幕共享成员状态、观众互助调度、可选 SFU 兜底及浏览器/TS6 原生信令转发 |
| `src/admin/`、`src/security/`、`src/persistence/` | 管理员认证与会话、CSRF 与同源防护、IPv6 与私网目标校验、SQLite 持久化及加密凭据存储 |
| `src/relay.ts` & `acceleration-relay.ts` | 独立分布式中继节点与入口网关的票据委派传输 |
| `web/src/voice/` & `web/src/composables/` | 麦克风采集与 GTCRN/RNNoise/AGC Worklet、WebRTC/兼容播放、后台通话状态机、屏幕共享与频道/聊天状态管理 |
| `web/src/skins/` & `src/plugins/` | `.wskin` 皮肤包解析/受控 Wasm 运行时，以及 `.wplugin` 独立源运行时与宿主 RPC 桥 |

## 安全边界设计

- **数据加密与凭据隔离**：管理员密码哈希、TS 管理凭据、TURN 密钥、中继令牌与插件私密配置均通过 `master.key` 加密存储在 `webspeak.db`，管理接口永不向浏览器回传明文。
- **管理操作防护**：后台写接口强制校验登录会话、同源检查与会话绑定 CSRF Token，并记录审计日志；修改密码自动撤销既有管理会话。
- **公开模式防 SSRF**：公开目标模式严格校验并拒绝回环地址与内网 IPv4/IPv6 目标，并结合 `WEBSPEAK_TRUSTED_PROXIES` 进行代理感知限流。
- **扩展隔离边界**：
  - 皮肤（`.wskin`）通过安全组件白名单与有界 Wasm 沙箱运行，**永不执行皮肤 JavaScript**，且不介入 `/admin/**` 管理后台。
  - 功能插件（`.wplugin`）前端运行在独立的 HTTPS 应用源 iframe 中，与主站 DOM 和 Cookie 彻底隔离；Node 后端运行于独立子进程且需管理员人工审核信任后才允许启动。

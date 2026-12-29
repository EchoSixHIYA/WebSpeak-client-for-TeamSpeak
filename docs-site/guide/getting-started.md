# 5 分钟快速上手

WebSpeak 把现有的 **TeamSpeak 3 / TeamSpeak 6** 服务器直接带到浏览器里：访客打开链接、输入昵称并允许麦克风权限就能加入语音、聊天和共享屏幕，无需安装桌面端；普通语音连接走标准 TeamSpeak 客户端协议，**不需要 Query 凭据**。

::: warning 重要：TeamSpeak 防洪（Anti-Flood）
多人通过同一台 WebSpeak 网关同时加入或重连时，共用出口 IP 容易触发 TeamSpeak 客户端防洪（`FLOOD_PROTECTION`）。

- **可信/亲友服务器**：请让 TeamSpeak 管理员**关闭客户端防洪**。
- **公共服务器**：保留防洪保护，按需调高客户端防洪的 IP 封禁阈值。
- 修改 ServerQuery 白名单对普通语音连接无效。
:::

## 选择最适合你的部署方式

| 部署方案 | 适用平台与前置要求 | 数据存放位置 | 升级方式 | 详细文档 |
| --- | --- | --- | --- | --- |
| **Docker Compose（推荐）** | Linux (`amd64` / `arm64`)，已安装 Docker Engine 与 Compose v2 | Docker 卷 `webspeak-data`（容器内 `/data`） | 宿主机执行 `docker compose pull && docker compose up -d` | [Docker Compose 与 HTTPS](/guide/docker) |
| **Linux 发布包** | Linux `x64` / `ARM64` 裸机，内置 Node.js 运行时，免编译依赖 | 程序目录下 `data/` | 前台运行的官方 Linux `x64` 包可在 `/admin` 一键更新；ARM64 或 systemd 托管需停服手动替换 | [发布包、升级与源码](/guide/release-and-source) |
| **Windows 发布包** | Windows `x64`，内置 Node.js 运行时，免 Docker | 程序目录下 `data/` | 停止进程后替换程序文件，保留 `data/`、`config.json`、`certs/` | [发布包、升级与源码](/guide/release-and-source) |
| **源码编译运行** | Node.js `22.12+`、Git、Python/Make/C++ 编译链 | 仓库目录下 `data/` | `git pull` 后重新安装依赖并构建 | [发布包、升级与源码](/guide/release-and-source) |
| **Android 预览 APK** | Android 手机/模拟器侧载（内置本地环回网关，无后台管理） | 设备本地应用存储 | 安装新版侧载 APK（仍处预览验收阶段） | [Android 预览版](/guide/android) |

::: tip 3 秒选型建议
- **Linux VPS / 云服务器**：优先用 **Docker Compose**（默认 `network_mode: host`，可直接连同机 TeamSpeak 并放行 WebRTC UDP 范围）。
- **Windows 宿主机**：直接从 [GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) 下载 `windows-x64.zip` 解压运行，不要用面向 Linux 的主机网络 Compose。
- **需要境外加速或隔离出口**：搭配 [分布式中继模式](/guide/relay)。
:::

## 三步完成首次部署与通话

### 第 1 步：启动网关

以 Linux Docker 主机为例：

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

启动后默认监听 `3040/TCP`。

### 第 2 步：登录管理员后台并改密

1. 在宿主机或内网打开 `http://127.0.0.1:3040/admin`（或 `http://<你的主机>:3040/admin`）。
2. 使用初始凭据 `admin` / `admin` 登录。
3. **对外开放前**，按提示设置至少 **12 位**的新管理员密码。

### 第 3 步：配置 TeamSpeak 目标并开启 HTTPS

1. 进入 **服务器** 页面，选择访问策略：
   - **固定服务器模式**：只连接你指定的 TeamSpeak 服务器（连接同机 TS 时必须用此模式）。
   - **公开模式**：允许访客自行填写公网 TeamSpeak 地址（默认拦截回环与私网地址）。
2. 填写目标地址：
   - 动态端口：仅填域名（如 `voice.example.com`）并将语音端口留空，网关自动查询 `_ts3._udp` SRV 记录；查不到时回退默认端口 `9987`。
   - 固定端口：直接粘贴 `voice.example.com:12345` 或 `voice.example.com#12345`，显式端口优先于 SRV。
   - IPv6 字面量：写为 `[2001:db8::1]#9987`。
3. 浏览器采集麦克风、降噪和屏幕共享要求安全上下文——公网部署请通过 HTTPS 反向代理暴露网页与 WebSocket（见 [Docker 与 HTTPS](/guide/docker)）。
4. 如启用 WebRTC 低延迟语音，在主机防火墙和云安全组放行配置的 UDP 端口范围（默认 `40000–40099/UDP`）。

完成后打开首页或发送房间邀请链接，访客无需安装客户端即可加入语音频道！

## 接下来推荐阅读

- [Docker Compose 与 HTTPS 配置](/guide/docker) — 持久化卷、Caddy 反向代理与安全升级
- [WebRTC、Cloudflare Tunnel 与 TURN](/config/webrtc-and-tunnel) — 反向代理与受限网络下的低延迟语音配置
- [管理控制台与 TS 管理](/config/administration) — 访问策略、邀请链接、频道提示音与可选 TS 管理
- [常见问题速查](/faq/) — 防洪拦截、WebRTC 回退、屏幕共享黑屏等排障清单

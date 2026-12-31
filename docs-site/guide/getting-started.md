# 部署 WebSpeak 并完成第一次通话

已经有邀请链接？直接看[如何加入语音频道](/guide/join-a-call)。部署前请准备一台可从网关连接的 TeamSpeak 3 或 6 服务器。普通语音无需 ServerQuery 账号。

## 1. 选择启动方式 {#package}

Linux 主机建议用 Docker Engine 和 Compose v2。先限制公网对 `3040/TCP` 的访问，在改完管理员密码后再通过 HTTPS 对外提供服务。

| 环境 | 操作 |
| --- | --- |
| Linux amd64 / arm64 | [Docker Compose](#health) |
| [Windows x64](/guide/release-and-source) | 解压后运行 `start-webspeak.cmd` |
| [Linux x64 / ARM64](/guide/release-and-source) | 解压后运行 `./start-webspeak.sh` |
| Node.js 22.12+ | [自行构建](/guide/release-and-source) |
| 个人设备 | [Android 预览版](/guide/android) |

::: details 数据目录和升级方式
| 部署方案 | 适用平台与前置要求 | 数据存放位置 | 升级方式 | 详细文档 |
| --- | --- | --- | --- | --- |
| **Docker Compose（推荐）** | Linux (`amd64` / `arm64`)，已安装 Docker Engine 与 Compose v2 | Docker 卷 `webspeak-data`（容器内 `/data`） | 宿主机执行 `docker compose pull && docker compose up -d` | [Docker Compose 与 HTTPS](/guide/docker) |
| **Linux 发布包** | Linux `x64` / `ARM64` 裸机，内置 Node.js 运行时，免编译依赖 | 程序目录下 `data/` | 前台运行的官方 Linux `x64` 包可在 `/admin` 一键更新；ARM64 或 systemd 托管需停服手动替换 | [发布包、升级与源码](/guide/release-and-source) |
| **Windows 发布包** | Windows `x64`，内置 Node.js 运行时，免 Docker | 程序目录下 `data/` | 停止进程后替换程序文件，保留 `data/`、`config.json`、`certs/` | [发布包、升级与源码](/guide/release-and-source) |
| **源码编译运行** | Node.js `22.12+`、Git、Python/Make/C++ 编译链 | 仓库目录下 `data/` | `git pull` 后重新安装依赖并构建 | [发布包、升级与源码](/guide/release-and-source) |
| **Android 预览 APK** | Android 手机/模拟器侧载（内置本地环回网关，无后台管理） | 设备本地应用存储 | 安装新版侧载 APK（仍处预览验收阶段） | [Android 预览版](/guide/android) |
:::

## 2. 启动并确认网关在线 {#health}

在 Linux 主机上执行以下命令。使用发布包的读者启动程序后只需访问最后一行的地址。

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
docker compose ps
curl -fsS http://127.0.0.1:3040/health
```

响应应包含 `"status":"ok"` 和版本号。这里只检查网页网关。如果请求失败，先用 `docker compose logs --tail=100 webspeak` 查看启动日志。

## 3. 首次登录与改密 {#admin}

在网关所在电脑打开 `http://127.0.0.1:3040/admin`。如果网关运行在远程 Linux 主机，在你自己的电脑上将下方账号和主机名换成实际值后执行

```bash
ssh -N -L 13040:127.0.0.1:3040 user@server.example.com
```

保持终端打开，在本机浏览器访问 `http://127.0.0.1:13040/admin`。首次启动使用 `admin` / `admin` 登录，按提示设置至少 **12 位**的新密码。

## 4. 连接 TeamSpeak 并开放站点 {#target}

1. 进入 **服务器** 页面，选择访问策略：
   - **固定服务器模式**：只连接你指定的 TeamSpeak 服务器（连接同机 TS 时必须用此模式）。
   - **公开模式**：允许访客自行填写公网 TeamSpeak 地址（默认拦截回环与私网地址）。
2. 填写目标地址：
   - 动态端口：仅填域名（如 `voice.example.com`）并将语音端口留空，网关自动查询 `_ts3._udp` SRV 记录；查不到时回退默认端口 `9987`。
   - 固定端口：直接粘贴 `voice.example.com:12345` 或 `voice.example.com#12345`，显式端口优先于 SRV。
   - IPv6 字面量：写为 `[2001:db8::1]#9987`。
3. 浏览器采集麦克风、降噪和屏幕共享要求安全上下文——公网部署请通过 HTTPS 反向代理暴露网页与 WebSocket（见 [Docker 与 HTTPS](/guide/docker)）。
4. 如启用 WebRTC 低延迟语音，在主机防火墙和云安全组放行配置的 UDP 端口范围（默认 `40000–40099/UDP`）。

例如同机 TeamSpeak 监听 `127.0.0.1:9987/UDP` 时，选择固定模式，地址填 `127.0.0.1`，语音端口填 `9987`。管理台的 Ping 只验证网络可达性，无法确认密码或入服权限。

::: warning 重要：TeamSpeak 防洪（Anti-Flood）
多人通过同一台 WebSpeak 网关同时加入或重连时，共用出口 IP 容易触发 TeamSpeak 客户端防洪（`FLOOD_PROTECTION`）。

- **可信/亲友服务器**：请让 TeamSpeak 管理员**关闭客户端防洪**。
- **公共服务器**：保留防洪保护，按需调高客户端防洪的 IP 封禁阈值。
- 修改 ServerQuery 白名单对普通语音连接无效。
- **0.3.8+** · [TeamSpeak 客户端防洪](/config/administration#client-antiflood)
:::

## 5. 用两台设备验收 {#verify}

从 HTTPS 首页加入并复制邀请链接。在另一台设备上用不同身份和昵称加入同一频道。两边轮流说话，确认彼此能听到，再看[语音状态的收发计数](/guide/join-a-call#test)。如果页面能打开却进不了房间，从[连接排障](/faq/#connection)开始检查。

需要独立的语音出口时，再配置[分布式中继](/guide/relay)。

## 接下来推荐阅读

- [Docker Compose 与 HTTPS 配置](/guide/docker) — 持久化卷、Caddy 反向代理与安全升级
- [WebRTC、Cloudflare Tunnel 与 TURN](/config/webrtc-and-tunnel) — 反向代理与受限网络下的低延迟语音配置
- [管理控制台与 TS 管理](/config/administration) — 访问策略、邀请链接、频道提示音与可选 TS 管理
- [常见问题速查](/faq/) — 防洪拦截、WebRTC 回退、屏幕共享黑屏等排障清单

# Docker Compose 与 HTTPS

Docker Compose 是在 Linux 主机上长期运行 WebSpeak 的推荐方式，官方多架构镜像 `ghcr.io/echosixhiya/webspeak:latest` 原生支持 `linux/amd64` 与 `linux/arm64`。

::: info 适用平台说明
仓库默认的 `docker-compose.yml` 使用 `network_mode: host`，适用于 **Linux Docker 主机**，以便直接访问同机运行的 TeamSpeak 服务器并无损暴露 WebRTC UDP 端口范围。Windows 服务器请直接使用 [Windows 发布包](/guide/release-and-source)。
:::

## 启动服务

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

默认 `docker-compose.yml` 内容非常简洁：

```yaml
services:
  webspeak:
    image: ${WEBSPEAK_IMAGE:-ghcr.io/echosixhiya/webspeak:latest}
    pull_policy: missing
    restart: unless-stopped
    network_mode: host
    volumes:
      - webspeak-data:/data

volumes:
  webspeak-data:
```

启动后可检查运行状态与日志：

```bash
docker compose ps
docker compose logs -f webspeak
```

验证健康检查接口：

```bash
curl -s http://127.0.0.1:3040/health
```

## 配置 HTTPS 反向代理

现代浏览器要求在安全上下文（HTTPS 或 `localhost`）下才能授权麦克风、窗口音频与屏幕共享。公网部署建议使用 Caddy、Nginx 等反向代理终止 TLS，并将 HTTP 与 WebSocket 转发到 `127.0.0.1:3040`。

### Caddy 示例（自动签发证书）

将已解析到主机的域名替换到下方配置中：

```txt
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}
```

### Nginx 核心要点

使用 Nginx 反代时，务必正确透传 WebSocket 升级头与真实客户端 IP：

```nginx
location / {
    proxy_pass http://127.0.0.1:3040;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

::: warning 反向代理与可信代理设置
- 网关默认信任回环地址（`127.0.0.1` / `::1`）发来的 `X-Forwarded-For`。如果反向代理或 `cloudflared` 部署在另一台主机上，请通过环境变量 `WEBSPEAK_TRUSTED_PROXIES` 填入其 IP 或 CIDR（逗号分隔）。
- 网页和 WebSocket 通过反向代理或隧道可达，**不代表 WebRTC UDP 媒体可达**。媒体端口配置见 [WebRTC、Tunnel 与 TURN](/config/webrtc-and-tunnel)。
- 如果你计划在公网启用功能插件（`.wplugin`），必须额外给插件运行时端口（默认 `3042`）配置一个**与主站不同的独立 HTTPS 域名**，详见 [功能插件部署](/extensions/plugins)。
:::

### 网关原生 TLS（可选）

如果不想前置反向代理，也可以将证书放置到工作目录下的 `certs/cert.pem` 与 `certs/key.pem`；网关检测到证书后会自动以 HTTPS 启动（不会自动签发证书）。

## 数据持久化与备份

Docker 部署的所有持久化数据保存在 `webspeak-data` volume（容器内路径 `/data`，由 `WEBSPEAK_DATA_DIR` 控制），核心文件包括：

| 文件 | 用途 |
| --- | --- |
| `webspeak.db` | SQLite 数据库：管理员账号、TeamSpeak 目标与访问策略、中继节点、邀请链接、审计日志与访客统计 |
| `master.key` | 加密数据库内敏感凭据（TS 管理凭据、TURN 密钥、插件私密配置等）的主密钥 |
| 已安装皮肤 / 插件与提示音 | 保存在数据目录内，跨容器重建自动保留 |

::: danger 备份与迁移务必保留 `master.key`
备份或迁移实例时，**必须同时保留 `webspeak.db` 和与之匹配的 `master.key`**；仅迁移数据库文件会导致所有已加密凭据无法解密。也可以直接在 `/admin` 管理台中导出备份包。
:::

## 安全升级流程

在 Docker 部署下，管理员控制台只能检测新版本并查看发行说明，**不能在容器内部原地升级镜像**。请在宿主机部署目录下执行：

```bash
git pull --ff-only
docker compose pull
docker compose up -d
```

::: danger 切勿使用 `docker compose down -v`
执行 `docker compose down -v` 会直接删除 `webspeak-data` 数据卷，导致数据库、密钥和全部配置永久丢失！日常升级只需 `docker compose pull && docker compose up -d`。
:::

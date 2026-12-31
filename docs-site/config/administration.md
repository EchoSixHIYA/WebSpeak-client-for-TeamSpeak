# 管理控制台与 TeamSpeak 设置

登录 `/admin` 可以配置网关、管理访客访问权限并检查活动会话。迁移前请备份整个数据目录，包括 `webspeak.db` 和 `master.key`。

## 管理台入口一览

| 路径 | 职责 |
| --- | --- |
| `/admin` | 实例总览、服务器与访问策略、WebRTC / 网络 / 语音与中继设置、邀请链接、活动会话、运行日志、诊断、数据备份与版本检查 |
| `/admin/sounds` | 频道提示音管理（选择中/英文内置音频，或单独上传进入/离开/断线音效） |
| [`/admin/skins`](/extensions/skins#manage) | 内置皮肤与实例皮肤管理、默认皮肤设置、GitHub 皮肤商店安装与更新 |
| [`/admin/plugins`](/extensions/plugins#setup) | 功能插件安装、代码审核、信任启用、公开/私密配置、固定快捷方式与应用运行时源站 |
| `/admin/ts-admin` | 可选的 TeamSpeak 管理连接（仅固定服务器模式可用） |

## 访问策略与目标解析

在 **服务器** 页面中，你可以选择两种访问模式：

1. **固定服务器模式**：访客只能加入管理员设定的单台 TeamSpeak 服务器；适合团队内部与亲友服，且**连接与 WebSpeak 同机的 TeamSpeak 时必须使用此模式**。
2. **公开模式**：访客可以在欢迎页自行填写公网 TeamSpeak 地址并管理多服务器标签；网关内置本地地址保护，会拦截回环地址（`127.0.0.1` / `::1`）和私网目标。

目标地址支持多种解析形式：

- **SRV 自动发现**：只填域名（如 `voice.example.com`）并留空语音端口，网关自动查询 `_ts3._udp` SRV 记录，查不到时回退默认端口 `9987`。
- **显式端口优先**：填写 `voice.example.com:12345` 或 `voice.example.com#12345`，直接连接指定端口，跳过 SRV。
- **TeamSpeak Nickname 解析**：支持使用已注册的 TeamSpeak 服务器昵称连接。
- **IPv6 字面量**：写成 `[2001:db8::1]#9987`。

此外，你还可以生成**带有效期的私密工作区邀请链接**，让访客一键进入指定房间。

## 频道提示音（`/admin/sounds`）

管理员可以在 `/admin/sounds` 切换内置的中文或英文提示音，或者分别上传自定义音频替换：

- 成员进入频道提示音
- 成员离开频道提示音
- 断开连接提示音

点击恢复默认会还原为当前所选语言的内置提示音；每位访客也可以在自己的浏览器音频设置中一键静音所有通知与提示音。

## 可选的 TeamSpeak 管理（`/admin/ts-admin`）

::: info 与普通语音完全解耦
WebSpeak 的后台登录和访客语音连接**完全不依赖**此功能。普通语音仅走客户端协议，不需要 Query 权限。
:::

在**固定服务器模式**下，你可以在 `/admin/ts-admin` 配置一条独立的管理连接，支持三种协议：

1. **WebQuery（推荐，TS3 3.12+ / TS6）**
   - 在 TS 服务端启用 WebQuery 并由有权限的管理员签发 API Key。
   - 填写 TS Query 服务的 HTTP/HTTPS 地址与 API Key（注意：指向的是 TS Query 服务，而非 WebSpeak 网页地址）。
   - 虚拟服务器 ID 填 `0` 时按固定目标的语音端口自动选择；受限 Key 应填入其被授权的虚拟服务器 ID。
   - 只读 Key 可查看信息；执行写操作需要可写作用域及对应 TS 权限。
2. **ServerQuery SSH**
   - 填写 Query 主机（留空沿用固定目标）、Query 端口、用户名、密码以及**可信主机密钥指纹**。
   - 注意：这是 TeamSpeak 自己的 Query SSH 服务，不是 Linux 操作系统的 SSH 登录。
3. **ServerQuery TCP（仅 TS3）**
   - 不加密，仅建议在完全可信的内网环境使用。

连接后可查看并管理服务器设置、频道（创建/重命名/删除）、成员（移动/移出/封禁）、服务器组与封禁列表：

- 所有写操作均需要二次确认，并由 TeamSpeak 服务器实时校验权限；不会自动重试写操作。
- 封禁按成员 **UID** 创建，**绝不封禁网关共用 IP**，避免误伤其他通过 WebSpeak 连接的成员。
- 凭据加密保存在服务端，管理 API 永远不向浏览器回传密码或 API Key。

### TeamSpeak 客户端防洪 {#client-antiflood}

首次登录管理后台时会提示共用网关 IP 的风险。确认后，此浏览器不再重复提示。仅查看提示不会更改服务器。

1. 在固定目标模式下打开 `/admin/ts-admin`，使用有权修改防洪设置的 Query 账户连接，在概览中选择「TeamSpeak 客户端防洪」。
2. 记录原值。每周期扣减积分决定积分消退速度，命令阈值限制客户端操作，IP 阈值限制新连接。公共服务器建议保留保护，只有正常加入或重连受到限制时才逐步调高 IP 阈值。
3. 确认后只写入有改动的参数，对该虚拟服务器的所有客户端生效。缺少参数时无法编辑。若其他管理员已修改设置，请刷新后再确认。ServerQuery 的限流和白名单保持不变。

## 常用环境变量速查

大多数配置推荐直接在 `/admin` 修改（数据库保存的值优先于环境变量）；以下环境变量常用于容器编排、代理与底层开关：

| 环境变量 | 说明 | 默认值 |
| --- | --- | --- |
| `WEBSPEAK_DATA_DIR` | 持久化数据目录（存放 `webspeak.db`、`master.key` 等） | 源码/包 `data/`，Docker `/data` |
| `WEBSPEAK_TRUSTED_PROXIES` | 受信反向代理或 `cloudflared` 来源 IP/CIDR（逗号分隔） | 仅本机回环 |
| `WEBSPEAK_VOICE_INGRESS_MODE` | 语音接入方式：`auto` / `cloudflare-tunnel` / `direct-dns` | `auto` |
| `WEBSPEAK_VOICE_PROFILE` | 语音音频模式：`auto`（统一自适应）/ `adaptive` / `legacy` | `auto` |
| `WEBSPEAK_VOICE_OPUS_WS` | 兼容模式 Opus 开关，设 `0` 强制退回 PCM | 自适应模式开启 |
| `WEBSPEAK_TURN_REST_URLS` | 外部 TURN REST 地址列表（逗号分隔 `turn:`/`turns:`） | 空 |
| `WEBSPEAK_TURN_REST_SECRET` | coturn `static-auth-secret` 共享密钥 | 空 |
| `WEBSPEAK_TURN_REST_TTL_SECONDS` | 动态 TURN 凭证有效期（秒） | `21600` |
| `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY` | ICE 策略：`all`（直连优先）或 `relay`（仅排障使用） | `all` |
| `WEBSPEAK_SCREEN_SHARE_ICE_SERVERS` | 屏幕共享外部 ICE/TURN JSON 数组 | TeamSpeak STUN |
| `WEBSPEAK_SCREEN_SFU` | 设为 `0` 并重启网关以关闭屏幕共享 SFU 自动兜底 | 启用（WebRTC 可用时） |
| `WEBSPEAK_PLUGIN_PORT` / `WEBSPEAK_PLUGIN_HOST` | 功能插件运行时监听端口与地址 | `3042` / `0.0.0.0` |
| `WEBSPEAK_PLUGIN_PUBLIC_ORIGIN` | 功能插件独立 HTTPS 源站初始值 | 空 |
| `WEBSPEAK_MODE` | 设为 `relay` 启动分布式中继节点 | 网关模式 |

::: tip 历史字段说明
早期的 `config.json` 仅在首次启动时单次导入 `tsHost`、`tsPort`、`tsServerPassword`，之后不再覆盖数据库配置；旧字段如 `voiceToken`、`tsApiKey`、`tsQueryPort`、`port`、`maxClients` 已不用于当前网关。
:::

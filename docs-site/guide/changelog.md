# 更新日志

## 尚未发布 {#unreleased}

以下改动已进入 [主分支](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master)，不包含在 0.3.9 正式版中。已发布的安装包和校验文件见 [GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases)。

- [两款 Pro 皮肤](/extensions/skins)更新到 1.0.3，排在选择器最上方。保留原皮肤 ID、个人选择和实例默认值。
- Pro 频道树中，自己和其他成员的状态图标在桌面和手机上保持对齐。侧栏过窄时，图标移到昵称下方，避免挤掉名字。 ([#98](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/98))
- 构建时直接从 `.wskin` 生成[按需加载文件](/reference/skin-development#startup)。修复刷新时先闪现基础配色的问题。
- 修正皮肤和语言菜单、成员标识、发言指示器及插件窗口的圆角。调整英文和德文首页的字号与间距。
- 右栏收起时，可从顶栏进入[应用库](/extensions/skins#apps)。语音状态面板暂时挡住按钮时，不再弹出重复入口。

## [v0.3.9](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.9) · 2026-12-31

**修复默认勾选「记住此设备的 TeamSpeak 身份」时，刷新后 UID 可能变化的问题**

- 即使从未切换过记住身份选项，重新打开同一站点时也会复用已保存的身份，包括手动导入的身份。明确关闭该选项后，仍使用临时身份。
- **升级提示**　如果原身份仍在当前浏览器中，升级后会自动恢复。升级前请勿清除站点数据或取消勾选。如果原身份已被覆盖，需要重新导入之前导出的身份备份。

[Issue #96](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues/96) · [halcyonmage](https://github.com/halcyonmage)

## [v0.3.8](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.8) · 2026-12-31

**日间模式Pro 成为默认皮肤，控制台新增 TeamSpeak 客户端防洪设置**

- **外观**　新增日间模式Pro、夜间模式Pro，支持调整侧栏宽度、交换聊天和语音面板、在手机上切换服务器。保留原版日间和夜间入口。已有的个人选择和管理员指定的默认皮肤继续生效。
- **深色配色**　更新 KAAK 和 Pro 皮肤包，修复语音指标、诊断事件、麦克风状态和自动增益控件混入浅色背景的问题。
- **防洪管理**　首次进入后台会提示多人共用网关 IP 的影响。固定目标实例可在「TS 管理」的概览中查看和修改积分衰减、命令与 IP 拦截阈值。需要相应 Query 写权限，升级不会自动修改服务器。
- **语音与连接**　改进语音激活时的开头补音、拥塞时的实时语音优先级和 WebRTC 重连。修正静音停发时的 RTP 序号跳跃，兼容通道支持带序号的 v5 下行，改善 TS6 切换频道后的状态同步。
- **部署与文档**　支持将前端与受信任的网关分开部署，Android 继续使用本机网关。更新五种语言的文档、真实语音房间截图和皮肤开发指南。

## [v0.3.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.7) · 2026-12-27

**屏幕共享支持自动互助转发与网关 SFU 兜底**

- **观众互助默认开启**：直连观众收到画面后自动加入互助，用自身上行带宽为同频道最多 2 名其他观众转发。播放器双人按钮显示转发人数并支持一键关闭（浏览器自动记住选择）。
- **画质与自动降档**：新配置默认请求 `1080p @ 60 FPS`，可选 H.264 / VP8 / AV1 并在播放器查看实时帧率与线路；连续编码过载时自动降档一格（先降帧率、再降分辨率），无需重选窗口。
- **网关 SFU 自动兜底**：开启 WebRTC 且媒体链路可用时，直连与互助均失败则自动走网关 SFU 转发（单进程最多 24 个端点、单路最多 8 名观众）。可通过 `WEBSPEAK_SCREEN_SFU=0` 关闭。
- **语音与连接**：支持在通话中直接从「语音状态」切换传输方式；改进麦克风权限恢复、兼容音频下行与 Cloudflare Tunnel 接入，输入设备异常失效时仍能听到他人发言。
- **房间操作**：支持调整服务器排序并按服务器保存插件快捷方式；修复移动端频道滚动与切换，加入确认后才切换聊天频道，连接提示改为悬浮展示不再挤压页面。

## [v0.3.6](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.6) · 2026-12-21

**可调分栏工作区、麦克风自动增益（AGC）与插件 API v3**

- **工作区升级（#81）**：支持拖动分隔线调整面板宽度、折叠聊天区给屏幕共享腾空间，以及用标签页在语音房间与已打开插件间自由切换。
- **屏幕共享全屏与资源释放**：共享预览支持全屏显示，退出全屏或切页后隐藏播放器自动释放解码资源；修复频道层级、成员头像和服务器横幅显示。
- **麦克风自动增益（#79）**：默认开启独立 AudioWorklet AGC（目标约 -20 dBFS），拉平不同说话人的响度差异，可在音频设置关闭。
- **商店容错**：GitHub Raw 中断或限流时自动回退 GitHub Contents API 拉取同版本包；支持带版本号的插件包文件名，仍强制校验 SHA-256 与清单。
- **扩展 API v3**：保留 API v2 兼容，新增 v3 显式能力声明，申请控制音频或发消息的插件在打开时需用户确认；新增 `Stage Surface` 开放皮肤舞台示例。

::: tip 升级提示
升级前请备份 `webspeak.db` 与 `master.key`。更新插件包后需在 `/admin/plugins` 重新审核、信任并启用。
:::

## [v0.3.5](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.5) · 2026-12-15

**SRV 域名发现、智能通话恢复与自定义频道提示音**

- **服务器地址解析（#78）**：仅填域名并留空端口时自动查询 `_ts3._udp` SRV 记录（无记录回退 `9987`）；粘贴 `host:port` 或 `host#port` 显式端口优先。上游 SDK 升级至 `@honeybbq/teamspeak@1.0.0-beta.24`。
- **通话恢复（#77）**：网关结合近期语音流量判定会话存活，减少语音正常传输时因心跳延迟触发误断线；断线后自动指数退避重连并保留邀请目标。
- **桌面后台音频（#75）**：桌面浏览器最小化期间继续保留降噪、输入增益与语音阈值；移动端保留自动切原始麦克风轨的锁屏方案。
- **频道提示音（#74）**：`/admin/sounds` 支持切换中英文内置提示音，或单独上传入场、离场、断线音效。
- **插件配置与 Classic 皮肤（#73 / #76）**：改进通用字段编辑器对字符串与误粘贴 JSON 的防错处理；Classic `4.1.22` 列入官方内置皮肤并支持应用抽屉。

## [v0.3.4](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.4) · 2026-12-09

**自动锁屏/后台通话、Cloudflare Tunnel 语音优化与 GTCRN 降噪**

- 自动启用后台/锁屏通话，修复切后台自动发送“离开”状态导致 TS 丢弃语音的问题（#55）。
- 深度优化 Cloudflare Tunnel 与受限网络下的语音链路，管理台支持配置 TURN 后备、自动中继重试与自适应音频参数。
- 新增 **GTCRN** 神经降噪引擎（默认开启）与 RNNoise 并存，支持原始/降噪双轨 A/B 试听。
- 支持将固定插件快捷方式停靠到侧栏（`voice.plugin-rail`）；随包内置 Classic 皮肤。

## [v0.3.3](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.3) · 2026-11-26

**管理控制台版本检查与一键更新**

- 新增官方 GitHub Releases 版本检查，前台运行的官方 Linux `x64` 发布包支持 SHA-256 校验后原地一键更新、健康检查及断电自动回滚。
- 皮肤支持通过受保护令牌与声明槽位自定义宿主控件与恢复入口外观（#60 / #61 / #62）。

## [v0.3.2](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.2) · 2026-11-14

- 开放第三方皮肤宿主装饰样式与受保护恢复入口（#57）；改进 TS3 版本识别（#46）。
- 插件管理后台新增通用字段编辑器及 P2P 文件传输、视频同看、TSMusicBot 专用配置表单。

## [v0.3.1](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.1) · 2026-11-13

- 修复 WebSocket 播放 Opus 声道信息丢失与固定 20 ms 帧长问题，保留 WebRTC 立体声混音（#54）。
- 引入 RNNoise 强降噪（#53）、可导出两分钟语音诊断报告（#49 / #55）、顶部工具栏插件入口与快捷固定（#56）以及有效期私密工作区邀请。

## [v0.3.0](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.0) · 2026-11-03

- 正式发布**功能插件系统 API v2**：独立应用源（默认 `:3042`）、可选 Node 后端、悬浮应用窗口与应用库，并附带应用模板与 Agent Skill。
- 新增实例级第三方皮肤与插件统一授权机制；修复 TS 原生客户端不应答无音频屏幕共享 offer 的问题。

## 更早版本摘要（v0.1.3 – v0.2.9）

- **v0.2.9 (2026-10-24)**：切换至客户端实时目录免 Query 权限、引入 GitHub 皮肤商店、可选 `/admin/ts-admin` 管理面板、中继直连语音网关与 TS 频道分隔栏支持。
- **v0.2.7 – v0.2.8 (2026-10-13 ~ 10-17)**：开放皮肤编辑器、内置 KAAK 示例皮肤、SRV / Nickname 地址解析、多服务器标签、聊天本地持久化与跨端屏幕共享修复。
- **v0.2.5 (2026-09-27)**：发布 `.wskin` 皮肤包系统与受保护内置日间/夜间/ILLUSIA 皮肤及官方 Skin Agent Skill。
- **v0.2.4 (2026-09-22)**：新增浏览器与 TeamSpeak 6 原生客户端跨端 P2P 屏幕共享。
- **v0.2.0 – v0.2.3 (2026-09-10 ~ 09-19)**：正式中继模式、IPv6 支持、成员调度与头像、浏览器降噪及五国语言界面。
- **v0.1.3 – v0.1.8 (2026-09-03 ~ 09-08)**：引入内置 WebRTC、迁移至 `@honeybbq/teamspeak` SDK、桌面端伴奏、网络性能面板与 Docker 简化部署。

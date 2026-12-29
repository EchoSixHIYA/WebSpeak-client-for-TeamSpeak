# 生态目录与相关项目

WebSpeak 通过开放的 `.wskin` 与 `.wplugin` 契约以及配套 Agent Skill 构建了轻量可扩展的社区生态，同时可与 TeamSpeak 生态中的音乐机器人无缝搭配。

## 官方扩展分发仓库与开发 Skill

| 扩展类型 | 官方分发目录 | 开发文档 | Agent Skill |
| --- | --- | --- | --- |
| **皮肤包 (`.wskin`)** | [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) | [皮肤系统指南](/extensions/skins) · [完整规格](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/SKIN_DEVELOPMENT.md) | [Skin Development Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md) |
| **功能插件 (`.wplugin`)** | [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) | [功能插件指南](/extensions/plugins) · [完整规格](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/PLUGIN_DEVELOPMENT.md) | [Plugin Development Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md) |

使用对应的 Agent Skill 开发时，编码 Agent 会按照标准工作流完成实现、构建与真实验证，在你的独立仓库中发布源码、发行包与 SHA-256 校验元数据，并自动向对应的官方目录仓库发起规范收录 PR，最后交由维护者审查合入。

## 社区代表作品

- **Discord Voice 皮肤**：[Huddle-Up-Forge/webspeak-skin-discord-voice](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice)（以标准 `.wskin` 包独立分发）
- **Persona 系列皮肤**：由 [Jh_Harry](https://github.com/JhHarry) 制作并维护的 [Persona 3](https://github.com/JhHarry/webspeak-skin-persona3)、[Persona 4](https://github.com/JhHarry/webspeak-skin-persona4) 与 [Persona 5](https://github.com/JhHarry/webspeak-skin-persona5) 皮肤包
- **功能应用生态**：P2P 文件传输、视频同看、TSMusicBot 嵌入式控制面板等（均在 `/admin/plugins` 商店中按需安装，后台内置专属配置表单）

## 相关项目

### NeteaseTSBot（TeamSpeak 3 / 6 多平台音乐机器人）

- **GitHub 仓库**：[yichen11818/NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot)
- **在线文档站**：[yichen11818.github.io/NeteaseTSBot](https://yichen11818.github.io/NeteaseTSBot/)

面向 TeamSpeak 3 / 6（及可选 Discord）的开源自托管多音源音乐机器人，支持网易云音乐、QQ 音乐、酷狗、Bilibili、YouTube (`yt-dlp`)、Jellyfin 与全景歌词播放器，既可独立使用，也可作为 WebSpeak 语音频道内的配套点歌插件联动。

## 社区交流与问题反馈

- **GitHub Issues**：[提交 Bug 或功能建议](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues)（提交日志前请务必删除凭据、身份文件与邀请 Token）
- **QQ 交流群**：`869500475`（[点击加群](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475)）
- **Telegram 群组**：[加入 Telegram](https://t.me/+8qShpTcuN9A3MWY9)

## 致谢与贡献者

感谢所有参与代码、协议、安全审计、翻译、测试和皮肤/插件生态建设的[社区贡献者](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/graphs/contributors)：

- **[HoneyBBQ](https://github.com/HoneyBBQ)** — 上游 [teamspeak-js (`@honeybbq/teamspeak`)](https://github.com/HoneyBBQ/teamspeak-js) SDK 作者，提供底层 TeamSpeak 协议客户端能力。
- **[ph1gros](https://github.com/ph1gros)** — 公开目标 IPv6 校验、管理员安全、限流与 PCM 上行边界安全审计（#48）及 TS3 协议识别改进（#46）。
- **[LainHE](https://github.com/LainHE)** — 浏览器报错翻译、屏幕共享码率与头像、中继校验/重连、可信代理与音频诊断清理等十余项 PR。
- **[TimmySheep](https://github.com/TimmySheep)** — TS6 既有屏幕共享发现、移动端交互、PWA/主题、聊天历史与成员音频状态等十余项 PR。
- **[yichen11818](https://github.com/yichen11818)** — TeamSpeak 注册昵称连接（#25）、KAAK 工作区保留与重连（#51）以及 Discord 皮肤原始设计与实现（#27 / #52）。
- **[Jh_Harry](https://github.com/JhHarry)** — Persona 3 / 4 / 5 社区皮肤样式与打包。
- **[OddTurtleHead](https://github.com/OddTurtleHead)** — 宿主装饰与受保护皮肤恢复入口（#57）、Classic 皮肤（#73）、频道提示音（#74）、桌面后台音频（#75）与网关重连恢复（#77）等核心贡献。

# 皮肤系统与 `.wskin` 开发

WebSpeak 内置了一套可移植的外挂皮肤系统（`.wskin`），无需修改 WebSpeak 源码即可彻底改变公开页面的视觉风格、布局排布与附属小组件，同时完整保留底层的 TeamSpeak 语音与安全边界。

## 内置皮肤与实例管理

从 0.3.8 起，未指定实例默认皮肤时使用**日间模式Pro**。已保存的个人选择优先，其次是管理员指定的默认皮肤。可随时从皮肤选择器切回原日间或夜间模式。

![皮肤选择器](/screenshots/webspeak-zh-menu.png)

管理员在 `/admin/skins` 中可以管理当前实例的所有皮肤：

- 日间、夜间、ILLUSIA、Classic、日间模式Pro、夜间模式Pro 和 KAAK 均为受保护的内置皮肤，不能替换、停用或删除。其中 KAAK 需要第三方授权。
- **GitHub 皮肤商店**：在 `/admin/skins` 的「皮肤商店」页直接浏览并一键安装官方目录 [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) 收录的社区皮肤（如 [Discord Voice](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice)）。商店优先读取 GitHub Raw，遇到限流或断连时自动回退 GitHub Contents API，安装前强制校验 `SHA-256` 摘要与包清单。
- **默认皮肤与用户选择**：管理员可指定访客首次访问时的默认皮肤；访客手动切换过皮肤后保存在浏览器本地，不会被后续实例默认值覆盖。
- **实例级统一授权**：访客首次进入包含第三方皮肤或功能插件的实例时，宿主会统一弹窗征求授权（不包含任何连接凭据）；拒绝时仅展示六款官方皮肤，且随时可在皮肤菜单末尾的「授权」项里撤回。
- **受保护的恢复入口**：无论第三方皮肤如何重排页面，宿主始终保留安全恢复入口与快捷键，让用户随时一键切回内置皮肤；`/admin/**` 管理后台始终使用 WebSpeak 固定样式，不受皮肤影响。

![KAAK 的语音指标](/screenshots/skin-kaak-metrics.png)

## 皮肤协议能力演进（v1 – v4）

| 版本层级 | 能力范围 | 典型文件 |
| --- | --- | --- |
| **v1（外观层）** | 自定义 CSS 样式、配色与美术资源（图片、字体），复用 WebSpeak 原生结构与五国语言翻译 | `manifest.json`、`skin.css`、`assets/` |
| **v2（布局层）** | 在 v1 基础上通过校验过的布局 JSON 调整默认组件排布 | `+ layout.json` |
| **v3（声明式开放皮肤）** | 通过安全白名单元素、数据绑定与 `components.json` 自由重做整页 surface、定制宿主顶栏（`Host Chrome`）、停靠固定插件栏（`voice.plugin-rail`）与启用共享舞台（`Stage Surface`） | `+ components.json`、`content.json`、`chrome.json` |
| **v4（有界 Wasm 扩展）** | 在受控 Worker 与 48 KiB 权限化数据投影内运行有界 Wasm 逻辑、渲染动态 HTML/SVG 节点树并申请隔离本地偏好存储；**皮肤 JavaScript 仍只校验与缓存，不会执行** | `+ plugins.json` + `.wasm` |

::: tip 所见即所得皮肤编辑器
进入语音工作区后，在同一个浏览器中再打开一个标签页登录 `/admin` 管理后台，即可在工作区激活内置皮肤编辑器，直接拖拽调整组件位置与布局。
:::

## 开发者资源与示例皮肤

仓库内提供了从最小演示到完整成品的多套示例皮肤源码与完整规格文档：

- **完整开发规格（站内）**：[皮肤系统（`.wskin`）完整开发规格与示例参考](/reference/skin-development)（完整覆盖清单格式、数据投影、权限、安全白名单、Host Chrome、v4 Wasm 契约与 7 套官方示例；仓库原文：[docs/SKIN_DEVELOPMENT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/SKIN_DEVELOPMENT.md)）
- **AI 辅助开发 Skill**：[.agents/skills/webspeak-skin-development/SKILL.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md)
- **官方示例参考**：
  - [Classic 4.1.22 (`ts3-classic-console`)](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/examples/ts3-classic-console) — 经典浅色布局、应用抽屉与插件侧栏（`npm run skin:classic:build`）
  - [ILLUSIA Voice](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/examples/ILLUSIA-VOICE.md) — 美术素材与视觉定制标杆
  - [KAAK Voice](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/examples/KAAK-VOICE.md) — 左侧图标栏与持久工作区示例
  - [Host Chrome Toolbar](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/examples/HOST-CHROME-TOOLBAR.md) — 宿主顶栏与恢复入口停靠最小示例
  - [Stage Surface](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/examples/stage-surface) — 展示自定义皮肤如何把插件标签栏与中央舞台摆放在独立区域

## 发布与收录到皮肤商店

1. 在独立 GitHub 仓库中完成开发、打包 `.wskin` 归档，并通过 WebSpeak 客户端与服务端导入校验。
2. 在仓库根目录提交 `skin.json`（位于 `.wskin` 之外），写入与归档清单一致的 `id`、`version`、`minAppVersion` 以及 `package.ref`（固定 tag 或完整 40 位提交 SHA）、`package.path` 和 **64 位小写 SHA-256**。
3. 向 [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) 的 `index.json` 提交 PR 登记仓库地址。后续版本更新只需在自己仓库发布新包并更新 `skin.json`，无需重复向目录提 PR。

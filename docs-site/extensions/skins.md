# 选择和管理皮肤

皮肤决定首页、语音房间和演示页的外观与布局。你可以在同一实例上使用自己的皮肤，其他成员的界面不会改变。管理控制台使用独立样式。

## 切换皮肤 {#choose}

1. 打开首页或房间顶部的「皮肤」菜单。在手机的语音房间中，先点「更多」。
2. 选择 **日间模式Pro** 或 **夜间模式Pro**。要使用原来的布局，选择不带 Pro 的日间或夜间模式。
3. 刷新页面。只要浏览器能保存站点数据，且所选皮肤仍然可用，就会沿用你的选择。

![皮肤菜单中两款 Pro 皮肤排在最上方，原日间和夜间模式紧随其后](/screenshots/webspeak-zh-menu.png)

_图中展示的是主分支的菜单顺序。0.3.9 正式版中的位置可能不同。_ [主分支更新](/guide/changelog#unreleased)

## 谁决定默认皮肤？ {#default}

浏览器中为这个站点保存的个人选择优先。没有可用的个人选择时，WebSpeak 使用管理员设置的实例默认皮肤。实例未指定默认值时，使用 **日间模式Pro**。

例如，管理员将默认值改成夜间模式Pro 后，新访客会看到夜间模式Pro。之前手动选过 Classic 的访客仍会看到 Classic。

## 在 Pro 工作区中使用应用 {#apps}

桌面端展开右栏时，点击「管理固定应用」，再选择「打开应用库」。收起右栏后，应用库入口会移到顶部工具栏。

打开已启用的应用后，可以切回聊天标签。展开或收起侧栏不会重新加载已停靠的应用。

[应用库入口或皮肤菜单不见了？](/faq/#skins)

## 为实例安装皮肤 {#manage}

1. 在 `/admin/skins` 打开「皮肤商店」，从[社区目录](https://github.com/Huddle-Up-Forge/webspeak-skins)选择皮肤。也可以在实例皮肤页上传 `.wskin` 文件。
2. 启用已安装的皮肤。要让新访客使用它，再将其设为默认皮肤。用新的浏览器配置文件打开首页，确认默认值。

**受保护的皮肤**包括两款 Pro、原日间和夜间模式、ILLUSIA、Classic 与 KAAK。管理员无法停用、替换或删除它们。KAAK 随包提供，使用前仍需允许第三方内容。访客可在皮肤菜单中更改授权。

![KAAK 语音状态面板](/screenshots/skin-kaak-metrics.png)

## 制作自己的皮肤 {#author}

从[分栏工作区示例](/reference/skin-development#workspace)开始，选择适合的清单版本。独立皮肤使用自己的 ID。打包和发布前，请查看[开发指南](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/SKIN_DEVELOPMENT.md)和[皮肤开发 Agent Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md)。

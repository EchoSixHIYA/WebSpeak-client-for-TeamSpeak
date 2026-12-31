# 日间模式Pro / 夜间模式Pro

两款内置皮肤改编自 OddTurtleHead 提交的 [PR #95](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/95)（`18dcd64`），以 AGPL-3.0-only 随 WebSpeak 发布。选择器中保留原日间和夜间模式。感谢 OddTurtleHead 在 [PR #97](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/97) 中提出首屏、插件入口和停靠圆角的改进。

## 修改和验证

- `skin.css` 管理两款皮肤的共同样式。`light.json` 和 `dark.json` 提供语义颜色，`light.css` 和 `dark.css` 提供各自的装饰变量。
- [打包脚本](../../../web/scripts/build-modern-skins.mjs) 从[随包目录](../../../src/shared/skin-catalog.ts)读取元数据，生成 manifest 并通过前端导入器校验。在仓库根目录执行以下命令。

```sh
npm run skin:modern:build
node --import tsx --test web/src/services/skin-pack.test.ts src/admin/skin-registry.test.ts
```

前端构建会用同一导入器校验随包的纯样式皮肤，并为每个包生成独立的按需加载文件。首次渲染优先使用这个文件，加载失败时仍能读取原 `.wskin`。预加载只提前取回资源。用户明确选择的皮肤优先，未选择时遵循实例默认设置。第三方皮肤仍需通过原有授权与校验。

验证首屏时，在浏览器中关闭缓存，分别测试日间和夜间 Pro、空白偏好、管理员修改默认皮肤和慢速网络。检查最早可见的连接卡片及演示页是否已使用目标配色，再验证插件停靠时收起、展开右栏的圆角。

提交源码和 `web/public/skins/modern-{light,dark}.wskin`。已发布包有变化时同步递增目录版本，便于浏览器更新缓存。

第三方作者可在自己的开放皮肤中复用[工作区策略](../../SKIN_DEVELOPMENT.md#可选分栏工作区与紧凑连接表单--split-workspace-and-compact-join-form)，使用独立 ID 和版本。包内的私有类选择器可能随客户端变化，建议优先使用文档公开的 `data-ws-part`。仅修改外观时无需变更客户端、授权名单或默认皮肤。

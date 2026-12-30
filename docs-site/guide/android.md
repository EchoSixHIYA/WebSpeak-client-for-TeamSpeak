# Android 预览版

WebSpeak 的 Android 应用把 Vue 前端与一个轻量本地 Node.js 网关打包进了 Capacitor 外壳：启动时在设备本地 `127.0.0.1:3040` 拉起环回网关，由 WebView 打开本地页面，不向局域网暴露任何监听端口。

::: warning 当前定位：侧载测试预览版
[GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) 随版本附带 `arm64-v8a`、`armeabi-v7a`、`x86_64` 三个架构的 **debug 签名 APK**，仅供手动侧载体验与测试，不是 Google Play 正式发布包。
:::

## 启动失败还是进房后无声？ {#startup}

在 Android 15 的 `x86_64` 模拟器上，曾复现 `v0.3.7` APK 的内置网关启动失败，日志出现 `Invalid property name in character class`。这次复现仅覆盖该模拟器环境。如果还没看到连接页，可以先用浏览器打开 HTTPS 站点。已经进入频道却没有声音时，请按[通话自检](/guide/join-a-call#test)分别检查采集和播放。

## 架构与已知限制

请务必了解 Android 预览版与服务端部署的差异：

| 维度 | 说明 |
| --- | --- |
| **本地网关范围** | 仅提供加入页、公共配置、皮肤包、入场票据与语音 WebSocket 桥接；**不包含** `/admin` 管理控制台与服务端皮肤管理 |
| **语音传输与编解码** | 禁用网关 WebRTC 语音，复用兼容语音路径；音频编解码改用 JavaScript / WASM 版 `opusscript`（而非服务端原生 `@discordjs/opus`） |
| **嵌入式 Node 版本** | 内置 `Node.js 18.20.4`，TeamSpeak SDK 声明要求 `Node.js 22.12+`。真机连通性和双向语音仍需分别验证。 |
| **屏幕共享** | 测试环境下的 Android WebView 未暴露 `getDisplayMedia`，屏幕共享需后续接入原生 `MediaProjection` |
| **后台双向通话** | 尚未接入原生 Android 前台音频服务（Foreground Service），锁屏与后台通话行为尚未独立验收 |

::: tip 普通手机用户推荐方式
如果你的服务器上已经部署了 WebSpeak 网关，手机端直接使用系统浏览器（Chrome / Edge / Safari）访问你的 HTTPS 地址即可获得完整的 WebRTC 语音、屏幕共享观看、最新锁屏通话优化与响应式移动端界面，体验远优于当前 Android 侧载预览版。
:::

## 从源码自行构建 APK（Windows）

::: warning Windows 路径长度限制
请将仓库克隆到**较短的路径**（如 `C:\src\webspeak`）。在较深的目录中，Node.js 插件的 CMake / Ninja 目标路径可能触发 Windows 250 字符路径限制而导致编译失败。
:::

构建主机需安装 **Node.js 22.12+**、**Android Studio（含 JDK 与 Android SDK）** 以及原生编译工具链：

```powershell
# 1. 安装根项目、前端和移动端三套依赖，并同步 Android 工程
npm ci --ignore-scripts --no-audit --no-fund
npm rebuild @discordjs/opus --foreground-scripts --no-audit --no-fund
npm --prefix web ci --no-audit --no-fund
npm --prefix mobile ci --no-audit --no-fund
npm run android:sync

# 2. 使用 Android Studio 自带 JDK 与 Gradle Wrapper 构建 Debug APK
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
Set-Location web\android
.\gradlew.bat assembleDebug
```

构建完成后，分架构 APK 会输出在 `web/android/app/build/outputs/apk/debug/`：

- 现代 Android 真机通常选 `arm64-v8a`
- 老旧 32 位设备选 `armeabi-v7a`
- Android 模拟器选 `x86_64`

更多底层实现记录可查阅仓库内 [mobile/README.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/mobile/README.md)。

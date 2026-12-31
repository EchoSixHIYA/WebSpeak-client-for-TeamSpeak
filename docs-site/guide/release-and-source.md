# 发布包、升级与源码开发

如果目标主机没有安装 Docker，或者你是 Windows 服务器 / 二次开发者，可以直接使用官方预构建发布包或从源码构建运行。

## 官方预构建发布包

从 [GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) 下载与操作系统和 CPU 架构对应的压缩包：

| 发行包 | 平台 | 说明 |
| --- | --- | --- |
| `windows-x64.zip` | Windows 64 位 | 内置 Node.js 运行时与生产依赖，解压运行启动脚本即可 |
| `linux-x64.tar.gz` | Linux x86_64（Ubuntu 24.04 构建） | 内置 Node.js 运行时与生产依赖，前台运行支持管理台一键更新 |
| `linux-arm64.tar.gz` | Linux ARM64（Ubuntu 24.04 构建） | 内置 Node.js 运行时与生产依赖，适合 ARM VPS / 树莓派 |

发布包默认将数据写入解压目录下的 `data/`（包含 `webspeak.db` 与 `master.key`），也可通过环境变量 `WEBSPEAK_DATA_DIR` 指定独立路径。

## 管理控制台一键更新与各平台升级策略

自 `v0.3.3` 起，管理员控制台内置了官方 GitHub Releases 版本检查与发行说明入口，但**是否支持在网页内一键安装取决于部署方式**：

| 部署方式 | 检查版本 | 控制台一键安装 | 推荐升级操作 |
| --- | --- | --- | --- |
| **Linux x64 官方发布包（前台运行）** | ✅ | ✅ | 在 `/admin` 中确认版本号后一键安装 |
| **Linux x64（systemd / PM2 / Supervisor 托管）** | ✅ | ❌ 禁用 | 停止服务 → 替换程序文件（保留 `data/`、`config.json`、`certs/`）→ 重启服务 |
| **Linux ARM64 / Windows x64 发布包** | ✅ | ❌ 禁用 | 停止进程 → 下载新版手动替换程序文件（保留数据与配置）→ 重新启动 |
| **Docker 部署** | ✅ | ❌ 禁用 | 宿主机执行 `docker compose pull && docker compose up -d` |
| **源码运行** | ✅ | ❌ 禁用 | 拉取最新代码后重新安装依赖并编译 |

### 一键更新的安全与恢复机制

- **官方源与校验和**：控制台只读取官方 GitHub Releases，缺少匹配的 `SHA256SUMS.txt` 条目时会直接拒绝安装（注意 `SHA256SUMS.txt` 属于完整性校验和，不是数字签名）。
- **保留用户数据**：更新仅替换程序文件，自动保留 `data/`、`config.json`、`certs/`、已安装皮肤与插件；开始前仍建议先在后台导出备份。
- **健康检查与自动回滚**：安装后会重启进程（期间语音会话与管理页面会短暂断开）；若新版本健康检查失败或更新过程中意外断电/被中断，启动恢复流程会借助共享锁自动回滚，防止重复启动误回滚正在进行的更新。
- **服务托管限制**：由 `systemd` / `PM2` / `Supervisor` 托管的实例即使以独立子进程拉起升级助手，仍会受服务管理器进程组控制，因此明确禁止控制台原地替换。

## 源码编译与本地开发

### 前置依赖

- **Node.js `22.12` 或更高版本**（CI 使用 `22.22.2`）
- **Git**
- **原生编译工具链**：Python 3、Make、C/C++ 编译器（用于编译原生 `@discordjs/opus`）

### 安装依赖与生产构建

仓库根目录（后端网关）和 `web/`（Vue 前端）的依赖相互独立，需分别安装；上游 TeamSpeak SDK 从 npm registry 安装，只有原生 Opus 需要在禁用脚本安装后显式重建：

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak

npm ci --ignore-scripts --no-audit --no-fund
npm rebuild @discordjs/opus --foreground-scripts --no-audit --no-fund
npm --prefix web ci --no-audit --no-fund

npm run build
npm run web:build
npm start
```

### 本地开发与验证命令

开发调试时可分别启动后端热重载与前端 Vite 开发服务器：

```bash
# 终端 1：启动后端网关（tsx）
npm run dev

# 终端 2：启动前端 Vite 开发服务器
npm run web:dev
```

提交前，在仓库根目录运行 `npm run verify`。该命令依次执行自动化测试、后端编译、前端类型检查和构建。

```bash
npm run verify
```

### 常用辅助脚本

- `npm run plugin:build`：调用 `scripts/build-plugin.mjs` 打包 `.wplugin`
- `npm run skin:modern:build` / `npm run skin:classic:build` / `npm run skin:kaak:build` / `npm run skin:illusia:build` / `npm run skin:stage:build`：重建仓库内置或示例皮肤包
- `npm run acceleration:relay`：启动中继模式入口

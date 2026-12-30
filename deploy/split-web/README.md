# Split web deployment · 前后端分离部署

Serve `web/dist` from a static host such as Cloudflare Pages and keep the gateway close to TeamSpeak. Leave both variables unset for the standard single-origin deployment. The gateway still serves its bundled UI.

| Setting | Where to set it | Example |
| --- | --- | --- |
| `VITE_WEBSPEAK_GATEWAY_ORIGIN` | Web build environment | `https://api.example.com` |
| `WEBSPEAK_FRONTEND_ORIGIN` | Gateway runtime environment | `https://voice.example.com` |

Use one HTTPS origin per setting, with an optional port and no path, query, credentials or wildcard. HTTP is supported on loopback for local development. **Prefer two HTTPS subdomains of the same site** to keep the admin console on the frontend. With an unrelated site (for example, a `pages.dev` URL), opening the console takes you to the gateway's bundled UI before login. The HTTP-only session cookie stays `SameSite=Strict`. Serve the gateway UI too, including `/admin`, its subpaths and static assets, and preserve `Sec-Fetch-Site` in proxies. If that header is missing, the gateway treats the configured external frontend as cross-site.

For cross-site visits the frontend remembers the visitor number locally for one year per gateway. If storage is blocked, the site skips counting the visit. Same-site visits still use the existing cookie. Android builds always use the embedded gateway, even when the web build variable is set.

## Cloudflare Pages

Import the full Git repository into **Pages** and select the branch containing this change. Use the [Vue preset](https://developers.cloudflare.com/pages/configuration/build-configuration/) with the following settings. Pages installs only the frontend dependencies. Keep the shared source in the checkout.

| Pages setting · 构建设置 | Value · 值 |
| --- | --- |
| Root directory · 根目录 | `web` |
| Framework preset · 框架预设 | Vue |
| Build command · 构建命令 | `npm run build` |
| Build output directory · 输出目录 | `dist` |
| Build variable · 构建变量 | `VITE_WEBSPEAK_GATEWAY_ORIGIN=https://api.example.com` |

Set the variable before the first build and redeploy after changing it. See the [environment template](../../web/.env.example). Configure Preview separately if enabled. Keep preview sites off the production gateway's trust list. Pages serves SPA routes automatically when there is no top-level `404.html`.

在 Cloudflare Pages 导入完整仓库，选择包含此功能的分支。根目录填 `web`，选择 Vue 预设，核对上表的命令和输出目录。首次部署前填写公开的 HTTPS 网关地址，不带 `/api`、路径或密码。修改变量后重新部署。启用预览时请单独设置预览变量，不要把预览站点加入生产网关的信任配置。

## Deploy

1. Deploy a gateway built from the same revision as the client. Set `WEBSPEAK_FRONTEND_ORIGIN` in the gateway environment or the Compose project's `.env`, then recreate the service. Trust only a site you control. Its scripts can read authenticated API responses, including admin data. Never allow untrusted preview builds on that origin.
2. Forward `/api/*` (including OPTIONS) and `/ws/*` (including WebSocket upgrades) to the gateway. Preserve Host and Origin. Let the gateway set CORS headers. Do not cache authenticated responses or join tickets. Keep the existing WebRTC UDP and ICE configuration. The static host carries no live media.
3. Build from the repository root with Node.js 22.12+ and publish **only** `web/dist` at the static site's root. Configure SPA fallback to `index.html` for navigation to `/admin` and `/join`. For a hosted build, put the Vite variable in the build settings. Never put passwords or tokens in Vite variables.

```sh
cd web
npm ci
VITE_WEBSPEAK_GATEWAY_ORIGIN=https://api.example.com npm run build
```

4. Open the static site. In browser developer tools, check that public configuration and join tickets go to the gateway, and that the voice socket connects to `wss://api.example.com/ws/voice` unless a relay was selected. Check admin login across a reload. Bundled sounds, worklets and WASM stay on the static host. Uploaded sounds and skins remain on the gateway. Browser identities and preferences are origin-scoped, so export any identity you want to keep before changing sites.

To roll back, use the gateway's bundled UI, unset the gateway variable and restart it. Clear the Vite variable before rebuilding a same-origin frontend.

## 中文部署说明

默认不设置这两个变量即可沿用一体化部署。前后端分离时，推荐使用同站的两个 HTTPS 子域名，后台可直接在前端域名下使用。如果前端使用跨站域名（例如独立的 `pages.dev` 地址），进入后台时会先跳转到网关自带的管理页面，再登录。管理会话仍使用 `SameSite=Strict`。请确保网关的 `/admin`、其子路径和静态资源可以访问，并让反代保留 `Sec-Fetch-Site`。缺少该请求头时，网关按跨站方式处理已配置的外部前端。

跨站访问时，前端按网关分别保存访客编号，有效期一年。浏览器禁止本地存储时跳过计数。同站访问沿用原有 Cookie。Android 打包时会忽略网页构建的网关变量，始终使用应用内的网关。

1. 网关与前端使用同一版本。设置网关运行时变量 `WEBSPEAK_FRONTEND_ORIGIN=https://voice.example.com`，使用 Compose 时可写入项目的 `.env` 后重建服务。只填写自己控制的正式站点，该来源可以读取已登录的管理数据。
2. 网关反代放行 `/api/*` 的 OPTIONS 预检与 `/ws/*` 的 WebSocket 升级，保留 Host 和 Origin。由网关处理 CORS，保留原有 WebRTC UDP 和 ICE 配置。
3. 在仓库根目录执行上面的构建命令，或在 Pages 构建环境设置 `VITE_WEBSPEAK_GATEWAY_ORIGIN=https://api.example.com`，在 `web` 下安装前端依赖并运行 `npm run build`。只发布 `web/dist`，让 `/admin` 和 `/join` 的页面导航回退到 `index.html`。前端变量公开可见，请勿写入密码或密钥。
4. 用浏览器检查登录刷新、加入凭证与语音连接。内置静态资源从页面域名加载，上传的皮肤和音效从网关加载。更换页面域名前请先导出需要保留的浏览器身份。

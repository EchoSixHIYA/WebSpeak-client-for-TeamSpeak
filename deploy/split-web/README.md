# Split web deployment · 前后端分离部署

Serve `web/dist` from a static host such as Cloudflare Pages and keep the gateway close to TeamSpeak. Leave both variables unset for the standard single-origin deployment. The gateway still serves its bundled UI.

| Setting | Where to set it | Example |
| --- | --- | --- |
| `VITE_WEBSPEAK_GATEWAY_ORIGIN` | Web build environment | `https://api.example.com` |
| `WEBSPEAK_FRONTEND_ORIGIN` | Gateway runtime environment | `https://voice.example.com` |

Use one HTTPS origin per setting, with an optional port and no path, query, credentials or wildcard. HTTP is supported on loopback for local development. **Use two subdomains of the same site** for the admin console. Its HTTP-only cookie remains `SameSite=Strict`. For Pages, bind a custom domain instead of pairing a `pages.dev` URL with an unrelated API domain.

## Deploy

1. Deploy a gateway built from the same revision as the client. Set `WEBSPEAK_FRONTEND_ORIGIN` in the gateway environment or the Compose project's `.env`, then recreate the service. Trust only a site you control. Its scripts can read authenticated API responses, including admin data. Never allow untrusted preview builds on that origin.
2. Forward `/api/*` (including OPTIONS) and `/ws/*` (including WebSocket upgrades) to the gateway. Preserve Host and Origin. Let the gateway set CORS headers. Do not cache authenticated responses or join tickets. Keep the existing WebRTC UDP and ICE configuration. The static host carries no live media.
3. Build from the repository root with Node.js 22.12+ and publish **only** `web/dist` at the static site's root. Configure SPA fallback to `index.html` for navigation to `/admin` and `/join`. For a hosted build, put the Vite variable in the build settings. Never put passwords or tokens in Vite variables.

```sh
npm ci --ignore-scripts
npm ci --prefix web
VITE_WEBSPEAK_GATEWAY_ORIGIN=https://api.example.com npm run web:build
```

4. Open the static site. In browser developer tools, check that public configuration and join tickets go to the gateway, and that the voice socket connects to `wss://api.example.com/ws/voice` unless a relay was selected. Check admin login across a reload. Bundled sounds, worklets and WASM stay on the static host. Uploaded sounds and skins remain on the gateway. Browser identities and preferences are origin-scoped, so export any identity you want to keep before changing sites.

To roll back, use the gateway's bundled UI, unset the gateway variable and restart it. Clear the Vite variable before rebuilding a same-origin frontend.

## 中文部署说明

默认不设置这两个变量即可沿用一体化部署。前后端分离时，请使用同一主域下的两个 HTTPS 子域名，管理会话仍使用 `SameSite=Strict`。Cloudflare Pages 请绑定自己的子域名。

1. 网关与前端使用同一版本。设置网关运行时变量 `WEBSPEAK_FRONTEND_ORIGIN=https://voice.example.com`，使用 Compose 时可写入项目的 `.env` 后重建服务。只填写自己控制的正式站点，该来源可以读取已登录的管理数据。
2. 网关反代放行 `/api/*` 的 OPTIONS 预检与 `/ws/*` 的 WebSocket 升级，保留 Host 和 Origin。由网关处理 CORS，保留原有 WebRTC UDP 和 ICE 配置。
3. 在仓库根目录执行上面的构建命令，或在 Pages 构建环境设置 `VITE_WEBSPEAK_GATEWAY_ORIGIN=https://api.example.com`，安装两套依赖后运行 `npm run web:build`。只发布 `web/dist`，让 `/admin` 和 `/join` 的页面导航回退到 `index.html`。前端变量公开可见，请勿写入密码或密钥。
4. 用浏览器检查登录刷新、加入凭证与语音连接。内置静态资源从页面域名加载，上传的皮肤和音效从网关加载。更换页面域名前请先导出需要保留的浏览器身份。

# Plugin development reference

Before building a `.wplugin`, decide where the app runs, which permissions it needs and how it is configured. For an existing plugin, see [Install and configure plugins](/en/extensions/plugins).

[PLUGIN_DEVELOPMENT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/PLUGIN_DEVELOPMENT.md) · [Agent Skill](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md)

## Runtime Model & Deployment {#_1-runtime-model-deployment}

Functional plugins are independent web applications (HTML/CSS/JS frontend + optional Node.js backend), completely separate from `.wskin` skins. The host provides authenticated context, configuration, lifecycle isolation and a separate origin—not feature-specific business APIs or `room.read/write` tables.

### Separate Application Origin & Proxy

The plugin runtime listens on `0.0.0.0:3042` by default:

| Environment Variable | Default | Purpose |
| --- | --- | --- |
| `WEBSPEAK_PLUGIN_PORT` | `3042` | Application runtime port (restart required to change) |
| `WEBSPEAK_PLUGIN_HOST` | `0.0.0.0` | Listen address (restart required to change) |
| `WEBSPEAK_PLUGIN_PUBLIC_ORIGIN` | Empty | Initial HTTPS public origin (e.g. `https://apps.example.com`); `/admin/plugins` saved value overrides |

- **Mandatory origin isolation**: public deployments must assign a **distinct HTTPS domain** separate from the main WebSpeak site (matching the main origin refuses to open apps). Local `127.0.0.1` automatically pairs with `localhost:3042` (and vice versa).
- **Proxy rules**: forward all paths to `:3042`, preserve WebSocket upgrades and unbuffered SSE streams, **do not log temporary tokens inside `/apps/...`**, and never share parent-domain cookies with the main site.
- **Fault isolation**: if the plugin port fails to bind, the main site and voice gateway stay healthy while `/admin/plugins` reports unavailable. If every app fails with `PLUGIN_PUBLIC_ORIGIN_REQUIRED`, inspect the public origin setting, DNS, TLS certificate and proxy first.

### Trust & Review Boundaries

- Frontends load inside an isolated-origin iframe; apps sharing that app origin share origin-scoped browser storage—prefix keys by plugin ID (not a boundary between mutually untrusted apps).
- Optional Node backends execute in a child process with the **WebSpeak OS service account's privileges**; process separation and the `256 MiB` JS heap ceiling provide lifecycle/fault control, **not a hostile-code sandbox**.
- Every install or update revokes trust and disables the app until an administrator reviews code/dependencies and re-enables it.

## Scopes (`server` / `instance`) & Identity {#_2-scopes-server-instance-identity}

- **`server`**: groups visitors by the actual resolved TeamSpeak `host:port` (including SRV/Nickname resolution) and channel; switching channels requires reopening the panel.
- **`instance`**: shares context across connected visitors on the same voice gateway and streams channel changes via context updates.
- Scope provides admission and a grouping key (`scope.key`) only—**it does not synchronize room state**. Backends should key authorization on host-verified `req.webspeak.scope.key` and never treat it as a raw filesystem path.
- Disconnect, reconnect, update, disable, restart, config change or uninstall immediately revokes tokens and terminates HTTP/SSE/WS sessions.

## Package Layout, Icons, Limits & Builder {#_3-package-layout-icons-limits-builder}

Copy `docs/templates/plugin-app/` as your starting point:

```text
my-app/
  manifest.json
  client/index.html
  client/main.js
  client/style.css
  client/assets/icon.png  # Optional: static PNG, 128×128 recommended, ≤ 64 KiB, ≤ 512px
  server/main.mjs         # Optional (.mjs / .cjs)
  server/node_modules/    # Optional: audited runtime deps (host never runs npm install)
```

- Frontend assets must use **relative paths** (never assume root `/`).
- Icons must be static PNGs (no remote URLs, SVG, APNG or path traversal).
- Standalone zero-dependency packager (safe to copy into your plugin repo):

```bash
node scripts/build-plugin.mjs docs/templates/plugin-app /tmp/application.wplugin
```

- `.wplugin` is UTF-8 JSON `{ manifest, files }` mapping relative paths to `{ encoding: "utf8" | "base64", data }`.
- **Hard validation limits**: archive `≤ 48 MiB`, decoded content `≤ 32 MiB`, single file `≤ 16 MiB`, max `4096` files, max `50` installed plugins per instance; forbids traversal, symlinks, Windows device names and case collisions; entries must be UTF-8; host requires Node `22.12+`.

## Browser Context & API v2 / v3 {#_4-browser-context-api-v2-v3}

Injected before app scripts execute via `window.webspeak`:

| Field | API v2 | API v3 |
| --- | --- | --- |
| `apiVersion` | `2` | `3` (declares up to 32 `capabilities`; rejects legacy `permissions`) |
| `capabilities` | Empty (`invoke` unavailable) | Host-verified declared capability list |
| `plugin` | Manifest object | Same |
| `self` | Public `id` / `nickname` / `uid?` | `id`/`nickname` need `host.session.read`; `uid` needs `host.directory.read` |
| `connection` | Includes `target`, `channelId`, public `members` | Capability-gated `channelId` & `members`; **`target` omitted** |
| `scope` | `{ type, key }` | Opaque per-process `scope.key` for `server` scope (changes on gateway restart) |
| `config` | Administrator public JSON | Same |
| `theme` / `language` | `light/dark` & `zh/en/de/ru/ja` synced to `<html>` | Same |
| `appId` | Ephemeral public open ID | Same |
| `serverUrl` / `socketUrl` / `contextUrl` | Session backend roots (`null` if frontend-only) & context URL | Same (contains temporary credentials—**never persist, broadcast or log**) |

### Stable API v3 Host RPC Capabilities

Invoked via `await window.webspeak.invoke(capability, args)` with strict origin, window source, instance, manifest, shape and rate checks:

| Capability | Arguments / Return | Open-Time Approval |
| --- | --- | --- |
| `host.theme.read` | None → `{ theme, language, tokens }` + live skin-change push | No |
| `host.window.control` | `{ action: "minimize" \| "maximize" \| "close" }` | No |
| `host.session.read` | None → connection state & `channelId` (no credentials or host) | No |
| `host.directory.read` | Includes public channel members and `uid` in context | No |
| `host.audio.read` | None → connection, mic mute and output mute states | No |
| `host.audio.control` | `{ action: "toggleMicrophone" \| "toggleOutputMute" \| "openSettings" }` | **Yes** |
| `host.chat.send` | `{ text }` sends plain text to current channel as active user | **Yes** |

## Optional Node Backend & Resource Ceilings {#_5-optional-node-backend-resource-ceilings}

Export default `activate({ dataDir, config, publicConfig, events, signal, log })` returning `{ handle(req, res), upgrade(req, socket, head), stop() }` (or a direct `(req, res) => ...` handler):

- `req.webspeak` carries host-verified `apiVersion`/`appId`/`self`/`connection`/`scope` (never admin secrets); the proxy strips main-site cookies, `Authorization` and forged `x-webspeak-*` headers.
- `dataDir` persists across updates, restarts and uninstalls; never write persistent files to the extracted code directory.
- `config` holds decrypted private JSON (never expose in responses/logs); `publicConfig` holds public JSON.
- `events` (`EventEmitter`) fires `participantJoined`, `contextChanged` and `participantLeft` (`{ appId, selfId, scopeKey }`) for open app panels.
- `signal` aborts on stop/revocation; `log(level, message)` writes rate-limited debug logs.

| Runtime Limit | Value |
| --- | --- |
| Active backend child processes per instance | Max `8` by default |
| Startup timeout / stop grace | `10 s` / `2 s` |
| Per-backend JS heap ceiling | `256 MiB` (no infinite auto-restart; manual restart in `/admin`) |
| Open sessions per voice link / global | `8` / `800` |
| Concurrent proxy connections / context SSE per session | `32` / `4` |
| HTTP idle timeout / no-SSE session reap | `120 s` / `90 s` |

## Windows, Shared Stage & Admin Configuration {#_6-windows-shared-stage-admin-configuration}

- The host keeps the active `iframe` when users return to chat or minimize the app. Release resources when users close the app, launch another app or revoke access.
- Track available space with `ResizeObserver`. The host clips docked windows to the [corner radius defined by the skin](/en/reference/skin-development#startup). Check controls with the side pane open and closed. Avoid duplicating the title bar.
- **Admin configuration**: provide a copyable `config.example.json` separating `config` (public) and `serverConfig` (private); `/admin/plugins` ships dedicated forms for P2P File Transfer, Watch Together and TSMusicBot and a generic typed editor for all other apps.

## Store Distribution & Automatic Catalog PR Workflow {#_7-store-distribution-automatic-catalog-pr-workflow}

Official catalog: [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) (`schemaVersion: 2`):

1. Host source, license, tests and the `.wplugin` artifact (versioned filenames like `dist/community.my-app-1.2.0.wplugin` supported; safe path chars, `≤ 160` chars) in an independent public GitHub repository.
2. Push the final package to the repository. Calculate SHA-256 over the entire archive and store the 64 lowercase hexadecimal characters in `package.sha256`. Publish `plugin.json` on the default branch with `manifest` and `package: { ref, path, sha256 }`. Pin `ref` to the 40-character ID of the commit containing the package.
3. Instances read GitHub Raw first and automatically fall back to the GitHub Contents API on rate limits or drops (5 min cache, 30 min offline grace).
4. For new listings, add `{ id, repository, metadataPath: "plugin.json" }` to `index.json`, pass `npm run verify` and `npm run verify:remote` in the catalog, and open a PR; version-only releases only require updating `plugin.json` in your repository.

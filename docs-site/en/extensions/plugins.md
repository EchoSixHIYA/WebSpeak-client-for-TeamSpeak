# Install and configure plugins

Plugins add apps such as file transfer and synchronized video playback to voice rooms. Administrators install `.wplugin` packages and configure the runtime. Members launch apps from the library. See the [plugin development reference](/en/reference/plugin-development) to build one.

## Deployment Requirement: Separate HTTPS App Origin {#_1-deployment-requirement-separate-https-app-origin}

The plugin runtime listens on `0.0.0.0:3042` by default. **Public deployments must expose plugins on a separate HTTPS origin**—never the same origin as the main WebSpeak site—to keep cookies, storage and DOM isolated.

```txt
# Main WebSpeak site
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}

# Separate plugin origin (proxy all paths, WebSocket upgrades & unbuffered SSE)
apps.example.com {
  reverse_proxy 127.0.0.1:3042
}
```

Save the public origin (e.g. `https://apps.example.com`) under `/admin/plugins` → **Application runtime**; console settings override `WEBSPEAK_PLUGIN_PUBLIC_ORIGIN` and revoke existing plugin sessions when changed. On localhost, `127.0.0.1` automatically pairs with `localhost:3042` (and vice versa) to preserve origin isolation.

::: danger Trust & Security Boundaries
- **Frontend**: runs inside an isolated-origin iframe with standard browser capabilities.
- **Optional Node backend**: runs in a child process with the **operating system permissions of the WebSpeak service account**. Separate directories and the 256 MiB JS heap ceiling provide fault isolation, **not a security sandbox against untrusted code**.
- **Manual code review**: administrators must inspect code and dependencies, assign a scope and explicitly mark a plugin as **Trusted** before enabling it. **Every plugin update revokes trust and disables the app** until re-reviewed.
:::

## Installing, Configuring & Launching Apps {#setup}

1. Open `/admin/plugins` and install an app from [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin) or upload a local `.wplugin` archive.
2. Inspect the repository and declared capabilities, then choose a scope:
   - **`server` scope**: groups participants by their actual TeamSpeak `host:port` and channel (reopens when switching channels).
   - **`instance` scope**: shares context across connected visitors on the same voice gateway and updates live on channel changes.
3. Configure public settings and optional **private settings** (encrypted with `master.key` and passed only to the enabled Node backend):
   - Expand advanced settings and choose **Replace private settings** (root type `object`) to add keys such as `baseUrl` or API tokens. Re-enter all required private fields when replacing; leave set to **Keep** when changing only public fields.
   - Dedicated forms are built in for P2P File Transfer, Watch Together and TSMusicBot; all other apps use the generic field editor.
4. Optionally check **Pin to voice toolbar**, mark the plugin **Trusted**, and enable it.
5. In a voice room within that scope, open the app from the app library or pinned rail:
   - [Pro](/en/extensions/skins#apps) · With the right pane open on desktop, choose **Manage pinned apps**, then **Open app library**. Collapse the pane to move the library button to the top toolbar.
   - After opening an enabled app, you can switch back to chat. Expanding or collapsing the side pane keeps the docked app running.
   - **API v3 approval prompts**: apps declaring `host.audio.control` or `host.chat.send` ask the user for explicit approval each time they are opened.

## Package Layout & API v2 / v3 {#_3-package-layout-api-v2-v3}

Start from the template in [docs/templates/plugin-app/](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/templates/plugin-app):

```text
my-app/
  manifest.json
  client/
    index.html
    main.js
    style.css
    assets/icon.png     # Optional: static PNG, 128×128 recommended, ≤ 64 KiB
  server/               # Optional: omit for frontend-only apps
    main.mjs
    node_modules/       # Optional: reviewed runtime dependencies (host never runs npm install)
```

Minimal API v3 `manifest.json`:

```json
{
  "apiVersion": 3,
  "id": "community.my-app",
  "name": "My Application",
  "version": "1.0.0",
  "author": "Author",
  "license": "MIT",
  "description": "An independently implemented WebSpeak application",
  "scopes": ["server", "instance"],
  "capabilities": ["host.window.control"],
  "client": { "entry": "client/index.html" },
  "server": { "entry": "server/main.mjs" }
}
```

### Stable API v3 Host Capabilities

Existing `apiVersion: 2` packages remain fully supported. `apiVersion: 3` follows least privilege, declaring up to 32 capabilities invoked via `await webspeak.invoke(capability, args)`:

| Capability | Behavior | Open-Time User Prompt |
| --- | --- | --- |
| `host.theme.read` | Reads `{theme, language, tokens}` semantic CSS tokens and receives live theme updates | No |
| `host.window.control` | Runs `{action: "minimize" \| "maximize" \| "close"}` on the host window | No |
| `host.session.read` | Reads connection state, self `id`/`nickname` and current `channelId` (no credentials or server address) | No |
| `host.directory.read` | Includes public channel members and member `uid` in context | No |
| `host.audio.read` | Reads connection, microphone mute and output mute states | No |
| `host.audio.control` | Invokes `{action: "toggleMicrophone" \| "toggleOutputMute" \| "openSettings"}` | **Yes** |
| `host.chat.send` | Sends a plain text message `{text}` to the current channel as the active user | **Yes** |

### Frontend & Optional Node Backend Example

Save the manifest above and these three files in `my-app`. For a frontend-only app, remove `server` from the manifest and omit `server/main.mjs`. The backend check button will be disabled.

::: code-group

```html [client/index.html]
<!doctype html>
<html lang="en">
  <meta charset="utf-8">
  <title>My Application</title>
  <button id="check" disabled>Check backend</button>
  <button id="minimize" disabled>Minimize</button>
  <output id="result"></output>
  <script type="module" src="./main.js"></script>
</html>
```

```js [client/main.js]
const host = window.webspeak
const context = await host.ready
const check = document.querySelector('#check')
const minimize = document.querySelector('#minimize')
const result = document.querySelector('#result')

function render(ctx) {
  check.disabled = !ctx.serverUrl
  result.textContent = ctx.self.nickname
}

render(context)
const unsubscribe = host.onContextChange(render)
host.signal.addEventListener('abort', unsubscribe, { once: true })

check.onclick = async () => {
  const { serverUrl } = host.getContext()
  if (!serverUrl) return
  try {
    const response = await fetch(serverUrl + '/ping', { signal: host.signal })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    result.textContent = (await response.json()).user
  } catch (error) {
    if (!host.signal.aborted) result.textContent = error.message
  }
}

minimize.disabled = !host.capabilities.includes('host.window.control')
minimize.onclick = async () => {
  try {
    await host.invoke('host.window.control', { action: 'minimize' })
  } catch (error) {
    result.textContent = error.message
  }
}
```

```js [server/main.mjs]
export default function activate() {
  return {
    handle(req, res) {
      if (req.method !== 'GET' || req.url !== '/ping') {
        res.writeHead(404)
        return res.end()
      }
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ user: req.webspeak.self.id }))
    },
  }
}
```

:::

### Packaging & Developer Links

Run this command from the WebSpeak repository root. Replace `my-app` with the path to your plugin.

```bash
node scripts/build-plugin.mjs my-app application.wplugin
```

- [Plugin development reference](/en/reference/plugin-development) · [docs/PLUGIN_DEVELOPMENT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/PLUGIN_DEVELOPMENT.md)
- **Agent Skill**: [.agents/skills/webspeak-plugin-development/SKILL.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-plugin-development/SKILL.md)
- [Huddle-Up-Forge/webspeak-plugin](https://github.com/Huddle-Up-Forge/webspeak-plugin)

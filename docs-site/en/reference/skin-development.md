# Skin System (`.wskin`) Full Development & Examples Reference

Complete specification consolidating `docs/SKIN_DEVELOPMENT.md`, all repository reference skin guides and the `webspeak-skin-development` Agent Skill.

## 1. Portability & Package Layout

A `.wskin` is a standard ZIP archive bundling CSS, localized copy, layouts, images, fonts and optional bounded Wasm logic—requiring **zero edits to WebSpeak core code**. `/admin/**` is always excluded from skinning.

```text
manifest.json                   # Required: identity, version, schemaVersion & entries
skin.css                        # Required: auto-scoped skin stylesheet
content.json                    # Optional: landing copy & localized overrides
layout.json                     # Required in v2 / optional in v3-v4: default layout
components.json                 # Optional in v3: declarative widgets or full surfaces
chrome.json                     # Optional in v3/v4: host decorations, bitmap icons & recovery slots
theme.json                      # Optional in v3/v4: bounded semantic theme tokens
assets/                         # Packaged images (PNG/JPG/WebP/AVIF/GIF; no SVG) & WOFF2 fonts
plugins.json                    # Required in v4: 1–64 plugin descriptors
plugins/<id>/index.wasm         # v4 bounded Wasm entry (.js validated/cached only, never executed)
plugins/<id>/style.css          # Optional v4 plugin stylesheet
plugins/<id>/assets/            # v4 plugin-private images / fonts
```

- Paths use `/`, are case-sensitive and relative to the archive root; external URLs, symlinks and undeclared files (`README.md`) are rejected.
- **Workspace API v1**: v3/v4 skins can declare `"workspace": { "apiVersion": 1, "mode": "persistent" }` (keeps visitors in the workspace after disconnect/reload using `voice.connection-status` + `voice.connect`) and `"stage": "tabs"` for shared window tabs.

### Split workspace and compact form

Use this manifest fragment with v3/v4. The split layout requires `stage` set to `tabs`. You can opt into the compact form independently. Omit both options to keep the existing layout. Verify support in the target client.

```json
{ "workspace": { "apiVersion": 1, "stage": "tabs", "layout": "split", "joinForm": "compact" } }
```

### `manifest.json` Rules

- `id`: max 80 chars (lowercase letters, digits, `.`, `-`), cannot start with `builtin.` or collide with protected IDs (`builtin.light`, `builtin.dark`, `builtin.pro-light`, `builtin.pro-dark`, `community.illusia-voice`, `community.kaak-voice`, `community.ts3-classic-console`).
- Required fields: `schemaVersion` (`1` / `2` / `3` / `4`), `id`, `name`, `author`, `license`, `version`, `minAppVersion`, `entry`; `packageType` is `"layout-skin"` for v2 and `"open-skin"` for v3/v4.
- Minimum runtime milestones: `voice.plugin-launcher` (`≥ 0.3.2`), `chrome.json` `mode: "toolbar"` & `voice.plugin-rail` (`≥ 0.3.4-dev`), `theme.json` & `voice.stage*` (`≥ 0.3.6`).

## 2. Schema Evolution (v1 – v4) & Hard Ceilings

| Schema | Capabilities | CSS Scope & Rules | Key Limits |
| --- | --- | --- | --- |
| **v1** | Visual styling & artwork | Visual declarations only; blocks layout/positioning/sizing/display/pointer mutations | ZIP ≤ 20 MiB, unpacked ≤ 50 MiB, files ≤ 128 |
| **v2** | v1 + declarative `layout.json` | Same CSS guardrails as v1; per-device (`desktop`/`tablet`/`mobile`) offsets, size, visibility and `order` (`-100..100`) live in `layout.json` | Cannot hide `home.security-note`, connection status or error UI |
| **v3** | Open skin (`components.json`) | Full CSS layout & responsive media queries on public pages; protected controls cannot be hidden, moved off-screen or disabled | `components.json` ≤ 256 KiB; v3 ceiling: 128 components / 2,048 nodes / depth 32 / 250 repeat rows / 8,192 rendered nodes / 64 local states & actions |
| **v4** | v3 + `plugins.json` bounded Wasm | Same as v3 + scoped plugin CSS (≤ 512 KiB each) | 1–64 plugins; Wasm ≤ 256 KiB; data projection ≤ 48 KiB; UI output ≤ 256 KiB; max 2 concurrent Wasm workers / 64 queued jobs per page; **JS never executes** |

### `theme.json` Semantic Tokens (v3 / v4)

Accepts `color` (`canvas`, `surface`, `surfaceRaised`, `field`, `textPrimary`, `textSecondary`, `textTertiary`, `border`, `borderStrong`, `accent`, `accentHover`, `onAccent`, `accentSoft`, `success`, `warning`, `danger`, `info`), `dimension` (`radiusControl`, `radiusCard`, `radiusOverlay`, `spaceBase`) and `fontFamily`, compiled onto the skin root alongside legacy CSS variable aliases.

### Public Host Widgets (v3 `components.json`)

- **Home**: `home.connection-form`, `home.connection-status`, `home.visitor-count`, `home.server-announcement`, `home.social-links` (`options.communityLinks: false`), `home.identity-provider`, `app.skin-switcher`, `app.language-switcher`.
- **Voice**: `voice.channel-panel`, `voice.channel-tree` (`layout: "server-sidebar"`, `options.memberActions`, `options.memberDragDrop`, TeamSpeak spacers via `voice.channel-spacer`), `voice.member-cards` (`options.memberActions`, `options.screenShare`), `voice.chat-panel`, `voice.audio-controls`, `voice.screen-share-player`, `voice.screen-share-start` (must start capture on trusted click), `voice.whisper-controls`, `voice.performance-panel`, `voice.connection-controls`, `voice.disconnect-control`, `voice.server-header`, `voice.server-banner`, `voice.server-switcher`.
- **Plugins & Stage**: `voice.plugin-launcher` (`options.pluginPresentation`: `dialog` / `drawer-below` / `drawer-side`), `voice.plugin-rail`, combined `voice.stage` or split `voice.stage-tabs` + `voice.stage-content` (mount only one stage per voice surface; never combine with an extra `voice.screen-share-player`).

## 3. Data Permissions, Local Storage & Host Actions

Server addresses, passwords, identity keys, cookies, private messages, raw audio and screen streams **never enter skin data**. Approvals are bound per skin/plugin version, page and digest:

| Permission | Exposed Data / Capability |
| --- | --- |
| `session.status.read` | Connection state, channel and sanitized `serverLabel` (strips IP/hostname shapes) |
| `session.channels.read` | Channel tree, member counts, `maxClients`, `displayName` / `isSpacer` / `spacerAlignment` / `spacerStyle` |
| `session.members.read` | Visible member names, channels, speaking/mute/away states, `screenSharing` / `screenShareStreamId` |
| `session.memberAvatars.read` | Lets trusted host widgets render cached avatars without exposing bytes/URLs to skins |
| `chat.channel.read` / `chat.channel.send` | Current public channel messages only (no private chats) |
| `favorites.read` / `servers.quickList.read` | Names and opaque local tokens (paired with `favorites.switch` / `servers.quickList.switch`) |
| `audio.status.read` / `audio.noise.control` / `audio.microphone.control` / `audio.output.control` | Mute, denoising, accompaniment and output volume controls |
| `voice.whisper.status.read` / `voice.screenShare.status.read` / `voice.screenShare.read` / `voice.screenShare.control` | Whisper and screen-share state, viewing and control |
| `session.channel.join` / `session.invite.copy` / `voice.connect` / `voice.disconnect` | Join channel, open expiring invite dialog (1–43,200 min), connect and disconnect |
| `member.volume.control` / `ui.toast.show` / `diagnostics.export` | Local per-member volume, plain-text toast and sanitized diagnostic export |
| `ui.surface.replace` / `ui.input.read` | Full-page replacement / reading skin-owned inputs (password/file/hidden always rejected) |
| `plugin.storage.local` | Isolated small UI preference store (max 64 keys, 4 KiB/value, 16 KiB total per namespace) |

v4 Wasm KV ABI: synchronous `storage_get` / `storage_set` / `storage_delete` execute against a per-job snapshot and commit atomically on clean exit (`ui-state:` keys remain reserved for declarative state).

## 4. Host Chrome Theming, Protected Controls & `chrome.json`

### Closed Shadow DOM & Unblockable Recovery

- `host.recovery`, `app.skin-load-recovery` and the authorization dialog render inside a **closed Shadow DOM + browser top layer** (`popover="manual"` / `<dialog>.showModal()`), immune to `z-index: 2147483647` or `:root ~ *` sibling selectors.
- Pressing **`Ctrl+Alt+Shift+R`** (`⌘+⌥+⇧+R` on macOS, matched by physical `KeyR` in the capture phase) immediately brings the full recovery capsule to the top layer.
- Undocked floating capsules automatically avoid overlapping visible interactive controls, look through toasts and respect safe-area insets.

### `chrome.json` Specification (Max 32 KiB)

```json
{
  "schemaVersion": 1,
  "visibleParts": ["host.watermark", "host.hint", "host.voice-status-decoration"],
  "hiddenParts": ["home.footer.decoration"],
  "icons": {
    "language.trigger": "assets/icons/language.png",
    "skin.trigger": "assets/icons/skin.png",
    "host.plugins.launcher": "assets/icons/apps.png"
  },
  "slots": {
    "host.recovery": {
      "mode": "toolbar",
      "appearance": "icon",
      "anchor": ["home.header", "voice.header"],
      "align": "end"
    }
  }
}
```

- **`visibleParts` / `hiddenParts`**: restricted to the 28-item decorative allowlist (`host.watermark`, `host.hint`, `host.voice-status-decoration`, `host.plugins.launcher`, `home.footer.decoration`, `home.features`, `voice.activity.artwork`, etc.); the 30 protected controls can never be hidden. Instance-wide defaults can be set with `WEBSPEAK_HOST_CHROME_HIDDEN_PARTS`.
- **`icons`**: max 16 entries across 5 icon slots (`host.plugins.launcher`, `language.trigger`, `skin.trigger`, `home.toolbar.settings`, `voice.performance`), raster bitmaps under `assets/icons/` only (≤ 64 KiB each, ≤ 512 KiB total, no SVG).
- **`slots`**: declare either grouped `host.recovery` (`capsule` or `toolbar`) or mutually exclusive `host.recovery.built-in` + `host.recovery.library` (`toolbar` only); `anchor` accepts a single part or 1–8 candidate array; `mode: "toolbar"` supports `appearance: "label" | "icon" | "icon-and-label"` and deduplicates the standard `host.plugins.launcher`; missing/obscured anchors fall back instantly to the full floating capsule.
- **Protected control tokens**:
  - Global `--skin-host-{accent,background,foreground,border,radius,font,size}` with per-control overrides `--skin-recovery-*`, `--skin-permission-*`, `--skin-load-recovery-*`, plus toolbar tokens `--skin-recovery-toolbar-*` / `--skin-host-toolbar-*` (`hover-background`, `hover-border`, `surface`, `font-size`, `padding`, `height`, `shadow`, `gap`, `icon-size`).
  - Host verifies WCAG contrast (`≥ 4.5` text, `≥ 3.0` accent/border) and ignores skin `@font-face` fonts on protected controls to prevent blank-glyph spoofing, falling back cleanly to host defaults on failure.

## 5. Archive Ceilings & Local Editors

| Limit | Cap | Limit | Cap |
| --- | ---: | --- | ---: |
| `.wskin` ZIP | `20 MiB` | Single image (incl. preview) | `16 MiB` |
| Unpacked total | `50 MiB` | Single WOFF2 font | `4 MiB` |
| ZIP entries | `128` | Single CSS file | `512 KiB` |
| `content.json` / `components.json` / `plugins.json` | `256 KiB` | Skins / total storage per instance | `50` / `200 MiB` |

- Signing in to `/admin` in the same browser unlocks the local layout and component-structure editors on public pages; edits stay local per skin ID/version and pass the exact same schema/permission validator.

## 6. Reference Skin Examples in the Repository

| Example Skin | Schema & Min Version | What It Demonstrates | Build Command |
| --- | --- | --- | --- |
| **Day mode Pro / Night mode Pro** | Built-in (`builtin.pro-light` / `builtin.pro-dark`) | Adjust both panes, swap chat and voice, switch servers on mobile | `web/src/styles/pro-ui.css` |
| **Classic (`ts3-classic-console`)** | v3 / built-in official | Light classic style, header `mode: "toolbar"` recovery, `drawer-below` library & `voice.plugin-rail` | `npm run skin:classic:build` |
| **ILLUSIA Voice** | v3 / built-in official | Translucent glass artwork, local mascot assets, channel status card & letterboxed screen player | `npm run skin:illusia:build` |
| **KAAK Voice** | v3 / built-in sample | 86px server rail + 290px channel tree + wide participant stage + collapsible chat + green palette | `npm run skin:kaak:build` |
| **Stage Surface** | v3 (`≥ 0.3.6`) | `theme.json` + split `voice.stage-tabs` & `voice.stage-content` three-column workspace | `npm run skin:stage:build` |
| **Host Chrome Toolbar** | v3 (`≥ 0.3.4-dev.0`) | Minimal `chrome.json` `mode: "toolbar"`, `appearance: "icon"`, anchor candidates & capsule fallback | `npm run skin:host-chrome:build` |
| **Discord Voice** | v3 (`≥ 0.3.2`) | Independent community reference (`Huddle-Up-Forge/webspeak-skin-discord-voice`) | `node web/scripts/build-discord-voice-skin.mjs` |
| **Open Voice Surface / Harbor Voice** | v3 | Full declarative page scaffold and pure component-surface test package | `npm run skin:open-voice:build` / `skin:harbor:build` |

## 7. Publishing to the Skin Store & Agent Skill Workflow

1. Build and validate your `.wskin` with both client and server importers (verify desktop/mobile layouts, all 5 UI languages, contrast, keyboard focus, `prefers-reduced-motion` and `Ctrl+Alt+Shift+R`).
2. Commit and push the `.wskin`, compute its raw-byte **64-char lowercase SHA-256**, and publish root `skin.json` (`schemaVersion: 1`, matching `id`, `name`, `version`, `author`, `license`, `description`, `minAppVersion` and `package: { ref, path, sha256 }` pinned to an immutable tag or full 40-char commit SHA).
3. For a new listing, open a PR adding `{ id, repository }` to `index.json` in [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins). Future updates only need `skin.json` updated in your own repository. Using `.agents/skills/webspeak-skin-development/SKILL.md` automates validation and catalog PR creation.

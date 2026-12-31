# Skins & `.wskin` Development

WebSpeak's portable skin package system (`.wskin`) lets you customize appearance, layout and attached widgets on public pages without modifying WebSpeak source code, while keeping core TeamSpeak protocol behavior and security guarantees inside the host.

## Built-In Skins & Instance Management

As of 0.3.8, **Day mode Pro** is the fallback. A saved personal choice takes priority over the instance default. Both original modes remain in the skin selector.

![Skin selector](/screenshots/webspeak-en-menu.png)

Manage skins under `/admin/skins`:

- Day, Night, ILLUSIA, Classic, Day mode Pro, Night mode Pro and KAAK are protected built-in skins. They cannot be replaced, disabled or removed. KAAK requires third-party consent.
- **GitHub Skin Store**: browse and install community packages from the official index [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins) (such as [Discord Voice](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice)). The store reads GitHub Raw first, falls back to the GitHub Contents API on disconnects or rate limits, and verifies `SHA-256` digests and package manifests before installing.
- **Default skin vs. visitor choice**: administrators choose the default skin for first-time visitors; explicit user choices persist locally and are not overwritten by later default changes.
- **Instance-level consent**: first-time visitors approve third-party skins and plugins once per origin (never exposing connection credentials). Declining shows only the protected official skins, and consent can be changed at any time via **Authorization** in the skin menu.
- **Protected recovery controls**: WebSpeak always preserves a host-managed recovery button and shortcut to return to a built-in skin. `/admin/**` is always excluded from skin theming.

## Skin Protocol Tiers (v1 – v4)

| Tier | Capabilities | Key Files |
| --- | --- | --- |
| **v1 (Appearance)** | Custom CSS, color tokens and packaged artwork/fonts while reusing WebSpeak's structure and 5-language translations | `manifest.json`, `skin.css`, `assets/` |
| **v2 (Layout)** | Adds validated layout JSON to rearrange standard workspace blocks | `+ layout.json` |
| **v3 (Declarative Open Skins)** | Rebuilds entire surfaces using allowlisted HTML/SVG elements and permissioned bindings, styles `Host Chrome`, docks `voice.plugin-rail` and opts into `Stage Surface` | `+ components.json`, `content.json`, `chrome.json` |
| **v4 (Bounded Wasm Extensions)** | Runs bounded Wasm logic in controlled workers with 48 KiB permissioned data projections, dynamic DOM/SVG rendering and isolated local preference storage; **skin JavaScript is validated and cached only, never executed** | `+ plugins.json` + `.wasm` |

::: tip Live Visual Skin Editor
While inside a voice room, sign in to `/admin` in another tab of the same browser to activate the built-in skin editor and drag/adjust component layouts directly.
:::

## Authoring Resources & Reference Skins

- **Complete Specification (On-Site)**: [Skin System (`.wskin`) Full Development & Examples Reference](/en/reference/skin-development) (repository source: [docs/SKIN_DEVELOPMENT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/SKIN_DEVELOPMENT.md))
- **Agent Skill**: [.agents/skills/webspeak-skin-development/SKILL.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/.agents/skills/webspeak-skin-development/SKILL.md)
- **Reference Packages in the Repository**:
  - [Classic 4.1.22 (`ts3-classic-console`)](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/examples/ts3-classic-console) — light classic layout, app drawer and pinned plugin rail (`npm run skin:classic:build`)
  - [ILLUSIA Voice](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/examples/ILLUSIA-VOICE.md) — full artwork & visual theming reference
  - [KAAK Voice](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/examples/KAAK-VOICE.md) — left icon rail and persistent workspace example
  - [Host Chrome Toolbar](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/examples/HOST-CHROME-TOOLBAR.md) — minimal example for toolbar chrome & recovery slot docking
  - [Stage Surface](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/docs/examples/stage-surface) — custom skin placing the plugin tab bar and active app stage in separate areas

## Publishing to the Skin Store

1. Develop, package and validate your `.wskin` archive with both client and server importers in an independent public GitHub repository.
2. Add `skin.json` at the repository root (outside the `.wskin` archive) with matching `id`, `version`, `minAppVersion`, `package.ref` (an immutable tag or full 40-char commit SHA), `package.path` and lowercase **64-character SHA-256**.
3. Submit a PR adding your repository to `index.json` in [Huddle-Up-Forge/webspeak-skins](https://github.com/Huddle-Up-Forge/webspeak-skins). Future releases only require updating `skin.json` in your own repository.

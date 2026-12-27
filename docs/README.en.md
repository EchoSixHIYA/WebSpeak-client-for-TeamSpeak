<div align="center" id="readme-top">
  <img src="./assets/webspeak-banner.png" alt="WebSpeak" width="100%" />
  <p><a href="./README.zh-CN.md">简体中文</a> &nbsp;·&nbsp; <strong>English</strong> &nbsp;·&nbsp; <a href="./README.de.md">Deutsch</a> &nbsp;·&nbsp; <a href="./README.ru.md">Русский</a> &nbsp;·&nbsp; <a href="./README.ja.md">日本語</a></p>
  <h1>WebSpeak · English</h1>
  <p><strong>Join TeamSpeak 3 or 6 from your browser.</strong></p>
  <p><a href="../README.md">Project home</a> · <a href="https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest">Download stable release</a> · <a href="#latest-release-notes">Release notes</a></p>
</div>

WebSpeak combines a browser client with a self-hosted voice gateway. Visitors follow a link to talk, chat and share their screens. Operators can choose a fixed TeamSpeak server or let visitors enter public addresses.

- **Join a room**　[Live demo](#demo) · [Features](#features) · [Screenshots](#screenshots)
- **Run a gateway**　[Deployment](#deployment) · [Administration](#administration) · [Advanced settings](#advanced)
- **Extend and troubleshoot**　[Skins & plugins](#extensions) · [Troubleshooting](#troubleshooting) · [Changelog](#changelog)

<a id="demo"></a>

## Live demo

- [Shanghai · shanghai.webspeak.online](https://shanghai.webspeak.online)
- [Hong Kong · webspeak.online](https://webspeak.online)

Try the welcome page and voice workspace. Network conditions, load and availability vary between demo nodes.

<a id="features"></a>

## Features

| Capability | What it provides |
| --- | --- |
| Realtime voice | Opus, optional WebRTC and WebSocket fallback; mute, VOX, device selection, browser noise suppression and per-member volume. |
| Channels & messaging | Channel tree and TeamSpeak spacers, member state, channel switching, channel/server/private chat, pokes, whispers and local chat history. |
| Screen & audio sharing | Screen sharing between browsers and supported native TeamSpeak 6 clients, with quality, bitrate and statistics controls; desktop window or tab audio sharing. |
| Identity & connections | Remembered identities, TS3 identity import/export, favorites and history, SRV and Nickname resolution, IPv4/IPv6 and invitation links. |
| Instance administration | Fixed or open targets, access policy, invitations, sessions, logs, diagnostics, backups and optional TeamSpeak management connections. |
| Skins & interface | Day, Night, ILLUSIA, KAAK and Classic, plus GitHub distribution of `.wskin` packages, five interface languages and responsive layouts. |
| Distributed voice | Browsers connect directly to the selected relay voice gateway while the page stays on the ingress instance URL. |
| Deployment | Docker amd64/arm64, Windows x64 and Linux x64/ARM64 server packages, plus Android preview APKs. |

### TeamSpeak version compatibility

Voice uses the standard TeamSpeak client protocol and needs no Query credentials. Optional TeamSpeak administration uses separate WebQuery / ServerQuery credentials.

- **TeamSpeak 3**: protocol detection recognizes the leading `3.x` version. Older server releases should be validated with the specific deployment because not every historical release has been independently tested.
- **TeamSpeak 6**: supported, including screen sharing with native TeamSpeak 6 clients.
- **Auto-detection**: the gateway reads the server's `version` response and records the detected protocol in connection diagnostics.
- The gateway uses the upstream [`@honeybbq/teamspeak`](https://github.com/HoneyBBQ/teamspeak-js) `1.0.0-beta.24` SDK; WebSpeak targets TeamSpeak 3 and TeamSpeak 6.

<a id="screenshots"></a>

## Screenshots

![WebSpeak · Voice workspace](./screenshots/webspeak-en.png)

<details>
<summary>Show the welcome page, audio controls and member menu</summary>

### Welcome page

![WebSpeak · Welcome page](./screenshots/webspeak-en-home.png)

### Audio controls

![WebSpeak · Audio controls](./screenshots/webspeak-en-audio.png)

### Member menu

![WebSpeak · Member menu](./screenshots/webspeak-en-menu.png)

</details>

<a id="deployment"></a>

## Deployment & first-time setup

> [!IMPORTANT]
> **TeamSpeak Anti-Flood** — When several users join or reconnect at once, their shared gateway IP can trigger flood protection. On a TeamSpeak server reserved for trusted users, ask the administrator to **disable client flood protection**. On public servers, keep protection enabled and raise the IP block threshold if needed.

The Compose configuration uses `network_mode: host` and targets Linux Docker hosts. Use the release package for a Windows server.

| Method | Best for | Environment |
| --- | --- | --- |
| Docker Compose (recommended) | Long-running servers, simple upgrades, and persistent data | Docker Engine + Docker Compose |
| Release package | Running without Node.js or build dependencies | Windows x64 or Linux x64/ARM64 |
| From source | Development, debugging, and customization | Node.js 22.12+, Git, and native build tools |

### Docker Compose (recommended)

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

Open `http://<your-host>:3040` after startup. If using a reverse proxy, point it to that address. When WebRTC is enabled, allow the UDP range shown in the administration console. Data is stored in the `webspeak-data` volume.

```bash
docker compose ps
docker compose logs -f webspeak
```

Upgrade from the host. The administration console can check for newer stable releases on Docker, but it cannot replace the container image from inside the container:

```bash
git pull --ff-only
docker compose pull
docker compose up -d
```

Do not run `docker compose down -v`; it removes the `webspeak-data` volume, including the database and administrator settings.

### Release package

Download the matching `windows-x64.zip`, `linux-x64.tar.gz`, or `linux-arm64.tar.gz` from [GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest). Extract it and run the included launcher. Packages include the Node.js runtime and production dependencies. Docker images support amd64/arm64.

Linux x64 release packages that match the official `build-release.yml` layout can be upgraded from the administration console. It checks the official GitHub Releases, refuses a package without a matching `SHA256SUMS.txt` entry, replaces only application code and restarts the process. `SHA256SUMS.txt` is an integrity checksum only, not a digital signature. `data/`, `config.json`, `certs/`, installed skins and plugins are preserved. Export a backup before starting. Windows release packages can check for versions, but console apply is disabled until it is verified on a real Windows install; download the new package and replace it manually. Linux arm64 packages can be checked, but console apply is disabled because the in-place swap has not been verified on real arm64 hardware; download the new package and replace it manually. Docker and source deployments cannot apply an update from the console.

Console installation is limited to foreground Linux x64 packages. Instances managed by systemd, PM2 or Supervisor can still check releases and open release notes, but cannot apply them in the console. Stop the service, replace application files from the new package, and start the service again; preserve `data/`, `config.json` and `certs/`. A detached updater is not independent of the service manager.

Android APKs for `arm64-v8a`, `armeabi-v7a`, and `x86_64` are also attached. They use debug signing for sideload testing; they are not Google Play packages, and real-device voice still needs validation.

### From source

```bash
git clone https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm --prefix web ci
npm --prefix web run build
npm run build
npm start
```

Building `@discordjs/opus` requires Python, Make, and a C/C++ toolchain.

The administration console can check for newer stable versions when running from source, but one-click apply is unavailable because the tree has no bundled Node.js runtime. Pull the source and rebuild after reviewing the release notes. The console never downloads or swaps source-tree files.

### First-time setup

1. Open `http://<your-host>:3040/admin`.
2. Sign in with `admin` / `admin` and immediately set a new password of at least 12 characters.
3. Set the access mode and TeamSpeak address under **Servers**. For a dynamic port, enter `voice.example.com` and leave the port blank to use `_ts3._udp` SRV discovery. The fallback is `9987`. Paste `voice.example.com:12345` or `voice.example.com#12345` to use a fixed port.
4. Configure HTTPS for public access; when WebRTC is enabled, allow the UDP range shown in the console.

### HTTPS & persistent data

Expose the public page and WebSocket over HTTPS. For example, point your hostname to the host and configure Caddy to reverse-proxy WebSpeak:

```caddyfile
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}
```

Replace the example hostname with your own. A working reverse proxy or Tunnel does not make WebRTC UDP media reachable; see [Advanced settings](#advanced). Release/source installs use `data/`, while Docker uses the `webspeak-data` volume. Keep `webspeak.db` and its matching `master.key` together when backing up or moving an instance.

<a id="administration"></a>

## Administration

Open `/admin` to manage servers and access, WebRTC and relays, invitations, active sessions, logs and backups. The skin store is at `/admin/skins`; the functional plugin store is at `/admin/plugins`.

### Channel sounds

In `/admin/sounds`, choose Chinese or English prompts or upload separate sounds for members joining, leaving and disconnecting. Resetting a sound restores the selected language’s default. Each listener can mute notification and channel sounds together in audio settings.

### Optional TeamSpeak administration

WebSpeak administration and visitor voice do not depend on this feature. In fixed-server mode, open `/admin/ts-admin` to configure the TS management connection.

1. Enable WebQuery on the TS server and have an authorized TS administrator create an API key. Enter the WebQuery HTTP/HTTPS URL and key. This is the TS Query endpoint, not the WebSpeak website. TS3 (3.12+) and TS6 are supported.
2. Virtual server ID `0` selects the fixed target's voice port. For a restricted key, enter its authorized server ID. Read-only keys support viewing; changes require writable scope and the corresponding TS permissions.
3. Alternatively, choose ServerQuery SSH, or ServerQuery TCP for TS3. Enter the Query host (blank uses the fixed target), Query port, username and password; SSH also requires a trusted host-key fingerprint. This is the TS Query service, not an operating-system SSH login. TCP is unencrypted and suitable only for trusted networks. HTTPS certificates must be trusted by the gateway.
4. Save and connect or refresh to inspect the server, channels, members, server groups and bans. Actions include server settings, channel creation/renaming/deletion, moving/kicking/banning members by identity, group assignment and removing bans. Actions require confirmation and TS permission checks; lists refresh manually.

Credentials are encrypted on the server and never returned by the API. Back up both the database and `master.key`. A failed management connection does not affect WebSpeak administration or ordinary voice. UID bans avoid banning other users sharing the gateway IP.

<a id="advanced"></a>

## Advanced settings

These features are optional. WebSpeak continues to work with the compatibility voice transport when they are disabled. Configure them under **Administration → Servers**; saved changes apply to new connections.

### WebRTC low-latency voice

WebRTC moves browser voice to a realtime media path and also enables desktop accompaniment. The current WebSpeak gateway provides it directly; no separate media server is required.

1. Sign in at `/admin` and open **Advanced settings** on the **Servers** page.
2. While WebRTC is disabled, choose the UDP start and end ports. The default range is `40000–40099`.
3. Allow the complete UDP range in the WebSpeak host's security group and firewall.
4. Enable **WebRTC** and save. New visitors will negotiate WebRTC; unsupported browsers and networks fall back to the compatibility transport.

The port range is locked while WebRTC is enabled. Disable and save WebRTC before changing it, then update the firewall rules. Public deployments also need HTTPS.

### Voice WebRTC behind a reverse proxy or TCP tunnel

The WebRTC advanced settings now include a **public media address**, **IPv6 candidates**, and a **voice STUN server**. The media address must be a gateway IP or hostname reachable directly over UDP, without a scheme, path or port. Prefer the host's public IP; do not use the Cloudflare-proxied hostname. It overrides the address inferred from `Origin`, `X-Forwarded-Host`, or `Host`; DNS names are resolved into IP candidates. IPv6 is opt-in and retains IPv4 candidates.

Set a UDP STUN URL such as `stun:turn.teamspeak.com:3478` to use the same discovery service in the browser and gateway. Empty preserves the previous behavior: the gateway library uses its built-in STUN service while the browser has none. The gateway requires an IPv4-reachable UDP STUN hostname or IPv4 address; IPv6 literals and TURN credentials are not accepted. IPv6 media candidates work independently of STUN. Save and reconnect to apply changes.

HTTP/WebSocket reachability does not imply media reachability. At the top of **Admin → Server → Network**, choose the **ingress mode**: `Auto` (detect Cloudflare only from trusted proxy headers), `Cloudflare Tunnel` (never fall back to the Cloudflare edge Host for media), or `Direct DNS` (ignore Cloudflare headers and allow Host/Origin inference); the equivalent variable is `WEBSPEAK_VOICE_INGRESS_MODE`, and legacy `WEBSPEAK_ASSUME_CLOUDFLARE=1` maps to Cloudflare Tunnel. Allow the complete configured UDP range and preserve port numbers when using static port forwarding. STUN discovers mappings but cannot relay audio or traverse every NAT. For mobile or UDP-blocked clients, configure an external TURN service as an optional fallback directly under Admin → Voice with the TURN REST URL, shared secret, and credential lifetime; the equivalent environment variables are `WEBSPEAK_TURN_REST_URLS` and `WEBSPEAK_TURN_REST_SECRET`. Console values take precedence and apply to new connections without a gateway restart. Keep `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all` so direct UDP is tried first. `WEBSPEAK_VOICE_PROFILE` defaults to `auto`, which now consistently uses the adaptive audio timing on both direct and tunneled ingress; `legacy` is kept only as an explicit rollback option. Loopback tunnel connections are trusted by default; configure `WEBSPEAK_TRUSTED_PROXIES` when cloudflared connects from another address. Trusted proxies without `X-Forwarded-For` / `X-Real-IP` fall back to `CF-Connecting-IP` for the client address. Adaptive-mode Opus is enabled by default: adaptive browsers with WebCodecs use 24 kbps Opus + FEC and fall back to PCM otherwise; legacy mode always uses PCM. Set `WEBSPEAK_VOICE_OPUS_WS=0` or disable it under Admin → Voice to force PCM. Adaptive compatibility mode also uses v3 batched downlink (negotiated by `audioCaps`, one message per 20/40 ms tick), an independent compatibility audio socket (one-time tickets, exponential reconnect backoff and application heartbeats), an audio-clock anchor, a p95 jitter target, PLC concealment, and one automatic relay retry. If neither direct UDP nor TURN provides a media path, the session reports `NO_MEDIA_PATH` and uses the compatibility transport.

See [`CLOUDFLARE_TUNNEL_VOICE.md`](CLOUDFLARE_TUNNEL_VOICE.md) for the direct-UDP-first topology, coturn/cloudflared templates, verification and rollback notes.

### Screen-share ICE candidates

Browsers first try a direct WebRTC connection. By default it uses TeamSpeak's public STUN services to discover server-reflexive candidates; STUN does not carry media. If the deployment has an authorized external TURN service, set `WEBSPEAK_SCREEN_SHARE_ICE_SERVERS` before starting WebSpeak with a JSON array, for example:

```json
[{"urls":"stun:turn.teamspeak.com:3478"},{"urls":"turns:turn.example.com:5349","username":"<username>","credential":"<credential>"}]
```

Configured TURN servers can relay media. Gateway SFU forwarding can be disabled independently.

### Cross-platform screen sharing

Browsers and native TeamSpeak 6 clients can share with each other. New profiles request 1080p at 60 FPS with motion priority and adaptive video bitrate. Select source size, 720p, 1080p, 1440p or 4K and choose automatic codec selection, H.264, VP8 or AV1. Native receivers prefer VP8. Shared audio defaults to a 128 kbps limit. Include audio in the browser picker. Check actual delivery in the player and performance panel.

Two consecutive overloaded encoding windows of about two seconds each trigger at most one automatic reduction per share. The encoder drops from 60 to 30 FPS or reduces resolution at lower frame rates. The selected window and saved defaults stay unchanged.

- **Viewer relay** is on by default. Direct viewers become eligible when video arrives. After two direct connections, additional viewers can receive a relay. Each relay uses the viewer’s upload to serve up to two others in the same channel. Relayed viewers do not forward again. The people button in the player shows the number served and switches relay off or on. The browser remembers this choice. If a relay leaves or turns it off, affected viewers try other available routes.
- **Gateway fallback** is automatic when WebRTC is enabled and a media path is available. Ensure the WebRTC UDP range and public address or TURN path work. To disable automatic fallback, set `WEBSPEAK_SCREEN_SFU=0` and restart the gateway. When peer paths fail, the gateway can access the media and forwards one VP8 / Opus publication to up to eight subscribers. Budget for outbound traffic and a process limit of 24 SFU endpoints including publishers.

### Relay mode

Use a relay when a TeamSpeak server rejects connections from another region or when the direct path is unstable. It is not a VPN: it forwards only the TeamSpeak traffic of the current WebSpeak session, while the visitor still chooses the target server in the web page.

A relay instance runs both the legacy UDP compatibility forwarder and a separate voice gateway, with no visitor page or administration console. The ingress gateway signs and delegates a one-time voice ticket with the shared token; the browser then connects directly to the relay, and the relay connects to TeamSpeak. The page stays on the ingress gateway URL. Use a random token of at least 16 characters.

<details>
<summary>Show relay startup and configuration examples</summary>

#### Run from source

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
npm ci --ignore-scripts
npm rebuild @discordjs/opus --foreground-scripts
npm run build
WEBSPEAK_MODE=relay \
WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
WEBSPEAK_RELAY_HOST='0.0.0.0' \
WEBSPEAK_RELAY_PORT='39087' \
node dist/index.js
```

Windows PowerShell:

```powershell
$env:WEBSPEAK_MODE = "relay"
$env:WEBSPEAK_RELAY_TOKEN = "replace-with-a-long-random-token"
$env:WEBSPEAK_RELAY_HOST = "0.0.0.0"
$env:WEBSPEAK_RELAY_PORT = "39087"
node .\dist\index.js
```

#### Run from a release package

Download and extract the appropriate package from [Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest):

```bash
# Linux
export WEBSPEAK_MODE=relay
export WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token'
export WEBSPEAK_RELAY_HOST='0.0.0.0'
export WEBSPEAK_RELAY_PORT='39087'
./runtime/node ./dist/index.js
```

On Windows PowerShell, set the same variables and run `.\runtime\node.exe .\dist\index.js`.

#### Run with Docker

```bash
docker run -d --name webspeak-relay --restart unless-stopped --network host \
  -e WEBSPEAK_MODE=relay \
  -e WEBSPEAK_RELAY_TOKEN='replace-with-a-long-random-token' \
  -e WEBSPEAK_RELAY_PORT='39087' \
  ghcr.io/echosixhiya/webspeak:latest
```

The voice gateway listens on `127.0.0.1:3041` by default. Give the relay an HTTPS hostname and reverse-proxy it to `127.0.0.1:3041` with Caddy or an equivalent proxy, for example:

```caddyfile
relay.example.com {
  reverse_proxy 127.0.0.1:3041
}
```

In the ingress gateway's relay settings, set **Voice gateway address** to that HTTPS origin (for example, `https://relay.example.com`). The page remains on its original gateway, then opens a WSS connection to this relay hostname. WebRTC is enabled by default on the relay; also allow UDP `40000-40099` and set `WEBSPEAK_RELAY_WEBRTC_PUBLIC_HOST` to a public relay IP or directly reachable hostname. Update firewall rules if you change the WebRTC UDP range. Keep UDP `39087` open for compatibility with older forwarding.

#### Enable it in the gateway

1. Open **Administration → Servers → Relay server** and add one or more nodes.
2. Set a display name, UDP endpoint such as `relay.example.com#39087`, HTTPS voice gateway origin such as `https://relay.example.com`, and matching token for each node, then save.
3. Visitors can choose direct access or one of the configured relays on the welcome page.

Disable and save the relay configuration to remove the relay option from the welcome page.

</details>

### Dependencies and attribution

- The relay service is built into WebSpeak with Node.js standard libraries; it does not use GOST, sing-box, or another proxy framework.
- WebRTC uses [werift](https://github.com/shinyoshiaki/werift-webrtc) `0.24.4`, whose upstream project is licensed under MIT.
- TeamSpeak connectivity uses the upstream [HoneyBBQ/teamspeak-js](https://github.com/HoneyBBQ/teamspeak-js) package `@honeybbq/teamspeak@1.0.0-beta.24`; a project SDK fork build is not required.

<a id="extensions"></a>

## Skins & functional plugins

### Skin packages `.wskin`

Skins own appearance, layout and their attached widgets. Administrators install, enable and choose the default skin. Authors use the public contract without changing WebSpeak source code.

[Development guide](./SKIN_DEVELOPMENT.md) · [Agent Skill](../.agents/skills/webspeak-skin-development/SKILL.md) · [Skin catalog](https://github.com/Huddle-Up-Forge/webspeak-skins) · [Discord Voice example](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice) · [Host chrome toolbar example](./examples/HOST-CHROME-TOOLBAR.md)

### Functional plugins `.wplugin`

Functional plugins are independent applications using standard browser capabilities and optional Node backends with their own routes, state and collaboration. Administrators review code and dependencies before enabling; updates require renewed trust. Applications support TS server or instance scope and run on a separate origin. API v2 is included starting with v0.3.0.

[Development guide](./PLUGIN_DEVELOPMENT.md) · [Agent Skill](../.agents/skills/webspeak-plugin-development/SKILL.md) · [Distribution catalog & example](https://github.com/Huddle-Up-Forge/webspeak-plugin)

### Private plugin settings

In `/admin/plugins`, expand the plugin’s advanced settings and choose the option to replace private settings. Leave the root type as `object`. Add each key separately, then enter its value. For example, add `baseUrl` and enter the URL in the `string` field. Replacing the configuration requires all private fields. Choose Keep when editing only public settings.

<a id="troubleshooting"></a>

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Too many requests (`FLOOD_PROTECTION`) | Stop reconnecting until the temporary restriction expires. If this recurs when several users join at once, ask the TeamSpeak administrator to check the client Anti-Flood threshold for blocking an IP. The ServerQuery allowlist does not affect this limit. |
| WebRTC falls back after being enabled | Check the voice-status error code, HTTPS, the complete UDP firewall range and the public media address. A TCP Tunnel does not carry this UDP media path. |
| A target is blocked as a local address | Open mode restricts loopback/private targets. Use the administrator-configured fixed-server mode for a co-located TS server; visitor-defined targets need a reachable address. |
| Screen sharing times out or stays black | Screen sharing has a separate WebRTC connection. Inspect its negotiation, ICE and codec statistics; connected voice WebRTC does not prove screen-media reachability. |
| Data is missing or cannot be decrypted after upgrading | Reuse the data directory or volume and its matching `master.key`. Do not upgrade with `docker compose down -v`. |

### ⚠️ Requirements and notes

| Area | Requirement or note |
| --- | --- |
| Browser | Use a current Chrome, Edge, or other modern browser with WebRTC support. Microphone and window audio normally require HTTPS. |
| TeamSpeak network | The WebSpeak host must reach the target TeamSpeak server; the default voice port is `9987`. |
| Web network | The service uses `3040/TCP`; public deployments should expose the page and WebSocket through an HTTPS reverse proxy. |
| IPv6 | Write literal targets as `[2001:db8::1]#9987`. The host/container needs routed IPv6, IPv6 enabled in the OS and Node.js, and the relevant firewall rules. |
| WebRTC | The default range is `40000–40099/UDP`; allow it and disable WebRTC before changing the range. |
| Remembered identity | One browser identity can hold one active remembered connection. Disable it for parallel connections or use another browser profile. |
| Accompaniment | Desktop only and requires WebRTC. Enable audio sharing when selecting a window or tab. |
| Data | Docker data is in `webspeak-data`; release packages and source installs use `data/`. Back up before upgrades. |
| Session limit | One instance admits up to 100 active browser sessions; this is an application limit, not a performance guarantee or TS license allowance. |

<a id="changelog"></a>

## Changelog

<a id="latest-release-notes"></a>

### [v0.3.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.7) · 2026-12-27

**Automatic viewer relay for screen sharing**

- **Viewer relay is on by default.** Once video arrives, direct viewers can automatically use their upload bandwidth to serve up to two other viewers in the same channel. The people button shows how many viewers you serve. Click to turn relay off. Your browser remembers the choice.
- **Video quality.** New installations request 1080p at 60 FPS. Choose H.264, VP8 or AV1 and check the actual frame rate and route. Automatic quality adjustment can step down once under sustained encoder load without asking you to select the window again.
- **Gateway fallback.** With a working WebRTC media path, the SFU automatically receives and forwards shared audio and video if direct and viewer routes fail. This uses server bandwidth. Set `WEBSPEAK_SCREEN_SFU=0` and restart the gateway to disable it.
- **Voice and connectivity.** Switch transports in Voice Status. Microphone permission recovery, compatibility audio playback and Cloudflare Tunnel support have improved. Losing the input device no longer interrupts other speakers.
- **Room controls.** Reorder servers and keep plugin shortcuts per server. Mobile channel scrolling and switching are fixed. Chat now follows confirmed channel changes, and connection notices no longer shift the layout.

### [v0.3.6](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.6) · 2026-12-21

**Voice workspace, automatic mic gain and plugin downloads**

- **Workspace** ([#81](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/81)). Drag a divider to resize panels or collapse chat to give screen sharing more room. Switch between the voice room and apps in tabs and close apps directly from the tab bar. The mobile layout and admin console have also been updated.
- **Screen sharing and members.** Open a shared screen preview in full screen. Hidden players now release resources after you exit full screen or switch tabs. This release also fixes channel nesting, member avatars and server banners.
- **Automatic microphone gain** ([#79](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/79)) is on by default to reduce differences in speaking volume. Turn it off in audio settings if you prefer. The microphone keeps working if the gain processor fails to start.
- **Plugin and skin stores.** If GitHub Raw disconnects or rate-limits a request, WebSpeak retries the same revision through the GitHub Contents API. Plugin filenames can include version numbers. Installation still checks the SHA-256 digest and manifest.
- **Extensions.** Plugin API v2 remains supported. API v3 grants only declared capabilities and asks for confirmation when opening apps that control audio or send chat messages. Skin extensions can request isolated local preference storage. The Stage Surface example shows how to customize workspace tabs and content.

**Before upgrading** back up your data and keys. Both Linux archives are built on Ubuntu 24.04. After updating a plugin, review its code, mark it as trusted and enable it again in `/admin/plugins`.

### [v0.3.5](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.5) · 2026-12-15

**Server discovery, call recovery and channel sounds**

- **Server addresses** ([#78](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues/78)) · Leave the voice port blank to discover a domain’s `_ts3._udp` SRV record. Without one, the default is `9987`. Pasting `host:port` or `host#port` sets an explicit port, which takes precedence. Updated the TeamSpeak SDK to `1.0.0-beta.24`.
- **Call recovery** ([#77](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/77)) · Recent audio traffic helps the gateway avoid ending active calls when heartbeats are delayed. Browsers can reconnect after an unexpected gateway drop and retain the invite target. Leaving, being kicked or receiving a server rejection stops automatic retries.
- **Background audio** ([#75](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/75)) · Minimized desktop browsers keep noise suppression, input gain and voice activation. Mobile browsers still switch to the raw microphone for lock-screen calls where WebRTC and the OS allow it.
- **Channel sounds** ([#74](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/74)) · Choose Chinese or English prompts at `/admin/sounds`, or replace the join, leave and disconnect sounds individually. Listeners can mute notifications and prompts together in audio settings.
- **Plugin settings** ([#76](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues/76)) · New fields in the generic editor default to `string`. Switching from a boolean restores text entry. The editor flags unfinished keys and prevents pasted JSON objects from becoming field names.
- **Classic** ([#73](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/73)) · Classic 4.1.22 joins the official skins and includes the app drawer. The active app indicator stays inside the toolbar button.

**Upgrade note** · Back up your data and master key. If a previous version saved an empty private value, replace the private configuration and re-enter all required fields. Lost values cannot be reconstructed.

### [v0.3.4](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.4) · 2026-12-09

**Highlights: lock-screen calls, tunnel voice improvements, and a more complete skin and plugin workspace.**

- Background and lock-screen calling is automatic, with no separate switch. Foreground denoising, input gain and accompaniment mixing are retained; backgrounding switches the same WebRTC sender to the raw microphone, and returning restores processing. Switching does not request another microphone or unmute the user; 0% input volume remains silent. Fixed automatic away status causing TeamSpeak to discard voice (#55), while preserving manual away.
- Improved voice connections through Cloudflare Tunnel and restricted networks, with TURN configuration, automatic relay retry and transport tuning. Fixed fallback transitions, Opus channel/frame handling, buffering, pacing and error statistics.
- Added GTCRN alongside RNNoise as a strong denoising option. Microphone tests compare raw and processed audio; fixed playback of both recorded test takes.
- Pinned plugin shortcuts can dock in a sidebar and in skin-declared positions. Improved plugin-window dragging, host toolbars, recovery controls and small-screen layouts.
- Bundled Classic 4.1.21 and improved compatibility across Classic, skin-store catalogs, plugin rails and recovery controls. Thanks to [OddTurtleHead](https://github.com/OddTurtleHead) and [yichen11818](https://github.com/yichen11818). Includes #63–#71 and follow-up maintenance fixes.
- Audio exports now include capture state, background lifecycle events and actual uplink counters. Audio samples retain two minutes and lifecycle events twenty minutes; no recordings are included.

**Using and upgrading:** background microphone transmission requires WebRTC and remains browser/OS dependent. Raw background input temporarily bypasses strong denoising, software gain and accompaniment mixing; returning restores the foreground settings. APK background calling has not been independently validated. See the [calling guide](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/v0.3.4/docs/EXPERIMENTAL_BACKGROUND_CALLS.md). Supported official Linux x64 installs can update through the console. Stop managed services before replacing files; pull and recreate Docker containers while preserving data and configuration.

Validation: 1,279 automated tests, frontend/backend builds and Docker health checks passed. Two real TeamSpeak clients verified the background online policy and explicit away behavior. User testing on Shanghai confirmed foreground audio, background microphone transmission and restoration after unlocking.

### [v0.3.3](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.3) · 2026-11-26

**Highlight: stable-release checks and one-click updates in the administration console.**

- Administrators can check official GitHub Releases, select a version and confirm installation. Packages must pass SHA-256 verification. Installation initially supports official Linux x64 packages running in the foreground. Windows, Linux arm64, Docker, source installs and instances managed by systemd, PM2 or Supervisor retain version checks and release-note links; installation follows their manual deployment procedure.
- Updates replace application files while preserving `data/`, `config.json`, `certs/`, installed skins and plugins. Installation restarts the process and briefly disconnects voice sessions and the console. SHA256SUMS.txt is an integrity checksum, not a digital signature.
- Hardened health checks, rollback and startup recovery after interrupted updates. Recovery shares the update lock, preventing a duplicate launch from rolling back a live update. Size-limit errors, disk-write failures and cancellation abort requests, release response readers and clean up sibling downloads.
- Skins can place recovery controls in declared slots and style host controls through protected tokens, with default placement and colours when unusable. Improved floating-control avoidance, hit-testing through toasts, late skin loading and animation compatibility; recovery shortcuts remain available.
- Includes #60, #61, #62 and follow-up maintenance fixes, plus updated skin development documentation and examples. Thanks to OddTurtleHead.

**Upgrading:** manually upgrade v0.3.2 or earlier to v0.3.3 first. Supported installs can then use the console for future stable releases. Back up data before upgrading. Docker uses `docker compose pull && docker compose up -d` with the data volume preserved. Stop managed services before replacing application files, then start them again.

Validation: 1,102 automated tests, frontend/backend builds and the Docker startup health check passed.

### [v0.3.2](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.2) · 2026-11-14

- Third-party skins can style host decorations. The host manages recovery and authorization so users can switch back to a built-in skin. Thanks to ph1gros for the TS3 detection and compatibility work (#46), and OddTurtleHead for host theming and skin recovery (#57).
- Day, Night, ILLUSIA and Classic open the app library from the top toolbar. KAAK 3.1.134 puts it in the leftmost icon rail and aligns its button with neighboring controls. Pinned apps appear first.
- The plugin console adds a field editor, forms for P2P File Transfer, Watch Together and TSMusicBot, and links to plugin repositories.
- Skin and plugin stores accept differences in display metadata while checking SHA-256, package format, and fields required for installation or execution.
- Updated the skin and plugin development guides and Agent Skills for launcher layouts, configuration fields, and the separate HTTPS origin required for public plugin hosting.

### [v0.3.1](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.1) · 2026-11-13

- Fixed lost Opus channel information and fixed 20 ms packet durations in WebSocket playback. WebRTC downlink mixing now preserves stereo. See #54.
- Added Off, Standard and Strong noise suppression. Strong combines browser suppression with RNNoise. See #53.
- The voice performance panel can export two minutes of gateway, voice and microphone diagnostics for disconnects and interrupted background capture. Background capture still depends on browser and OS policies. See #49 and #55.
- Moved the plugin launcher into the voice workspace toolbar. Administrators can pin plugin shortcuts. See #56.
- Added expiring private workspace invites and restored the KAAK welcome page. Fixed an obscured skin menu in the demo and premature timeouts on large skin downloads. The README now shows five skins.

### [v0.3.0](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.3.0) · 2026-11-03

#### Plugin applications

- Release plugin API v2 for independent browser applications and optional Node backends, with author-defined routes, state, communication and business logic.
- Install applications from the GitHub store or local `.wplugin` packages. Administrators manage public/private configuration, review and enable applications; updates require renewed trust.
- Add a skin-independent floating launcher and application library. Windows support dragging, resizing, minimize, maximize and restore; minimizing or returning to the library keeps the active application loaded.
- Provide an application template, development guide and Agent Skill. P2P file transfer and Watch Together are distributed from separate repositories.

#### Skins and authorization

- Ask once on first entry for this instance’s third-party skins and plugins together, excluding connection credentials. The final Authorization item in the skin menu allows changes at any time.
- Without consent, offer only Day, Night, ILLUSIA and Classic; hide KAAK, other third-party skins and plugin access. Revocation stops third-party skin components and application pages and returns to a built-in skin only when the current skin is no longer allowed.
- Retain manifest permissions, data projection, package digests and host action checks. Administrator application review and trust remain independent.

#### Fixes and upgrades

- Fix native TS clients not answering video-only offers when sharing an application window, the entire screen or without shared audio. Negotiate the required audio section without capturing a microphone or fabricating shared sound. Window and full-screen video were confirmed by user retesting.
- Upgrade to `@honeybbq/teamspeak@1.0.0-beta.23`, handle optional member fields and skip empty audio packets that mark the end of speech.
- Include upstream TSDNS resolution, Query flooding retries, file transfer and disconnect cleanup fixes.
- Include IPv6 target validation, bounded concurrent login, password-change session revocation, trusted-proxy rate limiting and PCM uplink protection fixes.
- Retain and verify the skin cold-start fix that uses the real build version. Align application versions across desktop, web and Android.

#### Upgrading

- Plugin API v2 is incompatible with API v1 packages. Update, review and enable replacement applications.
- Public plugin deployment requires a separate HTTPS application origin configured in administration and proxied to the runtime port (default `3042`). The application and main site must not share an origin.
- Users must make a new instance authorization choice; old per-skin approvals do not imply consent.


### [v0.2.9](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.9) · 2026-10-24

#### Enhancements

- Migrated to upstream SDK 1.0.0-beta.19. Ordinary voice connections use the live client directory without Query list permissions.
- Added a GitHub skin store and instance-level installation, updates and availability controls. Discord Voice is distributed independently as a standard `.wskin` example.
- Added optional TS administration in fixed-instance mode, with WebQuery, TCP or SSH Query credentials for managing the server, channels, members, server groups and bans.
- Relays can advertise a direct browser voice endpoint and own the voice session, avoiding an extra gateway forwarding hop.
- Added generic persistent-workspace and reconnect APIs, adopted by KAAK alongside administrator, project GitHub and QQ group shortcuts.
- Added TeamSpeak channel spacers with alignment, repeated fill, blank rows and standard line patterns, including public presentation data for skins.

#### Fixes

- Fixed screen-share fullscreen sizing and cleanup of departed members' state and playback resources.
- Fixed successful bans being reported as failures, Query connections appearing in member counts and the channel-password label.
- Distinguished permission, rate-limit and timeout errors. A refresh failure after a successful action now has its own warning to prevent duplicate actions.
- Guarded against the SDK treating failed HTTP responses as successful WebQuery results, and fixed DC home, chat and narrow-screen control layouts.

#### Known issues

- The security hardening described in [PR #48](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/48) is not included in this release; closing that PR does not mean the reported issues are fixed.

<details>
<summary>Show v0.2.8 and earlier releases</summary>

### [v0.2.8](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.8) · 2026-10-17

#### Screen sharing and connection reliability

- Fixed negotiation and video-track handling for screen sharing between browsers and native TeamSpeak clients.
- Improved handling of rapid channel switches to reduce inconsistent client state.
- Fixed content rendering in some skin components and localization in the KAAK skin.

#### Interface improvements

- Audio device names now display in full and wrap when space is limited, making long names easier to distinguish.
- Fixed avatar fallback text being selected unintentionally.

### [v0.2.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.7) · 2026-10-13

#### A more open skin system

- A more open skin editor and runtime now let authors customize the style and position of any component and add widgets.
- After entering the voice panel, open a new administrator-console window in the same browser and sign in to activate the skin editor.
- The KAAK skin is included as a development example.
- Updated the skin development Agent Skill.

#### Enhancements

- Server addresses can now be resolved through SRV records and TeamSpeak Nickname entries.
- Free mode supports managing multiple server tabs; these controls are unavailable in fixed-server mode.
- Added a screen-share bitrate option.
- WebSpeak now saves entered channel passwords in the browser.
- Locked channels now show a lock icon.
- Chat history is now stored persistently.

#### Bug fixes

- Fixed address parsing.
- Fixed focus conflicts between volume controls and dragging member cards.
- Fixed user status being incorrectly parsed as unknown.

### [v0.2.6](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.6) · 2026-10-08

Relative to 0.2.5, broadly refactored gateway voice, shared protocol, frontend voice workspace, and admin modules; fixed #6/#7/#10, implemented #9/#12 settings, and fixed the existing-TS6-share discovery case reported in PR #13. Improved Opus/session lifecycles and mobile controls. Packages: Windows x64, Linux x64/ARM64, Docker amd64/arm64, and Android arm64-v8a/armeabi-v7a/x86_64.

### [v0.2.5](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.5) · 2026-09-27

Added `.wskin` skins, administrator enable/default controls, and protected Day/Night/ILLUSIA built-ins; removed the unfinished Aurora Voice sample, fixed skin-load flashes, dark-control contrast, and voice-room artwork layering, and added the official skin-development Agent Skill.

### [v0.2.4](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.4) · 2026-09-22

Added cross-platform P2P screen sharing between browsers and native TeamSpeak 6 clients; added STUN/external-TURN configuration, live player and viewer state, 1080p/60 FPS capture settings, and WebRTC statistics; refined screen-share interactions and added visitor numbering.

### [v0.2.3](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.3) · 2026-09-19

Added channel member scheduling and permission-aware direct moves; added avatar, mute-state, and remembered-identity support; refreshed feature screenshots and documentation for all five languages.

### [v0.2.2](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.2) · 2026-09-17

Added browser-side microphone noise suppression, Russian and Japanese UI, and per-language welcome text; refined volume interaction and error messages/codes on top of PR #2.

### [v0.2.1](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.1) · 2026-09-13

Improved welcome-page connection errors, preserved and safely truncated error codes, and added default IPv6 target support.

### [v0.2.0](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.2.0) · 2026-09-10

Added server-password prompts, formal relay mode, multiple relay selection, and administrator connection-reason reporting.

### [v0.1.8](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.8) · 2026-09-08

Simplified Docker deployment, supported local TeamSpeak targets, added a 15-second connection timeout, and made network monitoring continuous.

### [v0.1.7](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.7) · 2026-09-06

Added German, Telegram, network performance, and master-volume features; fixed accompaniment volume fluctuation.

### [v0.1.6](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.6) · 2026-09-04

Added desktop accompaniment, remembered-identity guidance, and the site icon; fixed WebRTC member volume.

### [v0.1.5](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.5) · 2026-09-04

Fixed identity persistence and refined the theme toggle.

### [v0.1.4](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.4) · 2026-09-03

Fixed WebRTC and channel chat and refined administration, logs, and mobile layouts.

### [v0.1.3](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/tag/v0.1.3) · 2026-09-03

Added bundled WebRTC, migrated the TeamSpeak SDK, and improved member synchronization and voice buffering.

</details>

<a id="contributors"></a>

## Contributors & attribution

<details>
<summary>Show upstream authors and PR contributions</summary>

This list acknowledges the upstream SDK author, contributions through merged GitHub PRs, and original work adapted into independently distributed skin packages.

- [HoneyBBQ](https://github.com/HoneyBBQ) — Author of the upstream [teamspeak-js (`@honeybbq/teamspeak`)](https://github.com/HoneyBBQ/teamspeak-js) SDK, which provides the TeamSpeak protocol client used by WebSpeak.
- [ph1gros](https://github.com/ph1gros) — [PR #48](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/48) reported security issues and supplied proposed fixes and regression tests for open-target IPv6 validation, admin authentication/sessions, proxy-aware limits and PCM uplink boundaries. The original patch was not merged directly; the fixes were reimplemented on `dev`.
- [LainHE](https://github.com/LainHE) — [merged PRs #2, #8, #28, #31–#35, #37, #38 and #40](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pulls?q=is%3Apr+is%3Amerged+author%3ALainHE), covering browser error translations, scaling and home layout, screen-share bitrate and viewer avatars, relay target validation and recovery, trusted proxy handling, connection-failure propagation, audio fault reporting, and WebRTC failure cleanup.
- [TimmySheep](https://github.com/TimmySheep) — [merged PRs #13 and #15–#24](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pulls?q=is%3Apr+is%3Amerged+author%3ATimmySheep), covering existing TS6 share discovery, share aspect ratio, mobile voice/wake/skin-menu behavior, identity channel options, PWA/theme work, chat history, member audio states, and microphone permission.
- [yichen11818](https://github.com/yichen11818) — [PR #25](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/25) added registered TeamSpeak nickname connections and preserved nickname targets; [PR #51](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/51) improved KAAK workspace retention and reconnection after the first connection. [PR #27](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/27) and [PR #52](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/52) supplied the original Discord skin design and implementation (commit author **yumi**), later adapted by the WebSpeak project into an [independently distributed `.wskin` skin](https://github.com/Huddle-Up-Forge/webspeak-skin-discord-voice).
- [Jh_Harry](https://github.com/JhHarry) — Skin development and packaging · [Persona 3](https://github.com/JhHarry/webspeak-skin-persona3) · [Persona 4](https://github.com/JhHarry/webspeak-skin-persona4) · [Persona 5](https://github.com/JhHarry/webspeak-skin-persona5)
- [OddTurtleHead](https://github.com/OddTurtleHead) — Classic, skin integration, channel sounds, background audio and reconnection · [#57](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/57) · [#73](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/73) · [#74](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/74) · [#75](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/75) · [#77](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/pull/77)

</details>

## Community & related projects

[GitHub Issues](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/issues) · [QQ group 869500475](http://qm.qq.com/cgi-bin/qm/qr?_wv=1027&k=yhumUMDD9PmyYFWdXWUb_x7hM5trFQY8&authKey=Pw3HBGT7GwMinTQnuFGfnpf0aRSzXOJKcAiujVP1%2BXMpjheAKrncTRivicBJxpjV&noverify=0&group_code=869500475) · [Telegram](https://t.me/+8qShpTcuN9A3MWY9)

[NeteaseTSBot](https://github.com/yichen11818/NeteaseTSBot): a TeamSpeak music bot with multi-platform playback and a web console.

## License

WebSpeak is distributed under [AGPL-3.0-only](../LICENSE). See each upstream project for third-party licenses and attribution.

<p align="right"><a href="#readme-top">Back to top ↑</a></p>

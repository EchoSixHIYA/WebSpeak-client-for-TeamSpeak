# 5-Minute Quick Start

WebSpeak brings an existing **TeamSpeak 3 or TeamSpeak 6** server straight into the browser. Visitors follow a link, choose a nickname and allow microphone access to talk, chat and share their screen with zero client installation. Ordinary voice sessions use the standard TeamSpeak client protocol and **require no Query credentials**.

::: warning Important: TeamSpeak Anti-Flood
Because every browser session leaves your gateway from the same host IP, several users joining or reconnecting together can trigger TeamSpeak client flood protection (`FLOOD_PROTECTION`).

- **Trusted / private servers**: ask the TeamSpeak administrator to **disable client flood protection**.
- **Public servers**: keep protection enabled and raise the client Anti-Flood IP block threshold as needed.
- Adding the gateway IP to the ServerQuery allowlist does not exempt voice connections.
:::

## Choose Your Deployment Method

| Method | Platform & Prerequisites | Data Storage | Upgrades | Guide |
| --- | --- | --- | --- | --- |
| **Docker Compose (Recommended)** | Linux (`amd64` / `arm64`) with Docker Engine & Compose v2 | `webspeak-data` volume (`/data` inside container) | Run `docker compose pull && docker compose up -d` on the host | [Docker Compose & HTTPS](/en/guide/docker) |
| **Linux Release Archives** | Bare-metal Linux `x64` / `ARM64` (Node.js runtime bundled) | `data/` next to launcher | Foreground official `x64` builds support `/admin` one-click update; ARM64 or systemd services update manually | [Release Packages & Source](/en/guide/release-and-source) |
| **Windows Release ZIP** | Windows `x64` (Node.js runtime bundled, no Docker needed) | `data/` next to launcher | Stop process, replace application files while keeping `data/`, `config.json`, `certs/` | [Release Packages & Source](/en/guide/release-and-source) |
| **Build from Source** | Node.js `22.12+`, Git, Python / Make / C++ toolchain | `data/` inside repository | Pull latest commits and rebuild | [Release Packages & Source](/en/guide/release-and-source) |
| **Android Preview APK** | Android sideload (embedded loopback gateway, no `/admin`) | App-private storage | Install newer preview APK (voice still pending full real-device validation) | [Android Preview](/en/guide/android) |

::: tip Quick Selection Rule
- **Linux VPS / Server**: use **Docker Compose** (uses `network_mode: host` so it can reach a co-located TeamSpeak server and expose WebRTC UDP ports directly).
- **Windows Server**: download `windows-x64.zip` from [GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest) instead of using the host-network Compose file.
- **Cross-region acceleration**: pair your ingress gateway with [Distributed Relay Mode](/en/guide/relay).
:::

## First Deployment in 3 Steps

### Step 1: Start the Gateway

On a Linux Docker host:

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

The gateway listens on `3040/TCP` by default.

### Step 2: Sign In to `/admin` and Change the Password

1. Open `http://127.0.0.1:3040/admin` (or `http://<your-host>:3040/admin`).
2. Sign in with `admin` / `admin`.
3. Immediately set a new administrator password of at least **12 characters** before exposing the service publicly.

### Step 3: Set Your TeamSpeak Target and Enable HTTPS

1. Open **Servers** and choose an access mode:
   - **Fixed server mode**: connects visitors to one administrator-configured TeamSpeak server (required when TeamSpeak runs on the same host).
   - **Open mode**: lets visitors enter public TeamSpeak addresses (loopback and private network targets are blocked by default).
2. Enter the server address:
   - Dynamic port: enter only the hostname (for example `voice.example.com`) and leave the port blank to query `_ts3._udp` SRV records, falling back to `9987`.
   - Fixed port: paste `voice.example.com:12345` or `voice.example.com#12345` (explicit ports take priority over SRV).
   - IPv6 literal: write `[2001:db8::1]#9987`.
3. Expose the site over **HTTPS** so browsers allow microphone capture, neural denoising and screen sharing (see [Docker Compose & HTTPS](/en/guide/docker)).
4. When enabling WebRTC, allow the configured UDP range (default `40000–40099/UDP`) in both your host firewall and cloud security group.

Open the public landing page or share a room invitation link—visitors can join straight from their browser.

## Recommended Next Steps

- [Docker Compose & HTTPS](/en/guide/docker) — Reverse proxies, persistent volumes and safe upgrades
- [WebRTC, Cloudflare Tunnel & TURN](/en/config/webrtc-and-tunnel) — Direct-UDP-first media behind proxies and tunnels
- [Administration & TS Management](/en/config/administration) — Access policies, channel sounds and optional TS admin
- [FAQ & Troubleshooting](/en/faq/) — Fast checklists for flood protection, WebRTC fallback and screen sharing

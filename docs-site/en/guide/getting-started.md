# Host WebSpeak and make a test call

Have an invitation? [Join a voice channel](/en/guide/join-a-call). To host WebSpeak, start with a TeamSpeak 3 or 6 server reachable from the gateway. Ordinary voice calls need no ServerQuery credentials.

## 1. Choose a package {#package}

On Linux, use Docker Engine with Compose v2. Restrict public access to `3040/TCP` during setup. Publish the site over HTTPS after changing the administrator password.

| Platform | Action |
| --- | --- |
| Linux amd64 / arm64 | [Docker Compose](#health) |
| [Windows x64](/en/guide/release-and-source) | Extract and run `start-webspeak.cmd` |
| [Linux x64 / ARM64](/en/guide/release-and-source) | Extract and run `./start-webspeak.sh` |
| Node.js 22.12+ | [Build from source](/en/guide/release-and-source) |
| Personal device | [Android preview](/en/guide/android) |

::: details Data directories and updates
| Method | Platform & Prerequisites | Data Storage | Upgrades | Guide |
| --- | --- | --- | --- | --- |
| **Docker Compose (Recommended)** | Linux (`amd64` / `arm64`) with Docker Engine & Compose v2 | `webspeak-data` volume (`/data` inside container) | Run `docker compose pull && docker compose up -d` on the host | [Docker Compose & HTTPS](/en/guide/docker) |
| **Linux Release Archives** | Bare-metal Linux `x64` / `ARM64` (Node.js runtime bundled) | `data/` next to launcher | Foreground official `x64` builds support `/admin` one-click update; ARM64 or systemd services update manually | [Release Packages & Source](/en/guide/release-and-source) |
| **Windows Release ZIP** | Windows `x64` (Node.js runtime bundled, no Docker needed) | `data/` next to launcher | Stop process, replace application files while keeping `data/`, `config.json`, `certs/` | [Release Packages & Source](/en/guide/release-and-source) |
| **Build from Source** | Node.js `22.12+`, Git, Python / Make / C++ toolchain | `data/` inside repository | Pull latest commits and rebuild | [Release Packages & Source](/en/guide/release-and-source) |
| **Android Preview APK** | Android sideload (embedded loopback gateway, no `/admin`) | App-private storage | Install newer preview APK (voice still pending full real-device validation) | [Android Preview](/en/guide/android) |
:::

## 2. Start and check the gateway {#health}

Run these commands on the Linux host. If you started a release package, just open the URL from the last line.

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
docker compose ps
curl -fsS http://127.0.0.1:3040/health
```

Expect `"status":"ok"` and a version number. This checks the web gateway only. If the request fails, read the startup logs with `docker compose logs --tail=100 webspeak`.

## 3. Sign in and change the password {#admin}

On the gateway machine, open `http://127.0.0.1:3040/admin`. For a remote Linux host, run this on your own computer with your SSH username and server name.

```bash
ssh -N -L 13040:127.0.0.1:3040 user@server.example.com
```

Keep the terminal open and visit `http://127.0.0.1:13040/admin` locally. On a fresh installation sign in with `admin` / `admin` and choose a new password of at least **12 characters**.

## 4. Connect TeamSpeak and publish the site {#target}

1. Open **Servers** and choose an access mode:
   - **Fixed server mode**: connects visitors to one administrator-configured TeamSpeak server (required when TeamSpeak runs on the same host).
   - **Open mode**: lets visitors enter public TeamSpeak addresses (loopback and private network targets are blocked by default).
2. Enter the server address:
   - Dynamic port: enter only the hostname (for example `voice.example.com`) and leave the port blank to query `_ts3._udp` SRV records, falling back to `9987`.
   - Fixed port: paste `voice.example.com:12345` or `voice.example.com#12345` (explicit ports take priority over SRV).
   - IPv6 literal: write `[2001:db8::1]#9987`.
3. Expose the site over **HTTPS** so browsers allow microphone capture, neural denoising and screen sharing (see [Docker Compose & HTTPS](/en/guide/docker)).
4. When enabling WebRTC, allow the configured UDP range (default `40000–40099/UDP`) in both your host firewall and cloud security group.

For example, if TeamSpeak listens on `127.0.0.1:9987/UDP` on this host, choose fixed mode, enter `127.0.0.1` and set the voice port to `9987`. A successful ping only confirms reachability. It does not test the password or permission to join.

::: warning Important: TeamSpeak Anti-Flood
Because every browser session leaves your gateway from the same host IP, several users joining or reconnecting together can trigger TeamSpeak client flood protection (`FLOOD_PROTECTION`).

- **Trusted / private servers**: ask the TeamSpeak administrator to **disable client flood protection**.
- **Public servers**: keep protection enabled and raise the client Anti-Flood IP block threshold as needed.
- Adding the gateway IP to the ServerQuery allowlist does not exempt voice connections.
- **0.3.8+** · [TeamSpeak client anti-flood](/en/config/administration#client-antiflood)
:::

## 5. Test with a second device {#verify}

Join from the HTTPS site and copy an invitation link. Open it on another device with a different identity and nickname. Take turns speaking in the same channel, listen at both ends and check [Voice status counters](/en/guide/join-a-call#test). If the page loads but joining fails, start with [connection troubleshooting](/en/faq/#connection).

For a separate voice exit point, see [distributed relays](/en/guide/relay).

## Recommended Next Steps

- [Docker Compose & HTTPS](/en/guide/docker) — Reverse proxies, persistent volumes and safe upgrades
- [WebRTC, Cloudflare Tunnel & TURN](/en/config/webrtc-and-tunnel) — Direct-UDP-first media behind proxies and tunnels
- [Administration & TS Management](/en/config/administration) — Access policies, channel sounds and optional TS admin
- [FAQ & Troubleshooting](/en/faq/) — Fast checklists for flood protection, WebRTC fallback and screen sharing

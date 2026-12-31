# Release Packages & Source

If you prefer running without Docker—such as on a Windows host, bare-metal Linux server or local development machine—you can use the prebuilt release packages or build directly from source.

## Prebuilt Release Packages

Download the matching archive from [GitHub Releases](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/releases/latest):

| Archive | Platform | Notes |
| --- | --- | --- |
| `windows-x64.zip` | Windows 64-bit | Bundles Node.js runtime and production dependencies; extract and launch |
| `linux-x64.tar.gz` | Linux x86_64 (built on Ubuntu 24.04) | Bundles Node.js runtime; foreground runs support one-click updates in `/admin` |
| `linux-arm64.tar.gz` | Linux ARM64 (built on Ubuntu 24.04) | Bundles Node.js runtime for ARM servers and SBCs |

Release packages store persistent files under `data/` next to the launcher (`webspeak.db` and `master.key`), or at the path set in `WEBSPEAK_DATA_DIR`.

## Console One-Click Updates & Upgrade Matrix

Since `v0.3.3`, `/admin` checks official GitHub Releases and displays release notes. Whether in-place installation is enabled depends on how the instance runs:

| Deployment | Version Check | Console Apply | Recommended Upgrade |
| --- | --- | --- | --- |
| **Linux x64 official archive (foreground)** | ✅ | ✅ | Confirm the version and install from `/admin` |
| **Linux x64 under systemd / PM2 / Supervisor** | ✅ | ❌ Disabled | Stop the service, replace application files (keep `data/`, `config.json`, `certs/`), then start it again |
| **Linux ARM64 / Windows x64 archives** | ✅ | ❌ Disabled | Stop the process, manually replace application files with the new archive while keeping data, then restart |
| **Docker** | ✅ | ❌ Disabled | Run `docker compose pull && docker compose up -d` on the host |
| **From source** | ✅ | ❌ Disabled | Pull latest source and rebuild |

### Integrity & Recovery Behavior

- **Official releases & SHA-256 verification**: the updater reads only official GitHub Releases and refuses installation if no matching entry exists in `SHA256SUMS.txt` (note that `SHA256SUMS.txt` is an integrity checksum, not a digital signature).
- **Data preservation**: updates replace only application files and preserve `data/`, `config.json`, `certs/`, installed skins and plugins. Export a backup before starting.
- **Health checks & rollback**: the process restarts briefly during installation, disconnecting active sessions. Failed health checks or interrupted updates recover and roll back automatically using a shared update lock.
- **Service-manager limitation**: instances controlled by systemd, PM2 or Supervisor cannot apply updates from the console because even a detached updater child remains tied to the service manager lifecycle.

## Building from Source & Local Development

### Prerequisites

- **Node.js `22.12` or newer** (CI verifies with `22.22.2`)
- **Git**
- **Native build tools**: Python 3, Make and a C/C++ compiler for building `@discordjs/opus`

### Install & Production Build

Root backend dependencies and `web/` frontend dependencies are installed separately. The upstream TeamSpeak SDK comes directly from npm; only native Opus requires a rebuild after installing with scripts disabled:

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

### Local Development & Verification

```bash
# Terminal 1: backend gateway (tsx)
npm run dev

# Terminal 2: Vue frontend (Vite)
npm run web:dev
```

Run `npm run verify` from the repository root before submitting changes. It runs the tests, compiles the backend, checks frontend types and builds the web client.

```bash
npm run verify
```

### Useful Scripts

- `npm run plugin:build` — build a `.wplugin` archive via `scripts/build-plugin.mjs`
- `npm run skin:modern:build` / `npm run skin:classic:build` / `npm run skin:kaak:build` / `npm run skin:illusia:build` / `npm run skin:stage:build` — rebuild bundled or reference skin packages
- `npm run acceleration:relay` — run the relay entrypoint

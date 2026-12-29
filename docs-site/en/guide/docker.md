# Docker Compose & HTTPS

Docker Compose is the recommended way to run WebSpeak on Linux hosts. The official image `ghcr.io/echosixhiya/webspeak:latest` publishes multi-architecture builds for both `linux/amd64` and `linux/arm64`.

::: info Linux Host Networking
The repository's `docker-compose.yml` uses `network_mode: host` so WebSpeak can reach a TeamSpeak server on the same host and expose the WebRTC UDP port range without NAT overhead. On Windows hosts, use the [Windows ZIP release package](/en/guide/release-and-source) instead.
:::

## Start the Service

```bash
git clone --depth 1 https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak.git
cd WebSpeak-client-for-TeamSpeak
docker compose pull
docker compose up -d
```

The default `docker-compose.yml` is intentionally minimal:

```yaml
services:
  webspeak:
    image: ${WEBSPEAK_IMAGE:-ghcr.io/echosixhiya/webspeak:latest}
    pull_policy: missing
    restart: unless-stopped
    network_mode: host
    volumes:
      - webspeak-data:/data

volumes:
  webspeak-data:
```

Inspect container status, logs and the health endpoint:

```bash
docker compose ps
docker compose logs -f webspeak
curl -s http://127.0.0.1:3040/health
```

## HTTPS Reverse Proxy

Browsers require a secure context (HTTPS or `localhost`) for microphone capture, denoising and screen sharing. Terminate TLS in a reverse proxy such as Caddy or Nginx and forward HTTP and WebSocket traffic to `127.0.0.1:3040`.

### Caddy Example

Replace `webspeak.example.com` with your own domain pointed to the host:

```txt
webspeak.example.com {
  reverse_proxy 127.0.0.1:3040
}
```

### Nginx Essentials

Ensure WebSocket upgrades and forwarded client IP headers are passed through:

```nginx
location / {
    proxy_pass http://127.0.0.1:3040;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

::: warning Proxy & Media Notes
- WebSpeak trusts `X-Forwarded-For` from loopback (`127.0.0.1` / `::1`) by default. If your reverse proxy or `cloudflared` connects from another host, add its IP/CIDR to `WEBSPEAK_TRUSTED_PROXIES`.
- Working HTTPS/WSS through a proxy or tunnel does **not** mean WebRTC UDP media is reachable—see [WebRTC, Tunnel & TURN](/en/config/webrtc-and-tunnel).
- Publicly hosting functional plugins (`.wplugin`) requires a **separate HTTPS domain** proxied to the plugin runtime port (default `3042`). See [Functional Plugins](/en/extensions/plugins).
:::

### Direct Gateway TLS (Optional)

If you prefer not to run a reverse proxy, place `certs/cert.pem` and `certs/key.pem` in the working directory. WebSpeak serves HTTPS automatically when both files exist (it does not generate certificates).

## Persistent Data & Backups

All Docker state is stored in the `webspeak-data` volume (`/data` inside the container, configurable via `WEBSPEAK_DATA_DIR`):

| File | Purpose |
| --- | --- |
| `webspeak.db` | SQLite database holding admin credentials, TeamSpeak targets, access policies, relays, invitations, audit logs and visitor metrics |
| `master.key` | Encryption key protecting stored secrets (TS admin credentials, TURN secret, private plugin settings) |
| Installed skins, plugins & sounds | Retained across container recreations |

::: danger Always Keep `webspeak.db` and `master.key` Together
When backing up or migrating an instance, copy **both** `webspeak.db` and its matching `master.key`. Without the original key, encrypted secrets cannot be decrypted. You can also export backups directly from `/admin`.
:::

## Upgrading Safely

On Docker deployments, the administration console can check for newer stable releases but cannot replace the image from inside the container. Upgrade on the host:

```bash
git pull --ff-only
docker compose pull
docker compose up -d
```

::: danger Never Run `docker compose down -v`
Running `docker compose down -v` deletes the `webspeak-data` volume, permanently destroying your database, `master.key` and configuration.
:::

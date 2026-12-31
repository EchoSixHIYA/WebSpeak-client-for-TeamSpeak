# FAQ & Troubleshooting

## Find the failing step {#connection}

### Page unavailable or `Failed to fetch` {#http}

Open `/health` on the same site in this browser. If it fails, check DNS, TLS and the reverse proxy. If it returns `ok`, use the Network panel to identify the failing request.

### `GATEWAY_NETWORK_LOST` {#gateway}

The browser lost its link to the voice gateway. Try another network. Check WebSocket upgrades and proxy timeouts for `/ws/voice`.

### `SERVER_REJECTED` {#teamspeak}

The gateway tried to join TeamSpeak. Check the target server logs at the time of the failure and confirm the [address and voice port](/en/guide/join-a-call#address).

### Joined, but no sound {#audio}

[Test local playback and both directions](/en/guide/join-a-call#test). Export diagnostics before leaving.

## Connections & Anti-Flood

### 1. Visitors receive `FLOOD_PROTECTION` ("Too many requests")

- **Cause**: multiple browser users share the WebSpeak gateway's outbound IP, so simultaneous joins or reconnects can trigger TeamSpeak's client Anti-Flood rate limiter.
- **Fix**:
  1. Pause manual retries until the temporary block clears.
  2. On trusted/private TeamSpeak servers, ask the TS admin to **disable client flood protection**. On public servers, keep protection enabled and raise the client Anti-Flood IP ban threshold.
  3. **Note**: adding the gateway IP to the TeamSpeak **ServerQuery allowlist** does not affect ordinary voice client connections.
  4. **0.3.8+** · [TeamSpeak client anti-flood](/en/config/administration#client-antiflood)

### 2. Target rejected as a local or private address

- **Cause**: open mode blocks loopback (`127.0.0.1` / `::1`) and private network ranges to prevent SSRF.
- **Fix**:
  - To connect to a TeamSpeak server on the **same host or private LAN**, switch to **Fixed server mode** in `/admin` → **Servers** and configure the target as administrator.
  - In open mode, visitors must supply a publicly routable host or domain.

### 3. Opening a second browser tab disconnects the first session

- **Cause**: with **Remembered identity** enabled, one browser identity can hold only one active connection at a time.
- **Fix**: disable remembered identity on the second tab, or use an incognito window / separate browser profile for parallel testing.

## Voice, WebRTC & Cloudflare Tunnel

### 4. WebRTC is enabled but calls fall back to compatibility mode or show `NO_MEDIA_PATH`

Check these five items in order:

1. **HTTPS**: public deployments require HTTPS for full WebRTC negotiation and microphone permissions.
2. **Complete UDP range open**: verify both your host firewall and cloud security group allow the entire configured UDP range (default `40000–40099/UDP`). Static NAT port forwarding must preserve matching port numbers.
3. **Cloudflare Tunnel cannot carry UDP**: never enter a Cloudflare-proxied domain in **Public media address**. Set Ingress Mode to `Cloudflare Tunnel` under `/admin` → **Servers → Network** and put your host's **bare public IP** as the media address (see [WebRTC & Tunnel Guide](/en/config/webrtc-and-tunnel)).
4. **Cellular or UDP-blocked corporate networks**: deploy external `coturn` as a TURN fallback while keeping `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all` (direct UDP first, automatic relay fallback).
5. **Inspect diagnostics**: open **Voice Status** in the top bar for the gateway error code, and check `chrome://webrtc-internals` (`about:webrtc` on Firefox) for ICE candidate pairs.

### 5. GTCRN / RNNoise denoising falls back to Browser mode or fails to start

- **AudioContext constraints**: neural denoisers require `AudioWorklet` and a `48 kHz` AudioContext. If unsupported, WebSpeak automatically falls back to browser denoising and shows the exact reason (`no-worklet` / `sample-rate` / `load-failed`) in audio settings.
- **Strict reverse-proxy CSP**: if your proxy injects a `Content-Security-Policy` header, allow `wasm-unsafe-eval` (WASM instantiation) and `worker-src 'self' blob:` (AudioWorklet loading), otherwise `gtcrn.wasm` and `mic-agc-worklet.js` will be blocked.

### 6. Audio stops or disconnects when locking the phone or switching apps

- Confirm the session is running on **WebRTC** (the compatibility WebSocket path relies on JavaScript and Web Audio and cannot guarantee mobile background capture).
- Desktop browsers retain the processed track when minimized, while mobile browsers switch automatically to the raw microphone track. If an issue reproduces, return to the foreground without refreshing and click **Export audio & background call diagnostics** in Voice Status before filing an issue.

## Screen Sharing

### 7. Voice works, but screen sharing times out or stays black

- Screen sharing uses its **own WebRTC peer connection**, separate from voice.
- Check the player telemetry (Direct / Viewer Relay / Gateway SFU), ICE state and codec.
- Make sure gateway SFU fallback is not disabled (`WEBSPEAK_SCREEN_SFU=0`) and the gateway's WebRTC media path is reachable, or configure `WEBSPEAK_SCREEN_SHARE_ICE_SERVERS` with an authorized external TURN server.
- When native **TeamSpeak 6** clients are watching, prefer `Auto` or `VP8`.

## Plugins, Upgrades & Backups

### 8. Plugin launch errors {#plugins}

- `PLUGIN_PUBLIC_ORIGIN_REQUIRED` — For non-loopback access, save a browser-reachable origin such as `https://apps.example.com` under **Application runtime** in `/admin/plugins`. Proxy that host to the plugin service on port `3042`. A bare port, a loopback address or a path on the main site will not work.
- `PLUGIN_SEPARATE_ORIGIN_REQUIRED` — The configured origin matches the main site. Compare scheme, hostname and port. Use a dedicated HTTPS subdomain.
- `PLUGIN_START_FAILED` — The plugin process failed to start. Check required settings, the author’s installation instructions and gateway logs at the time of failure. Include the plugin name, version and redacted error when reporting it.

[See the reverse proxy example](/en/extensions/plugins). Allow WebSocket upgrades and disable buffering for SSE.

### 9. Settings disappeared or secrets fail to decrypt after upgrading / migrating

- **Docker volume wiped**: never run `docker compose down -v` when upgrading—it deletes `webspeak-data`. Always upgrade with `docker compose pull && docker compose up -d`.
- **Missing `master.key`**: always move or back up `webspeak.db` together with its matching `master.key`. Without the original key, TS Query credentials, TURN secrets and private plugin settings cannot be decrypted.

### 10. Console one-click update button is unavailable

- In-place console installation is intentionally enabled only for **foreground official Linux `x64` release archives** and strictly verifies `SHA256SUMS.txt`.
- For instances managed by `systemd`, `PM2`, `Supervisor`, or deployments on Windows, Linux `ARM64`, Docker or source, follow the manual upgrade steps in [Release Packages & Source](/en/guide/release-and-source) while preserving `data/`, `config.json` and `certs/`.

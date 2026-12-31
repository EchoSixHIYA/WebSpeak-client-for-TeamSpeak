# Verify a Cloudflare Tunnel and coturn deployment

After configuring Cloudflare Tunnel, check the website, WebSocket and WebRTC separately. If direct connections fail, compare coturn logs with the browser’s selected ICE candidate pair to verify relay use.

[CLOUDFLARE_TUNNEL_VOICE.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/CLOUDFLARE_TUNNEL_VOICE.md)

## Core Principles & Compatibility Matrix

- **Direct UDP first**: browsers send WebRTC packets directly to the gateway's public IP over `40000–40099/UDP`. The web hostname serves HTTPS/WSS through Cloudflare Tunnel and must never be used as an ICE media address.
- **TURN as fallback only**: keep `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all`; only engage `turn:` / `turns:` when cellular carriers or firewalls block direct UDP.
- **Unified adaptive audio**: default `WEBSPEAK_VOICE_PROFILE=auto` consistently selects `adaptive` on both direct and tunneled ingress; `legacy` is retained strictly as an explicit rollback.

| Ingress / Deployment | Web & Signaling | WebRTC Media Path | Default Profile | TURN Needed |
| --- | --- | --- | --- | --- |
| `direct-dns` | Domain A/AAAA directly to gateway HTTPS/WSS | Browser → gateway UDP `40000–40099` | `adaptive` | No |
| `direct-dns` + explicit public media host | Same | Prefers explicit public IP/hostname | `adaptive` | No |
| `cloudflare-tunnel` + explicit public IP | Cloudflare Tunnel origin | Browser → gateway public IP UDP; CF carries signaling only | `adaptive` | No |
| `cloudflare-tunnel` + no media host | Cloudflare Tunnel origin | No direct path; dedicated compatibility WebSocket audio | `adaptive` | Yes (if WebRTC wanted) |
| `auto` | Depends on ingress | Disables Host fallback when trusted proxy sends `cf-*` headers; allows Host inference otherwise | `adaptive` | Yes if tunneled without media host |
| Mobile / UDP blocked | Any | TURN relay fallback | `adaptive` | Yes |

## Admin Console Ingress Rules {#_1-admin-console-ingress-rules}

Configure **Ingress mode** (`voiceIngressMode`) under **Admin → Servers → Network**, and voice/TURN tuning under **Admin → Servers → Voice**. **Saved non-empty console settings take precedence over environment variables** and apply to new connections without restarting:

- **`cloudflare-tunnel`**: always treated as tunneled regardless of headers; blocks Cloudflare edge `Host` from becoming a media candidate. Prompts when both `webRtcPublicHost` and TURN are empty.
- **`direct-dns`**: ignores proxy-injected `cf-ray`, `cf-connecting-ip` and `cdn-loop` headers, allowing `Origin` / `X-Forwarded-Host` / `Host` fallback when `webRtcPublicHost` is blank.
- **`auto` (default)**: detects Cloudflare only when an immediate proxy listed in `WEBSPEAK_TRUSTED_PROXIES` (loopback by default) sends `cf-ray`, `cf-connecting-ip` or `cdn-loop` containing `cloudflare`. Trusted proxies without `X-Forwarded-For` / `X-Real-IP` fall back to `CF-Connecting-IP`; untrusted client-injected headers are always ignored.

## cloudflared & coturn Deployment Notes {#_2-cloudflared-coturn-deployment-notes}

### cloudflared Setup

1. Create a tunnel in the Cloudflare dashboard, copy `deploy/cloudflared/config.yml.example` to `config.yml` and point `service` to `http://127.0.0.1:3040`.
2. Run `cloudflared tunnel --config config.yml run` on the host (or `deploy/cloudflared/docker-compose.yml` in host mode on Linux).
3. If `cloudflared` connects from a non-loopback address, add its IP/CIDR to `WEBSPEAK_TRUSTED_PROXIES`.

### coturn Fallback Setup

Using `deploy/coturn/`:

```bash
cp .env.example .env
openssl rand -hex 32   # put the same secret in TURN_SECRET and WEBSPEAK_TURN_REST_SECRET
docker compose --env-file .env up -d
```

- Set `TURN_EXTERNAL_IP` to the host's public IPv4 (or `PUBLIC/PRIVATE` behind 1:1 NAT, e.g. `203.0.113.10/10.0.0.5`).
- Allow `3478/UDP+TCP` (`turn:`) and `49160–49200/UDP` (relay range—**never overlap with WebSpeak's `40000–40099/UDP`**). Add TLS certs and `5349/TCP` only if using `turns:`.
- **Bare public IP + Tunnel**: point the web domain to Cloudflare Tunnel only; use bare-IP `40000–40099/UDP` for direct WebRTC and cleartext `turn:<IP>:3478?transport=udp` / `?transport=tcp` (or port `443/TCP` if 3478/TCP is blocked) with no DNS or certificate needed for media.
- The compose template denies loopback/private/link-local peer ranges to prevent abuse; if the gateway itself sits on a private IP, add a narrow `--allowed-peer-ip`.
- Verified from `werift` source: `parseIceServers` routes `turns:` via `TlsTransport` even when `iceUseTcp: false` (validate certificates and reachability on the target network).

## Complete Voice Environment Variables {#_3-complete-voice-environment-variables}

| Variable | Default | Purpose |
| --- | --- | --- |
| `WEBSPEAK_VOICE_INGRESS_MODE` | `auto` | `auto` / `direct-dns` / `cloudflare-tunnel` (console overrides) |
| `WEBSPEAK_VOICE_PROFILE` | `auto` | `auto` (unified `adaptive`), `adaptive`, or explicit rollback `legacy` |
| `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY` | `all` | Browser ICE policy; keep `all` so direct UDP is tried first (`relay` only if UDP is confirmed blocked) |
| `WEBSPEAK_VOICE_GATEWAY_ICE_TRANSPORT_POLICY` | `all` | Gateway `werift` policy; change to `relay` only if the gateway itself sits behind restrictive NAT |
| `WEBSPEAK_VOICE_ICE_SERVERS` | Empty | Static JSON array or comma-separated STUN URLs (max 8) |
| `WEBSPEAK_TURN_REST_URLS` | Empty | Comma-separated coturn `turn:` / `turns:` endpoints (max 8) |
| `WEBSPEAK_TURN_REST_SECRET` | Empty | Shared `static-auth-secret` matching coturn (at least 16 chars) |
| `WEBSPEAK_TURN_REST_TTL_SECONDS` | `21600` | Ephemeral HMAC-SHA1 credential TTL (`300–86400` s) |
| `WEBSPEAK_VOICE_OPUS_WS` | `1` | Allow WebCodecs 24 kbps Opus + FEC uplink in `adaptive` mode; set `0` to force PCM |
| `WEBSPEAK_VOICE_JITTER_MAX_MS` | `300` | Adaptive jitter buffer ceiling (`80–500 ms`) |
| `WEBSPEAK_VOICE_FRAME_MS` | `20` | Tick size (`20` or `40` ms) for legacy v3 batched fallback only (v4 is fixed at 20 ms) |
| `WEBSPEAK_VOICE_AUTO_RELAY_RETRY` | `1` | Set `0` to disable the automatic TURN `relay-only` retry after direct UDP fails |
| `WEBSPEAK_ASSUME_CLOUDFLARE` | Empty | Legacy alias: `1` maps to `WEBSPEAK_VOICE_INGRESS_MODE=cloudflare-tunnel` |

## Adaptive Compatibility Transports (v4 / v3 / v2 / legacy) {#_4-adaptive-compatibility-transports-v4-v3-v2-legacy}

When WebRTC is unavailable or negotiating, adaptive mode opens a dedicated compatibility audio socket `/ws/compat-audio`:

- **Dedicated socket & liveness**: authenticated via a short-lived one-time ticket from the control WebSocket; closed immediately once WebRTC takes over to avoid double audio. Reconnects with jittered exponential backoff (`1s → 2s → 4s → 8s`, capped at `10s`; terminal codes `4003/4004/4009` stop retries) and uses `25s` heartbeats + `10s` pong timeout (rebuilds only after two consecutive missed pongs).
- **v4 per-frame downlink (default)**: negotiated via `audioCaps` (`downlinkVersion: 4`), sending `[codec:u8][clientId:u16be][opus]` frames over `/ws/compat-audio`. The `AudioWorklet` renderer maintains per-speaker FIFOs (`48 ms` startup buffer, `180–300 ms` bounded backlog) with host-side Opus decoding (WebCodecs first, WASM fallback). `bufferResets` / `concealedFrames` stay `0`; `skippedFrames` / `lateFrames` reflect worklet drops/underruns.
- **v3 batched / v2 fallback**: merges multi-speaker ticks (`0xF3` header + `audioStartMs` clock anchor) using a 2 s / 100-sample `p95` jitter target (`60 + p95`, floor `80 ms`, fast ramp `+40 ms`, slow decay `-2 ms/2s`), linear-decay PLC (up to 3 frames) and a 12-frame decoder cap.
- **Opus uplink**: defaults to 24 kbps Opus (`packetlossperc=10`, `useinbandfec=true`) in `0x02 + Opus` / `0x01 + PCM` frames (backward-compatible with raw 1,920-byte PCM); falls back to PCM automatically without WebCodecs.
- **`legacy` profile**: restores the historical 80 ms fixed window (`clear()` + decoder rebuild on overflow), raw 1,920-byte PCM and 4-frame WebRTC mixer queue.

## End-to-End Verification Checklist {#_5-end-to-end-verification-checklist}

1. **Direct LAN/public UDP**: verify in `chrome://webrtc-internals` that the selected candidate pair is `host` or `srflx`, never `relay`.
2. **Cellular / UDP-blocked Wi-Fi**: confirm direct failure triggers the automatic TURN relay retry banner while compatibility audio continues uninterrupted, and the banner clears once `relay` connects.
3. **WebRTC failure recovery**: if an advertised WebRTC session fails, confirm the user remains in the TeamSpeak room with automatic compatibility audio fallback and a `WEBRTC_FAILED` reconnect button; clicking reconnect re-negotiates only WebRTC without reconnecting TeamSpeak.
4. **2–3 minute compatibility test**: verify `connected` reports `voiceProfile=adaptive` and `audioDownlinkVersions` includes `4` (or `3` on fallback); check `/ws/compat-audio` receives frames steadily with `bufferResets=0`, and verify `audio.opus` logs `active` or `pcm-fallback`.
5. **Default `auto` check**: both direct and tunneled ingress report `voiceProfile=adaptive`; only explicit `legacy` restores the 80 ms window.

## Rollback & Known Limitations {#_6-rollback-known-limitations}

- **Restore legacy timing**: select **Compatibility (`legacy`)** in Admin → Voice or set `WEBSPEAK_VOICE_PROFILE=legacy` (no frontend downgrade required).
- **Disable compatibility Opus**: toggle off in Admin → Voice or set `WEBSPEAK_VOICE_OPUS_WS=0`.
- **Cap jitter buffer**: lowering `WEBSPEAK_VOICE_JITTER_MAX_MS=80` reduces the adaptive ceiling without re-enabling legacy `clear()` decoder resets.
- **Disable TURN**: clear the TURN URL / remove secret in Admin or unset environment variables; **never leave `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=relay` permanently**, as it masks direct UDP issues.
- **Backward schema compatibility**: voice overrides live in the existing metadata table (SQLite schema 13); downgrading to `0.3.3` safely ignores the extra keys.
- **Known limits**: compatibility WebCodecs decoding and worklet scheduling assume a `48 kHz` AudioContext; validate Safari/Firefox WebCodecs Opus fallback and real coturn/cloudflared topologies in your target environment.

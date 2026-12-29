# WebRTC, Cloudflare Tunnel & TURN

WebSpeak provides two voice transports: the **WebRTC low-latency media path** (recommended; unlocks desktop accompaniment and mobile background calling) and the **adaptive compatibility WebSocket path** (automatic fallback).

This page explains how to configure direct UDP media behind reverse proxies, Cloudflare Tunnel and restrictive mobile networks. For the full environment variable matrix, adaptive v4/v3 internals, verification checklist and rollback steps, see [Cloudflare Tunnel & coturn Full Reference](/en/reference/cloudflare-tunnel-voice).

## Core Topology: Tunneled Signaling, Direct UDP Media, Fallback TURN

```mermaid
flowchart LR
  Browser["Visitor Browser"] -->|"HTTPS / WSS Web & Signaling"| Ingress["Reverse Proxy / Cloudflare Tunnel"]
  Ingress -->|"HTTP / WS :3040"| Gateway["WebSpeak Gateway"]
  Browser <-->|"1. Direct UDP First 40000-40099"| Gateway
  Browser <-.->|"2. Fallback Only When UDP Is Blocked"| TURN["External coturn (3478/UDP+TCP)"]
  TURN <-.->|"49160-49200/UDP"| Gateway
  Gateway <-->|"TeamSpeak UDP Voice"| TS["TeamSpeak 3/6 Server"]
```

Three design principles apply:

1. **Cloudflare Tunnel does not carry UDP**: keep your web domain behind Cloudflare Tunnel for HTTPS/WSS, and **never enter a Cloudflare-proxied hostname as the public media address**.
2. **Direct UDP first**: browsers exchange WebRTC media directly with the gateway's public IP over `40000–40099/UDP`, independent of CDN routing or certificates.
3. **TURN is fallback only**: keep `WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY=all` so direct UDP is tried first, falling back to TURN on cellular or UDP-blocked networks, and finally to adaptive compatibility WebSocket voice if neither succeeds.

## 1. Enable WebRTC Low-Latency Voice

1. Open `/admin` → **Servers → Advanced settings**.
2. While WebRTC is disabled, review the UDP port range (default `40000–40099`).
3. Allow the **entire UDP range** in your host firewall and cloud security group (keep identical external/internal port numbers when using static NAT forwarding).
4. Enable **WebRTC** and save—changes apply to new connections immediately.

::: tip Changing the Port Range
The UDP range locks while WebRTC is enabled. Disable WebRTC and save first, adjust the range and firewall rules, then re-enable WebRTC.
:::

## 2. Ingress Mode & Public Media Address

At the top of **Admin → Servers → Network**, select an **Ingress mode** (`voiceIngressMode` / `WEBSPEAK_VOICE_INGRESS_MODE`):

| Ingress Mode | Web & Signaling | WebRTC Media Candidate Behavior | Best For |
| --- | --- | --- | --- |
| **`Direct DNS` (`direct-dns`)** | Domain A/AAAA directly to gateway/proxy | Ignores injected `cf-*` headers; infers media address from `Origin` / `X-Forwarded-Host` / `Host` if left blank | Standard DNS setups pointing directly to the gateway |
| **`Cloudflare Tunnel` (`cloudflare-tunnel`)** | Proxied through `cloudflared` | **Never** uses Cloudflare edge `Host` for media; requires an explicit public IP or TURN | Sites published via Cloudflare Tunnel (including bare-IP media setups) |
| **`Auto` (`auto`, default)** | Automatic detection | Treats requests as tunneled only when a trusted proxy in `WEBSPEAK_TRUSTED_PROXIES` sends `cf-ray` / `cf-connecting-ip` / `cdn-loop: cloudflare` | Mixed or uncertain ingress setups |

Additional network fields:

- **Public media address**: directly UDP-reachable IP or hostname with no scheme, path or port (e.g., `203.0.113.10`). Always takes priority over header inference.
- **IPv6 candidates**: opt-in; collects IPv6 media candidates alongside IPv4 when host routing and firewall rules allow IPv6 UDP.
- **Voice STUN server**: optional IPv4-reachable UDP STUN URL (such as `stun:turn.teamspeak.com:3478`) shared by browser and gateway. STUN only discovers NAT mappings and does not relay audio.
- **Trusted proxies (`WEBSPEAK_TRUSTED_PROXIES`)**: loopback is trusted by default. Add the source IP/CIDR of any remote reverse proxy or `cloudflared` instance so real client IPs (`X-Forwarded-For` / `CF-Connecting-IP`) and tunnel detection work properly.

## 3. Bare Public IP Media + Cloudflare Tunnel

If your server has a public IP and you want HTTPS/WSS through Cloudflare Tunnel while keeping media independent of domain routing:

1. Point your Cloudflare Tunnel to `http://127.0.0.1:3040` (see templates in [deploy/cloudflared/](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/deploy/cloudflared)).
2. Set Ingress Mode to `Cloudflare Tunnel`, enter the bare public IP (e.g. `203.0.113.10`) in **Public media address**, and allow `40000–40099/UDP`.
3. Optionally deploy `coturn` on the same public IP using [deploy/coturn/](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/tree/master/deploy/coturn) with cleartext `turn:` URLs (no domain or TLS certificate needed):
   - `turn:203.0.113.10:3478?transport=udp`
   - `turn:203.0.113.10:3478?transport=tcp` (or change coturn's listening port to `443/TCP` if 3478/TCP is blocked)
   - Keep coturn's relay range (`49160–49200/UDP`) strictly separate from WebSpeak's WebRTC range (`40000–40099/UDP`).

## 4. Configuring TURN Fallback in `/admin`

Under **Admin → Servers → Voice**, configure TURN without restarting the gateway (saved console values take priority over environment variables):

- **TURN REST URLs**: comma-separated `turn:` / `turns:` endpoints
- **Shared secret**: matches coturn's `static-auth-secret` (encrypted with `master.key`; never sent back to browsers)
- **Credential TTL**: default `21600` seconds (short-lived HMAC-SHA1 credentials generated per session)

When direct UDP fails and TURN is configured, the browser performs one automatic `relay-only` retry (~3 seconds later) while compatibility audio keeps playing. If neither direct UDP nor TURN yields a media path, the session reports `NO_MEDIA_PATH` and remains on the compatibility transport.

## 5. Adaptive Audio & Compatibility Tuning

Under **Admin → Servers → Voice**:

- **Voice profile**: defaults to `Auto` (unified `adaptive` timing, dedicated compatibility audio socket, audio-clock anchor, p95 jitter target and PLC packet-loss concealment). `Legacy` is retained solely as an explicit rollback to the older 80 ms window.
- **Adaptive Opus**: enabled by default. Browsers with WebCodecs `AudioEncoder` use **24 kbps Opus + FEC** on the compatibility path and fall back to PCM automatically if unavailable (`WEBSPEAK_VOICE_OPUS_WS=0` forces PCM).
- **Adaptive jitter ceiling**: `80–500 ms` tuning range for adaptive buffer targeting.
- **Automatic TURN retry**: toggles the automatic relay fallback retry after direct UDP fails (on by default).

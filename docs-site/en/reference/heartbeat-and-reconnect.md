# Heartbeats, timeouts and reconnection

WebRTC audio can continue during a brief WebSocket interruption. Compare heartbeats, media activity and close codes to see when the gateway retains a session and when the browser reconnects.

[HEARTBEAT_AND_RECONNECT.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/HEARTBEAT_AND_RECONNECT.md)

## Three Liveness Layers

| Layer | Signal | Owner | Failure It Catches |
| --- | --- | --- | --- |
| **Protocol** | WebSocket `ping` / `pong` every `30 s` | Gateway (`voice-bridge.ts`) | Dead TCP or reverse-proxy path |
| **Application** | Browser `clientPing` every `20 s`, answered with `commandCompleted` | Browser + Gateway | Intermediary swallows `pong` while data frames still pass |
| **Media** | WebRTC RTP counters & compatibility PCM ingress timestamps | Media path | Proves the call is still actively exchanging audio |

A missing `pong` alone no longer tears down a session: recent inbound frames or active media uplink keep the session alive in grace.

## Gateway Heartbeat & Grace Policy

- `HEARTBEAT_INTERVAL_MS = 30_000`, `MAX_MISSED_HEARTBEATS = 2`: initial timeout evaluation occurs after three ticks (~`90 s` since the last inbound frame).
- `HEARTBEAT_UPLINK_GRACE_MS = 15_000`: media or WebSocket uplink within the last `15 s` counts as alive, bridging ICE rebinds, encoder hiccups and sparse-RTP silence.
- **No total grace cap**: as long as media uplink stays inside the `15 s` window, the session remains in grace regardless of how long the control plane stays silent. Once uplink itself stops for `> 15 s`, the gateway tears down the session with `heartbeat-timeout`.
- `MAX_HEARTBEAT_GRACE_MS = 180_000`: any positive value enables grace; setting `0` restores the legacy "two missed pings then terminate" rule.
- Any inbound WebSocket message (audio frame, command, `clientPing`) or `pong` clears `missedHeartbeats`, `isAlive` and the grace marker.
- Uplink age uses the newer of `audio.ingressLastAt` and `webrtcIngressRtpLastAt` (or compatibility ingress only without WebRTC).
- Grace never bypasses the `100`-session admission ceiling or identity leases; teardown always frees both.

## Browser Close-Code Classification & Backoff

Owned by `web/src/voice/gateway-reconnect.ts`:

| Close Signal / Code | Action | Browser Behavior |
| --- | --- | --- |
| Reason `teamSpeak-kicked`, `teamSpeak-connect-failed`, `admin-terminated`, `session-replaced` | **terminal** | No auto-reconnect; retain error & manual retry |
| `1008`, `4001`, `4002`, `4003`, `4004`, `4006` | **terminal** | No auto-reconnect; sets `reconnectFailed = true` after an established session |
| `4005` (identity in use) | **identity-in-use** | Up to **3 retries** at ~`2.5 s`, then terminal |
| `1000` without terminal reason, `1005`, `1006`, `1011`, `1015` | **reconnect** | Bounded backoff keeping server, channel and nickname |
| Any other non-terminal code (including unmapped `4xxx`) | **reconnect** | Bounded backoff converging to terminal when budget exhausts |
| Deliberate `disconnect()` | **none** | Handlers detached before close; never reconnects |

### Backoff Schedule & Join-Ticket Errors

- **Schedule**: `1 s → 2 s → 4 s → 8 s → 15 s` cap, with `±20%` jitter applied **before** capping (so `15 s` is a hard ceiling), up to **10 attempts**. A successful `connected` resets the budget.
- **Ticket request errors**:
  - Transport errors retry automatically: `REQUEST_FAILED`, `REQUEST_TIMEOUT`, `VOICE_GATEWAY_UNAVAILABLE`, `CONNECTION_FAILED`.
  - Policy/configuration rejections terminate immediately and show manual retry: `ORIGIN_REJECTED`, `NOT_INITIALIZED`, `RATE_LIMITED`, `INVITE_INVALID`, `TARGET_NOT_ALLOWED`, `HOST_NOT_FOUND`, `INVALID_NICKNAME`, etc.
  - Interrupted invitation sessions require a manual retry using the original invite (single-use tickets are never replayed automatically).

## Foreground Recovery (`visibilitychange` / `pageshow`)

Connected foreground probes debounce to one per `3 s`; hiding the page invalidates older probes:

1. **Hidden / `pagehide`**: sends best-effort `clientPing { visibility: "hidden" }` so gateway logs record page visibility.
2. **Visible during backoff**: fires the pending retry immediately (unless budget exhausted); if TeamSpeak is recovering on an open socket, probes it and lets the gateway finish.
3. **Visible, connected, socket not `OPEN`**: forces immediate reconnect.
4. **Visible, connected, socket `OPEN`**: sends `clientPing { visibility: "visible" }` with a **`4 s` deadline**; timeout forces reconnect to recover OS-frozen half-open sockets.

## Diagnostics & Gateway Logs

- **Client trace events**: `gateway.socket` (`connecting`/`open`/`closed`), `gateway.close`, `gateway.connection.failed`, `gateway.reconnect` (`scheduled`/`attempting`/`restored`/`failed`/`forced`), `gateway.probe` (`sent`/`ok`/`timeout`), `teamspeak.session`, `teamspeak.reconnect`.
- **Gateway log fields**: `WebSocket heartbeat missed`, `heartbeat grace`, `heartbeat timed out`, `WebSocket closed`, `Client session torn down` — logging `uplinkAgeMs`, `graceMs`, `missedHeartbeats`, `clientVisibility`, `transport`, `lastClientActivityAt`, `ingressLastAt`, `webrtcIngressRtpLastAt`, `webrtcIngressRtpMaxGapMs`.

```bash
docker logs webspeak-webspeak-1 2>&1 | grep -E "heartbeat grace|heartbeat timed out|Client session torn down"
```

Typical grace-to-timeout sequence:

```text
WebSocket heartbeat missed         uplinkAgeMs=412     clientVisibility="hidden"
WebSocket heartbeat grace: media uplink active  uplinkAgeMs=8  graceMs=0
WebSocket heartbeat timed out      uplinkAgeMs=64000  graceMs=240000  graceExpired=false
Client session torn down  reason=heartbeat-timeout  uplinkAgeMs=64004
```

## Focused Verification Suites

```bash
node --import tsx --test src/shared/client-commands.test.ts src/server/voice-bridge.integration.test.ts
node --import tsx --test src/server/voice-bridge.test.ts
node --import tsx --test web/src/voice/gateway-reconnect.test.ts
node --import tsx --test web/test/voice-session.test.mjs
```

Manual checks: stay in a full-screen game 3–5 minutes (expect `heartbeat grace`, no reconnect); block pings `> 180 s` while speaking (stays open), then stop uplink `> 15 s` (tears down once and reconnects in ~`1 s`); normal quit or admin kick must never auto-reconnect.

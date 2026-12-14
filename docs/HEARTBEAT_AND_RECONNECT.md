# Heartbeats, grace and browser reconnection

This document describes how a WebSpeak browser session stays alive, how the
gateway decides that it is dead, and what the browser does when the gateway
connection breaks. It covers the `heartbeat-timeout` incident where the WSS
control plane stopped answering pings while WebRTC media kept flowing.

## Three liveness layers

| Layer | Signal | Owner | Failure it catches |
| --- | --- | --- | --- |
| Protocol | WebSocket `ping` / `pong` every 30 s | gateway (`voice-bridge.ts`) | dead TCP/proxy path |
| Application | `clientPing` every 20 s, answered with `commandCompleted` | browser + gateway | pong swallowed by an intermediary while data frames still pass |
| Media | WebRTC RTP counters / compatibility PCM frames | media path | proves the session is still exchanging audio |

The gateway tracks all three. A missing pong no longer means "session dead" on
its own: recent inbound traffic or recent media uplink keeps the session in a
grace period.

## Gateway heartbeat policy

- `HEARTBEAT_INTERVAL_MS = 30_000`, `MAX_MISSED_HEARTBEATS = 2`: the first
  timeout decision is still three ticks, i.e. about 90 s after the last
  **inbound frame** (a pong or any data message such as `clientPing`).
- `HEARTBEAT_UPLINK_GRACE_MS = 15_000`: media or WebSocket uplink within the
  last 15 s counts as alive. The window covers one ICE rebind, an encoder stall
  or a sparse-RTP silence stretch without reaping a call that can still be
  heard.
- Grace has no time cap: while the media uplink stays within the 15 s window,
  the session stays in grace no matter how long the control plane has been
  silent. Once the uplink itself stops for more than 15 s, the session is torn
  down with `heartbeat-timeout`.
- `MAX_HEARTBEAT_GRACE_MS = 180_000`: a positive value no longer caps the
  grace; it only keeps the grace enabled.
- Any inbound WebSocket message (audio frame, command, `clientPing`) clears
  `missedHeartbeats`, `isAlive` and the grace marker. A `pong` does the same.
- Uplink age is the age of the **most recent** of `audio.ingressLastAt` and
  `webrtcIngressRtpLastAt`; without WebRTC only the compatibility ingress
  timestamp is used.
- Setting `MAX_HEARTBEAT_GRACE_MS = 0` restores the old "two missed pings then
  terminate" behavior without touching the rest of the policy.

Because every inbound frame counts, the grace path is only reachable while
inbound traffic has actually stopped. A client that keeps sending `clientPing`
over a live socket is alive by definition, so the media gate does not bound
it. The 15 s uplink gate bounds a silent control plane, not a chattering
healthy one.

Grace never bypasses the 100-session admission limit or the identity lease:
teardown still removes the entry and releases the lease.

## Browser close-code actions

`web/src/voice/gateway-reconnect.ts` owns the classification and the backoff
schedule.

| Close signal | Action | Browser behavior |
| --- | --- | --- |
| reason `teamSpeak-kicked`, `teamSpeak-connect-failed`, `admin-terminated`, `session-replaced` | terminal | no reconnect, keep error and manual retry |
| `1008`, `4001`, `4002`, `4003`, `4004`, `4006` | terminal | no reconnect, `reconnectFailed = true` after an established session |
| `4005` | identity-in-use | up to 3 retries at ~2.5 s, then terminal |
| `1000` without a terminal reason, `1005`, `1006`, `1011`, `1015` | reconnect | bounded backoff, same server/channel/nickname |
| any other code not in the terminal table, including unmapped `4xxx` | reconnect | bounded backoff; the budget converges on a terminal state |
| deliberate `disconnect()` | none | handlers are detached before the socket closes |

Backoff is 1 s, 2 s, 4 s, 8 s, then 15 s capped, with ±20 % jitter applied
**before** the cap so 15 s is a real ceiling including the spread, for at most
10 attempts. A successful `connected` resets the budget.

A failed ticket request is classified separately: only transport-level codes
(`REQUEST_FAILED`, `REQUEST_TIMEOUT`, `VOICE_GATEWAY_UNAVAILABLE`,
`CONNECTION_FAILED`) are retried. Policy and configuration answers —
`ORIGIN_REJECTED`, `NOT_INITIALIZED`, `RATE_LIMITED`, `INVITE_INVALID`,
`TARGET_NOT_ALLOWED`, `HOST_NOT_FOUND`, `INVALID_NICKNAME`, … — end the
automatic flow immediately and leave the manual retry button, because every
retry would get the same answer. An interrupted invite session requires a manual retry with the original
invite. The gateway checks it again and may return `INVITE_INVALID`. The form
target may be unrelated and cannot substitute for the invitation.

## Foreground recovery

`visibilitychange` and `pageshow` run a foreground check. Connected probes are
debounced to one per 3 s. Hiding the page invalidates older probes. An
attempt that already owns the socket is never restarted by a foreground event.

- Hidden: send one `clientPing { visibility: "hidden" }` so gateway logs know
  the page state at the next failure. `pagehide` sends the same best-effort
  ping, because a frozen or discarded page may never emit `visibilitychange`.
- Visible during gateway backoff: run the pending attempt immediately.
  An exhausted budget requires manual retry. If TeamSpeak is reconnecting on
  a live socket, probe that socket and let the gateway finish its recovery.
- Visible, connected but socket not `OPEN`: force a reconnect.
- Visible, connected: `clientPing { visibility: "visible" }` with a 4 s
  deadline. A timeout forces a reconnect, which covers sockets that stayed
  `OPEN` but stopped delivering traffic while the OS froze the page.

Automatic attempts reuse the original join parameters but never replay the
single-use invite ticket.

## Diagnostics

Client session trace events: `gateway.socket` (`connecting` / `open` /
`closed`, the latter with `visibility`), `gateway.close` (`action`, `code`,
`established`), `gateway.connection.failed` (`code`, `reconnect`),
`gateway.reconnect` (`scheduled` / `attempting` / `restored` / `failed` /
`forced`), `gateway.probe` (`sent` / `ok` / `timeout`), `teamspeak.session`
and `teamspeak.reconnect`.

Gateway `WebSocket heartbeat missed`, `heartbeat grace`, `heartbeat timed
out`, `WebSocket closed` and `Client session torn down` lines include
`uplinkAgeMs`, `graceMs` (age of `heartbeatGraceStartedAt`), `missedHeartbeats`,
`clientVisibility`, `transport` (`webrtc` / `websocket`, derived from the
transport that carried the most recent uplink frame), `lastClientActivityAt`,
`ingressLastAt`, `webrtcIngressRtpLastAt` and `webrtcIngressRtpMaxGapMs`.

Typical incident trace:

```text
WebSocket heartbeat missed         uplinkAgeMs=412     clientVisibility="hidden"
WebSocket heartbeat grace: media uplink active  uplinkAgeMs=8  graceMs=0
WebSocket heartbeat timed out      uplinkAgeMs=64000  graceMs=240000  graceExpired=false
Client session torn down  reason=heartbeat-timeout  uplinkAgeMs=64004
```

`heartbeat grace` followed by normal traffic means the fix worked. `heartbeat
timed out` with `uplinkAgeMs` above the 15 s gate means the media uplink itself
stopped, so the session really was dead even though the control plane was the
first thing to go; `graceMs` can be arbitrarily large because the grace has no
time cap. `heartbeat timed out` with a small `uplinkAgeMs` only happens when
the grace is disabled (`MAX_HEARTBEAT_GRACE_MS = 0`, `graceExpired=true`).

## Verification

Focused suites (no build, no full `verify`):

```powershell
node --import tsx --test src/shared/client-commands.test.ts src/server/voice-bridge.integration.test.ts
node --import tsx --test src/server/voice-bridge.test.ts
node --import tsx --test web/src/voice/gateway-reconnect.test.ts
node --import tsx --test web/test/voice-session.test.mjs
```

Manual checks:

1. Join a call with WebRTC, switch to a full-screen game for 3–5 minutes.
   Expect `heartbeat grace` instead of teardown, and no reconnect on return.
2. Block pings for longer than 180 s while media keeps flowing: the session
   stays open in `heartbeat grace` — blocked pings alone must not tear it
   down. Then stop the media uplink too: after more than 15 s of uplink
   silence the session is torn down once, the browser reconnects within
   about 1 s and returns to the same channel.
3. Quit normally: no reconnect, no banner.
4. Kick the client from the admin page: no reconnect, clear terminal error.
5. Lock a phone for 10 minutes: on return, either a successful probe or an
   immediate reconnect.

Gateway logs:

```powershell
docker logs webspeak-webspeak-1 2>&1 | Select-String "heartbeat grace|heartbeat timed out|Client session torn down"
```

## Related documents

- `docs/CLOUDFLARE_TUNNEL_VOICE.md` — why WSS and WebRTC can fail independently.
- `src/server/reconnect-policy.ts` — TeamSpeak transport reconnect, unchanged by
  this work.

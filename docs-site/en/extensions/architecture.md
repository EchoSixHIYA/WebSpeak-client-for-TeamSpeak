# System Architecture

WebSpeak separates the **browser client** from a **self-hosted Node.js voice gateway**: every connected browser session owns an independent TeamSpeak client inside the gateway, sharing a strictly typed contract with clean separation between control signaling and realtime media.

## High-Level Topology

```mermaid
flowchart LR
  Browser["Visitor Browser / Vue 3 SPA<br/>(GTCRN / RNNoise / AGC / Skins / Plugins)"] -->|"1. POST /api/join-ticket"| Http["WebSpeak HTTP / HTTPS (:3040)<br/>Static SPA · /admin · Skins · Tickets"]
  Browser <-->|"2. WSS /ws/voice<br/>JSON Control · Chat · Screen Signaling · Compat Audio"| Bridge["VoiceBridge & SessionManager<br/>(Up to 100 Concurrent Sessions)"]
  Browser <-->|"3. Optional WebRTC UDP 40000-40099<br/>Low-Latency Voice & Accompaniment"| Werift["werift WebRTC Mixer & Opus"]
  Browser <-.->|"4. Optional Separate HTTPS Origin (:3042)"| PluginRT["Plugin Runtime<br/>Isolated Origin + Optional Node Workers"]

  subgraph Gateway["WebSpeak Node.js Gateway (Node 22.12+)"]
    Http --> DB[("SQLite webspeak.db + master.key")]
    Bridge <--> Werift
    Bridge <--> Adapter["TS Client Adapter<br/>(@honeybbq/teamspeak)"]
    Http -.->|"Optional /admin/ts-admin"| TSAdmin["QueryClient<br/>(WebQuery / SSH / TCP)"]
  end

  Adapter <-->|"Standard TS Client Protocol UDP"| TS["TeamSpeak 3 / 6 Server"]
  TSAdmin -.->|"Optional Management Link"| TS
```

## Connection & Control Handshake

1. **One-time join ticket**: the browser sends `POST /api/join-ticket`. The gateway enforces the active access policy (fixed server, open-target SSRF guards or invitation links) and returns a short-lived single-use ticket (15-second browser deadline).
2. **Session admission**: the browser connects to `/ws/voice` with that ticket. The bridge enforces the 100-session limit, acquires any required identity lease and creates a dedicated TeamSpeak client.
3. **Text vs. binary framing**: WebSocket text frames carry JSON commands, directory/channel events, WebRTC offers/answers and screen-sharing signaling; binary frames (`isBinary`) carry compatibility audio.
4. **Subscribe before connecting**: TeamSpeak event listeners are registered prior to handshake so initial directory snapshots and live membership events are reconciled by `DirectorySynchronizer`—**no WebQuery or API key is required**.

## Module Boundaries

| Location | Responsibility |
| --- | --- |
| `src/index.ts` | Gateway boot, SQLite, master key, admin service, graceful shutdown and `WEBSPEAK_MODE=relay` entrypoint |
| `src/server/server.ts` | HTTP/HTTPS listener, public config, skin serving, join tickets, `/admin` routes and static Vue bundle |
| `src/server/voice-bridge.ts` | `/ws/voice` lifecycle, admission control, reconnection orchestration and transport assembly |
| `src/server/ts-client.ts` & `teamspeak-adapter.ts` | `@honeybbq/teamspeak` integration, TS3/TS6 negotiation, identity, chat, voice and bounded avatar fetches |
| `src/server/webrtc-audio.ts` & `session-audio.ts` | `werift` WebRTC mixing, Opus codecs, exclusive WebRTC/WebSocket routing, whispers and bounded egress |
| `src/server/screen-share-coordinator.ts` | Server/channel-scoped screen-sharing membership, viewer relay orchestration, SFU fallback and signaling |
| `src/admin/`, `src/security/`, `src/persistence/` | Admin auth/sessions, CSRF & origin checks, IPv6/private-target guards, SQLite persistence and encrypted secrets |
| `src/relay.ts` & `acceleration-relay.ts` | Standalone distributed relay node and ingress ticket delegation |
| `web/src/voice/` & `web/src/composables/` | Mic capture & GTCRN/RNNoise/AGC worklets, WebRTC/compat playback, background calling, screen share and room state |
| `web/src/skins/` & `src/plugins/` | `.wskin` parser & bounded Wasm interpreter; `.wplugin` isolated-origin runtime & host RPC bridge |

## Security Boundaries

- **Encrypted secret storage**: admin hashes, TS Query credentials, TURN secrets, relay tokens and private plugin configs are encrypted with `master.key` in `webspeak.db`; admin APIs never return plaintext secrets.
- **Admin protection**: write operations enforce authenticated sessions, origin validation, session-bound CSRF tokens and audit logging; password changes revoke existing sessions.
- **Open-target SSRF defense**: open mode rejects loopback and private IPv4/IPv6 targets and applies proxy-aware rate limiting via `WEBSPEAK_TRUSTED_PROXIES`.
- **Extension isolation**:
  - Skins (`.wskin`) execute only allowlisted declarative components and bounded Wasm—**skin JavaScript is never executed**, and `/admin/**` is never themed by skins.
  - Functional plugins (`.wplugin`) load in an isolated-origin iframe separate from main-site DOM and cookies; optional Node backends run in child processes and require explicit administrator code review and trust.

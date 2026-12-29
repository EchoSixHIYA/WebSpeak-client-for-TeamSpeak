# Screen Sharing, Viewer Relay & SFU

WebSpeak supports screen and window-audio sharing both **between browsers** and **with native TeamSpeak 6 clients**. Starting in `v0.3.7`, screen sharing includes adaptive quality downscaling, default-on viewer relay and automatic gateway SFU fallback.

## Three-Tier Delivery Architecture

```mermaid
flowchart TD
  Pub["Publisher (Browser / Native TS6)"] -->|"1. Direct P2P First (up to 2 direct viewers)"| V1["Direct Viewers A / B"]
  V1 -->|"2. Automatic Viewer Relay (each serves up to 2 peers)"| V2["Additional Viewers C / D / E / F"]
  Pub -.->|"3. Automatic Fallback When Peer Paths Fail"| SFU["WebSpeak Gateway SFU (up to 8 subscribers)"]
  SFU -.-> V3["Restricted-Network Viewers"]
```

::: info Transport Separation
- Screen sharing establishes its **own WebRTC peer connections**, separate from voice—a working voice WebRTC connection does not guarantee direct screen media connectivity.
- During direct P2P and viewer-relay sessions, the gateway only handles authentication, room share state and SDP/ICE signaling without touching video frames.
- Only **Gateway SFU fallback** routes screen media through the WebSpeak server and consumes server outbound bandwidth.
:::

## Capture Quality, Codecs & Automatic Downscaling

Configure capture options in the sharing dialog:

- **Default profile**: requests **`1080p @ 60 FPS`** with motion priority and adaptive video bitrate.
- **Resolution presets**: Source, `720p`, `1080p`, `1440p` and `4K`.
- **Preferred codec**: `Auto`, `H.264`, `VP8` or `AV1`. Native **TeamSpeak 6** receivers prefer `VP8` for maximum compatibility.
- **System / tab audio**: check the browser's audio-sharing checkbox when picking a window or tab (defaults to a `128 kbps` cap).
- **Live telemetry & fullscreen**: the player displays the active route (Direct / Relay / SFU), live FPS and viewer count, supports fullscreen viewing and automatically releases decoders when hidden or switched away.
- **Automatic downscaling**: if two consecutive ~2-second encoding windows indicate overload, the current share steps down at most once (`60 → 30 FPS`, or lower resolution at lower frame rates) without asking you to pick the window again or altering saved defaults.

## Viewer Relay (Enabled by Default)

To avoid saturating a publisher's home uplink in crowded rooms, **viewer relay is on by default** starting in `v0.3.7`:

- Once a direct viewer receives video, it automatically becomes eligible to assist. After two direct connections are active, additional viewers can pull through a viewer relay.
- Each relaying viewer uses its upload bandwidth to serve **up to 2 other viewers** in the same channel.
- **Single-hop only**: relayed viewers never re-relay to additional hops.
- **User control**: the **people button** in the player shows how many peers you are serving and lets you toggle relay off or on at any time; your browser remembers the preference. If a relay disconnects or opts out, affected viewers automatically switch to other available routes.

## Automatic Gateway SFU Fallback

When WebRTC is enabled on the gateway with a reachable media path (public media address or TURN), **gateway SFU fallback activates automatically** whenever peer paths fail:

- **Capacity**: accepts one `VP8 / Opus` publication and fans it out to **up to 8 subscribers**, with a process-wide ceiling of **24 SFU endpoints** (publishers + subscribers).
- **Bandwidth & visibility**: when SFU fallback engages, the gateway has access to the forwarded media stream and uses server outbound bandwidth.
- **Opting out**: set `WEBSPEAK_SCREEN_SFU=0` and restart the gateway to disable SFU fallback independently while keeping direct P2P and external TURN intact.

## External ICE / TURN Servers for Screen Sharing

By default, screen sharing uses TeamSpeak's public STUN service to discover public candidates (STUN does not relay media). To supply your own external TURN servers instead of relying on gateway SFU fallback, set `WEBSPEAK_SCREEN_SHARE_ICE_SERVERS` to a JSON array before starting WebSpeak:

```json
[
  {"urls": "stun:turn.teamspeak.com:3478"},
  {
    "urls": "turns:turn.example.com:5349",
    "username": "<username>",
    "credential": "<credential>"
  }
]
```

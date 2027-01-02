# Share a screen with sound

## Try it with someone in your channel {#share}

1. Open the room over HTTPS on a desktop. Open sharing settings on your own member card, choose a quality preset and start sharing.
2. Choose a tab, window or display in the browser picker. Enable audio in the picker before confirming. If there is no audio option, try a browser tab that supports audio capture.
3. Ask someone in the same channel to open your live stream and adjust **Share volume**. If they hear your voice but not the video, check that slider and the captured source.

Leaving fullscreen or switching tabs can keep the stream playing. Select **Exit viewer** to disconnect from the stream.

## How browsers deliver the stream {#routes}

The first two viewers normally connect directly. Subsequent viewers prefer an available helper. If none qualifies, the gateway still tries a direct connection. **Two is the threshold for looking for helpers, not a limit on direct viewers.** Native TeamSpeak 6 streams negotiate separately.

```mermaid
flowchart TD
  Pub["Publisher"] -->|P2P| V1["Direct viewer"]
  V1 -->|Relay| V2["Relayed viewer"]
  Pub -.->|"Peer routes fail"| SFU["WebSpeak SFU"]
  SFU -.-> V3["Other viewers"]
```

::: info Transport Separation
- Screen sharing establishes its **own WebRTC peer connections**, separate from voice—a working voice WebRTC connection does not guarantee direct screen media connectivity.
- During direct P2P and viewer-relay sessions, the gateway only handles authentication, room share state and SDP/ICE signaling without touching video frames.
- Only **Gateway SFU fallback** routes screen media through the WebSpeak server and consumes server outbound bandwidth.
:::

## Capture Quality, Codecs & Automatic Downscaling {#quality}

- **Default profile**: requests **`1080p @ 60 FPS`** with motion priority and adaptive video bitrate.
- **Resolution presets**: Source, `720p`, `1080p`, `1440p` and `4K`.
- **Preferred codec**: `Auto`, `H.264`, `VP8` or `AV1`. Native **TeamSpeak 6** receivers prefer `VP8` for maximum compatibility.
- **System / tab audio**: check the browser's audio-sharing checkbox when picking a window or tab (defaults to a `128 kbps` cap).

Select capture settings before sharing. During a share, open **Share settings** next to the share button or at the top right of the preview. Change these three controls and select **Apply to current share**. The selected window stays open.

- **Bitrate limit**. Auto removes the manual cap. A fixed value caps the sending rate, which may be lower in practice.
- **On a slow connection**. Prioritize resolution for text or frame rate for fast motion, or balance both.
- **Auto-reduce on encoder overload**. Turn it off, limit only rates above 30 FPS to 30 FPS, or allow one step down. The last option reduces frame rate first. At 30 FPS or below it lowers resolution instead.

Applying restores the starting resolution and frame rate limits. The browser can still adjust output to bandwidth and device load. Changing tabs keeps playback active. **Exit viewer** or **Stop watching** in Lite stops reception and relaying while the voice call continues.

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

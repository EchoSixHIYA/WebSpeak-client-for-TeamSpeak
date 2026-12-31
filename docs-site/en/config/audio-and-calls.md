# Audio settings and call recovery

Start with noise suppression if listeners hear background noise. Check automatic gain control (AGC) if your volume varies. If sound drops only when you lock the screen or switch apps, check background calling and reconnection.

## Microphone Signal Chain

```text
getUserMedia (EC=on, AGC=off, NS=mode-exclusive)
  → MediaStreamSource
  → [Neural modes] BiquadFilter (80 Hz high-pass, Q=0.707)
  → [Neural modes] GTCRN / RNNoise (AudioWorklet, 48 kHz)
  → mic-agc-worklet (adaptive digital gain targeting -20 dBFS)
  ├→ MediaStreamDestination (WebRTC sender + level meter)
  └→ GainNode (manual input volume) → mic-capture-worklet (20 ms compat PCM)
```

## Four-Mode Microphone Denoising (GTCRN / RNNoise) {#_1-four-mode-microphone-denoising-gtcrn-rnnoise}

| Mode | Model & Footprint | Frame & Added Latency | Notes |
| --- | --- | --- | --- |
| **GTCRN (Default, Strong)** | 23.7K params, `gtcrn.wasm` ≈ 197 KB (≈ 116 KB gzip) | 768 samples ≈ `16 ms` @48 kHz | ICASSP 2024 lightweight neural denoiser; higher quality than RNNoise at similar footprint |
| **RNNoise (Light)** | ≈ 85 KB (≈ 157 KB SIMD) | 480 samples ≈ `10 ms` @48 kHz | Great for lower-power devices and fallback |
| **Browser APM (Standard)** | Built into browser | Browser-managed | Uses `noiseSuppression: true` |
| **Off** | — | `0 ms` | Unprocessed capture |

Key behaviors:

- **Mutually exclusive**: neural modes disable browser noise suppression to prevent double-processing distortion, and prepend an `80 Hz` high-pass filter to remove fan and desk rumble.
- **Preloaded fallback**: both neural engines require `AudioWorklet` and a `48 kHz` AudioContext. Models preload **before** requesting microphone access so failures fall back smoothly to browser denoising without triggering a second permission prompt; audio settings always display the **actual active engine and fallback reason**.
- **Raw vs. Denoised A/B mic test**: records one 5-second sample and exposes both the dry input and the denoised + AGC track side by side.
- **Reverse-proxy CSP note**: if your proxy injects a strict `Content-Security-Policy`, allow `wasm-unsafe-eval` and `worker-src 'self' blob:`.

Full technical parameters & manual verification: [Microphone noise suppression and gain control](/en/reference/microphone-processing).

## Automatic Microphone Gain (AGC) {#_2-automatic-microphone-gain-agc}

Enabled by default since `v0.3.6` via an independent `mic-agc-worklet` (toggleable in audio settings), equalizing each speaker's uplink loudness to roughly **`-20 dBFS`**:

- **Zero added frame latency**: processes inside each 128-sample render quantum with no lookahead buffer; transients are caught by a soft-knee limiter capped at `-3 dBFS`.
- **Noise-floor aware**: spectral flatness identifies noise-like windows and caps boost against a `-50 dBFS` noise ceiling, decaying smoothly during pauses so room hiss is not amplified.
- **Respects manual trim**: sits ahead of your manual input volume slider (`0%` remains fully silent).
- **Fault tolerant**: if the worklet fails to load or errors at runtime, AGC is bypassed cleanly while preserving denoising and voice transmission.

Full gain algorithm & latency budget: [Microphone noise suppression and gain control](/en/reference/microphone-processing).

## Background & Lock-Screen Calling {#_3-background-lock-screen-calling}

Enabled automatically since `v0.3.4` (requires WebRTC; no manual toggle) with tailored handling for desktop vs. mobile:

- **Minimized desktop browsers**: keep the full foreground processing chain running (GTCRN/RNNoise, AGC, input gain and VOX stay active). Upon returning to the foreground, a health check compares RTP and capture counters and degrades to the raw microphone for the remainder of that call only if the processing graph genuinely stalled. Desktop settings also offer **Keep accompaniment while minimized** (off by default).
- **Mobile browsers, PWAs & shells**: when hidden or locked, seamlessly switch the existing WebRTC sender via `replaceTrack` to the raw microphone track (bypassing suspended Web Audio graphs) and restore processing once the foreground AudioContext resumes. Switching never re-prompts permissions, never unmutes the user and avoids triggering automatic TeamSpeak "away" states that drop voice.

::: info Diagnostics Export
Background capture still depends on browser and OS power-saving policies; WebSpeak never uses fake silent audio hacks. To troubleshoot issues, return to the foreground (without refreshing) and export **Audio & background call diagnostics** from the Voice Status panel—exports contain counters and lifecycle events only, never audio or chat text.
:::

Full details: [Background and lock screen calls](/en/reference/background-calls).

## Three-Layer Heartbeats & Browser Reconnection {#_4-three-layer-heartbeats-browser-reconnection}

WebSpeak combines three liveness signals so temporary WebSocket control-plane stalls do not kill active WebRTC voice calls:

| Layer | Signal | What It Protects Against |
| --- | --- | --- |
| **Protocol** | Gateway WebSocket `ping` / `pong` every `30 s` | Dead TCP connections or dropped proxy hops |
| **Application** | Browser `clientPing` every `20 s`, plus a `4 s` foreground probe on resume | Intermediaries swallowing `pong` frames or OS-frozen tabs |
| **Media** | WebRTC RTP / compatibility PCM uplink within the last `15 s` | Keeps active calls alive in grace while audio is still flowing |

On unexpected gateway disconnects, the browser retries with bounded jittered exponential backoff (`1s → 2s → 4s → 8s → 15s`, up to 10 attempts), preserving the server, channel, nickname and invite target. Terminal close signals—manual disconnect, `teamSpeak-kicked`, admin termination or configuration/policy rejections—stop retries immediately.

Complete close-code matrix, foreground probes & gateway log fields: [Heartbeats, timeouts and reconnection](/en/reference/heartbeat-and-reconnect).

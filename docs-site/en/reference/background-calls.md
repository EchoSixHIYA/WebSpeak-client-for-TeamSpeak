# Background and lock screen calls

Locking the screen, switching apps and minimizing a window can affect microphone capture. Check the behavior for your device before exporting a diagnostic trace.

[EXPERIMENTAL_BACKGROUND_CALLS.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/EXPERIMENTAL_BACKGROUND_CALLS.md)

Enabled automatically since `v0.3.4` with no separate switch (legacy `backgroundCallEnabled` is ignored). Requires **WebRTC**; compatibility WebSocket audio relies on JavaScript and Web Audio and cannot guarantee mobile background capture.

## Mobile Browsers, PWAs & Native Shells {#_1-mobile-browsers-pwas-native-shells}

Applies to mobile browsers, PWAs, Capacitor / Android WebView and `127.0.0.1:3040` loopback shells:

- **Foreground**: runs your chosen denoising (Browser / RNNoise / GTCRN), AGC, input gain, VOX and accompaniment mixing.
- **Background / Lock Screen**: uses `RTCRtpSender.replaceTrack` to switch the active WebRTC sender seamlessly onto the raw `getUserMedia` microphone track, bypassing suspended Web Audio graphs.
- **Return to Foreground**: waits until the processing `AudioContext` is running again before switching back; if resume is blocked, stays on the raw track rather than cutting audio. Stale resume callbacks cannot override a newer background state.
- **Mute & Permission Integrity**: manual mute and `0%` input volume suppress the raw track too. Transitions never re-request permissions, never unmute the user and never rebuild the WebRTC peer.
- **No Automatic TeamSpeak "Away"**: keeps the session online while backgrounded so TeamSpeak does not drop voice packets (explicit manual away still works).
- **Playback Isolation**: incoming voice plays through native `<audio srcObject>` without waiting for capture `AudioContext` recovery.

## Minimized Desktop Browsers (`v0.3.5+`) {#_2-minimized-desktop-browsers-v0-3-5}

Desktop browsers (Windows / macOS / Linux desktop UAs) **keep the full foreground processing chain running** while minimized or in hidden tabs (denoising, AGC, input gain, meter and VOX stay active without `replaceTrack` round-trips):

- **Measurement basis**: automated Windows tests on Chrome 158 and Edge 158 across 58 s hidden confirmed 1:1 `AudioContext` clock advancement, exact `seconds × 48000` GTCRN worklet frames and continuous outbound RTP growth—the audio rendering thread is unaffected by main-thread timer throttling. macOS and Linux desktops share this implementation.
- **Fail-safe platform classification**: purely client-side; shell markers win first, then UA / `maxTouchPoints` (iPadOS desktop UA classifies as mobile). Missing or unknown signals default to the safer mobile raw-track path.
- **Foreground health check & per-call degradation**: on returning to the foreground, compares RTP and capture baselines; only definite stalls (`AudioContext` clock halted or processed track ended) degrade the current call to the raw track with a one-time notice (in-memory only, resets on reload).
- **Keep accompaniment while minimized (desktop-only setting, off by default)**: when off, stops sending accompaniment while hidden while retaining capture/mixer nodes and resuming on return; when on, continues transmitting accompaniment while minimized.

## System Media Controls & Lifecycle {#_3-system-media-controls-lifecycle}

- Declares `Audio Session` `play-and-record` before microphone acquisition where supported and syncs microphone active state.
- With `Media Session` controls: **Pause** mutes both microphone and output playback; **Play** restores output only (explicit mic action is required to unmute); **Stop / Hang up** disconnects and releases capture.
- `replaceTrack` calls are serialized to the latest visibility intent; disconnect or capture replacement retires stale requests.
- **No keep-alive hacks**: WebSpeak never plays silent audio loops, fakes playback, polls to re-open the mic or auto-unmutes to bypass OS power saving. Android preview APKs do not yet include a native foreground audio service and still require independent lock-screen validation.

## Diagnostics Export & Real-Device Testing {#_4-diagnostics-export-real-device-testing}

When reproducing background capture drops or unlock failures:

1. Return to the foreground **without refreshing or leaving the room**.
2. Open **Voice Status** in the top bar and click **Export audio & background call diagnostics**.
3. Exports contain only in-memory telemetry (track state, visibility lifecycle, Media Session actions, `call.input` route switches, `teamspeak.away.request`, RTP and capture energy counters): 2 minutes of high-frequency samples and 20 minutes of lifecycle events (max `240` entries), **never audio recordings or chat text**.

Real-device validation should use a second independent TeamSpeak client to monitor two-way audio across foreground, app-switch and `1 / 5 / 15 minute` lock-screen intervals, plus mute, `0%` input, Bluetooth switches, phone calls, permission revocation and mic release on disconnect.

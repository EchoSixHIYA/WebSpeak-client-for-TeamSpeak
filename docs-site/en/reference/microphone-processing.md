# Microphone noise suppression and gain control

The browser processes microphone audio before sending it. Learn how noise suppression modes are selected, when they fall back and how automatic gain control (AGC) affects volume and latency.

[MICROPHONE_DENOISE.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/MICROPHONE_DENOISE.md) · [MICROPHONE_AGC.md](https://github.com/EchoSixHIYA/WebSpeak-client-for-TeamSpeak/blob/master/docs/MICROPHONE_AGC.md)

## Unified Signal Chain

```text
getUserMedia (EC=on, AGC=off, NS=mode-exclusive)
  → MediaStreamSource
  → [Neural modes] BiquadFilter (highpass, 80 Hz, Q=0.707)
  → [Neural modes] GTCRN / RNNoise (AudioWorklet, 48 kHz)
  → mic-agc-worklet (128-sample quantum, 10 ms control window, -20 dBFS target)
  ├→ MediaStreamDestination (WebRTC sender + level meter)
  └→ GainNode (manual input volume) → mic-capture-worklet (20 ms compat PCM)
```

- **Mutually exclusive**: neural modes disable browser noise suppression to avoid double-processing distortion, and add an `80 Hz` high-pass filter for fan and desk rumble.
- **No wet/dry blend or extra noise gate**: GTCRN has no attenuation cap API (dry alignment would require an exact 768-sample delay), and existing VOX already owns gating.
- **AGC placement**: sits before the WebRTC/compat split and before manual `inputVolume` (`0%` stays silent). `dryStream` taps ahead of high-pass/denoising/AGC so the mic test's "Raw" take is untouched while "Processed" includes both denoising and AGC (excluding manual trim and accompaniment).

## Four-Mode Microphone Denoising & Fallback {#_1-four-mode-microphone-denoising-fallback}

| Engine | Model & Size | Frame & Added Latency | Notes |
| --- | --- | --- | --- |
| **GTCRN (Default, Strong)** | 23.7K params, `gtcrn.wasm` ≈ 197 KB (≈ 116 KB gzip) | 768 samples ≈ `16 ms` @48 kHz | ICASSP 2024, MIT; higher quality than RNNoise at similar footprint |
| **RNNoise (Light)** | 85 KB (≈ 157 KB SIMD) | 480 samples ≈ `10 ms` @48 kHz | Low-power fallback option |
| **Browser APM (Standard)** | Browser built-in | Browser-managed | `noiseSuppression: true` (~12 dB in Chrome) |
| **Off** | — | `0 ms` | Unprocessed capture |

### Preload Fallback Matrix

Neural models preload **before** `getUserMedia` so failures fall back smoothly without a second permission prompt, reporting the actual active engine and reason in audio settings:

| Condition | Active Engine | Fallback Code | Behavior |
| --- | --- | --- | --- |
| No `AudioWorklet` | `browser` | `no-worklet` | Falls back to browser APM |
| `AudioContext` not `48 kHz` | `browser` | `sample-rate` | Both neural engines target 48 kHz |
| WASM / worklet preload failed | `browser` | `load-failed` | Mic remains usable via browser APM |
| Preload succeeded but node init failed | `off` | `load-failed` | Skips model for current call; retries on reconnect |
| Browser/OS ignores `noiseSuppression:false` | Selected mode | Overlap warning | Common when OS audio enhancements bundle AEC/NS/AGC |

## Client-Side AGC Specification (WebRTC AGC2-Inspired) {#_2-client-side-agc-specification-webrtc-agc2-inspired}

`mic-agc-worklet` equalizes each speaker's 10 ms short-term RMS to roughly **`-20 dBFS`** at the sender (enabled by default, toggleable in audio settings) with zero protocol or receiver changes:

| Stage | Rules & Parameters |
| --- | --- |
| **Control window** | ~`10 ms` aligned to 128-sample quanta: 512 samples (`10.67 ms`) at 48 / 44.1 kHz, 1024 at 96 kHz, 128 at 8 kHz |
| **Noise floor** | Updated only on silence (`≤ -80 dBFS`) or spectral flatness `≥ 0.35`; floor clamped at `-84 dBFS`; 5-second minimum statistics (immediate first-cycle convergence; instant drop, 0.5-weighted rise) |
| **Target gain** | `clamp(-20 - rmsDb, -12, +30)` dB (up to `+30 dB` boost for quiet mics, `-12 dB` cut for loud shouts) |
| **Noise ceiling** | Boost capped at `max(0, -50 - noiseFloorDb)` dB so noisy rooms never amplify background hiss |
| **Voice confidence** | Requires `> 6 dB` above noise floor for **3 consecutive windows** before boosting, rejecting single clicks |
| **Rates & hangover** | Rise `12 dB/s`, drop `60 dB/s` (catches shouts in tens of ms, converges normal speech in 2–3 s); ~`320 ms` hangover after speech, then decays positive boost to `0 dB` at ~`16 dB/s` |
| **Peak guard & soft knee** | Current 128-sample block peaks exceeding `-3 dBFS` clamp target to `ceiling / peak`; attack `(1-t)^8`, release capped at `120 dB/s` per sample; `tanh` soft knee above `0.6 × ceiling` guarantees output `< -3 dBFS` |

### Latency Budget

| Component | Added Latency |
| --- | --- |
| AGC worklet | **`0` frames** (processed in-quantum without lookahead) |
| AGC control window | `10.67 ms` updates gain rate only, adds zero audio delay |
| Peak limiter | `0` samples (current block + soft knee) |
| GTCRN / RNNoise | `16 ms` / `10 ms` (neural modes only) |
| Compat PCM / WebRTC | Existing `20 ms` aggregation / mixer tick unchanged |

### Fault Tolerance & Notes

- Missing `AudioWorklet`, module load failures or processor errors cleanly bypass AGC while keeping denoising and manual gain intact.
- Designed for speech; continuous music played into a microphone may pump slightly—disable AGC when sharing acoustic instruments via mic.
- Mobile background raw-track switching bypasses both denoising and AGC and restores the toggle upon returning to the foreground.

## Architectural References {#_3-architectural-references}

| Project | Adopted Concepts / Trade-Offs |
| --- | --- |
| **WebRTC AGC2 / APM** | 10 ms windows, minimum-statistics noise floor, `-50 dBFS` cap, consecutive speech confidence, 80 Hz high-pass and per-sample soft knee |
| **Jitsi Meet / Element Call** | Off-main-thread AudioWorklets, `@sapphi-red/web-noise-suppressor` lifecycle and mutual exclusion with browser NS |
| **Mumble / OBS Studio** | Engine selection + loopback A/B testing, RNNoise light tier and separation of denoising from noise gating |
| **WorkAdventure / DeepFilterNet3** | Dual engines & 48 kHz contract; DFN3 deferred due to ~11 MB size and 30–71 ms latency |
| **LiveKit / Krisp** | Commercial licensing/size unsuitable for self-hosting |

## Deployment & Manual Verification Checklist {#_4-deployment-manual-verification-checklist}

- **Static assets**: `gtcrn-*.wasm` and `workletProcessor-*.js` ship inside `web/dist/assets`; `mic-agc-worklet.js` ships in `web/public`. No extra environment variables required.
- **Reverse-proxy CSP**: if injecting a strict `Content-Security-Policy`, allow `wasm-unsafe-eval` and `worker-src 'self' blob:`.
- **Manual checks**:
  1. Audio settings report the actual active engine (`GTCRN`) and live switching across all 4 modes never interrupts the call.
  2. Dual-track 5-second mic test shows `≥ 12 dB` steady-noise attenuation with `≤ 3 dB` speech variation and no clipped word onsets.
  3. Blocking `gtcrn.wasm` falls back to browser denoising with a working mic.
  4. Near-mic vs. far-mic speakers converge noticeably in loudness with AGC enabled and without false VOX triggers.

/**
 * Optional Opus uplink for the PCM-over-WebSocket fallback path.
 *
 * The browser already has a microphone AudioWorklet that produces 48 kHz
 * mono Float32 samples. WebCodecs encodes the same 20 ms frames that the PCM
 * path would have sent, usually at 24 kbps with loss-based tiers up to 32 kbps. Safari and
 * older browsers do not expose an audio AudioEncoder, so the caller keeps the
 * PCM path and this module simply reports itself inactive.
 */

import { VOICE_FRAME_SAMPLES, VOICE_MAX_OPUS_FRAME_BYTES, VOICE_OPUS_TAG } from "../../../src/shared/voice-audio.js";

interface AudioEncoderLike {
  readonly state: "unconfigured" | "configured" | "closed";
  readonly encodeQueueSize: number;
  ondequeue?: ((event: Event) => void) | null;
  configure(config: AudioEncoderConfig): void;
  encode(data: AudioData): void;
  reset(): void;
  close(): void;
}

interface OpusUplinkOptions {
  /** Space for tagged packets when the encoder produces the first live frame. */
  availableBytes?(): number;
  /** Return false when the socket is closed or above its outbound budget. */
  send(frame: Uint8Array): boolean;
  onDrop(): void;
  onFallback(reason: string): void;
  createEncoder?: (output: (chunk: EncodedAudioChunk) => void, error: (error: DOMException) => void) => AudioEncoderLike;
  createAudioData?: (frame: Float32Array, timestampUs: number) => AudioData;
}

const FRAME_DURATION_US = 20_000;
const MAX_ENCODE_QUEUE = 4;
// A complete VOX pre-roll can arrive in one synchronous burst. Keep the
// encoded queue small and retain the remaining PCM in a bounded local queue
// until output callbacks make room.
const MAX_PENDING_ENCODE_FRAMES = 24;

export type OpusUplinkProfileLevel = "good" | "medium" | "high";

export interface OpusUplinkNetworkHints {
  /** Downlink/uplink packet loss percentage reported by network telemetry. */
  packetLossPct?: number | null;
  /** Round-trip time in milliseconds; carried for future tuning but tiers are loss-driven. */
  rttMs?: number | null;
}

export interface OpusUplinkProfile {
  readonly level: OpusUplinkProfileLevel;
  readonly bitrate: number;
  readonly packetlossperc: number;
}

const OPUS_PROFILES: Record<OpusUplinkProfileLevel, OpusUplinkProfile> = {
  good: { level: "good", bitrate: 24_000, packetlossperc: 10 },
  medium: { level: "medium", bitrate: 28_000, packetlossperc: 20 },
  high: { level: "high", bitrate: 32_000, packetlossperc: 30 },
};

/**
 * Resolve the uplink Opus profile from network hints.
 * - missing/invalid or <= 2% loss keeps the original default profile exactly;
 * - (2%, 8%] raises FEC redundancy and bitrate moderately;
 * - > 8% uses the most resilient profile.
 * In-band FEC is always enabled and DTX is always disabled.
 */
export function resolveOpusUplinkProfile(hints?: OpusUplinkNetworkHints | null): OpusUplinkProfile {
  const raw = hints?.packetLossPct;
  const loss = typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw <= 100 ? raw : null;
  if (loss === null || loss <= 2) return OPUS_PROFILES.good;
  if (loss <= 8) return OPUS_PROFILES.medium;
  return OPUS_PROFILES.high;
}

function buildOpusConfig(profile: OpusUplinkProfile): AudioEncoderConfig {
  return {
    codec: "opus",
    sampleRate: 48_000,
    numberOfChannels: 1,
    bitrate: profile.bitrate,
    opus: {
      frameDuration: FRAME_DURATION_US,
      complexity: 5,
      packetlossperc: profile.packetlossperc,
      useinbandfec: true,
      usedtx: false,
    },
  };
}

export function createOpusUplink(options: OpusUplinkOptions) {
  let encoder: AudioEncoderLike | null = null;
  let active = false;
  let closed = false;
  let lifecycle = 0;
  let timestampUs = 0;
  let pending = new Float32Array(VOICE_FRAME_SAMPLES);
  let pendingLength = 0;
  let encodingPending = false;
  let opening: { historyCount: number; frames: Uint8Array[] } | null = null;
  // The encoder is only ever configured at `init` or `resetStream` boundaries.
  // Hints received mid-utterance only update `pendingProfile`; the active
  // encoder stays untouched until the next stream boundary so speech is never
  // interrupted by a mid-frame reconfigure/reset.
  let appliedProfile: OpusUplinkProfile = OPUS_PROFILES.good;
  let pendingProfile: OpusUplinkProfile = OPUS_PROFILES.good;

  function setNetworkHints(hints?: OpusUplinkNetworkHints | null): void {
    pendingProfile = resolveOpusUplinkProfile(hints);
  }

  function emit(frame: Uint8Array): void {
    if (!active || closed) return;
    if (opening) {
      const { frames, historyCount } = opening;
      if (frames.length < historyCount) {
        frames.push(frame);
        return;
      }
      opening = null;
      // Opus packets vary in size, and the socket can fill while WebCodecs
      // drains. Reserve the live packet first, then send the newest contiguous
      // suffix of history in playback order. Never queue stale audio for retry.
      let remaining = (options.availableBytes?.() ?? Infinity) - frame.byteLength;
      let first = frames.length;
      while (first > 0 && frames[first - 1]!.byteLength <= remaining) {
        first--;
        remaining -= frames[first]!.byteLength;
      }
      for (let i = 0; i < first; i++) options.onDrop();
      for (let i = first; i < frames.length; i++) {
        if (!options.send(frames[i]!)) options.onDrop();
      }
    }
    if (!options.send(frame)) options.onDrop();
  }

  function handleOutput(chunk: EncodedAudioChunk): void {
    try {
      if (!active || closed || chunk.byteLength <= 0) return;
      if (chunk.byteLength > VOICE_MAX_OPUS_FRAME_BYTES) {
        options.onFallback("OPUS_FRAME_TOO_LARGE");
        deactivate();
        return;
      }
      const frame = new Uint8Array(1 + chunk.byteLength);
      frame[0] = VOICE_OPUS_TAG;
      chunk.copyTo(frame.subarray(1));
      emit(frame);
    } catch (error) {
      options.onFallback(error instanceof Error ? error.message : "OPUS_OUTPUT_FAILED");
      deactivate();
    } finally {
      // WebCodecs drains asynchronously. Refill its small queue whenever an
      // output arrives so a buffered VOX pre-roll is encoded in order.
      if (active && !closed) encodePending();
    }
  }

  function handleError(error: DOMException): void {
    if (!active) return;
    options.onFallback(error?.name || "OPUS_ENCODER_ERROR");
    deactivate();
  }

  function deactivate(): void {
    lifecycle++;
    active = false;
    opening = null;
    try { encoder?.close(); } catch { /* already closed */ }
    encoder = null;
    pendingLength = 0;
  }

  async function init(): Promise<boolean> {
    if (closed) return false;
    deactivate();
    const attempt = lifecycle;
    const factory = options.createEncoder;
    const Encoder = factory ? null : (globalThis as unknown as { AudioEncoder?: typeof AudioEncoder }).AudioEncoder;
    if (!factory && !Encoder) return false;
    try {
      // Capture the profile once before awaiting support so a hint that lands
      // mid-await cannot make the support check and configure() disagree.
      const profile = pendingProfile;
      if (!factory && Encoder?.isConfigSupported) {
        const support = await Encoder.isConfigSupported(buildOpusConfig(profile));
        if (!support.supported) return false;
      }
      if (closed || attempt !== lifecycle) return false;
      const output = (chunk: EncodedAudioChunk) => { if (attempt === lifecycle) handleOutput(chunk); };
      const error = (reason: DOMException) => { if (attempt === lifecycle) handleError(reason); };
      const next = factory ? factory(output, error) : new Encoder!({ output, error });
      encoder = next; // Own the candidate even if configure throws.
      next.configure(buildOpusConfig(profile));
      if ("ondequeue" in next) {
        next.ondequeue = () => { if (attempt === lifecycle) encodePending(); };
      }
      appliedProfile = profile;
      active = true;
      timestampUs = 0;
      pendingLength = 0;
      return true;
    } catch (error) {
      if (closed || attempt !== lifecycle) return false;
      options.onFallback(error instanceof Error ? error.message : "OPUS_CONFIG_UNSUPPORTED");
      deactivate();
      return false;
    }
  }

  function encodePending(): void {
    if (encodingPending || !encoder || !active || pendingLength < VOICE_FRAME_SAMPLES) return;
    encodingPending = true;
    try {
      while (active && encoder && pendingLength >= VOICE_FRAME_SAMPLES
        && encoder.encodeQueueSize < MAX_ENCODE_QUEUE) {
        const frame = pending.slice(0, VOICE_FRAME_SAMPLES);
        pending.copyWithin(0, VOICE_FRAME_SAMPLES, pendingLength);
        pendingLength -= VOICE_FRAME_SAMPLES;
        try {
          const audioData = options.createAudioData
            ? options.createAudioData(frame, timestampUs)
            : new AudioData({
              format: "f32-planar",
              sampleRate: 48_000,
              numberOfFrames: VOICE_FRAME_SAMPLES,
              numberOfChannels: 1,
              timestamp: timestampUs,
              data: frame.buffer as ArrayBuffer,
            });
          try {
            encoder.encode(audioData);
            timestampUs += FRAME_DURATION_US;
          } finally {
            audioData.close?.();
          }
        } catch (error) {
          options.onFallback(error instanceof Error ? error.message : "OPUS_ENCODE_FAILED");
          deactivate();
          return;
        }
      }
    } finally {
      encodingPending = false;
    }
  }

  function push(samples: Float32Array): boolean {
    if (!active || closed || !samples.length) return active;
    const maxPendingSamples = MAX_PENDING_ENCODE_FRAMES * VOICE_FRAME_SAMPLES;
    let offset = 0;
    while (offset < samples.length) {
      // The encoder may have made room before this capture callback arrived.
      // Drain buffered PCM first, before deciding that its oldest frame is stale.
      encodePending();
      if (!active) return false;
      if (pendingLength === maxPendingSamples) {
        pending.copyWithin(0, VOICE_FRAME_SAMPLES, pendingLength);
        pendingLength -= VOICE_FRAME_SAMPLES;
        options.onDrop();
      }
      const copy = Math.min(maxPendingSamples - pendingLength, samples.length - offset);
      const requiredLength = pendingLength + copy;
      if (pending.length < requiredLength) {
        const capacity = Math.min(maxPendingSamples, Math.max(requiredLength, pending.length * 2));
        const expanded = new Float32Array(capacity);
        expanded.set(pending.subarray(0, pendingLength));
        pending = expanded;
      }
      pending.set(samples.subarray(offset, offset + copy), pendingLength);
      pendingLength = requiredLength;
      offset += copy;
      encodePending();
    }
    return active;
  }

  /** Begin a stream, optionally followed by pre-roll and the triggering samples. */
  function resetStream(preRollSamples = 0): void {
    pendingLength = 0;
    timestampUs = 0;
    // Capture callbacks need not align to 20 ms. A packet straddling the
    // boundary already contains live speech, so only whole frames are history.
    const historyCount = Math.min(MAX_PENDING_ENCODE_FRAMES, Math.floor(preRollSamples / VOICE_FRAME_SAMPLES));
    opening = active && historyCount > 0 ? { historyCount, frames: [] } : null;
    try {
      // WebCodecs reset clears configuration as well as pending output, so the
      // boundary always re-applies the latest pending profile (default when the
      // network is healthy again). Mid-utterance hints never reach this path.
      const profile = pendingProfile;
      encoder?.reset();
      encoder?.configure(buildOpusConfig(profile));
      if (encoder) appliedProfile = profile;
    } catch (error) {
      options.onFallback(error instanceof Error ? error.message : "OPUS_RESET_FAILED");
      deactivate();
    }
  }

  function close(): void {
    closed = true;
    deactivate();
  }

  function disable(): void {
    deactivate();
  }

  return {
    init,
    push,
    resetStream,
    setNetworkHints,
    close,
    disable,
    get active() { return active; },
    get profile(): OpusUplinkProfile { return appliedProfile; },
  };
}

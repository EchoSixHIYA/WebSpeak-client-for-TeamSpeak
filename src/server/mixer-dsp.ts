/** Soft-knee limiter knee ratio relative to 16-bit full scale. */
export const AUDIO_LIMITER_KNEE = 0.8;
export const AUDIO_LIMITER_FULL_SCALE = 32_768;
/** Largest integer magnitude that passes through the limiter untouched. */
export const AUDIO_LIMITER_KNEE_SAMPLE = Math.floor(AUDIO_LIMITER_KNEE * AUDIO_LIMITER_FULL_SCALE);
const AUDIO_LIMITER_HEADROOM = 1 - AUDIO_LIMITER_KNEE;
const AUDIO_LIMITER_MAX_SAMPLE = 32_767;

/**
 * Map an Int32 mixer accumulator sample to int16.
 *
 * Levels at or below the knee are returned unchanged (bit-exact). Above the
 * knee a smooth monotonic exponential curve compresses the signal towards full
 * scale instead of producing a flat-topped hard-clipped waveform.
 */
export function softLimitSample(sample: number): number {
  if (!Number.isFinite(sample)) return 0;
  const magnitude = Math.abs(sample);
  if (magnitude <= AUDIO_LIMITER_KNEE_SAMPLE) return sample;
  const normalized = magnitude / AUDIO_LIMITER_FULL_SCALE;
  const compressed = AUDIO_LIMITER_KNEE
    + AUDIO_LIMITER_HEADROOM * (1 - Math.exp(-(normalized - AUDIO_LIMITER_KNEE) / AUDIO_LIMITER_HEADROOM));
  const limited = Math.min(AUDIO_LIMITER_MAX_SAMPLE, Math.round(compressed * AUDIO_LIMITER_FULL_SCALE));
  return sample < 0 ? -limited : limited;
}

export interface IngressRtpSequenceCounters {
  packetsLost: number;
  outOfOrder: number;
  duplicates: number;
}

const RTP_SEQUENCE_MODULUS = 0x1_0000;
const RTP_SEQUENCE_HALF = 0x8000;
const RTP_SEQUENCE_RESET_JUMP = 30_000;

/**
 * Lightweight read-only RTP sequence accounting for an ingress WebRTC audio
 * track. It never alters packet forwarding; callers decide what to do with
 * `observe()` returning true for a duplicate.
 */
export class IngressRtpSequenceTracker {
  private lastSequence: number | null = null;
  readonly counters: IngressRtpSequenceCounters = { packetsLost: 0, outOfOrder: 0, duplicates: 0 };

  /** Observe one packet sequence number. Returns true for an exact duplicate. */
  observe(sequenceNumber: number): boolean {
    if (!Number.isInteger(sequenceNumber)) return false;
    const sequence = sequenceNumber & 0xffff;
    if (this.lastSequence === null) {
      this.lastSequence = sequence;
      return false;
    }
    const delta = (sequence - this.lastSequence) & 0xffff;
    if (delta === 0) {
      this.counters.duplicates++;
      return true;
    }
    if (delta < RTP_SEQUENCE_HALF) {
      // Forward progress, including the 65535 -> 0 wrap-around.
      if (delta > 1) this.counters.packetsLost += delta - 1;
      this.lastSequence = sequence;
      return false;
    }
    const backwardJump = RTP_SEQUENCE_MODULUS - delta;
    if (backwardJump > RTP_SEQUENCE_RESET_JUMP) {
      // Far too large for mere reordering: a fresh SSRC/sequence baseline.
      this.lastSequence = sequence;
      return false;
    }
    // Small backward jump: a late/reordered packet. Do not count it as loss.
    this.counters.outOfOrder++;
    return false;
  }
}
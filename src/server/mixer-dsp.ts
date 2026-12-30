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

const RTP_SEQUENCE_HALF = 0x8000;
const RTP_SEQUENCE_RESET_JUMP = 30_000;
const HISTORY_SIZE = 128;
const MISSING = -1;
const RECEIVED = 1;

/** Track one microphone SSRC at a time. Keep cumulative session counters. */
export class IngressRtpSequenceTracker {
  private ssrc?: number;
  private lastSequence: number | null = null;
  // Ring slots start at zero (unknown). A missing slot can be filled once.
  private readonly history = new Int8Array(HISTORY_SIZE);
  readonly counters: IngressRtpSequenceCounters = { packetsLost: 0, outOfOrder: 0, duplicates: 0 };

  /** Return true if this Opus packet has already arrived. */
  observe(sequenceNumber: number, ssrc: number): boolean {
    if (!Number.isInteger(sequenceNumber)) return false;
    const sequence = sequenceNumber & 0xffff;
    const slot = sequence % HISTORY_SIZE;
    // Signed distance in the 16-bit sequence space (65535 -> 0 is +1).
    const delta = ((sequence - (this.lastSequence ?? sequence) + RTP_SEQUENCE_HALF) & 0xffff) - RTP_SEQUENCE_HALF;
    if (this.lastSequence === null || ssrc !== this.ssrc || Math.abs(delta) > RTP_SEQUENCE_RESET_JUMP) {
      // A source change or discontinuity starts a new sequence space.
      this.ssrc = ssrc;
      this.history.fill(0);
    } else if (delta > 0) {
      this.counters.packetsLost += delta - 1;
      // Bound the work even when a large sequence gap crosses 65535 -> 0.
      if (delta >= HISTORY_SIZE) {
        this.history.fill(MISSING);
      } else {
        for (let i = 1; i < delta; i++) this.history[(this.lastSequence + i) % HISTORY_SIZE] = MISSING;
      }
    } else {
      if (-delta < HISTORY_SIZE) {
        if (this.history[slot] === RECEIVED) {
          this.counters.duplicates++;
          return true;
        }
        if (this.history[slot] === MISSING) this.counters.packetsLost--;
        this.history[slot] = RECEIVED;
      }
      this.counters.outOfOrder++;
      return false;
    }
    this.lastSequence = sequence;
    this.history[slot] = RECEIVED;
    return false;
  }
}

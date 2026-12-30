/**
 * Pitch-based packet-loss concealment (PLC) for 48 kHz float PCM.
 *
 * The decoder-facing playback paths (the AudioWorklet host and the remote
 * fallback) call these pure functions when a sender sequence gap leaves one to
 * three missing 20 ms frames. The synthesizer estimates the speaker's pitch
 * period from the tail of the last decoded audio, extrapolates voiced tails
 * phase-continuously with a decaying envelope, and falls back to a softly
 * decaying deterministic noise bed for unvoiced or silent input.
 */

export const DEFAULT_CONCEALMENT_FRAME_SAMPLES = 960;
export const MAX_CONCEALMENT_FRAMES = 3;

/** Keep the concealment budget at 60 ms even when Opus packets vary in duration. */
export function maxConcealmentFrames(frameSamples: number): number {
  if (!Number.isFinite(frameSamples) || frameSamples <= 0) return 0;
  return Math.min(MAX_CONCEALMENT_FRAMES, Math.floor(
    MAX_CONCEALMENT_FRAMES * DEFAULT_CONCEALMENT_FRAME_SAMPLES / frameSamples,
  ));
}

// Pitch search range at 48 kHz: 600 samples = 80 Hz (low male voice),
// 50 samples = 960 Hz (high female/child voice).
const MIN_PITCH_LAG = 50;
const MAX_PITCH_LAG = 600;
// Overlap window below this is too short to trust a normalized correlation.
const MIN_ANALYSIS_WINDOW = 120;
// Normalized autocorrelation above which the tail is treated as voiced.
const VOICED_CORRELATION = 0.5;
// 3 ms seam ease at 48 kHz.
const SEAM_FADE_SAMPLES = 144;
// Only ease a real-to-synthetic seam that would otherwise click audibly.
const SEAM_BLEND_THRESHOLD = 0.02;
// Nominal envelope endpoint for the 1st, 2nd and 3rd concealed frame. Each
// frame ramps linearly from the previous endpoint (1.0 for the first frame) to
// its own, so both the waveform phase and the envelope stay continuous across
// frame boundaries.
const FRAME_ENVELOPE_END = [0.85, 0.65, 0.45] as const;
const SILENCE_RMS = 1e-5;
const MAX_ANALYSIS_WINDOW = 960;
const EMPTY_PCM = new Float32Array(0);

export interface PitchEstimate {
  /** Best pitch period in samples, or 0 when the tail is not periodic. */
  lag: number;
  /** Normalized autocorrelation at `lag`, in [-1, 1]. */
  correlation: number;
}

function clampSample(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value > 1) return 1;
  if (value < -1) return -1;
  return value;
}

function finiteHistory(source: Float32Array | null | undefined): Float32Array {
  if (!source || source.length === 0) return EMPTY_PCM;
  let clean = true;
  for (let index = 0; index < source.length; index += 1) {
    if (!Number.isFinite(source[index])) {
      clean = false;
      break;
    }
  }
  if (clean) return source;
  const copy = new Float32Array(source.length);
  for (let index = 0; index < source.length; index += 1) {
    const value = source[index];
    copy[index] = Number.isFinite(value) ? value : 0;
  }
  return copy;
}

/**
 * Estimate the pitch period of the tail of `history` with a normalized
 * autocorrelation over the 50..600 sample lag range (80 Hz .. 960 Hz).
 */
export function estimatePitchLag(history: Float32Array): PitchEstimate {
  const length = history.length;
  const maxLag = Math.min(MAX_PITCH_LAG, length - 64);
  if (maxLag < MIN_PITCH_LAG) return { lag: 0, correlation: 0 };
  const window = Math.min(MAX_ANALYSIS_WINDOW, Math.floor(length / 2), length - maxLag);
  if (window < MIN_ANALYSIS_WINDOW) return { lag: 0, correlation: 0 };
  const anchorStart = length - window;
  let anchorEnergy = 0;
  for (let index = 0; index < window; index += 1) {
    const sample = history[anchorStart + index];
    anchorEnergy += sample * sample;
  }
  if (anchorEnergy <= window * SILENCE_RMS * SILENCE_RMS) return { lag: 0, correlation: 0 };
  const correlations = new Float32Array(maxLag + 1);
  let bestLag = 0;
  let bestCorrelation = 0;
  for (let lag = MIN_PITCH_LAG; lag <= maxLag; lag += 1) {
    const candidateStart = anchorStart - lag;
    let dot = 0;
    let candidateEnergy = 0;
    for (let index = 0; index < window; index += 1) {
      const anchor = history[anchorStart + index];
      const candidate = history[candidateStart + index];
      dot += anchor * candidate;
      candidateEnergy += candidate * candidate;
    }
    const denominator = Math.sqrt(anchorEnergy * candidateEnergy);
    const correlation = denominator > 1e-12 ? dot / denominator : 0;
    correlations[lag] = correlation;
    if (correlation > bestCorrelation) {
      bestCorrelation = correlation;
      bestLag = lag;
    }
  }
  if (bestLag === 0 || bestCorrelation < VOICED_CORRELATION) return { lag: 0, correlation: 0 };
  // Correlation peaks again at every multiple of the true period. A short lag
  // can also reach a high correlation by accident (a 100 Hz voice scores ~0.79
  // already at lag 50 because the search range starts there), so only accept
  // the first local maximum that is nearly as strong as the global peak: this
  // skips short-lag edge artefacts and picks the shortest true period instead
  // of two or three periods.
  const threshold = bestCorrelation * 0.9;
  for (let lag = MIN_PITCH_LAG; lag <= bestLag; lag += 1) {
    const value = correlations[lag];
    if (value < threshold) continue;
    const previous = lag > MIN_PITCH_LAG ? correlations[lag - 1] : value;
    const next = lag < maxLag ? correlations[lag + 1] : value;
    if (value >= previous && value >= next) return { lag, correlation: value };
  }
  return { lag: bestLag, correlation: bestCorrelation };
}

function frameEnvelope(index: number, length: number, position: number): number {
  const endLevel = FRAME_ENVELOPE_END[index];
  const startLevel = index === 0 ? 1 : FRAME_ENVELOPE_END[index - 1];
  if (length <= 1) return endLevel;
  return startLevel + (endLevel - startLevel) * (position / (length - 1));
}

function seedFor(samples: Float32Array): number {
  let seed = 0x9e3779b9;
  const start = Math.max(0, samples.length - 64);
  for (let index = start; index < samples.length; index += 1) {
    seed = Math.imul(seed ^ Math.round(samples[index] * 32767), 0x85ebca6b);
    seed = (seed + 0x165667b1) | 0;
  }
  return seed >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Synthesize one concealed frame.
 *
 * `history` is the most recent real PCM tail (20-40 ms is ideal; a single
 * 20 ms frame is enough). `lostIndex` is the 0-based ordinal of this frame in
 * a run of consecutive lost frames: the envelope ramps 1.0 -> 0.85 -> 0.65 ->
 * 0.45 across ordinals 0..2. Ordinals >= 3 (beyond 60 ms) return a silent frame.
 * The output is always exactly `frameSamples` long, finite, clamped to [-1, 1].
 */
export function synthesizeConcealmentFrame(
  history: Float32Array | null | undefined,
  lostIndex: number,
  frameSamples = DEFAULT_CONCEALMENT_FRAME_SAMPLES,
): Float32Array {
  const length = Number.isFinite(frameSamples) && frameSamples > 0
    ? Math.max(1, Math.round(frameSamples))
    : Number.isFinite(frameSamples) ? 0 : DEFAULT_CONCEALMENT_FRAME_SAMPLES;
  const output = new Float32Array(length);
  if (length === 0) return output;
  const index = Number.isFinite(lostIndex) ? Math.max(0, Math.floor(lostIndex)) : 0;
  if (index >= MAX_CONCEALMENT_FRAMES) return output;

  const source = finiteHistory(history);
  if (source.length === 0) return output;

  const tailLength = Math.min(source.length, 480);
  let tailEnergy = 0;
  let lastSample = 0;
  for (let position = source.length - tailLength; position < source.length; position += 1) {
    const sample = source[position];
    tailEnergy += sample * sample;
    lastSample = sample;
  }
  const tailRms = Math.sqrt(tailEnergy / tailLength);
  if (tailRms < SILENCE_RMS) return output;

  const estimate = estimatePitchLag(source);
  const fade = Math.min(SEAM_FADE_SAMPLES, length);
  const seam = index === 0 ? clampSample(lastSample) : 0;

  if (estimate.correlation >= VOICED_CORRELATION
    && estimate.lag >= MIN_PITCH_LAG
    && source.length > estimate.lag) {
    const lag = estimate.lag;
    const periodStart = source.length - lag;
    const frameOffset = index * length;
    // The last estimated pitch period is looped with a continuous global
    // phase: sample i of frame k maps to (k * frameSamples + i) % lag. That
    // keeps every period wrap and every frame boundary phase-continuous, which
    // is the overlap-add identity for an exactly periodic source.
    let firstConcealed = 0;
    for (let position = 0; position < length; position += 1) {
      const value = source[periodStart + ((frameOffset + position) % lag)] * frameEnvelope(index, length, position);
      output[position] = clampSample(value);
      if (position === 0) firstConcealed = value;
    }
    if (index === 0 && fade > 1 && Math.abs(firstConcealed - seam) > SEAM_BLEND_THRESHOLD) {
      // The integer lag is only an approximation of the true period: start
      // strictly at the real last sample and ease to the synthesized waveform
      // over 3 ms so the seam never clicks (sample 0 included).
      output[0] = clampSample(seam);
      for (let position = 1; position < fade; position += 1) {
        const blend = position / (fade - 1);
        const raw = source[periodStart + (position % lag)] * frameEnvelope(index, length, position);
        output[position] = clampSample(seam * (1 - blend) + raw * blend);
      }
    }
    return output;
  }

  // Unvoiced (or too little history): a deterministic noise bed at the tail
  // level, faded in from the last real sample and decayed by the frame
  // envelope. Mix the lost-frame ordinal into the seed so consecutive frames
  // draw independent noise instead of repeating one block (which would sound
  // like a tonal buzz under the decaying envelope).
  const random = mulberry32((seedFor(source) ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0);
  const noiseGain = tailRms * 1.4;
  for (let position = 0; position < length; position += 1) {
    const envelope = frameEnvelope(index, length, position);
    const noise = (random() * 2 - 1) * noiseGain;
    let value = noise;
    if (index === 0 && position < fade && fade > 1) {
      const blend = position / fade;
      value = seam * (1 - blend) + noise * blend;
    }
    output[position] = clampSample(value * envelope);
  }
  return output;
}

/**
 * Synthesize `count` consecutive concealed frames for a lost burst.
 * Ordinals at or beyond MAX_CONCEALMENT_FRAMES are returned as silent frames.
 */
export function synthesizeConcealmentFrames(
  previousTailPcm: Float32Array | null | undefined,
  count: number,
  frameSamples = DEFAULT_CONCEALMENT_FRAME_SAMPLES,
): Float32Array[] {
  const total = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const frames: Float32Array[] = [];
  for (let index = 0; index < total; index += 1) {
    frames.push(synthesizeConcealmentFrame(previousTailPcm, index, frameSamples));
  }
  return frames;
}
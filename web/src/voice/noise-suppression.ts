export type NoiseSuppressionMode = "off" | "browser" | "rnnoise" | "gtcrn";
export type DenoiseEngine = NoiseSuppressionMode;
export type DenoiseFallback = "no-worklet" | "sample-rate" | "load-failed" | null;
export type StoredNoiseSuppressionLevel = "off" | "standard" | "strong";

export interface DenoisePlan {
  mode: NoiseSuppressionMode;
  engine: DenoiseEngine;
  /** Whether getUserMedia should ask the browser to denoise the raw track. */
  requestBrowserNs: boolean;
  /** Why the requested model could not run. Visible in audio settings. */
  fallback: DenoiseFallback;
}

export interface ResolveDenoisePlanOptions {
  mode: NoiseSuppressionMode;
  sampleRate: number;
  workletSupported: boolean;
}

export interface StoredNoiseSuppression {
  mode?: unknown;
  level?: unknown;
  enabled?: unknown;
}

/** Both neural engines are trained for 48 kHz contexts; resampling is not free. */
export const DENOISE_SAMPLE_RATE = 48_000;

export function isNoiseSuppressionMode(value: unknown): value is NoiseSuppressionMode {
  return value === "off" || value === "browser" || value === "rnnoise" || value === "gtcrn";
}

export function isNeuralDenoiseEngine(engine: DenoiseEngine): engine is "rnnoise" | "gtcrn" {
  return engine === "rnnoise" || engine === "gtcrn";
}

/** GTCRN uses 768-sample frames, RNNoise 480; both are one-frame delays. */
export function denoiseLatencyMs(engine: DenoiseEngine): number {
  if (engine === "gtcrn") return 16;
  if (engine === "rnnoise") return 10;
  return 0;
}

/**
 * Resolve a requested mode into the engine that can actually run.
 * Model-based engines are exclusive with the browser noise suppressor:
 * stacking the two damages speech before the model sees it.
 */
export function resolveDenoisePlan({ mode, sampleRate, workletSupported }: ResolveDenoisePlanOptions): DenoisePlan {
  const requested = isNoiseSuppressionMode(mode) ? mode : "gtcrn";
  if (requested === "off") return { mode: requested, engine: "off", requestBrowserNs: false, fallback: null };
  if (requested === "browser") return { mode: requested, engine: "browser", requestBrowserNs: true, fallback: null };
  if (!workletSupported) {
    return { mode: requested, engine: "browser", requestBrowserNs: true, fallback: "no-worklet" };
  }
  if (sampleRate !== DENOISE_SAMPLE_RATE) {
    return { mode: requested, engine: "browser", requestBrowserNs: true, fallback: "sample-rate" };
  }
  return { mode: requested, engine: requested, requestBrowserNs: false, fallback: null };
}

/**
 * Read a stored preference. New installs have `mode`; older ones only have
 * `level` (off/standard/strong) or the boolean `enabled`. A stored "strong"
 * migrates to GTCRN because that is the quality tier this build ships.
 */
export function migrateStoredNoiseSuppression(stored: StoredNoiseSuppression): NoiseSuppressionMode {
  if (isNoiseSuppressionMode(stored.mode)) return stored.mode;
  if (stored.level === "off" || stored.level === "standard" || stored.level === "strong") {
    return stored.level === "off" ? "off" : stored.level === "standard" ? "browser" : "gtcrn";
  }
  if (typeof stored.enabled === "boolean") return stored.enabled ? "gtcrn" : "off";
  return "gtcrn";
}

/** Mirror the new mode into the legacy three-value field for older builds. */
export function legacyNoiseSuppressionLevel(mode: NoiseSuppressionMode): StoredNoiseSuppressionLevel {
  if (mode === "off") return "off";
  if (mode === "browser") return "standard";
  return "strong";
}

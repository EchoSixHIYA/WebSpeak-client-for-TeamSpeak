import assert from "node:assert/strict";
import { test } from "node:test";
import {
  denoiseLatencyMs,
  legacyNoiseSuppressionLevel,
  migrateStoredNoiseSuppression,
  resolveDenoisePlan,
} from "./noise-suppression.js";

test("resolveDenoisePlan keeps off and browser modes explicit", () => {
  assert.deepEqual(
    resolveDenoisePlan({ mode: "off", sampleRate: 48_000, workletSupported: true }),
    { mode: "off", engine: "off", requestBrowserNs: false, fallback: null },
  );
  assert.deepEqual(
    resolveDenoisePlan({ mode: "browser", sampleRate: 48_000, workletSupported: true }),
    { mode: "browser", engine: "browser", requestBrowserNs: true, fallback: null },
  );
});

test("model modes disable browser denoising only when they can run", () => {
  assert.deepEqual(
    resolveDenoisePlan({ mode: "gtcrn", sampleRate: 48_000, workletSupported: true }),
    { mode: "gtcrn", engine: "gtcrn", requestBrowserNs: false, fallback: null },
  );
  assert.deepEqual(
    resolveDenoisePlan({ mode: "rnnoise", sampleRate: 48_000, workletSupported: true }),
    { mode: "rnnoise", engine: "rnnoise", requestBrowserNs: false, fallback: null },
  );
});

test("model modes fall back to browser denoising without Worklet support", () => {
  assert.deepEqual(
    resolveDenoisePlan({ mode: "gtcrn", sampleRate: 48_000, workletSupported: false }),
    { mode: "gtcrn", engine: "browser", requestBrowserNs: true, fallback: "no-worklet" },
  );
});

test("both neural models require a 48 kHz context", () => {
  for (const mode of ["gtcrn", "rnnoise"] as const) {
    assert.deepEqual(
      resolveDenoisePlan({ mode, sampleRate: 44_100, workletSupported: true }),
      { mode, engine: "browser", requestBrowserNs: true, fallback: "sample-rate" },
    );
  }
});

test("unknown modes default to GTCRN rather than silently turning denoising off", () => {
  assert.equal(resolveDenoisePlan({ mode: "nope" as never, sampleRate: 48_000, workletSupported: true }).engine, "gtcrn");
});

test("stored preferences migrate from mode, then level, then boolean", () => {
  assert.equal(migrateStoredNoiseSuppression({ mode: "rnnoise", level: "off" }), "rnnoise");
  assert.equal(migrateStoredNoiseSuppression({ level: "off" }), "off");
  assert.equal(migrateStoredNoiseSuppression({ level: "standard" }), "browser");
  assert.equal(migrateStoredNoiseSuppression({ level: "strong" }), "gtcrn");
  assert.equal(migrateStoredNoiseSuppression({ enabled: false }), "off");
  assert.equal(migrateStoredNoiseSuppression({ enabled: true }), "gtcrn");
  assert.equal(migrateStoredNoiseSuppression({}), "gtcrn");
  assert.equal(migrateStoredNoiseSuppression({ mode: "bogus", level: "bogus" }), "gtcrn");
});

test("legacy level mirrors the new mode", () => {
  assert.equal(legacyNoiseSuppressionLevel("off"), "off");
  assert.equal(legacyNoiseSuppressionLevel("browser"), "standard");
  assert.equal(legacyNoiseSuppressionLevel("rnnoise"), "strong");
  assert.equal(legacyNoiseSuppressionLevel("gtcrn"), "strong");
});

test("latency estimates reflect one model frame", () => {
  assert.equal(denoiseLatencyMs("gtcrn"), 16);
  assert.equal(denoiseLatencyMs("rnnoise"), 10);
  assert.equal(denoiseLatencyMs("browser"), 0);
  assert.equal(denoiseLatencyMs("off"), 0);
});

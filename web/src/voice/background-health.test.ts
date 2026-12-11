import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluateBackgroundHealth,
  summarizeStats,
  type MediaCounters,
} from "./background-health.js";

const empty: MediaCounters = {
  packetsSent: null,
  bytesSent: null,
  totalSamplesDuration: null,
  totalAudioEnergy: null,
};

function rtp(packetsSent: number | null, bytesSent: number | null): MediaCounters {
  return { ...empty, packetsSent, bytesSent };
}

function source(samplesDuration: number | null, audioEnergy: number | null): MediaCounters {
  return { ...empty, totalSamplesDuration: samplesDuration, totalAudioEnergy: audioEnergy };
}

/** Merge RTP counters with source counters without letting nulls overwrite either side. */
function both(rtpC: MediaCounters, sourceC: MediaCounters): MediaCounters {
  return {
    packetsSent: rtpC.packetsSent,
    bytesSent: rtpC.bytesSent,
    totalSamplesDuration: sourceC.totalSamplesDuration,
    totalAudioEnergy: sourceC.totalAudioEnergy,
  };
}

const running = { contextState: "running", trackState: "live", trackMuted: false };

// §4 row 1: context-or-track is the only branch allowed to degrade.
test("suspended context, ended track and muted track all degrade to context-or-track", () => {
  const base = { before: rtp(100, 4000), after: rtp(150, 6000) };
  for (const [label, input] of [
    ["suspended context", { ...base, contextState: "suspended", trackState: "live", trackMuted: false }],
    ["ended track", { ...base, contextState: "running", trackState: "ended", trackMuted: false }],
    ["muted track", { ...base, contextState: "running", trackState: "live", trackMuted: true }],
  ] as const) {
    const report = evaluateBackgroundHealth(input);
    assert.equal(report.reason, "context-or-track", label);
    assert.equal(report.degrade, true, label);
    assert.equal(report.networkSuspect, false, label);
  }
});

test("live running context with an unmuted track does not degrade on its own", () => {
  const report = evaluateBackgroundHealth({
    before: rtp(100, 4000),
    after: rtp(150, 6000),
    contextState: "running",
    trackState: "live",
    trackMuted: false,
  });
  assert.notEqual(report.reason, "context-or-track");
  assert.equal(report.degrade, false);
});

// §4 row 2: missing context/track evidence fails open as healthy.
test("missing context or track state reports healthy even when packets stalled", () => {
  const base = { before: rtp(100, 4000), after: rtp(100, 4000) };
  assert.equal(evaluateBackgroundHealth({ ...base, contextState: null, trackState: "live" }).reason, "healthy");
  assert.equal(evaluateBackgroundHealth({ ...base, contextState: "running", trackState: null }).reason, "healthy");
  const missing = evaluateBackgroundHealth({ ...base, contextState: null, trackState: null });
  assert.equal(missing.reason, "healthy");
  assert.equal(missing.degrade, false);
});

// §4 row 3: packets counter unavailable on either side fails open.
test("null packetsSent on either sample fails open as healthy", () => {
  const missingBefore = evaluateBackgroundHealth({ before: rtp(null, null), after: rtp(150, 6000), ...running });
  assert.equal(missingBefore.reason, "healthy");
  assert.equal(missingBefore.degrade, false);
  const missingAfter = evaluateBackgroundHealth({ before: rtp(100, 4000), after: rtp(null, null), ...running });
  assert.equal(missingAfter.reason, "healthy");
  assert.equal(missingAfter.degrade, false);
});

// §4 row 4: zero packet delta is a network suspect, not a processing degrade.
test("zero packet delta reports no-rtp and flags networkSuspect without degrading", () => {
  const report = evaluateBackgroundHealth({
    before: rtp(100, 4000),
    after: rtp(100, 4000),
    ...running,
  });
  assert.equal(report.reason, "no-rtp");
  assert.equal(report.degrade, false);
  assert.equal(report.networkSuspect, true);
});

// §4 row 5: packets flow but captured samples never advance.
test("packets flowing with zero samples duration reports no-samples", () => {
  const report = evaluateBackgroundHealth({
    before: both(rtp(100, 4000), source(10, 0.0004)),
    after: both(rtp(150, 6000), source(10, 0.0004)),
    ...running,
  });
  assert.equal(report.reason, "no-samples");
  assert.equal(report.degrade, false);
  assert.equal(report.networkSuspect, false);
});

test("samples duration unavailable does not fall into the no-samples branch", () => {
  const report = evaluateBackgroundHealth({
    before: both(rtp(100, 4000), source(null, null)),
    after: both(rtp(150, 6000), source(null, null)),
    ...running,
  });
  assert.equal(report.reason, "healthy");
  assert.equal(report.degrade, false);
});

// §4 row 6: normal progress stays healthy.
test("growing packets and growing samples report healthy", () => {
  const report = evaluateBackgroundHealth({
    before: both(rtp(100, 4000), source(10, 0.0004)),
    after: both(rtp(150, 6000), source(15, 0.0009)),
    ...running,
  });
  assert.equal(report.reason, "healthy");
  assert.equal(report.degrade, false);
  assert.equal(report.networkSuspect, false);
  assert.equal(report.delta.packetsSent, 50);
  assert.equal(report.delta.totalSamplesDuration, 5);
  assert.equal(report.wallMs, null);
});

test("wallMs is recorded but never influences the verdict", () => {
  const report = evaluateBackgroundHealth({
    before: rtp(100, 4000),
    after: rtp(100, 4000),
    ...running,
    wallMs: 1_234,
  });
  assert.equal(report.reason, "no-rtp");
  assert.equal(report.wallMs, 1_234);
});

// Field ownership per E1: outbound-rtp carries packets/bytes; media-source carries
// samples/energy. Cross-reading must not happen; missing fields stay null.
test("summarizeStats keeps outbound-rtp and media-source fields non-crossed", () => {
  const counters = summarizeStats([
    {
      type: "outbound-rtp",
      kind: "audio",
      packetsSent: 123,
      bytesSent: 4567,
      totalSamplesDuration: 3,
      totalAudioEnergy: 0.0004, // present on the RTP entry in raw stats, must be ignored
    },
    {
      type: "media-source",
      kind: "audio",
      packetsSent: 999, // present on the source entry, must be ignored
      bytesSent: 99_999,
      totalSamplesDuration: 3,
      totalAudioEnergy: 0.0004,
    },
  ]);
  assert.equal(counters.packetsSent, 123);
  assert.equal(counters.bytesSent, 4567);
  assert.equal(counters.totalSamplesDuration, 3);
  assert.equal(counters.totalAudioEnergy, 0.0004);
});

test("summarizeStats skips non-audio entries and leaves missing fields null", () => {
  const counters = summarizeStats([
    { type: "outbound-rtp", kind: "video", packetsSent: 10, bytesSent: 200 },
    { type: "media-source", kind: "audio", totalSamplesDuration: null },
  ]);
  assert.deepEqual(counters, {
    packetsSent: null,
    bytesSent: null,
    totalSamplesDuration: null,
    totalAudioEnergy: null,
  });
});

test("summarizeStats only reads finite numeric stats", () => {
  const counters = summarizeStats([
    { type: "outbound-rtp", kind: "audio", packetsSent: Number.NaN, bytesSent: Number.POSITIVE_INFINITY },
    { type: "media-source", kind: "audio", totalSamplesDuration: "3", totalAudioEnergy: null },
  ]);
  assert.equal(counters.packetsSent, null);
  assert.equal(counters.bytesSent, null);
  assert.equal(counters.totalSamplesDuration, null);
  assert.equal(counters.totalAudioEnergy, null);
});

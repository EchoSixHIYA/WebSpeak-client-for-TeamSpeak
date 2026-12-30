import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_CONCEALMENT_FRAMES,
  estimatePitchLag,
  synthesizeConcealmentFrame,
  synthesizeConcealmentFrames,
} from "./pcm-concealment.js";

const SAMPLE_RATE = 48_000;
const FRAME = 960;

function sine(frequency: number, samples: number, amplitude = 0.5, startSample = 0): Float32Array {
  const out = new Float32Array(samples);
  for (let index = 0; index < samples; index += 1) {
    out[index] = amplitude * Math.sin(2 * Math.PI * frequency * (startSample + index) / SAMPLE_RATE);
  }
  return out;
}

function rms(samples: Float32Array): number {
  let energy = 0;
  for (const value of samples) energy += value * value;
  return Math.sqrt(energy / Math.max(1, samples.length));
}

function correlation(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let energyA = 0;
  let energyB = 0;
  for (let index = 0; index < a.length; index += 1) {
    dot += a[index] * b[index];
    energyA += a[index] * a[index];
    energyB += b[index] * b[index];
  }
  return dot / Math.max(1e-12, Math.sqrt(energyA * energyB));
}

test("pitch estimate finds voiced periods in the 80-960 Hz range and rejects white noise", () => {
  const low = estimatePitchLag(sine(150, 1920));
  assert.ok(Math.abs(low.lag - 320) <= 2, `150 Hz should be ~320 samples, got ${low.lag}`);
  assert.ok(low.correlation > 0.95, `expected strong correlation, got ${low.correlation}`);

  const mid = estimatePitchLag(sine(220, 1920));
  assert.ok(Math.abs(mid.lag - 48_000 / 220) <= 2, `220 Hz should be ~218 samples, got ${mid.lag}`);
  assert.ok(mid.correlation > 0.95);

  let seed = 123_456_789;
  const noise = new Float32Array(1920);
  for (let index = 0; index < noise.length; index += 1) {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) | 0;
    noise[index] = ((seed >>> 8) / 16_777_216 - 0.5) * 0.6;
  }
  const unvoiced = estimatePitchLag(noise);
  assert.ok(unvoiced.correlation < 0.5, `noise correlation should stay below the voiced threshold, got ${unvoiced.correlation}`);
});

test("voiced sine tails extend three phase-continuous frames with a decaying envelope", () => {
  for (const frequency of [150, 220]) {
    const history = sine(frequency, 1920);
    const frames = synthesizeConcealmentFrames(history, 3, FRAME);
    assert.equal(frames.length, 3);
    frames.forEach((frame, index) => {
      assert.equal(frame.length, FRAME, `frame ${index} length`);
      for (const sample of frame) {
        assert.ok(Number.isFinite(sample), "concealment must stay finite");
        assert.ok(Math.abs(sample) <= 1, "concealment must stay clamped");
      }
    });

    // Join the real history tail and the concealed frames: no click may appear
    // at the seam or at a frame boundary.
    const timeline = new Float32Array(history.length + 3 * FRAME);
    timeline.set(history);
    timeline.set(frames[0], history.length);
    timeline.set(frames[1], history.length + FRAME);
    timeline.set(frames[2], history.length + 2 * FRAME);
    let maxStep = 0;
    for (let index = history.length - 480; index < timeline.length; index += 1) {
      maxStep = Math.max(maxStep, Math.abs(timeline[index] - timeline[index - 1]));
    }
    const sineSlope = 0.5 * 2 * Math.PI * frequency / SAMPLE_RATE;
    assert.ok(maxStep < sineSlope * 4 + 0.01, `${frequency} Hz continuation step ${maxStep} should stay smooth`);
    for (let frame = 0; frame < 3; frame += 1) {
      const boundary = history.length + frame * FRAME;
      assert.ok(Math.abs(timeline[boundary] - timeline[boundary - 1]) < 0.06, `frame ${frame} boundary step`);
    }

    // Frames 1 and 2 keep following the ideal sine continuation phase.
    assert.ok(correlation(frames[0], sine(frequency, FRAME, 0.5, history.length)) > 0.97, `${frequency} Hz frame 1 phase`);
    assert.ok(correlation(frames[1], sine(frequency, FRAME, 0.5, history.length + FRAME)) > 0.95, `${frequency} Hz frame 2 phase`);

    // Energy follows the 0.85 / 0.65 / 0.45 endpoints.
    const levels = frames.map(rms);
    assert.ok(levels[0] > levels[1] && levels[1] > levels[2], `RMS must decay: ${levels.join(",")}`);
    const ratio01 = levels[0] / levels[1];
    const ratio12 = levels[1] / levels[2];
    assert.ok(ratio01 > 1.1 && ratio01 < 1.4, `frame 1/2 RMS ratio ${ratio01}`);
    assert.ok(ratio12 > 1.2 && ratio12 < 1.6, `frame 2/3 RMS ratio ${ratio12}`);
  }
});

test("silent input and frames beyond the 60 ms budget stay silent", () => {
  const frames = synthesizeConcealmentFrames(new Float32Array(FRAME), 3, FRAME);
  for (const frame of frames) assert.ok(frame.every(sample => sample === 0));

  const voiced = sine(150, 1920);
  const beyond = synthesizeConcealmentFrame(voiced, MAX_CONCEALMENT_FRAMES, FRAME);
  assert.equal(beyond.length, FRAME);
  assert.ok(beyond.every(sample => sample === 0));

  const many = synthesizeConcealmentFrames(voiced, 5, FRAME);
  assert.equal(many.length, 5);
  assert.ok(many[3].every(sample => sample === 0) && many[4].every(sample => sample === 0));

  const empty = synthesizeConcealmentFrame(undefined, 0, FRAME);
  assert.equal(empty.length, FRAME);
  assert.ok(empty.every(sample => sample === 0));
});

test("unvoiced noise tails produce bounded decaying noise and corrupted input stays finite", () => {
  let seed = 987_654_321;
  const noise = new Float32Array(1440);
  for (let index = 0; index < noise.length; index += 1) {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) | 0;
    noise[index] = ((seed >>> 8) / 16_777_216 - 0.5) * 0.6;
  }
  const frames = synthesizeConcealmentFrames(noise, 3, FRAME);
  const levels: number[] = [];
  for (const frame of frames) {
    assert.equal(frame.length, FRAME);
    for (const sample of frame) {
      assert.ok(Number.isFinite(sample));
      assert.ok(Math.abs(sample) <= 1);
    }
    levels.push(rms(frame));
  }
  assert.ok(levels.every(level => level > 0), `unvoiced concealment should not be silent: ${levels.join(",")}`);
  assert.ok(levels[0] > levels[1] && levels[1] > levels[2], `noise envelope must decay: ${levels.join(",")}`);
  assert.ok(levels[0] <= rms(noise) * 1.2, "concealment must stay near the input tail level");
  const seamStep = Math.abs(frames[0][0] - noise[noise.length - 1]);
  assert.ok(seamStep < 0.05, `seam step ${seamStep}`);

  const corrupted = sine(150, 1920);
  corrupted[10] = Number.NaN;
  corrupted[500] = Number.POSITIVE_INFINITY;
  for (const frame of synthesizeConcealmentFrames(corrupted, 3, FRAME)) {
    for (const sample of frame) assert.ok(Number.isFinite(sample));
  }
});

test("low male pitch periods are found instead of short-lag artefacts or the old 400-sample edge", () => {
  const cases: Array<{ frequency: number; min: number; max: number }> = [
    { frequency: 85, min: 545, max: 590 },
    { frequency: 100, min: 460, max: 500 },
    { frequency: 110, min: 420, max: 452 },
  ];
  for (const { frequency, min, max } of cases) {
    const history = sine(frequency, 1920);
    for (const length of [960, 1440, 1920]) {
      const estimate = estimatePitchLag(history.subarray(0, length));
      assert.ok(estimate.lag >= min && estimate.lag <= max, `${frequency} Hz (${length} samples) should pick the true period, got lag ${estimate.lag}`);
      assert.ok(estimate.correlation > 0.95, `${frequency} Hz correlation ${estimate.correlation}`);
    }
    // The synthesized continuation repeats the true period, never a 960 Hz buzz.
    const frames = synthesizeConcealmentFrames(history, 3, FRAME);
    assert.ok(correlation(frames[1], sine(frequency, FRAME, 0.5, history.length + FRAME)) > 0.9, `${frequency} Hz concealed phase`);
  }
  // Non-voiced input still reports no pitch (and never divides by a tiny window).
  assert.deepEqual(estimatePitchLag(new Float32Array(200).fill(0.2)), { lag: 0, correlation: 0 });
});

test("consecutive unvoiced concealment frames use independent noise but stay deterministic per ordinal", () => {
  let seed = 987_654_321;
  const noise = new Float32Array(1440);
  for (let index = 0; index < noise.length; index += 1) {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) | 0;
    noise[index] = ((seed >>> 8) / 16_777_216 - 0.5) * 0.6;
  }
  const frames = synthesizeConcealmentFrames(noise, 3, FRAME);
  assert.ok(Math.abs(correlation(frames[0], frames[1])) < 0.5, `frame 0/1 noise should be independent, got ${correlation(frames[0], frames[1])}`);
  assert.ok(Math.abs(correlation(frames[0], frames[2])) < 0.5, `frame 0/2 noise should be independent, got ${correlation(frames[0], frames[2])}`);
  assert.ok(Math.abs(correlation(frames[1], frames[2])) < 0.5, `frame 1/2 noise should be independent, got ${correlation(frames[1], frames[2])}`);
  for (let ordinal = 0; ordinal < 3; ordinal += 1) {
    const repeated = synthesizeConcealmentFrame(noise, ordinal, FRAME);
    assert.deepEqual(Array.from(repeated), Array.from(frames[ordinal]!), `ordinal ${ordinal} must stay deterministic`);
  }
});

test("voiced seam ease starts exactly at the real last sample and never spikes on sample 1", () => {
  const history = new Float32Array(1920);
  for (let index = 0; index < history.length; index += 1) {
    history[index] = 0.5 * Math.sin(2 * Math.PI * 150 * index / SAMPLE_RATE)
      + 0.3 * Math.sin(2 * Math.PI * 1000 * index / SAMPLE_RATE + 0.7);
  }
  const estimate = estimatePitchLag(history);
  assert.ok(estimate.correlation >= 0.5);
  const seam = history[history.length - 1]!;
  const rawFirst = history[history.length - estimate.lag]!;
  assert.ok(Math.abs(rawFirst - seam) > 0.02, `test signal must need the seam blend (${rawFirst} vs ${seam})`);

  const frame = synthesizeConcealmentFrame(history, 0, FRAME);
  assert.ok(Math.abs(frame[0]! - seam) <= 1e-6, `first concealed sample must start at the seam: ${frame[0]} vs ${seam}`);
  assert.ok(Math.abs(frame[0]! - rawFirst) > 0.02, "seam ease must not snap to the synthetic raw first sample");
  let maxStep = 0;
  for (let index = 1; index < 144; index += 1) maxStep = Math.max(maxStep, Math.abs(frame[index]! - frame[index - 1]!));
  assert.ok(maxStep < 0.08, `seam ease must not click back, max step ${maxStep}`);
});
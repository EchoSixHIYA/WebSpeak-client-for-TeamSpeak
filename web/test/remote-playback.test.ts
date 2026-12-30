import assert from "node:assert/strict";
import test from "node:test";
import { createRemotePlayback } from "../src/voice/remote-playback.js";

class FakeChunk {
  closed = 0;
  constructor(public readonly init: { timestamp: number; duration: number; data: Uint8Array }) {}
  close() { this.closed++; }
}

class FakeDecoder {
  static instances: FakeDecoder[] = [];
  static failConfigure = false;
  decodeQueueSize = 0;
  closed = 0;
  configured: unknown;
  chunks: FakeChunk[] = [];
  constructor(public readonly callbacks: { output: (chunk: unknown) => void; error: (error: unknown) => void }) {
    FakeDecoder.instances.push(this);
  }
  configure(config: unknown) {
    if (FakeDecoder.failConfigure) throw new Error("codec unavailable");
    this.configured = config;
  }
  decode(chunk: FakeChunk) { this.chunks.push(chunk); }
  close() { this.closed++; }
}

class FakeSource {
  static instances: FakeSource[] = [];
  stopped = 0;
  startedAt = 0;
  buffer: unknown;
  constructor() { FakeSource.instances.push(this); }
  connect() {}
  disconnect() {}
  start(time: number) { this.startedAt = time; }
  stop() { this.stopped++; }
  addEventListener() {}
}

class FakeContext {
  currentTime = 0;
  destination = {};
  createGain() { return { gain: { value: 0 }, connect() {}, disconnect() {} }; }
  createBuffer(_channels: number, frames: number, sampleRate: number) { return { duration: frames / sampleRate, copyToChannel() {} }; }
  createBufferSource() { return new FakeSource(); }
}

function decodedChunk(timestamp = 0) {
  return { timestamp, sampleRate: 48_000, numberOfChannels: 1, numberOfFrames: 960, closed: 0, copyTo() {}, close() { this.closed++; } };
}

function installFakes(t: { after: (callback: () => void) => void }): void {
  const previousDecoder = globalThis.AudioDecoder;
  const previousChunk = globalThis.EncodedAudioChunk;
  FakeDecoder.instances.length = 0;
  FakeSource.instances.length = 0;
  (globalThis as unknown as { AudioDecoder: unknown }).AudioDecoder = FakeDecoder;
  (globalThis as unknown as { EncodedAudioChunk: unknown }).EncodedAudioChunk = FakeChunk;
  t.after(() => {
    (globalThis as unknown as { AudioDecoder: unknown }).AudioDecoder = previousDecoder;
    (globalThis as unknown as { EncodedAudioChunk: unknown }).EncodedAudioChunk = previousChunk;
  });
}

const opusFrame = new Uint8Array([0x78, 1, 2, 3]);

test("legacy playback keeps the original 80 ms window and tears down on overflow", async t => {
  installFakes(t);
  const context = new FakeContext();
  const playback = createRemotePlayback({
    getContext: () => context as unknown as AudioContext,
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
  });
  playback.play(7, 4, opusFrame);
  const decoder = FakeDecoder.instances.at(-1)!;
  for (let index = 0; index < 4; index++) decoder.callbacks.output(decodedChunk());
  assert.deepEqual(FakeSource.instances.map(source => Math.round(source.startedAt * 1_000)), [0, 20, 40, 60]);
  assert.deepEqual(playback.getStats(), {
    bufferTargetMs: 80,
    bufferResets: 0,
    maxBufferAheadMs: 80,
    skippedFrames: 0,
    concealedFrames: 0,
    lateFrames: 0,
  });
  const chunk = decodedChunk();
  decoder.callbacks.output(chunk);
  assert.equal(chunk.closed, 1);
  assert.equal(decoder.closed, 1);
  assert.equal(FakeSource.instances.length, 4);
});

test("a late sequence gap never schedules concealment in the past", async t => {
  installFakes(t);
  const context = new FakeContext();
  const playback = createRemotePlayback({
    getContext: () => context as unknown as AudioContext,
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
    mode: "adaptive",
    maxBufferAheadMs: 80,
  });
  playback.play(7, 4, opusFrame, { audioStartMs: 0, seq: 1 });
  FakeDecoder.instances.at(-1)!.callbacks.output(decodedChunk());
  context.currentTime = 0.5;
  playback.play(7, 4, opusFrame, { audioStartMs: 20, seq: 3 });
  FakeDecoder.instances.at(-1)!.callbacks.output(decodedChunk(20_000));
  const starts = FakeSource.instances.map(source => source.startedAt);
  assert.ok(starts.slice(1).every(start => start >= 0.5), `concealment must not start in the past: ${starts.join(",")}`);
  assert.ok(starts.some(start => start >= 0.52), "the concealed frame occupies a future slot");
});

test("adaptive playback resets its schedule without destroying the decoder", async t => {
  installFakes(t);
  t.mock.method(performance, "now", () => 1_000);
  const context = new FakeContext();
  const playback = createRemotePlayback({
    getContext: () => context as unknown as AudioContext,
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
    mode: "adaptive",
    maxBufferAheadMs: 80,
  });
  for (let index = 0; index < 5; index++) playback.play(7, 4, opusFrame);
  const decoder = FakeDecoder.instances.at(-1)!;
  for (let index = 0; index < 5; index++) decoder.callbacks.output(decodedChunk(index * 20_000));
  assert.deepEqual(FakeSource.instances.map(source => Math.round(source.startedAt * 1_000)), [80, 100, 120, 140]);
  assert.equal(decoder.closed, 0);
  assert.equal(FakeSource.instances.filter(source => source.stopped === 1).length, 0);
  const stats = playback.getStats();
  assert.equal(stats.bufferResets, 0);
  assert.equal(stats.skippedFrames, 1, "a burst that would exceed the target drops its newest frame");
  assert.equal(stats.maxBufferAheadMs, 160);
});

test("adaptive WebCodecs output survives Chromium timestamp rounding at 260 ms and 520 ms", t => {
  installFakes(t);
  const context = new FakeContext();
  let drops = 0;
  const playback = createRemotePlayback({
    getContext: () => context as unknown as AudioContext, mode: "adaptive",
    getVolume: () => 1, onDecodeError() {}, onDrop() { drops++; },
  });
  for (let seq = 0; seq <= 26; seq++) {
    context.currentTime = seq * 0.02;
    playback.play(7, 4, opusFrame, { audioStartMs: seq * 20, seq });
    const timestamp = seq * 20_000 - (seq === 13 || seq === 26 ? 1 : 0);
    FakeDecoder.instances.at(-1)!.callbacks.output(decodedChunk(timestamp));
  }
  assert.equal(drops, 0);
  assert.equal(FakeSource.instances.length, 27);
  playback.clearAll();
});

test("a stale decoder output cannot consume a fresh slot after a sequence reset", t => {
  installFakes(t);
  const context = new FakeContext();
  let dropped = 0;
  const playback = createRemotePlayback({
    getContext: () => context as unknown as AudioContext,
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() { dropped++; },
    mode: "adaptive",
  });
  playback.play(7, 4, opusFrame, { audioStartMs: 0, seq: 1 });
  playback.play(7, 4, opusFrame, { audioStartMs: 20, seq: 20 });
  const decoder = FakeDecoder.instances.at(-1)!;
  decoder.callbacks.output(decodedChunk(decoder.chunks[0]!.init.timestamp));
  assert.equal(FakeSource.instances.length, 0, "discarded audio must stay discarded even if decoding finishes late");
  decoder.callbacks.output(decodedChunk(decoder.chunks[1]!.init.timestamp));
  assert.equal(FakeSource.instances.length, 1, "the replacement frame keeps its own playback slot");
  assert.equal(dropped, 1);
  assert.equal(decoder.closed, 0, "a schedule reset must preserve Opus decoder state");
  playback.clearAll();
});

class RecordingContext extends FakeContext {
  copied: Float32Array[] = [];
  createBuffer(_channels: number, frames: number, sampleRate: number) {
    return {
      duration: frames / sampleRate,
      copyToChannel: (samples: Float32Array) => { this.copied.push(new Float32Array(samples)); },
    };
  }
}

function voicedChunk(timestamp: number, frequency: number, amplitude = 0.5) {
  const samples = new Float32Array(960);
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = amplitude * Math.sin(2 * Math.PI * frequency * index / 48_000);
  }
  return {
    timestamp,
    sampleRate: 48_000,
    numberOfChannels: 1,
    numberOfFrames: 960,
    closed: 0,
    copyTo(destination: Float32Array) { destination.set(samples); },
    close() { this.closed++; },
  };
}

function rmsOf(samples: Float32Array): number {
  let energy = 0;
  for (const value of samples) energy += value * value;
  return Math.sqrt(energy / Math.max(1, samples.length));
}

test("remote fallback uses pitch-based concealment for seq gaps and counts concealedFrames", async t => {
  installFakes(t);
  t.mock.method(performance, "now", () => 1_000);
  const context = new RecordingContext();
  const playback = createRemotePlayback({
    getContext: () => context as unknown as AudioContext,
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
    mode: "adaptive",
    maxBufferAheadMs: 80,
  });
  playback.play(7, 4, opusFrame, { audioStartMs: 0, seq: 1 });
  const decoder = FakeDecoder.instances.at(-1)!;
  decoder.callbacks.output(voicedChunk(0, 150));
  const sourcesBeforeGap = FakeSource.instances.length;
  playback.play(7, 4, opusFrame, { audioStartMs: 60, seq: 4 }); // lost seq 2 and 3
  decoder.callbacks.output(voicedChunk(20_000, 150));

  assert.equal(playback.getStats().concealedFrames, 2);
  assert.equal(playback.getStats().skippedFrames, 0);
  assert.equal(FakeSource.instances.length - sourcesBeforeGap, 3, "the real frame follows the two missing slots");
  const starts = FakeSource.instances.map(source => Math.round(source.startedAt * 1_000));
  assert.deepEqual(starts.map(start => start - starts[0]!), [0, 20, 40, 60]);
  const copied = context.copied;
  const concealedFirst = copied.at(-3)!;
  const concealedSecond = copied.at(-2)!;
  assert.equal(concealedFirst.length, 960);
  assert.equal(concealedSecond.length, 960);
  const firstRms = rmsOf(concealedFirst);
  const secondRms = rmsOf(concealedSecond);
  assert.ok(firstRms > 0.05, `concealed audio should carry the voiced tail energy, got ${firstRms}`);
  assert.ok(firstRms > secondRms && secondRms > 0, `concealment envelope must decay: ${firstRms}, ${secondRms}`);
  playback.clearAll();
});

test("remote fallback does not fill an old sequence gap after a long pause", t => {
  installFakes(t);
  const context = new FakeContext();
  const playback = createRemotePlayback({
    getContext: () => context as unknown as AudioContext,
    getVolume: () => 1, onDecodeError() {}, onDrop() {}, mode: "adaptive",
  });
  playback.play(7, 4, opusFrame, { audioStartMs: 0, seq: 1 });
  const decoder = FakeDecoder.instances.at(-1)!;
  decoder.callbacks.output(decodedChunk());
  context.currentTime = 2;
  playback.play(7, 4, opusFrame, { audioStartMs: 2_000, seq: 3 });
  decoder.callbacks.output(decodedChunk(20_000));
  assert.equal(playback.getStats().concealedFrames, 0);
  assert.equal(FakeSource.instances.length, 2);
  playback.clearAll();
});

test("remote fallback re-anchors sequence and sender clock after an unsequenced packet", t => {
  installFakes(t);
  let now = 1_000;
  t.mock.method(performance, "now", () => now);
  const context = new FakeContext();
  const playback = createRemotePlayback({
    getContext: () => context as unknown as AudioContext,
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
    mode: "adaptive",
    maxBufferAheadMs: 80,
  });
  playback.play(7, 4, opusFrame, { audioStartMs: 5_000, seq: 1 });
  const decoder = FakeDecoder.instances.at(-1)!;
  decoder.callbacks.output(decodedChunk());
  now += 20;
  context.currentTime = 0.02;
  playback.play(7, 4, opusFrame);
  decoder.callbacks.output(decodedChunk(20_000));
  now += 20;
  context.currentTime = 0.04;
  playback.play(7, 4, opusFrame, { audioStartMs: 5_040, seq: 4 });
  decoder.callbacks.output(decodedChunk(40_000));

  assert.equal(decoder.chunks.length, 3);
  assert.equal(playback.getStats().concealedFrames, 0);
  assert.equal(playback.getStats().bufferResets, 0);
  assert.equal(decoder.closed, 0);
  playback.clearAll();
});

test("buildConcealmentFrame from plc.ts keeps the baseline loop-and-fade helper", async () => {
  const { buildConcealmentFrame } = await import("../src/voice/plc.js");
  const lastFrame = new Float32Array([1, 0.5, -0.25, 0.125]);
  const length = 8;
  const output = buildConcealmentFrame(lastFrame, length);
  assert.equal(output.length, length);
  for (let index = 0; index < length; index += 1) {
    const fade = 1 - index / Math.max(1, length - 1);
    assert.ok(Math.abs(output[index] - lastFrame[index % lastFrame.length] * fade) < 1e-7, `sample ${index}`);
  }
  assert.deepEqual([...buildConcealmentFrame(undefined, 4)], [0, 0, 0, 0]);
  assert.deepEqual([...buildConcealmentFrame(new Float32Array(0), 4)], [0, 0, 0, 0]);
  const single = buildConcealmentFrame(lastFrame, 1);
  assert.equal(single.length, 1);
  assert.ok(Math.abs(single[0] - 1) < 1e-7, "a single-sample frame keeps full amplitude with no fade division by zero");
});

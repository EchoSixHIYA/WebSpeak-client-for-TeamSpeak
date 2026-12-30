import assert from "node:assert/strict";
import test from "node:test";
import { createCompatPlayback } from "../src/voice/compat-playback.js";

const opusFrame = new Uint8Array([0x78, 1, 2, 3]);

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

class FakePort {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  messages: Array<{ message: Record<string, unknown>; transfer?: unknown[] }> = [];
  postMessage(message: Record<string, unknown>, transfer?: unknown[]) {
    this.messages.push({ message, transfer });
  }
}

class FakeWorkletNode {
  onprocessorerror: (() => void) | null = null;
  static instances: FakeWorkletNode[] = [];
  port = new FakePort();
  connected = false;
  disconnected = false;
  constructor(public readonly context: unknown, public readonly name: string, public readonly options: unknown) {
    FakeWorkletNode.instances.push(this);
  }
  connect() { this.connected = true; }
  disconnect() { this.disconnected = true; }
}

class FakeEncodedChunk {
  constructor(public readonly init: unknown) {}
  close() {}
}

class FakeDecoder {
  static instances: FakeDecoder[] = [];
  closed = 0;
  decodeQueueSize = 0;
  constructor(public readonly callbacks: { output: (chunk: unknown) => void; error: (error: unknown) => void }) {
    FakeDecoder.instances.push(this);
  }
  configure() {}
  decode() {}
  close() { this.closed++; }
}

function installGlobals(t: { after: (callback: () => void) => void }, options: { audioDecoder?: boolean } = {}) {
  const previousNode = globalThis.AudioWorkletNode;
  const previousDecoder = globalThis.AudioDecoder;
  const previousChunk = globalThis.EncodedAudioChunk;
  FakeWorkletNode.instances = [];
  FakeDecoder.instances = [];
  (globalThis as unknown as { AudioWorkletNode: unknown }).AudioWorkletNode = FakeWorkletNode;
  if (options.audioDecoder === false) {
    (globalThis as unknown as { AudioDecoder: unknown }).AudioDecoder = undefined;
  } else {
    (globalThis as unknown as { AudioDecoder: unknown }).AudioDecoder = FakeDecoder;
    (globalThis as unknown as { EncodedAudioChunk: unknown }).EncodedAudioChunk = FakeEncodedChunk;
  }
  t.after(() => {
    (globalThis as unknown as { AudioWorkletNode: unknown }).AudioWorkletNode = previousNode;
    (globalThis as unknown as { AudioDecoder: unknown }).AudioDecoder = previousDecoder;
    (globalThis as unknown as { EncodedAudioChunk: unknown }).EncodedAudioChunk = previousChunk;
  });
}

function fakeContext(addModule: () => Promise<void> = async () => {}) {
  return {
    audioWorklet: { addModule },
    destination: {},
  } as unknown as AudioContext;
}

function emitDecoded(decoder: FakeDecoder, chunk: {
  format: string;
  numberOfFrames: number;
  numberOfChannels: number;
  copyTo: (destination: Float32Array, options?: unknown) => void;
  closed?: boolean;
}) {
  let closed = false;
  decoder.callbacks.output({ ...chunk, close: () => { closed = true; } });
  return () => closed;
}

test("compat worklet queues volumes until the node exists, then applies pending gain before decoded audio", async t => {
  installGlobals(t);
  let gain = 0.25;
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => gain,
    onDecodeError() {},
    onDrop() {},
  });
  playback.play(7, 4, opusFrame);
  playback.updateVolume(7);
  gain = 0.8;
  await flush();

  const node = FakeWorkletNode.instances[0]!;
  assert.equal(node.connected, true);
  const messages = node.port.messages.map(entry => entry.message);
  assert.deepEqual(messages.slice(0, 3), [
    { type: "configure", startBufferedMs: 48, maxBufferedMs: 300 },
    { type: "volume", clientId: 7, gain: 0.25 },
    { type: "volume", clientId: 7, gain: 0.8 },
  ]);
  assert.equal(FakeDecoder.instances.length, 1);
  playback.dispose();
});

test("compat worklet unpacks interleaved f32 AudioData into planar PCM", async t => {
  installGlobals(t);
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
  });
  playback.play(9, 5, opusFrame);
  await flush();
  const decoder = FakeDecoder.instances.at(-1)!;
  const interleaved = new Float32Array([0.1, 0.2, 0.3, 0.4]);
  const wasClosed = emitDecoded(decoder, {
    format: "f32",
    numberOfFrames: 2,
    numberOfChannels: 2,
    copyTo(destination, options) {
      assert.deepEqual(options, { planeIndex: 0, format: "f32" });
      destination.set(interleaved);
    },
  });
  assert.equal(wasClosed(), true);
  const pcm = FakeWorkletNode.instances[0]!.port.messages.find(entry => entry.message.type === "pcm");
  assert.ok(pcm, "decoded PCM must be posted to the worklet");
  const left = pcm.message.left as Float32Array, right = pcm.message.right as Float32Array;
  assert.equal(left.length, 2);
  assert.ok(Math.abs(left[0] - 0.1) < 1e-6 && Math.abs(left[1] - 0.3) < 1e-6);
  assert.ok(Math.abs(right[0] - 0.2) < 1e-6 && Math.abs(right[1] - 0.4) < 1e-6);
  assert.equal(pcm.message.frames, 2);
  playback.dispose();
});

test("compat worklet unpacks planar f32 AudioData into left and right PCM planes", async t => {
  installGlobals(t);
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
  });
  playback.play(10, 5, opusFrame);
  await flush();
  const decoder = FakeDecoder.instances.at(-1)!;
  const leftPlane = new Float32Array([0.1, 0.2]);
  const rightPlane = new Float32Array([0.3, 0.4]);
  const calls: unknown[] = [];
  const wasClosed = emitDecoded(decoder, {
    format: "f32-planar",
    numberOfFrames: 2,
    numberOfChannels: 2,
    copyTo(destination, options) {
      calls.push(options);
      destination.set(options && (options as { planeIndex?: number }).planeIndex === 1 ? rightPlane : leftPlane);
    },
  });
  assert.equal(wasClosed(), true);
  assert.deepEqual(calls, [
    { planeIndex: 0, format: "f32-planar" },
    { planeIndex: 1, format: "f32-planar" },
  ]);
  const pcm = FakeWorkletNode.instances[0]!.port.messages.find(entry => entry.message.type === "pcm");
  assert.ok(pcm, "decoded planar PCM must be posted to the worklet");
  const left = pcm.message.left as Float32Array, right = pcm.message.right as Float32Array;
  assert.deepEqual(Array.from(left), [Math.fround(0.1), Math.fround(0.2)]);
  assert.deepEqual(Array.from(right), [Math.fround(0.3), Math.fround(0.4)]);
  assert.equal(pcm.message.frames, 2);
  playback.dispose();
});

test("compat worklet falls back to WASM for unsupported AudioData formats and frees it on dispose", async t => {
  installGlobals(t);
  let decodeErrors = 0;
  let freed = 0;
  let factories = 0;
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() { decodeErrors++; },
    onDrop() {},
    createWasmDecoder: async () => {
      factories++;
      return { ready: Promise.resolve(), decodeFrame: async () => ({}), free() { freed++; } };
    },
  });
  playback.play(15, 4, opusFrame);
  await flush();
  const decoder = FakeDecoder.instances.at(-1)!;
  const wasClosed = emitDecoded(decoder, {
    format: "s16",
    numberOfFrames: 2,
    numberOfChannels: 1,
    copyTo() { assert.fail("unsupported format must not be copied"); },
  });
  await flush();
  await flush();
  assert.equal(wasClosed(), true);
  assert.equal(decodeErrors, 1);
  assert.equal(decoder.closed, 1, "WebCodecs decoder is closed when switching to WASM");
  assert.equal(factories, 1);
  playback.dispose();
  assert.equal(freed, 1, "dispose frees the active WASM decoder");
});

test("compat worklet counts explicit droppedFrames and ignores legacy droppedSamples", async t => {
  installGlobals(t);
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
  });
  playback.play(16, 4, opusFrame);
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  node.port.onmessage?.({ data: { type: "telemetry", maxBufferedMs: 120, underruns: 1, droppedSamples: 1_920 } });
  assert.equal(playback.getStats().skippedFrames, 0, "legacy sample counts must not be converted at a fixed 960 samples/frame");
  node.port.onmessage?.({ data: { type: "telemetry", droppedFrames: 3 } });
  assert.equal(playback.getStats().skippedFrames, 3);
  assert.equal(playback.getStats().lateFrames, 1);
  assert.equal(playback.getStats().bufferTargetMs, 48, "report start buffer, not the overflow limit");
  playback.dispose();
});

test("compat worklet falls back after three WASM init failures and disconnects its node", async t => {
  installGlobals(t, { audioDecoder: false });
  let decodeErrors = 0;
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() { decodeErrors++; },
    onDrop() {},
    createWasmDecoder: async () => { throw new Error("wasm unavailable"); },
  });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    playback.play(11, 4, opusFrame);
    await flush();
  }
  assert.equal(decodeErrors, 4, "each failure reports once and handing over to the fallback reports once more");
  const node = FakeWorkletNode.instances[0]!;
  assert.equal(node.disconnected, true, "the third failure hands playback to the remote fallback");
  playback.dispose();
});

test("compat worklet times out WASM initialization and frees a decoder that resolves late", async t => {
  installGlobals(t, { audioDecoder: false });
  const originalSetTimeout = globalThis.setTimeout;
  (globalThis as unknown as { setTimeout: typeof setTimeout }).setTimeout = ((callback: TimerHandler, ms?: number, ...args: unknown[]) => {
    if (ms === 4_000 && typeof callback === "function") {
      queueMicrotask(() => callback(...args));
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }
    return originalSetTimeout(callback, ms, ...args);
  }) as typeof setTimeout;
  t.after(() => { (globalThis as unknown as { setTimeout: typeof setTimeout }).setTimeout = originalSetTimeout; });

  let resolveReady!: () => void;
  const ready = new Promise<void>(resolve => { resolveReady = resolve; });
  let freed = 0;
  let decodeErrors = 0;
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() { decodeErrors++; },
    onDrop() {},
    createWasmDecoder: async () => ({
      ready,
      decodeFrame: async () => ({}),
      free() { freed++; },
    }),
  });
  playback.play(12, 4, opusFrame);
  await flush();
  await flush();
  assert.equal(decodeErrors, 1, "the init timeout takes the speaker down through recovery");
  assert.equal(FakeWorkletNode.instances[0]?.disconnected ?? false, false, "one failure keeps the worklet engine alive");
  assert.equal(freed, 1, "timeout releases the decoder without waiting for readiness");
  resolveReady();
  await flush();
  await flush();
  assert.equal(freed, 1, "a decoder resolving after the timeout is freed immediately");
  playback.dispose();
});

test("dispose tears down a live worklet node and ignores a late module load", async t => {
  installGlobals(t);
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
  });
  playback.play(13, 4, opusFrame);
  await flush();
  const live = FakeWorkletNode.instances[0]!;
  playback.dispose();
  assert.equal(live.disconnected, true);
  assert.equal(FakeDecoder.instances[0]?.closed, 1);

  let resolveModule!: () => void;
  const late = createCompatPlayback({
    getContext: () => fakeContext(() => new Promise<void>(resolve => { resolveModule = resolve; })),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
  });
  late.play(14, 4, opusFrame);
  late.dispose();
  resolveModule();
  await flush();
  assert.equal(FakeWorkletNode.instances.length, 1, "no node is created after dispose wins the loading race");
});

test("an AudioWorklet processor error releases its silent node and falls back once", async t => {
  installGlobals(t);
  let errors = 0;
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() { errors++; },
    onDrop() {},
  });
  playback.play(1, 4, opusFrame);
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  node.onprocessorerror?.();
  assert.equal(errors, 1);
  assert.equal(node.disconnected, true);
  assert.equal(node.onprocessorerror, null);
  playback.dispose();
});

test("a WASM decoder that initializes but repeatedly rejects packets eventually falls back", async t => {
  installGlobals(t, { audioDecoder: false });
  let releases = 0;
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
    createWasmDecoder: async () => ({
      decodeFrame: async () => { throw new Error("decode failed"); },
      free() { releases++; },
    }),
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    playback.play(11, 4, opusFrame);
    await flush();
  }
  assert.equal(releases, 3);
  assert.equal(FakeWorkletNode.instances[0]?.disconnected, true);
  playback.dispose();
});

function pcmChunk(frames: number, frequency: number) {
  const samples = new Float32Array(frames);
  for (let index = 0; index < frames; index += 1) {
    samples[index] = 0.5 * Math.sin(2 * Math.PI * frequency * index / 48_000);
  }
  return {
    format: "f32-planar",
    numberOfFrames: frames,
    numberOfChannels: 1,
    copyTo(destination: Float32Array) { destination.set(samples); },
  };
}

test("compat worklet conceals small seq gaps with pitch PLC frames before the current frame", async t => {
  installGlobals(t);
  let drops = 0;
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() { drops++; },
  });
  playback.play(21, 4, opusFrame, { seq: 10 });
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  const decoder = FakeDecoder.instances.at(-1)!;
  emitDecoded(decoder, pcmChunk(960, 220));
  playback.play(21, 4, opusFrame, { seq: 13 }); // frames 11 and 12 are missing
  emitDecoded(decoder, pcmChunk(960, 220));
  await flush();

  const pcms = node.port.messages.filter(entry => entry.message.type === "pcm");
  assert.equal(pcms.length, 4, "one real frame, two concealed frames, then the current frame");
  assert.equal(pcms[1]!.message.concealed, true);
  assert.equal(pcms[2]!.message.concealed, true);
  assert.equal(pcms[3]!.message.concealed, undefined);
  assert.equal((pcms[1]!.message.left as Float32Array).length, 960);
  assert.equal(pcms[1]!.message.clientId, 21);
  for (const entry of pcms) {
    for (const sample of entry.message.left as Float32Array) assert.ok(Number.isFinite(sample));
  }
  const stats = playback.getStats();
  assert.equal(stats.concealedFrames, 2);
  assert.equal(stats.bufferResets, 0);
  assert.equal(drops, 0);
  playback.dispose();
});

test("compat worklet matches output timestamps when WebCodecs skips a packet", async t => {
  installGlobals(t);
  let drops = 0;
  const playback = createCompatPlayback({
    getContext: () => fakeContext(), getVolume: () => 1,
    onDecodeError() {}, onDrop() { drops++; },
  });
  t.after(() => playback.dispose());
  for (let seq = 0; seq < 4; seq++) playback.play(21, 4, opusFrame, { seq, audioStartMs: seq * 20 });
  await flush();
  const decoder = FakeDecoder.instances.at(-1)!;
  // The 20 ms output is missing. A one-microsecond rounding error on
  // neighboring real frames must not produce additional gaps.
  for (const timestamp of [0, 39_999, 60_001]) {
    const chunk = { ...pcmChunk(960, 220), timestamp };
    assert.ok(emitDecoded(decoder, chunk)());
  }
  assert.equal(drops, 1);
  assert.equal(playback.getStats().concealedFrames, 1);
  const pcm = FakeWorkletNode.instances[0]!.port.messages.filter(({ message }) => message.type === "pcm");
  assert.deepEqual(pcm.map(({ message }) => !!message.concealed), [false, true, false, false]);
});

for (const audioDecoder of [true, false]) {
  test(`compat worklet never extrapolates stale voice across silence on ${audioDecoder ? "WebCodecs" : "WASM"}`, async t => {
    installGlobals(t, { audioDecoder });
    const playback = createCompatPlayback({
      getContext: () => fakeContext(), getVolume: () => 1, onDecodeError() {}, onDrop() {},
      createWasmDecoder: async () => ({
        ready: Promise.resolve(), decodeFrame: async () => ({ channelData: [new Float32Array(960)] }), free() {},
      }),
    });
    for (const [seq, audioStartMs] of [[1, 0], [3, 2_000], [5, 2_040]]) {
      playback.play(21, 4, opusFrame, { seq, audioStartMs });
      await flush();
      if (audioDecoder) emitDecoded(FakeDecoder.instances.at(-1)!, pcmChunk(960, 220));
    }
    assert.equal(playback.getStats().concealedFrames, 1, "only the short gap within the second utterance is filled");
    playback.dispose();
  });
}

test("compat worklet bounds concealment by duration for long Opus packets", async t => {
  installGlobals(t);
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
  });
  const fortyMs = new Uint8Array([0x10, 1, 2]);
  playback.play(21, 4, fortyMs, { seq: 10 });
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  const decoder = FakeDecoder.instances.at(-1)!;
  emitDecoded(decoder, pcmChunk(1920, 220));
  playback.play(21, 4, fortyMs, { seq: 13 });
  emitDecoded(decoder, pcmChunk(1920, 220));
  const messages = node.port.messages.map(entry => entry.message);
  assert.equal(messages.filter(message => message.type === "pcm").length, 2);
  assert.equal(messages.filter(message => message.type === "clear").length, 1);
  assert.equal(playback.getStats().concealedFrames, 0, "80 ms of loss exceeds the 60 ms PLC budget");
  playback.dispose();
});

test("compat worklet drops duplicate and out-of-order packets as late frames without replaying PCM", async t => {
  installGlobals(t);
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
  });
  playback.play(22, 4, opusFrame, { seq: 10 });
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  const decoder = FakeDecoder.instances.at(-1)!;
  emitDecoded(decoder, pcmChunk(960, 150));
  playback.play(22, 4, opusFrame, { seq: 12 }); // seq 11 lost -> one concealed frame
  emitDecoded(decoder, pcmChunk(960, 150));
  const pcmsAfterGap = node.port.messages.filter(entry => entry.message.type === "pcm").length;
  assert.equal(pcmsAfterGap, 3);

  playback.play(22, 4, opusFrame, { seq: 11 }); // late out-of-order packet
  emitDecoded(decoder, pcmChunk(960, 150));
  playback.play(22, 4, opusFrame, { seq: 12 }); // duplicate of the current seq
  emitDecoded(decoder, pcmChunk(960, 150));
  await flush();
  assert.equal(
    node.port.messages.filter(entry => entry.message.type === "pcm").length,
    pcmsAfterGap,
    "late packets must not reach the worklet",
  );
  assert.equal(playback.getStats().lateFrames, 2);
  assert.equal(playback.getStats().concealedFrames, 1);
  playback.dispose();
});

test("compat worklet re-anchors on a large gap and flushes stale audio with gain preserved on a huge jump", async t => {
  installGlobals(t);
  let drops = 0;
  let gain = 1;
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: clientId => (clientId === 23 ? gain : 1),
    onDecodeError() {},
    onDrop() { drops++; },
  });
  playback.play(23, 4, opusFrame, { seq: 10 });
  playback.play(24, 4, opusFrame, { seq: 50 });
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  const decoder23 = FakeDecoder.instances[0]!;
  const decoder24 = FakeDecoder.instances[1]!;
  emitDecoded(decoder23, pcmChunk(960, 200));
  emitDecoded(decoder24, pcmChunk(960, 180));
  gain = 0.3;
  playback.updateVolume(23);
  await flush();

  const messagesOf = () => node.port.messages.map(entry => entry.message);
  const clearsFor = (clientId: number) => messagesOf().filter(message => message.type === "clear" && message.clientId === clientId);
  const volumeAfter = (index: number, clientId: number) => {
    const messages = messagesOf();
    const next = messages.slice(index + 1).find(message => message.type === "volume" && message.clientId === clientId);
    return next;
  };
  const clearIndexFor = (clientId: number, occurrence: number) => {
    const messages = messagesOf();
    let seen = 0;
    for (let index = 0; index < messages.length; index += 1) {
      if (messages[index].type === "clear" && messages[index].clientId === clientId) {
        if (seen === occurrence) return index;
        seen += 1;
      }
    }
    return -1;
  };

  // seq 11..14 lost -> delta 5: too long to conceal, so clear and re-anchor.
  playback.play(23, 4, opusFrame, { seq: 15 });
  emitDecoded(decoder23, pcmChunk(960, 200));
  await flush();
  assert.equal(clearsFor(23).length, 1, "large gap must clear the speaker backlog");
  assert.equal(messagesOf().filter(message => message.type === "pcm").length, 3, "only real frames are posted");
  const firstClearIndex = clearIndexFor(23, 0);
  assert.deepEqual(volumeAfter(firstClearIndex, 23), { type: "volume", clientId: 23, gain: 0.3 }, "gain is re-sent right after clear");
  assert.equal(clearsFor(24).length, 0, "other speakers are untouched");
  let stats = playback.getStats();
  assert.equal(stats.bufferResets, 1);
  assert.equal(stats.concealedFrames, 0);

  // Huge forward jump (sender restart / long pause after suspension): also
  // flush the worklet backlog instead of letting stale speech play later.
  playback.play(23, 4, opusFrame, { seq: (15 + 100) & 0xff });
  emitDecoded(decoder23, pcmChunk(960, 200));
  await flush();
  const messages = messagesOf();
  assert.equal(clearsFor(23).length, 2, "huge jump flushes the worklet backlog too");
  const secondClearIndex = clearIndexFor(23, 1);
  assert.deepEqual(messages[secondClearIndex + 1], { type: "volume", clientId: 23, gain: 0.3 }, "volume follows clear immediately");
  assert.equal(clearsFor(24).length, 0, "no clear for another speaker");
  assert.equal(messages.filter(message => message.type === "volume" && message.clientId === 24).length, 1, "no extra volume for another speaker");
  assert.equal(messages.filter(message => message.type === "pcm" && message.clientId === 23).length, 3, "only the new real frame is posted");
  stats = playback.getStats();
  assert.equal(stats.bufferResets, 2);
  assert.equal(stats.concealedFrames, 0);

  // The next packet after the flushed jump resumes normal playback.
  playback.play(23, 4, opusFrame, { seq: ((15 + 100) & 0xff) + 1 });
  emitDecoded(decoder23, pcmChunk(960, 200));
  playback.play(24, 4, opusFrame, { seq: 51 });
  emitDecoded(decoder24, pcmChunk(960, 180));
  await flush();
  assert.equal(clearsFor(23).length, 2, "no duplicate clear on the next contiguous packet");
  assert.equal(messagesOf().filter(message => message.type === "pcm" && message.clientId === 23).length, 4);
  assert.equal(messagesOf().filter(message => message.type === "pcm" && message.clientId === 24).length, 2, "the other speaker keeps playing");
  assert.equal(playback.getStats().bufferResets, 2);
  assert.equal(drops, 0);
  playback.dispose();
});

test("compat worklet re-sends the user's gain immediately after a clear on 80-620 ms gaps", async t => {
  installGlobals(t);
  let gain = 1;
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: clientId => (clientId === 31 ? gain : 1),
    onDecodeError() {},
    onDrop() {},
  });
  playback.play(31, 4, opusFrame, { seq: 10 });
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  const decoder = FakeDecoder.instances.at(-1)!;
  emitDecoded(decoder, pcmChunk(960, 220));
  gain = 0.3;
  playback.updateVolume(31);
  playback.play(31, 4, opusFrame, { seq: 20 }); // delta 10 -> 9 missing frames
  emitDecoded(decoder, pcmChunk(960, 220));
  await flush();
  const messages = node.port.messages.map(entry => entry.message);
  const clearIndex = messages.map((message, index) => (message.type === "clear" && message.clientId === 31 ? index : -1)).filter(index => index >= 0).at(-1)!;
  assert.ok(clearIndex >= 0, "large gap clears the worklet speaker");
  assert.deepEqual(messages[clearIndex + 1], { type: "volume", clientId: 31, gain: 0.3 }, "gain must be restored right after clear");
  assert.equal(playback.getStats().bufferResets, 1);
  playback.dispose();
});

test("legacy calls without timing keep playback unchanged without phantom concealment", async t => {
  installGlobals(t);
  let drops = 0;
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() { drops++; },
  });
  for (let index = 0; index < 3; index += 1) playback.play(24, 4, opusFrame);
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  const decoder = FakeDecoder.instances.at(-1)!;
  for (let index = 0; index < 3; index += 1) emitDecoded(decoder, pcmChunk(960, 180));
  await flush();
  const messages = node.port.messages.map(entry => entry.message);
  assert.equal(messages.filter(message => message.type === "pcm").length, 3);
  assert.equal(messages.filter(message => message.type === "clear").length, 0);
  const stats = playback.getStats();
  assert.equal(stats.concealedFrames, 0);
  assert.equal(stats.lateFrames, 0);
  assert.equal(stats.bufferResets, 0);
  assert.equal(drops, 0);
  playback.dispose();
});

test("raw compatibility packets reset v5 sequence tracking without clearing the speaker", async t => {
  installGlobals(t);
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
  });
  playback.play(24, 4, opusFrame, { seq: 10 });
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  const decoder = FakeDecoder.instances.at(-1)!;
  emitDecoded(decoder, pcmChunk(960, 180));
  playback.play(24, 4, opusFrame);
  emitDecoded(decoder, pcmChunk(960, 180));
  playback.play(24, 4, opusFrame, { seq: 13 });
  emitDecoded(decoder, pcmChunk(960, 180));
  playback.play(24, 4, opusFrame, { seq: 14 });
  emitDecoded(decoder, pcmChunk(960, 180));

  const messages = node.port.messages.map(entry => entry.message);
  assert.equal(messages.filter(message => message.type === "pcm").length, 4);
  assert.equal(messages.filter(message => message.type === "clear").length, 0);
  assert.equal(playback.getStats().concealedFrames, 0);
  assert.equal(playback.getStats().lateFrames, 0);
  playback.dispose();
});

test("compat worklet telemetry drives real buffer target, sliding buffer peak and window counters", async t => {
  installGlobals(t);
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
  });
  playback.play(25, 4, opusFrame);
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  const emit = (data: Record<string, unknown>) => node.port.onmessage?.({ data: { type: "telemetry", ...data } });

  emit({ maxBufferedMs: 200, underruns: 1, droppedFrames: 0, windowMaxBufferedMs: 200, targetMs: 64 });
  assert.equal(playback.getStats().bufferTargetMs, 64, "worklet targetMs replaces the default start cushion");
  assert.equal(playback.getStats().maxBufferAheadMs, 200);
  for (let index = 0; index < 4; index += 1) emit({ maxBufferedMs: 40, windowMaxBufferedMs: 40, targetMs: 64 });
  assert.equal(playback.getStats().maxBufferAheadMs, 200, "the old peak is still inside the five-window window");
  emit({ maxBufferedMs: 40, windowMaxBufferedMs: 40, targetMs: 64 });
  assert.equal(playback.getStats().maxBufferAheadMs, 40, "the old peak rolls out of the sliding window");
  emit({ maxBufferedMs: 30, windowMaxBufferedMs: 30, windowUnderruns: 2, windowDroppedFrames: 4, targetMs: 56 });
  assert.equal(playback.getStats().maxBufferAheadMs, 40);
  assert.equal(playback.getStats().bufferTargetMs, 56);
  assert.equal(playback.getStats().lateFrames, 3);
  assert.equal(playback.getStats().skippedFrames, 4);
  assert.equal(playback.getStats().bufferResets, 0);
  playback.dispose();
});

test("compat worklet re-sends configure when the buffer cap changes (16 ms step, 500 ms throttle)", async t => {
  installGlobals(t);
  let now = 1_000;
  t.mock.method(performance, "now", () => now);
  let cap = 300;
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
    maxBufferAheadMs: () => cap,
  });
  playback.play(26, 4, opusFrame);
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  const configures = () => node.port.messages
    .map(entry => entry.message)
    .filter(message => message.type === "configure");
  assert.deepEqual(configures(), [{ type: "configure", startBufferedMs: 48, maxBufferedMs: 300 }]);

  // Drift below the 16 ms step is ignored even long after the throttle window.
  now = 1_600;
  cap = 292;
  playback.play(26, 4, opusFrame);
  assert.equal(configures().length, 1);

  // A real change after the throttle window posts a fresh configure.
  cap = 220;
  playback.play(26, 4, opusFrame);
  assert.equal(configures().length, 2);
  assert.deepEqual(configures().at(-1), { type: "configure", startBufferedMs: 48, maxBufferedMs: 220 });

  // A change inside the 500 ms throttle is deferred until the window elapses.
  now = 1_700;
  cap = 180;
  playback.play(26, 4, opusFrame);
  assert.equal(configures().length, 2);
  now = 2_150;
  playback.play(26, 4, opusFrame);
  assert.equal(configures().length, 3);
  assert.deepEqual(configures().at(-1), { type: "configure", startBufferedMs: 48, maxBufferedMs: 180 });
  playback.dispose();
});

test("compat worklet clears stale FIFO audio and restores gain when a speaker switches codec", async t => {
  installGlobals(t);
  let gain = 0.4;
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: clientId => (clientId === 41 ? gain : 1),
    onDecodeError() {},
    onDrop() {},
  });
  playback.play(41, 4, opusFrame);
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  const monoDecoder = FakeDecoder.instances[0]!;
  emitDecoded(monoDecoder, pcmChunk(960, 220));
  playback.play(41, 4, opusFrame);
  emitDecoded(monoDecoder, pcmChunk(960, 220));
  const messagesBeforeSwitch = node.port.messages.map(entry => entry.message);
  const lastMonoPcmIndex = messagesBeforeSwitch
    .map((message, index) => (message.type === "pcm" && message.clientId === 41 ? index : -1))
    .filter(index => index >= 0)
    .at(-1)!;
  assert.equal(messagesBeforeSwitch.filter(message => message.type === "pcm" && message.clientId === 41).length, 2);

  playback.play(41, 5, opusFrame);
  await flush();
  const messages = node.port.messages.map(entry => entry.message);
  const clearIndex = messages
    .map((message, index) => (message.type === "clear" && message.clientId === 41 ? index : -1))
    .filter(index => index >= 0)
    .at(-1)!;
  assert.ok(clearIndex > lastMonoPcmIndex, "codec switch clears the queued mono PCM from the worklet FIFO");
  assert.deepEqual(messages[clearIndex + 1], { type: "volume", clientId: 41, gain: 0.4 }, "gain is restored right after clear");
  assert.equal(monoDecoder.closed, 1, "the previous channel layout decoder is closed");
  assert.equal(FakeDecoder.instances.length, 2, "a stereo decoder is created for codec 5");
  const stereoDecoder = FakeDecoder.instances[1]!;
  assert.notEqual(stereoDecoder, monoDecoder);

  emitDecoded(monoDecoder, pcmChunk(960, 220));
  assert.equal(
    node.port.messages.map(entry => entry.message).filter(message => message.type === "pcm" && message.clientId === 41).length,
    2,
    "late output from the old mono decoder is ignored after the switch",
  );

  emitDecoded(stereoDecoder, {
    format: "f32-planar",
    numberOfFrames: 960,
    numberOfChannels: 2,
    copyTo(destination: Float32Array) { destination.fill(0.25); },
  });
  const pcmsAfterSwitch = node.port.messages
    .map(entry => entry.message)
    .filter(message => message.type === "pcm" && message.clientId === 41);
  assert.equal(pcmsAfterSwitch.length, 3);
  const stereoPcm = pcmsAfterSwitch.at(-1)!;
  assert.equal(stereoPcm.frames, 960);
  assert.equal((stereoPcm.left as Float32Array).length, 960);
  assert.equal((stereoPcm.right as Float32Array).length, 960);
  playback.dispose();
});

test("compat worklet re-anchors a sustained out-of-window seq jump on the fourth frame without phantom concealment", async t => {
  installGlobals(t);
  let drops = 0;
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() { drops++; },
  });
  playback.play(22, 4, opusFrame, { seq: 10 });
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  const decoder = FakeDecoder.instances.at(-1)!;
  let decodeCalls = 0;
  const originalDecode = decoder.decode.bind(decoder);
  decoder.decode = () => {
    decodeCalls += 1;
    originalDecode();
  };
  emitDecoded(decoder, pcmChunk(960, 150));
  await flush();

  const pcmCount = () => node.port.messages.filter(entry => entry.message.type === "pcm").length;
  const clearCount = () => node.port.messages.filter(entry => entry.message.type === "clear").length;
  const baselinePcm = pcmCount();
  const baselineClears = clearCount();
  assert.equal(baselinePcm, 1);
  assert.equal(baselineClears, 0);
  assert.equal(playback.getStats().lateFrames, 0);
  assert.equal(playback.getStats().concealedFrames, 0);
  assert.equal(playback.getStats().bufferResets, 0);

  const sendAndMaybeDecode = async (seq: number): Promise<boolean> => {
    const before = decodeCalls;
    playback.play(22, 4, opusFrame, { seq });
    const decoded = decodeCalls > before;
    if (decoded) emitDecoded(decoder, pcmChunk(960, 150));
    await flush();
    return decoded;
  };

  for (const seq of [200, 201, 202]) {
    await sendAndMaybeDecode(seq);
    assert.equal(pcmCount(), baselinePcm, `seq ${seq} must not post PCM while the re-anchor streak builds`);
  }
  assert.equal(clearCount(), baselineClears, "no clear before the re-anchor streak completes");
  assert.equal(playback.getStats().lateFrames, 3, "the first three out-of-window frames count as late");
  assert.equal(playback.getStats().concealedFrames, 0);

  assert.equal(await sendAndMaybeDecode(203), true, "the fourth out-of-window frame decodes and plays");
  assert.equal(pcmCount(), baselinePcm + 1, "the re-anchor frame is posted as real PCM");
  assert.equal(clearCount(), baselineClears + 1, "re-anchor flushes the worklet backlog");
  assert.equal(playback.getStats().lateFrames, 3, "the re-anchor frame itself is not counted late");
  assert.equal(playback.getStats().concealedFrames, 0, "re-anchor inserts no phantom concealment");
  assert.equal(playback.getStats().bufferResets, 1, "re-anchor counts as one buffer reset");
  const messages = node.port.messages.map(entry => entry.message);
  const clearIndex = messages
    .map((message, index) => (message.type === "clear" ? index : -1))
    .filter(index => index >= 0)
    .at(-1)!;
  assert.ok(clearIndex >= 0, "re-anchor posts a clear to the worklet");
  assert.deepEqual(messages[clearIndex + 1], { type: "volume", clientId: 22, gain: 1 }, "gain is restored right after the re-anchor clear");
  assert.equal(messages.filter(message => message.type === "pcm").at(-1)!.concealed, undefined, "the re-anchor frame is real, not concealed");

  for (const seq of [204, 205, 206, 207, 208, 209, 210]) {
    assert.equal(await sendAndMaybeDecode(seq), true, `seq ${seq} plays after the re-anchor`);
  }
  assert.equal(pcmCount(), baselinePcm + 8, "all seven contiguous frames after the re-anchor are real PCM");
  assert.equal(clearCount(), baselineClears + 1, "no further clear on contiguous frames");
  assert.equal(playback.getStats().lateFrames, 3, "lateFrames stops growing after the re-anchor");
  assert.equal(playback.getStats().concealedFrames, 0);
  assert.equal(drops, 0);
  playback.dispose();
});

test("compat worklet drops isolated out-of-window seq frames as late and resets the streak on forward progress", async t => {
  installGlobals(t);
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
  });
  playback.play(27, 4, opusFrame, { seq: 10 });
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  const decoder = FakeDecoder.instances.at(-1)!;
  let decodeCalls = 0;
  const originalDecode = decoder.decode.bind(decoder);
  decoder.decode = () => {
    decodeCalls += 1;
    originalDecode();
  };
  emitDecoded(decoder, pcmChunk(960, 150));
  await flush();

  const pcmCount = () => node.port.messages.filter(entry => entry.message.type === "pcm").length;
  const clearCount = () => node.port.messages.filter(entry => entry.message.type === "clear").length;
  assert.equal(pcmCount(), 1);
  assert.equal(clearCount(), 0);

  const sendAndMaybeDecode = async (seq: number): Promise<boolean> => {
    const before = decodeCalls;
    playback.play(27, 4, opusFrame, { seq });
    const decoded = decodeCalls > before;
    if (decoded) emitDecoded(decoder, pcmChunk(960, 150));
    await flush();
    return decoded;
  };

  await sendAndMaybeDecode(200);
  await sendAndMaybeDecode(201);
  assert.equal(pcmCount(), 1, "isolated out-of-window frames must not post PCM");
  assert.equal(clearCount(), 0, "two out-of-window frames must not re-anchor");
  assert.equal(playback.getStats().lateFrames, 2);

  assert.equal(await sendAndMaybeDecode(11), true);
  assert.equal(pcmCount(), 2, "seq 11 plays after the late pair");
  assert.equal(playback.getStats().lateFrames, 2, "the forward frame is not late");

  await sendAndMaybeDecode(200);
  await sendAndMaybeDecode(201);
  assert.equal(clearCount(), 0, "the forward frame reset the streak before the second pair");
  assert.equal(playback.getStats().lateFrames, 4);

  assert.equal(await sendAndMaybeDecode(12), true);
  assert.equal(pcmCount(), 3, "real frames 10, 11 and 12 all reach the worklet");
  assert.equal(clearCount(), 0, "no re-anchor clear happened for either late pair");
  assert.equal(playback.getStats().lateFrames, 4, "four isolated late frames in total");
  assert.equal(playback.getStats().concealedFrames, 0);
  playback.dispose();
});

test("compat worklet starts from a non-zero seq and wraps 255 to 0 without concealment or late drops", async t => {
  installGlobals(t);
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() {},
    onDrop() {},
  });
  playback.play(28, 4, opusFrame, { seq: 250 });
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  const decoder = FakeDecoder.instances.at(-1)!;
  let decodeCalls = 0;
  const originalDecode = decoder.decode.bind(decoder);
  decoder.decode = () => {
    decodeCalls += 1;
    originalDecode();
  };
  emitDecoded(decoder, pcmChunk(960, 150));
  await flush();

  const sendAndMaybeDecode = async (seq: number): Promise<boolean> => {
    const before = decodeCalls;
    playback.play(28, 4, opusFrame, { seq });
    const decoded = decodeCalls > before;
    if (decoded) emitDecoded(decoder, pcmChunk(960, 150));
    await flush();
    return decoded;
  };

  for (const seq of [251, 252, 253, 254, 255, 0, 1, 2]) {
    assert.equal(await sendAndMaybeDecode(seq), true, `seq ${seq} is decoded and played`);
  }
  const messages = node.port.messages.map(entry => entry.message);
  const pcms = messages.filter(message => message.type === "pcm");
  assert.equal(pcms.length, 9, "all nine frames (seed 250 through wrap-around 2) are posted as real PCM");
  assert.equal(pcms.filter(message => message.concealed === true).length, 0);
  assert.equal(messages.filter(message => message.type === "clear").length, 0);
  const stats = playback.getStats();
  assert.equal(stats.concealedFrames, 0);
  assert.equal(stats.lateFrames, 0);
  assert.equal(stats.bufferResets, 0);
  playback.dispose();
});

test("compat worklet drops an orphaned decoded chunk when decode metadata is already empty and closes it once", async t => {
  installGlobals(t);
  let decodeErrors = 0;
  let resolveReady!: () => void;
  const ready = new Promise<void>(resolve => { resolveReady = resolve; });
  const playback = createCompatPlayback({
    getContext: () => fakeContext(),
    getVolume: () => 1,
    onDecodeError() { decodeErrors++; },
    onDrop() {},
    createWasmDecoder: async () => ({ ready, decodeFrame: async () => ({}), free() {} }),
  });
  playback.play(33, 4, opusFrame, { seq: 5 });
  await flush();
  const node = FakeWorkletNode.instances[0]!;
  const decoder = FakeDecoder.instances.at(-1)!;
  const pcmCount = () => node.port.messages.filter(entry => entry.message.type === "pcm").length;
  assert.equal(pcmCount(), 0);

  // The decoder error starts a WASM switch: queued decode metadata is cleared
  // and the decoder is closed while one output callback is still in flight.
  decoder.callbacks.error(new Error("decoder reset"));
  let closes = 0;
  const inFlightChunk = {
    ...pcmChunk(960, 150),
    close() { closes += 1; },
  };
  assert.doesNotThrow(() => decoder.callbacks.output(inFlightChunk));
  assert.equal(pcmCount(), 0, "orphaned PCM without metadata must not reach the worklet");
  assert.equal(closes, 1, "the orphaned chunk is closed exactly once");
  assert.equal(decodeErrors, 1, "dropping the chunk does not report a decode error");

  resolveReady();
  await flush();
  await flush();
  playback.dispose();
});

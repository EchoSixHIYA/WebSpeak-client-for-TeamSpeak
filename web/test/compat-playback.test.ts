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

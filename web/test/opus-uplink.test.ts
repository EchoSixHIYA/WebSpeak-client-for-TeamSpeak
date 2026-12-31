import assert from "node:assert/strict";
import { test } from "node:test";
import { createOpusUplink, resolveOpusUplinkProfile } from "../src/voice/opus-uplink.ts";

function fakeUplink(packetSizes?: number[], availableBytes?: () => number) {
  let output: ((chunk: { byteLength: number; copyTo(target: Uint8Array): void }) => void) | null = null;
  const encoded: AudioData[] = [];
  const sent: Uint8Array[] = [];
  let dropped = 0;
  let configured = false;
  const encoder = {
    state: "unconfigured" as "unconfigured" | "configured" | "closed",
    encodeQueueSize: 0,
    configure() { configured = true; this.state = "configured"; },
    encode(data: AudioData) {
      if (this.state !== "configured") throw new DOMException("Encoder is not configured", "InvalidStateError");
      encoded.push(data);
      const byteLength = packetSizes?.[encoded.length - 1] ?? 3;
      output?.({ byteLength, copyTo(target: Uint8Array) { target.set([1, 2, 3]); } });
    },
    reset() { this.state = "unconfigured"; },
    close() { this.state = "closed"; },
  };
  const uplink = createOpusUplink({
    availableBytes,
    send(frame) { sent.push(frame); return true; },
    onDrop() { dropped++; },
    onFallback() {},
    createEncoder: (nextOutput) => { output = nextOutput; return encoder; },
    createAudioData: () => ({}) as AudioData,
  });
  return { uplink, encoded, sent, encoder, configured: () => configured, dropped: () => dropped };
}

test("Opus uplink accumulates 960 samples, emits tagged frames and resets on VOX close", async () => {
  const f = fakeUplink();
  assert.equal(await f.uplink.init(), true);
  assert.equal(f.configured(), true);
  f.uplink.push(new Float32Array(960));
  assert.equal(f.encoded.length, 1);
  assert.deepEqual([...f.sent[0]!], [2, 1, 2, 3]);
  f.uplink.push(new Float32Array(480));
  assert.equal(f.encoded.length, 1);
  f.uplink.push(new Float32Array(480));
  assert.equal(f.encoded.length, 2);
  f.uplink.resetStream();
  assert.equal(f.encoder.state, "configured");
  f.uplink.push(new Float32Array(960));
  assert.equal(f.encoded.length, 3);
  f.uplink.disable();
  assert.equal(f.uplink.active, false);
});

test("Opus reserves the first mixed live packet by encoded size across 1024-sample capture chunks", async () => {
  // Two 1024-sample history chunks leave 128 samples in the first live packet.
  const f = fakeUplink([30, 54, 92, 47], () => 55 + 93);
  assert.equal(await f.uplink.init(), true);
  f.uplink.resetStream(2 * 1024);
  f.uplink.push(new Float32Array(2 * 1024));
  assert.equal(f.sent.length, 0);
  f.uplink.push(new Float32Array(1024));
  assert.deepEqual(f.sent.map(packet => packet.byteLength), [55, 93]);
  assert.equal(f.dropped(), 1);
  f.uplink.push(new Float32Array(1024));
  assert.deepEqual(f.sent.map(packet => packet.byteLength), [55, 93, 48]);
});

test("an encoder error partway through a large capture chunk exits the loop and falls back", async () => {
  const f = fakeUplink();
  await f.uplink.init();
  f.encoder.encode = () => { throw new DOMException("Encoding failed", "EncodingError"); };
  assert.equal(f.uplink.push(new Float32Array(4096)), false);
  assert.equal(f.uplink.active, false);
});

test("Opus uplink cancels initialization when disabled during capability detection", async t => {
  const previousEncoder = globalThis.AudioEncoder;
  let resolveSupport!: (value: { supported: boolean }) => void;
  let constructed = 0;
  (globalThis as unknown as { AudioEncoder: unknown }).AudioEncoder = class {
    static isConfigSupported() {
      return new Promise<{ supported: boolean }>(resolve => { resolveSupport = resolve; });
    }
    constructor() { constructed++; }
  };
  t.after(() => { (globalThis as unknown as { AudioEncoder: unknown }).AudioEncoder = previousEncoder; });

  const uplink = createOpusUplink({ send() { return true; }, onDrop() {}, onFallback() {} });
  const initializing = uplink.init();
  uplink.disable();
  resolveSupport({ supported: true });
  assert.equal(await initializing, false);
  assert.equal(uplink.active, false);
  assert.equal(constructed, 0);
});

test("Opus uplink retains a frame while the encoder queue is full", async () => {
  const f = fakeUplink();
  assert.equal(await f.uplink.init(), true);
  f.encoder.encodeQueueSize = 4;
  f.uplink.push(new Float32Array(960));
  assert.equal(f.encoded.length, 0);
  assert.equal(f.dropped(), 0);
  f.encoder.encodeQueueSize = 0;
  f.uplink.push(new Float32Array(960));
  assert.equal(f.encoded.length, 2);
  assert.equal(f.sent.length, 2);
  assert.equal(f.dropped(), 0);
});

test("Opus uplink drains a synchronous VOX pre-roll burst through its bounded encoder queue", async () => {
  let output: ((chunk: { byteLength: number; copyTo(target: Uint8Array): void }) => void) | null = null;
  let encoded = 0;
  const sent: Uint8Array[] = [];
  const encoder = {
    state: "unconfigured" as "unconfigured" | "configured" | "closed",
    encodeQueueSize: 0,
    configure() { this.state = "configured"; },
    encode() {
      if (this.state !== "configured") throw new DOMException("Encoder is not configured", "InvalidStateError");
      this.encodeQueueSize++;
      encoded++;
    },
    completeOne() {
      assert.ok(this.encodeQueueSize > 0);
      this.encodeQueueSize--;
      output?.({ byteLength: 3, copyTo(target: Uint8Array) { target.set([1, 2, 3]); } });
    },
    reset() { this.state = "unconfigured"; this.encodeQueueSize = 0; },
    close() { this.state = "closed"; },
  };
  let dropped = 0;
  const uplink = createOpusUplink({
    send(frame) { sent.push(frame); return true; },
    onDrop() { dropped++; },
    onFallback() {},
    createEncoder: nextOutput => { output = nextOutput; return encoder; },
    createAudioData: () => ({}) as AudioData,
  });

  assert.equal(await uplink.init(), true);
  uplink.push(new Float32Array(960 * 13));
  assert.equal(encoded, 4, "the encoder's in-flight queue stays capped");
  assert.equal(sent.length, 0, "encoded output is still pending");

  for (let index = 0; index < 13; index++) encoder.completeOne();

  assert.equal(encoded, 13);
  assert.equal(sent.length, 13);
  assert.equal(dropped, 0);
});

test("Opus uplink bounds retained PCM and drops oldest frames when input overruns the cap", async () => {
  let output: ((chunk: { byteLength: number; copyTo(target: Uint8Array): void }) => void) | null = null;
  let encodeQueueSize = 0;
  let encoded = 0;
  const sent: Uint8Array[] = [];
  const encoder = {
    state: "unconfigured" as "unconfigured" | "configured" | "closed",
    get encodeQueueSize() { return encodeQueueSize; },
    configure() { this.state = "configured"; },
    encode() { encodeQueueSize++; encoded++; },
    completeOne() {
      assert.ok(encodeQueueSize > 0);
      encodeQueueSize--;
      output?.({ byteLength: 3, copyTo(target: Uint8Array) { target.set([1, 2, 3]); } });
    },
    reset() { this.state = "unconfigured"; encodeQueueSize = 0; },
    close() { this.state = "closed"; },
  };
  let dropped = 0;
  const uplink = createOpusUplink({
    send(frame) { sent.push(frame); return true; },
    onDrop() { dropped++; },
    onFallback() {},
    createEncoder: nextOutput => { output = nextOutput; return encoder; },
    createAudioData: () => ({}) as AudioData,
  });

  assert.equal(await uplink.init(), true);
  uplink.push(new Float32Array(960 * 30));
  assert.equal(encoded, 4, "the encoder's in-flight queue stays capped");
  assert.equal(dropped, 2, "only frames beyond the 4 in-flight + 24 retained budget are discarded");

  for (let index = 0; index < 28; index++) encoder.completeOne();

  assert.equal(encoded, 28);
  assert.equal(sent.length, 28);
  assert.equal(dropped, 2);
});

const DEFAULT_CONFIG = {
  codec: "opus",
  sampleRate: 48_000,
  numberOfChannels: 1,
  bitrate: 24_000,
  opus: {
    frameDuration: 20_000,
    complexity: 5,
    packetlossperc: 10,
    useinbandfec: true,
    usedtx: false,
  },
};

test("resolveOpusUplinkProfile maps loss tiers and keeps FEC/DTX invariants", () => {
  for (const hints of [undefined, null, {}, { packetLossPct: null }, { packetLossPct: Number.NaN }, { packetLossPct: 0 }, { packetLossPct: 1.5 }, { packetLossPct: 2 }]) {
    const profile = resolveOpusUplinkProfile(hints as never);
    assert.equal(profile.level, "good");
    assert.equal(profile.bitrate, 24_000);
    assert.equal(profile.packetlossperc, 10);
  }
  for (const loss of [2.1, 5, 8]) {
    const profile = resolveOpusUplinkProfile({ packetLossPct: loss, rttMs: 40 });
    assert.equal(profile.level, "medium");
    assert.equal(profile.bitrate, 28_000);
    assert.equal(profile.packetlossperc, 20);
  }
  for (const loss of [8.01, 12, 30]) {
    const profile = resolveOpusUplinkProfile({ packetLossPct: loss });
    assert.equal(profile.level, "high");
    assert.equal(profile.bitrate, 32_000);
    assert.equal(profile.packetlossperc, 30);
  }
});

function fakeAdaptiveUplink() {
  const configureCalls: AudioEncoderConfig[] = [];
  const encodedSamples: number[] = [];
  const sent: Uint8Array[] = [];
  let output: ((chunk: { byteLength: number; copyTo(target: Uint8Array): void }) => void) | null = null;
  let resets = 0;
  let encodes = 0;
  const encoder = {
    state: "unconfigured" as "unconfigured" | "configured" | "closed",
    encodeQueueSize: 0,
    configure(config: AudioEncoderConfig) {
      configureCalls.push(config);
      this.state = "configured";
    },
    encode(data: AudioData) {
      if (this.state !== "configured") throw new DOMException("Encoder is not configured", "InvalidStateError");
      encodes++;
      encodedSamples.push(((data as unknown as { sample: number }).sample));
      output?.({ byteLength: 3, copyTo(target: Uint8Array) { target.set([1, 2, 3]); } });
    },
    reset() {
      resets++;
      this.state = "unconfigured";
    },
    close() { this.state = "closed"; },
  };
  const uplink = createOpusUplink({
    send(frame) { sent.push(frame); return true; },
    onDrop() {},
    onFallback() {},
    createEncoder: nextOutput => { output = nextOutput; return encoder; },
    createAudioData: (frame, timestampUs) => ({ sample: frame[0], timestampUs }) as unknown as AudioData,
  });
  return { uplink, configureCalls, encodedSamples, sent, encoder, resets: () => resets, encodes: () => encodes };
}

test("Opus uplink keeps the exact default config and only applies hints at init/resetStream boundaries", async () => {
  const f = fakeAdaptiveUplink();
  assert.equal(await f.uplink.init(), true);
  assert.equal(f.configureCalls.length, 1);
  assert.deepEqual(f.configureCalls[0], DEFAULT_CONFIG);
  assert.equal(f.resets(), 0);

  // Default encode path: no reconfigure/reset.
  f.uplink.push(new Float32Array(960).fill(0.25));
  assert.equal(f.encodes(), 1);
  assert.equal(f.configureCalls.length, 1);
  assert.equal(f.resets(), 0);

  // High loss arrives mid-utterance: must be remembered, not applied mid-stream.
  f.uplink.setNetworkHints({ packetLossPct: 15, rttMs: 180 });
  f.uplink.push(new Float32Array(960).fill(0.5));
  assert.equal(f.encodes(), 2);
  assert.equal(f.configureCalls.length, 1, "speech must not be interrupted by reconfigure");
  assert.equal(f.resets(), 0, "speech must not be interrupted by reset");

  // Next stream boundary applies the high-loss profile.
  f.uplink.resetStream();
  assert.equal(f.resets(), 1);
  assert.equal(f.configureCalls.length, 2);
  assert.equal(f.configureCalls[1]!.bitrate, 32_000);
  assert.equal(f.configureCalls[1]!.opus?.packetlossperc, 30);
  assert.equal(f.configureCalls[1]!.opus?.useinbandfec, true);
  assert.equal(f.configureCalls[1]!.opus?.usedtx, false);

  // Medium loss also waits for a boundary.
  f.uplink.setNetworkHints({ packetLossPct: 5 });
  f.uplink.push(new Float32Array(960));
  assert.equal(f.configureCalls.length, 2);
  f.uplink.resetStream();
  assert.equal(f.configureCalls.length, 3);
  assert.equal(f.configureCalls[2]!.bitrate, 28_000);
  assert.equal(f.configureCalls[2]!.opus?.packetlossperc, 20);

  // Recovery to healthy (or missing hints) restores the default profile.
  f.uplink.setNetworkHints({ packetLossPct: 0.5 });
  f.uplink.resetStream();
  assert.deepEqual(f.configureCalls[3], DEFAULT_CONFIG);
  f.uplink.setNetworkHints({ packetLossPct: null });
  f.uplink.resetStream();
  assert.deepEqual(f.configureCalls[4], DEFAULT_CONFIG);
  assert.ok(f.configureCalls.every(config => config.opus?.usedtx === false && config.opus?.useinbandfec === true));
  assert.equal(f.configureCalls.every(config => config.opus?.frameDuration === 20_000 && config.opus?.complexity === 5), true);
});

test("Opus uplink init keeps the profile captured before awaiting isConfigSupported", async () => {
  const previous = (globalThis as unknown as { AudioEncoder?: unknown }).AudioEncoder;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const checked: AudioEncoderConfig[] = [];
  const configured: AudioEncoderConfig[] = [];
  class DelayedEncoder {
    state: "unconfigured" | "configured" | "closed" = "unconfigured";
    encodeQueueSize = 0;
    static async isConfigSupported(config: AudioEncoderConfig) {
      checked.push(config);
      await gate;
      return { supported: true };
    }
    constructor(public init: unknown) {}
    configure(config: AudioEncoderConfig) { configured.push(config); this.state = "configured"; }
    encode() {}
    reset() { this.state = "unconfigured"; }
    close() { this.state = "closed"; }
  }
  (globalThis as unknown as { AudioEncoder: unknown }).AudioEncoder = DelayedEncoder;
  try {
    const uplink = createOpusUplink({ send: () => true, onDrop() {}, onFallback() {} });
    const initPromise = uplink.init();
    // A high-loss hint arrives while isConfigSupported() is still pending.
    uplink.setNetworkHints({ packetLossPct: 20 });
    release();
    assert.equal(await initPromise, true);
    assert.equal(checked.length, 1);
    assert.equal(checked[0]!.bitrate, 24_000);
    assert.equal(configured.length, 1);
    assert.equal(configured[0]!.bitrate, 24_000, "configure() uses the same profile as the support check");
    assert.equal(configured[0]!.opus?.packetlossperc, 10);
    assert.equal(uplink.profile.level, "good");
    // The hint is only applied at the next stream boundary.
    uplink.resetStream();
    assert.equal(configured.at(-1)!.bitrate, 32_000);
    assert.equal(uplink.profile.level, "high");
    uplink.close();
  } finally {
    if (previous === undefined) delete (globalThis as unknown as { AudioEncoder?: unknown }).AudioEncoder;
    else (globalThis as unknown as { AudioEncoder: unknown }).AudioEncoder = previous;
  }
});


test("Opus encoder configuration failure releases the candidate", async () => {
  let closes = 0;
  let fallbacks = 0;
  const uplink = createOpusUplink({
    send: () => true, onDrop: () => {}, onFallback: () => { fallbacks++; },
    createEncoder: () => ({
      state: "unconfigured",
      encodeQueueSize: 0,
      configure() { throw new Error("unsupported profile"); },
      encode() {}, reset() {}, close() { closes++; },
    }),
  });
  assert.equal(await uplink.init(), false);
  assert.equal(closes, 1);
  assert.equal(fallbacks, 1);
  assert.equal(uplink.active, false);
});

test("Opus encode failure closes the input AudioData", async () => {
  let closes = 0;
  const uplink = createOpusUplink({
    send: () => true, onDrop: () => {}, onFallback: () => {},
    createEncoder: () => ({
      state: "configured",
      encodeQueueSize: 0,
      configure() {}, encode() { throw new Error("encode failed"); }, reset() {}, close() {},
    }),
    createAudioData: () => ({ close() { closes++; } }) as AudioData,
  });
  assert.equal(await uplink.init(), true);
  assert.equal(uplink.push(new Float32Array(960)), false);
  assert.equal(closes, 1);
});

test("Opus dequeue releases retained PCM even before output arrives", async () => {
  let encodes = 0;
  const encoder = {
    state: "configured" as const,
    encodeQueueSize: 4,
    ondequeue: null as ((event: Event) => void) | null,
    configure() {},
    encode() { this.encodeQueueSize++; encodes++; },
    reset() {}, close() {},
  };
  const uplink = createOpusUplink({
    send: () => true, onDrop: () => {}, onFallback: () => {},
    createEncoder: () => encoder,
    createAudioData: () => ({}) as AudioData,
  });
  assert.equal(await uplink.init(), true);
  uplink.push(new Float32Array(960));
  assert.equal(encodes, 0);
  encoder.encodeQueueSize = 3;
  encoder.ondequeue?.(new Event("dequeue"));
  assert.equal(encodes, 1);
  assert.equal(encoder.encodeQueueSize, 4);
  uplink.close();
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import path from "node:path";

const workletPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/compat-voice-worklet.js");

function loadWorklet() {
  const telemetry: Array<Record<string, number | string>> = [];
  const context: Record<string, unknown> = {
    sampleRate: 48_000,
    currentTime: 0,
    Float32Array,
    Math,
    Number,
    Map,
    Set,
    console,
  };
  class AudioWorkletProcessor {
    port: { onmessage: ((event: { data: unknown }) => void) | null; postMessage(message: Record<string, number | string>): void };
    constructor() {
      this.port = {
        onmessage: null,
        postMessage: message => { telemetry.push(message); },
      };
    }
  }
  let Registered: new () => {
    port: { onmessage: ((event: { data: unknown }) => void) | null };
    process(inputs: unknown[], outputs: Float32Array[][]): boolean;
  };
  context.AudioWorkletProcessor = AudioWorkletProcessor;
  context.registerProcessor = (_name: string, ctor: typeof Registered) => { Registered = ctor; };
  vm.runInNewContext(readFileSync(workletPath, "utf8"), context, { filename: "compat-voice-worklet.js" });
  const processor = new Registered!();
  const send = (data: unknown) => processor.port.onmessage?.({ data });
  const runQuantum = () => {
    const left = new Float32Array(128);
    const right = new Float32Array(128);
    processor.process([], [[left, right]]);
    context.currentTime = (context.currentTime as number) + 128 / 48_000;
    return { left, right };
  };
  const runSamples = (samples: number) => {
    const out: number[] = [];
    let remaining = samples;
    while (remaining > 0) {
      const { left } = runQuantum();
      const take = Math.min(remaining, left.length);
      for (let i = 0; i < take; i += 1) out.push(left[i]);
      remaining -= take;
    }
    return out;
  };
  const pcm = (clientId: number, value: number, frames = 960, channels: 1 | 2 = 1, rightValue = value) => {
    const left = new Float32Array(frames).fill(value);
    const right = channels === 2 ? new Float32Array(frames).fill(rightValue) : null;
    send({ type: "pcm", clientId, left, right, frames });
  };
  return { context, send, runQuantum, runSamples, pcm, telemetry };
}

test("worklet waits for a 40 ms start-up cushion before producing audio", () => {
  const w = loadWorklet();
  w.pcm(10, 0.5);
  const beforeStart = w.runSamples(1_920);
  assert.ok(beforeStart.every(sample => sample === 0), "20 ms of audio must not start playback");

  w.pcm(10, 0.5);
  const first = w.runQuantum();
  assert.ok(Math.abs(first.left[0] - Math.tanh(0.5)) < 1e-6, "the second 20 ms frame crosses the 40 ms threshold");
  assert.ok(Math.abs(first.right[0] - Math.tanh(0.5)) < 1e-6, "mono speaker is duplicated to both output channels");
});

test("worklet caps its queue at 300 ms by dropping the oldest chunks", () => {
  const w = loadWorklet();
  for (let index = 0; index < 20; index += 1) {
    // 20 x 20 ms = 400 ms; only the newest 15 chunks (300 ms) should survive.
    w.pcm(10, (index + 1) / 100);
  }
  const first = w.runQuantum();
  assert.ok(Math.abs(first.left[0] - Math.tanh(0.06)) < 1e-6, "dropped the first five chunks and started at chunk 6");
  const samples = w.runSamples(14 * 960);
  assert.ok(samples.every(sample => Number.isFinite(sample)));
});

test("worklet re-buffers 40 ms after an underrun without clearing its decoder state", () => {
  const w = loadWorklet();
  w.pcm(10, 0.4);
  w.pcm(10, 0.4);
  const play = w.runSamples(1_920);
  assert.ok(Math.abs(play[0] - Math.tanh(0.4)) < 1e-6);
  const silence = w.runSamples(128);
  assert.ok(silence.every(sample => sample === 0), "an empty queue outputs silence");

  w.pcm(10, 0.3);
  const afterOne = w.runSamples(960);
  assert.ok(afterOne.every(sample => sample === 0), "a single 20 ms frame is not enough after an underrun");
  w.pcm(10, 0.3);
  const restarted = w.runQuantum();
  assert.ok(Math.abs(restarted.left[0] - Math.tanh(0.3)) < 1e-6, "restarted once the 40 ms cushion accumulated again");
});

test("worklet mixes speakers with per-speaker gain and soft clipping", () => {
  const w = loadWorklet();
  w.send({ type: "volume", clientId: 2, gain: 0.5 });
  w.pcm(1, 0.25);
  w.pcm(1, 0.25);
  w.pcm(2, 0.5, 960, 2, 0.5);
  w.pcm(2, 0.5, 960, 2, 0.5);
  const mixed = w.runQuantum();
  const expected = Math.tanh(0.25 + 0.5 * 0.5);
  assert.ok(Math.abs(mixed.left[0] - expected) < 1e-6);
  assert.ok(Math.abs(mixed.right[0] - Math.tanh(0.25 + 0.5 * 0.5)) < 1e-6);
});

test("worklet clears a speaker on demand and removes idle speakers", () => {
  const w = loadWorklet();
  w.pcm(1, 0.5);
  w.pcm(1, 0.5);
  w.send({ type: "clear", clientId: 1 });
  const cleared = w.runSamples(128);
  assert.ok(cleared.every(sample => sample === 0));

  w.pcm(2, 0.5);
  w.pcm(2, 0.5);
  assert.ok(Math.abs(w.runQuantum().left[0] - Math.tanh(0.5)) < 1e-6);
  w.context.currentTime = (w.context.currentTime as number) + 6;
  assert.ok(w.runQuantum().left.every(sample => sample === 0));
});

test("worklet applies a pending speaker volume and discards it when cleared", () => {
  const w = loadWorklet();
  w.send({ type: "volume", clientId: 3, gain: 0.5 });
  w.pcm(3, 0.4);
  w.pcm(3, 0.4);
  assert.ok(Math.abs(w.runQuantum().left[0] - Math.tanh(0.2)) < 1e-6);
  w.send({ type: "clear", clientId: 3 });

  w.send({ type: "volume", clientId: 4, gain: 0.2 });
  w.send({ type: "clear", clientId: 4 });
  w.pcm(4, 0.4);
  w.pcm(4, 0.4);
  assert.ok(Math.abs(w.runQuantum().left[0] - Math.tanh(0.4)) < 1e-6, "clear before the speaker exists drops the pending gain");
});

test("worklet preserves mute and reduced gain when a speaker resumes after idle eviction", () => {
  for (const gain of [0, 0.25]) {
    const w = loadWorklet();
    w.send({ type: "volume", clientId: 1, gain });
    w.pcm(1, 0.5);
    w.pcm(1, 0.5);
    assert.ok(Math.abs(w.runQuantum().left[0] - Math.tanh(0.5 * gain)) < 1e-6);

    w.context.currentTime = (w.context.currentTime as number) + 6;
    assert.ok(w.runQuantum().left.every(sample => sample === 0));
    w.pcm(1, 0.5);
    w.pcm(1, 0.5);
    assert.ok(Math.abs(w.runQuantum().left[0] - Math.tanh(0.5 * gain)) < 1e-6);

    w.context.currentTime = (w.context.currentTime as number) + 6;
    w.runQuantum();
    w.send({ type: "clear", clientId: 1 });
    w.pcm(1, 0.5);
    w.pcm(1, 0.5);
    assert.ok(Math.abs(w.runQuantum().left[0] - Math.tanh(0.5)) < 1e-6, "explicit clear forgets the idle speaker gain");
  }
});

test("worklet telemetry reports droppedFrames after queue overflow", () => {
  const w = loadWorklet();
  for (let index = 0; index < 20; index += 1) w.pcm(10, 0.2);
  for (let index = 0; index < 128; index += 1) w.runQuantum();
  const telemetry = w.telemetry.at(-1) as Record<string, number | string>;
  assert.equal(telemetry.type, "telemetry");
  assert.equal(telemetry.droppedFrames, 5);
  assert.equal(Object.hasOwn(telemetry, "droppedSamples"), false);
});

test("a short talk spurt plays after a bounded wait instead of leaking into the next utterance", () => {
  const w = loadWorklet();
  w.pcm(10, 0.5);
  const samples = w.runSamples(4800);
  assert.equal(samples.filter(value => value > 0).length, 960);
  w.pcm(10, 0.25);
  assert.ok(w.runSamples(128).every(value => value === 0));
});

test("a normal end of speech is not a late packet, but a short starvation gap is counted once", () => {
  const w = loadWorklet();
  const count = () => w.telemetry.reduce((total, sample) => total + Number(sample.underruns), 0);
  w.pcm(10, 0.5, 1920);
  w.runSamples(24000);
  assert.equal(count(), 0, "draining the last chunk and going quiet is expected");
  w.pcm(10, 0.5, 1920);
  w.runSamples(3840);
  w.pcm(10, 0.5, 1920);
  w.runSamples(24000);
  assert.equal(count(), 1, "only the brief gap during playback is counted");
});

test("worklet telemetry reports the configured target and the live backlog", () => {
  const defaults = loadWorklet();
  for (let index = 0; index < 128; index += 1) defaults.runQuantum();
  assert.equal((defaults.telemetry.at(-1) as Record<string, number>).targetMs, 40, "default start cushion is reported as targetMs");

  const w = loadWorklet();
  w.send({ type: "configure", startBufferedMs: 60, maxBufferedMs: 240 });
  for (let index = 0; index < 128; index += 1) w.runQuantum();
  const idle = w.telemetry.at(-1) as Record<string, number | string>;
  assert.equal(idle.type, "telemetry");
  assert.equal(idle.targetMs, 60);
  assert.equal(idle.bufferedMs, 0);
  assert.equal(idle.windowMaxBufferedMs, 0);

  // Queue a 60 ms cushion just before the next telemetry boundary: the
  // speaker starts immediately and drains 8 quanta (1024 samples) before the
  // message is emitted, leaving 1856 samples (38.67 -> 39 ms) queued.
  for (let index = 0; index < 120; index += 1) w.runQuantum();
  w.pcm(10, 0.3);
  w.pcm(10, 0.3);
  w.pcm(10, 0.3);
  for (let index = 0; index < 8; index += 1) w.runQuantum();
  const busy = w.telemetry.at(-1) as Record<string, number | string>;
  assert.equal(busy.targetMs, 60);
  assert.equal(busy.bufferedMs, 39);
  assert.equal(busy.windowMaxBufferedMs, 60);
  assert.equal(busy.maxBufferedMs, 60);

  // The backlog drains to zero in the following window.
  for (let index = 0; index < 128; index += 1) w.runQuantum();
  const drained = w.telemetry.at(-1) as Record<string, number | string>;
  assert.equal(drained.bufferedMs, 0);
  assert.equal(drained.windowMaxBufferedMs, 0);
});

test("clear followed by a volume re-send drops stale audio and keeps the user's gain", () => {
  const w = loadWorklet();
  w.send({ type: "volume", clientId: 5, gain: 0.3 });
  w.pcm(5, 0.8);
  w.pcm(5, 0.8);
  w.send({ type: "clear", clientId: 5 });
  w.send({ type: "volume", clientId: 5, gain: 0.3 });
  w.pcm(5, 0.4);
  w.pcm(5, 0.4);
  const out = w.runQuantum();
  assert.ok(Math.abs(out.left[0] - Math.tanh(0.4 * 0.3)) < 1e-6, "stale audio is gone and gain 0.3 is applied");
});

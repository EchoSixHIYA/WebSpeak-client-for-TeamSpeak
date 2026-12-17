import assert from "node:assert/strict";
import test from "node:test";

const SAMPLE_RATE = 48000;
const BLOCK = 128;
globalThis.sampleRate = SAMPLE_RATE;

const registered = new Map();
globalThis.AudioWorkletProcessor = class {
  constructor() {
    this.port = { onmessage: null, postMessage() {} };
  }
};
globalThis.registerProcessor = (name, constructor) => registered.set(name, constructor);
await import(`${new URL("../public/mic-agc-worklet.js", import.meta.url).href}?test=${Date.now()}`);

const Processor = registered.get("webspeak-mic-agc");
assert.ok(Processor, "worklet registers webspeak-mic-agc");

function amplitudeFor(dbfs) {
  return Math.sqrt(2) * Math.pow(10, dbfs / 20);
}

function makeSignal(seconds, sampleAt) {
  const total = Math.round(seconds * SAMPLE_RATE);
  const data = new Float32Array(total);
  for (let index = 0; index < total; index++) data[index] = sampleAt(index / SAMPLE_RATE);
  return data;
}

function speech(seconds, speechDbfs, gapDbfs = null) {
  const speechAmplitude = amplitudeFor(speechDbfs);
  const gapAmplitude = gapDbfs === null ? 0 : amplitudeFor(gapDbfs);
  return makeSignal(seconds, (time) => {
    const amplitude = time % 0.5 < 0.3 ? speechAmplitude : gapAmplitude;
    return amplitude * Math.sin(2 * Math.PI * 220 * time);
  });
}

function tone(seconds, dbfs) {
  const amplitude = amplitudeFor(dbfs);
  return makeSignal(seconds, (time) => amplitude * Math.sin(2 * Math.PI * 220 * time));
}

// Uniform white noise has RMS = amplitude / sqrt(3).
function noise(seconds, dbfs) {
  const amplitude = Math.sqrt(3) * Math.pow(10, dbfs / 20);
  let seed = 0x12345678;
  return makeSignal(seconds, () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return (seed / 0x100000000 * 2 - 1) * amplitude;
  });
}

function speechWithNoiseGap(seconds, speechDbfs, noiseDbfs) {
  const speechAmplitude = amplitudeFor(speechDbfs);
  const noiseAmplitude = Math.sqrt(3) * Math.pow(10, noiseDbfs / 20);
  let seed = 0x9e3779b9;
  return makeSignal(seconds, (time) => {
    if (time % 0.5 < 0.3) return speechAmplitude * Math.sin(2 * Math.PI * 220 * time);
    seed = (1664525 * seed + 1013904223) >>> 0;
    return (seed / 0x100000000 * 2 - 1) * noiseAmplitude;
  });
}

function feed(processor, data) {
  const output = new Float32Array(data.length);
  for (let offset = 0; offset < data.length; offset += BLOCK) {
    const count = Math.min(BLOCK, data.length - offset);
    processor.process([[data.subarray(offset, offset + count)]], [[output.subarray(offset, offset + count)]]);
  }
  return output;
}

function feedTracked(processor, data) {
  const gains = [processor.gainDb];
  const output = new Float32Array(data.length);
  for (let offset = 0; offset < data.length; offset += BLOCK) {
    const count = Math.min(BLOCK, data.length - offset);
    processor.process([[data.subarray(offset, offset + count)]], [[output.subarray(offset, offset + count)]]);
    gains.push(processor.gainDb);
  }
  return { output, gains };
}

function rms(data) {
  let sum = 0;
  for (let index = 0; index < data.length; index++) sum += data[index] * data[index];
  return Math.sqrt(sum / data.length);
}

function dbfs(data) {
  return 20 * Math.log10(Math.max(rms(data), 1e-9));
}

function peak(data) {
  let value = 0;
  for (let index = 0; index < data.length; index++) value = Math.max(value, Math.abs(data[index]));
  return value;
}

function sliceSeconds(data, start, end) {
  return data.subarray(Math.round(start * SAMPLE_RATE), Math.round(end * SAMPLE_RATE));
}

test("quiet speech converges to the target without boosting silence", () => {
  const processor = new Processor();
  const { output, gains } = feedTracked(processor, speech(6, -45));
  const level = dbfs(sliceSeconds(output, 5.55, 5.79));
  assert.ok(level > -23.5 && level < -18, `steady speech level ${level.toFixed(2)} dBFS`);
  const silence = sliceSeconds(output, 5.82, 5.98);
  assert.ok(peak(silence) < 1e-6, "gated silence stays silent");

  let maxRise = 0;
  for (let index = 1; index < gains.length; index++) maxRise = Math.max(maxRise, gains[index] - gains[index - 1]);
  assert.ok(maxRise <= 0.1281, `control gain rises at most 0.128 dB per aligned window, saw ${maxRise.toFixed(4)}`);
});

test("continuous steady speech is not mistaken for noise", () => {
  const processor = new Processor();
  feed(processor, tone(8, -45));
  assert.ok(processor.gainDb > 5, `continuous speech is boosted, gain ${processor.gainDb.toFixed(2)} dB`);
  assert.ok(processor.noiseFloorDb < -70, `speech did not raise the noise floor, floor ${processor.noiseFloorDb.toFixed(2)} dBFS`);
});

test("broadband room noise is not boosted", () => {
  const processor = new Processor();
  feed(processor, noise(8, -45));
  assert.ok(Math.abs(processor.gainDb) < 0.5, `room noise stays at unity, gain ${processor.gainDb.toFixed(2)} dB`);
});

test("loud speech is attenuated and never clips", () => {
  const processor = new Processor();
  const { output, gains } = feedTracked(processor, speech(4, -3));
  const level = dbfs(sliceSeconds(output, 3.5, 3.79));
  assert.ok(level > -20 && level < -14, `loud speech level ${level.toFixed(2)} dBFS`);
  assert.ok(peak(output) <= 0.7081, `peak ${peak(output).toFixed(4)} stays under -3 dBFS`);
  assert.ok(processor.gainDb >= -12.001 && processor.gainDb <= -11.5, `cut clamped at ${processor.gainDb.toFixed(2)} dB`);
  let maxDrop = 0;
  for (let index = 1; index < gains.length; index++) maxDrop = Math.max(maxDrop, gains[index - 1] - gains[index]);
  assert.ok(maxDrop <= 0.641, `control gain falls at most 0.641 dB per aligned window, saw ${maxDrop.toFixed(4)}`);
});

test("a boosted transient is capped inside the same render quantum", () => {
  const processor = new Processor();
  feed(processor, speech(5.5, -45));
  const boosted = processor.gainDb;
  assert.ok(boosted > 20, `quiet speech is boosted, gain ${boosted.toFixed(2)} dB`);

  const data = makeSignal(0.5, (time) => {
    if (time > 0.29 && time < 0.29 + 1 / SAMPLE_RATE) return 0.95;
    if (time < 0.3) return amplitudeFor(-45) * Math.sin(2 * Math.PI * 220 * time);
    return 0;
  });
  const output = feed(processor, data);
  assert.ok(peak(output) <= 0.7081, `transient peak ${peak(output).toFixed(4)} stays under -3 dBFS`);
});

test("a transient does not step gain at the block boundary", () => {
  const processor = new Processor();
  feed(processor, tone(5.5, -45));
  const before = processor.lastGain;

  const loud = new Float32Array(BLOCK).fill(0.95);
  processor.process([[new Float32Array(loud)]], [[new Float32Array(BLOCK)]]);
  assert.ok(Math.abs(processor.lastStartGain - before) < 1e-9, `start gain ${processor.lastStartGain} follows the previous block ${before}`);
  const afterAttack = processor.lastGain;
  assert.ok(afterAttack < before, `attack reduces gain, ${before.toFixed(4)} -> ${afterAttack.toFixed(4)}`);

  processor.process([[new Float32Array(BLOCK)]], [[new Float32Array(BLOCK)]]);
  assert.ok(Math.abs(processor.lastStartGain - afterAttack) < 1e-9, "release starts from the attacked gain");
  const maxRelease = Math.pow(10, 120 * (BLOCK / SAMPLE_RATE) / 20);
  assert.ok(processor.lastGain <= afterAttack * maxRelease + 1e-9, `release is rate-limited, got ${processor.lastGain}`);
});

test("positive gain releases after a short hangover instead of holding forever", () => {
  const processor = new Processor();
  feed(processor, speech(4, -45));
  // End on an active speech burst so hangover is freshly armed.
  feed(processor, tone(0.25, -45));
  const boosted = processor.gainDb;
  assert.ok(boosted > 15, "quiet speech built boost, got " + boosted.toFixed(2));

  // Inside hangover (~320 ms): boost should still be held.
  feed(processor, new Float32Array(Math.round(SAMPLE_RATE * 0.15)));
  assert.ok(processor.gainDb > boosted - 1.5, "hangover still holds boost, got " + processor.gainDb.toFixed(2));

  // After hangover, idle release pulls positive gain toward unity.
  const after = feed(processor, new Float32Array(SAMPLE_RATE * 3));
  assert.ok(processor.gainDb < 1.5, "gain released toward unity after hangover, got " + processor.gainDb.toFixed(2));
  assert.ok(peak(after) === 0, "digital silence remains silent");
});

test("post-speech room tone is not left elevated", () => {
  const speechAmp = amplitudeFor(-45);
  const noiseAmp = Math.sqrt(3) * Math.pow(10, -55 / 20);
  let seed = 0x11111111;
  const input = makeSignal(8, (time) => {
    if (time < 5) {
      return (time % 0.5 < 0.3) ? speechAmp * Math.sin(2 * Math.PI * 220 * time) : 0;
    }
    seed = (1664525 * seed + 1013904223) >>> 0;
    return (seed / 0x100000000 * 2 - 1) * noiseAmp;
  });

  const on = new Processor();
  const outOn = feed(on, input);
  const off = new Processor();
  off.port.onmessage({ data: { type: "enabled", value: false } });
  const outOff = feed(off, input);

  const early = dbfs(sliceSeconds(outOn, 5.0, 5.2)) - dbfs(sliceSeconds(outOff, 5.0, 5.2));
  const mid = dbfs(sliceSeconds(outOn, 5.8, 6.3)) - dbfs(sliceSeconds(outOff, 5.8, 6.3));
  const late = dbfs(sliceSeconds(outOn, 6.8, 7.8)) - dbfs(sliceSeconds(outOff, 6.8, 7.8));
  assert.ok(on.gainDb < 1.5, "gain near unity in late pause, got " + on.gainDb.toFixed(2));
  assert.ok(late > -1.5 && late < 1.5, "late pause floor delta within ±1.5 dB, got " + late.toFixed(2));
  assert.ok(mid < early - 3 || mid < 8, "mid pause has released vs early, early=" + early.toFixed(2) + " mid=" + mid.toFixed(2));
});

test("noise floor is not dragged to -inf by digital silence", () => {
  const processor = new Processor();
  feed(processor, speech(6, -45));
  assert.ok(processor.noiseFloorDb >= -84.001, `floor clamped, got ${processor.noiseFloorDb.toFixed(2)}`);
});

test("noise limit restricts boost but never adds attenuation", () => {
  const noisy = new Processor();
  feed(noisy, speechWithNoiseGap(8, -45, -60));
  assert.ok(noisy.gainDb > 9.4 && noisy.gainDb <= 10.5, `noise floor -60 dBFS limits boost to +10 dB, got ${noisy.gainDb.toFixed(2)}`);

  const roomTone = new Processor();
  feed(roomTone, noise(6, -45));
  assert.ok(Math.abs(roomTone.gainDb) < 0.01, `broadband room noise is not boosted, got ${roomTone.gainDb.toFixed(2)}`);
});

test("one isolated click does not start a boost ramp", () => {
  const processor = new Processor();
  feed(processor, new Float32Array(SAMPLE_RATE));
  const click = new Float32Array(Math.round(SAMPLE_RATE * 0.01));
  for (let index = 0; index < click.length; index++) click[index] = amplitudeFor(-30) * Math.sin(2 * Math.PI * 220 * index / SAMPLE_RATE);
  feed(processor, click);
  feed(processor, new Float32Array(Math.round(SAMPLE_RATE * 0.5)));
  assert.ok(Math.abs(processor.gainDb) < 0.01, `gain stays at unity, got ${processor.gainDb.toFixed(3)}`);
});

test("boost and cut stay inside their clamps", () => {
  const boost = new Processor();
  feed(boost, speech(8, -70));
  assert.ok(boost.gainDb <= 30.001 && boost.gainDb > 28.5, "boost clamped at " + boost.gainDb.toFixed(2) + " dB");

  const cut = new Processor();
  feed(cut, speech(4, -3, -3));
  assert.ok(cut.gainDb >= -12.001 && cut.gainDb <= -11.5, `cut clamped at ${cut.gainDb.toFixed(2)} dB`);
});

test("a non-finite input block cannot poison AGC during speech", () => {
  for (const invalid of [NaN, Infinity, -Infinity]) {
    const processor = new Processor();
    const signal = tone(0.32, -35);
    feed(processor, signal);
    const badBlock = signal.slice(0, BLOCK);
    badBlock[1] = invalid;
    const output = feed(processor, badBlock);
    const recovered = feed(processor, signal);
    assert.ok(recovered.every(Number.isFinite) && rms(recovered) > 0);
    assert.ok(output.every(Number.isFinite));
  }
});

test("disabled AGC is a sample-exact pass-through", () => {
  const processor = new Processor();
  processor.port.onmessage({ data: { type: "enabled", value: false } });
  const data = makeSignal(0.25, (time) => 0.3 * Math.sin(2 * Math.PI * 440 * time));
  const output = feed(processor, data);
  assert.deepEqual(Array.from(output), Array.from(data));
});

test("processes and emits the current block without buffering", () => {
  const processor = new Processor();
  const input = new Float32Array(BLOCK).fill(0.1);
  const output = new Float32Array(BLOCK);
  const inputArg = new Float32Array(input);
  processor.process([[inputArg]], [[output]]);
  assert.equal(output.length, inputArg.length);
  assert.ok(Math.abs(output[0] - 0.1) < 1e-7, `unity gain on first block, got ${output[0]}`);
  assert.ok(output.some((sample) => sample !== 0), "output is produced in the same quantum");
});

test("re-enabling after disable resets gain and noise history", () => {
  const processor = new Processor();
  feed(processor, tone(3, -45));
  assert.ok(processor.gainDb > 5, `gain built before disabling, got ${processor.gainDb.toFixed(2)}`);

  processor.port.onmessage({ data: { type: "enabled", value: false } });
  feed(processor, new Float32Array(BLOCK));
  processor.port.onmessage({ data: { type: "enabled", value: true } });

  assert.ok(Math.abs(processor.gainDb) < 1e-9, `re-enabled gain is unity, got ${processor.gainDb}`);
  assert.ok(Math.abs(processor.lastGain - 1) < 1e-9, "re-enabled limiter starts at unity");
  assert.ok(processor.noiseFloorDb <= -84, `re-enabled noise floor is reset, got ${processor.noiseFloorDb}`);
});

test("consecutive blocks each emit their own samples", () => {
  const processor = new Processor();
  for (let block = 0; block < 6; block++) {
    const value = 0.1;
    const input = new Float32Array(BLOCK).fill(value);
    const output = new Float32Array(BLOCK);
    processor.process([[new Float32Array(input)]], [[output]]);
    assert.ok(Math.abs(output[0] - value) < 1e-6, `block ${block} starts at its own level, got ${output[0]}`);
    assert.ok(output.some((sample) => sample !== 0), `block ${block} is emitted immediately`);
  }
});

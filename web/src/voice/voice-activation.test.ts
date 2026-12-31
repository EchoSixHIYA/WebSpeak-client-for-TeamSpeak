import assert from "node:assert/strict";
import test from "node:test";
import { computeFrameRms, createVoiceActivation } from "./voice-activation.js";

function makeFrame(length: number, amplitude: number): Float32Array {
  const frame = new Float32Array(length);
  frame.fill(amplitude);
  return frame;
}

/** Float32Array 以 32 位浮点存储，0.001 等小数的精度与 JS 双精度字面量有 ~1e-10 级差异。 */
function assertClose(actual: number | undefined, expected: number, label = ""): void {
  assert.ok(
    actual !== undefined && Math.abs(actual - expected) < 1e-6,
    `${label} expected ≈${expected} got ${actual}`,
  );
}

test("computeFrameRms measures the whole frame, not just the first 256 samples", () => {
  const frame = new Float32Array(960);
  for (let i = 256; i < 960; i++) frame[i] = 0.5;
  const rms = computeFrameRms(frame);
  const expected = 0.5 * Math.sqrt(704 / 960);
  assert.ok(Math.abs(rms - expected) < 1e-6, `rms=${rms} expected=${expected}`);
  assert.ok(rms > 0.35, `rms must not be diluted to zero by the silent first 256 samples: ${rms}`);
  assert.equal(computeFrameRms(new Float32Array(0)), 0);
  assert.equal(computeFrameRms(makeFrame(960, -0.5)), computeFrameRms(makeFrame(960, 0.5)));
});

test("push opens on sound that only appears after the first 256 samples", () => {
  const vox = createVoiceActivation();
  const frame = new Float32Array(960);
  for (let i = 256; i < 960; i++) frame[i] = 0.5;

  const first = vox.push(frame);
  assert.equal(first.send, false);
  assert.equal(first.active, false);
  assert.deepEqual(first.preRollFrames, []);

  const second = vox.push(frame);
  assert.equal(second.send, true);
  assert.equal(second.active, true);
  // 开门帧只交还门开之前的预滚帧（这里是上一帧高电平候选），不包含本帧本身
  assert.equal(second.preRollFrames.length, 1);
  assert.equal(second.preRollFrames[0]?.length, 960);
  assert.equal(second.preRollFrames[0]?.[500], 0.5);
});

test("measuredRms takes precedence and invalid measuredRms falls back to full-frame RMS", () => {
  // 静音帧 + 显式 measuredRms 0.05 → 按 0.05 处理，两帧开门
  const voxA = createVoiceActivation();
  const silent = new Float32Array(960);
  assert.equal(voxA.push(silent, 48000, 0.05).send, false);
  assert.equal(voxA.push(silent, 48000, 0.05).send, true);

  // 大声帧 + measuredRms 0 → 以显式值为准，不开门
  const voxB = createVoiceActivation();
  const loud = makeFrame(960, 0.5);
  assert.equal(voxB.push(loud, 48000, 0).send, false);
  assert.equal(voxB.push(loud, 48000, 0).send, false);
  assert.equal(voxB.push(loud, 48000, 0).active, false);

  // NaN / Infinity → 回退内部整帧计算：第一帧累计 20ms，第二帧累计 40ms 开门
  const voxC = createVoiceActivation();
  assert.equal(voxC.push(loud, 48000, Number.NaN).send, false);
  assert.equal(voxC.push(loud, 48000, Number.POSITIVE_INFINITY).send, true);

  // 负数 → 同样回退内部计算
  const voxD = createVoiceActivation();
  assert.equal(voxD.push(loud, 48000, -0.5).send, false);
  assert.equal(voxD.push(loud, 48000, -0.5).send, true);
});

test("default 240ms pre-roll returns roughly 240ms of history once on open, then never repeats it", () => {
  const vox = createVoiceActivation();
  const silent = new Float32Array(960);
  for (let i = 0; i < 20; i++) {
    const result = vox.push(silent);
    assert.equal(result.send, false);
    assert.equal(result.active, false);
    assert.deepEqual(result.preRollFrames, []);
  }

  const loud = makeFrame(960, 0.5);
  // 默认 attackConfirmMs 40ms：第一帧高电平只是候选，第二帧才开门
  const candidate = vox.push(loud);
  assert.equal(candidate.send, false);
  assert.equal(candidate.active, false);
  assert.deepEqual(candidate.preRollFrames, []);

  const opened = vox.push(loud);
  assert.equal(opened.send, true);
  assert.equal(opened.active, true);
  assert.ok(
    opened.preRollFrames.length >= 10 && opened.preRollFrames.length <= 12,
    `pre-roll frame count out of range: ${opened.preRollFrames.length}`,
  );
  const totalSamples = opened.preRollFrames.reduce((sum, f) => sum + f.length, 0);
  assert.ok(totalSamples <= 960 * 13, `pre-roll spans at most 240ms plus one frame: ${totalSamples} samples`);
  // 预滚按时间先后：最早的帧是静音，最后一帧是开门前的第一帧高电平候选，不含本帧
  assert.equal(opened.preRollFrames[0]?.[0], 0);
  const lastPreRoll = opened.preRollFrames[opened.preRollFrames.length - 1];
  assert.ok(lastPreRoll);
  assert.equal(lastPreRoll[500], 0.5);
  assert.ok(opened.preRollFrames.every(f => f.length === 960));

  // 下一帧不再重复吐预滚
  const next = vox.push(loud);
  assert.equal(next.send, true);
  assert.equal(next.active, true);
  assert.deepEqual(next.preRollFrames, []);
});

test("pre-roll cache is emptied after handoff and does not leak into the next activation", () => {
  const vox = createVoiceActivation({ attackConfirmMs: 20, holdMs: 50 });
  const loud = makeFrame(960, 0.5);
  const silent = new Float32Array(960);

  for (let i = 0; i < 5; i++) vox.push(silent);
  const opened = vox.push(loud); // 20ms >= 20ms → 立即开门
  assert.equal(opened.send, true);
  assert.equal(opened.active, true);
  assert.equal(opened.preRollFrames.length, 5);

  // holdMs 50，20ms/帧 → 第 1、2 帧静音仍发送且 active；第 3 帧耗尽保持
  const h1 = vox.push(silent);
  assert.equal(h1.send, true);
  assert.equal(h1.active, true);
  const h2 = vox.push(silent);
  assert.equal(h2.send, true);
  assert.equal(h2.active, true);
  // 尾音帧约定：耗尽保持的这一帧仍 send:true，但 active:false 且内部已转关门
  const h3 = vox.push(silent);
  assert.equal(h3.send, true);
  assert.equal(h3.active, false);
  assert.deepEqual(h3.preRollFrames, []);

  // 关门后推一帧静音（进入预滚），再次开门时预滚只含这一帧，不含上一轮的历史
  const closedSilent = vox.push(silent);
  assert.equal(closedSilent.send, false);
  assert.equal(closedSilent.active, false);
  const reopened = vox.push(loud);
  assert.equal(reopened.send, true);
  assert.equal(reopened.active, true);
  assert.equal(reopened.preRollFrames.length, 1);
  assert.equal(reopened.preRollFrames[0]?.[0], 0);
});

test("preRollMs 0 never caches frames", () => {
  const vox = createVoiceActivation({ preRollMs: 0, attackConfirmMs: 0 });
  const silent = new Float32Array(960);
  for (let i = 0; i < 10; i++) {
    const result = vox.push(silent);
    assert.equal(result.send, false);
    assert.deepEqual(result.preRollFrames, []);
  }
  const opened = vox.push(makeFrame(960, 0.5));
  assert.equal(opened.send, true);
  assert.equal(opened.active, true);
  assert.deepEqual(opened.preRollFrames, []);
});

test("pre-roll cache is capped at 32 frames for tiny frames", () => {
  const vox = createVoiceActivation({ preRollMs: 400, attackConfirmMs: 0 });
  const tiny = new Float32Array(4);
  for (let i = 0; i < 50; i++) vox.push(tiny);
  const opened = vox.push(makeFrame(960, 0.5));
  assert.equal(opened.send, true);
  assert.equal(opened.preRollFrames.length, 32);
});

test("pre-roll copies frame data so caller buffer reuse cannot mutate cached history", () => {
  const vox = createVoiceActivation({ attackConfirmMs: 0, preRollMs: 240 });
  const shared = new Float32Array(960);
  for (let i = 1; i <= 4; i++) {
    shared.fill(i * 0.001); // 均低于 0.008 阈值
    const result = vox.push(shared);
    assert.equal(result.send, false);
  }
  shared.fill(0.5); // 调用方复用同一个 buffer 并覆盖内容
  const opened = vox.push(shared);
  assert.equal(opened.send, true);
  assert.equal(opened.preRollFrames.length, 4);
  assertClose(opened.preRollFrames[0]?.[10], 0.001, "pre-roll[0]");
  assertClose(opened.preRollFrames[1]?.[10], 0.002, "pre-roll[1]");
  assertClose(opened.preRollFrames[2]?.[10], 0.003, "pre-roll[2]");
  assertClose(opened.preRollFrames[3]?.[10], 0.004, "pre-roll[3]");

  // 开门后再改 shared 不影响已交付的预滚帧
  shared.fill(0);
  assertClose(opened.preRollFrames[3]?.[10], 0.004, "pre-roll[3] after overwrite");
});

test("below-threshold dips consume hold time while loud frames refresh hold", () => {
  const vox = createVoiceActivation({ threshold: 0.02, attackConfirmMs: 0, holdMs: 100 });
  assert.equal(vox.push(makeFrame(960, 0.5)).send, true);

  // 0.015 低于开门阈值，不刷新 hold。前 4 帧（80ms < 100ms）仍保持开启。
  const mid = makeFrame(960, 0.015);
  for (let i = 0; i < 4; i++) {
    const result = vox.push(mid);
    assert.equal(result.send, true, `frame ${i}`);
    assert.equal(result.active, true, `frame ${i}`);
    assert.deepEqual(result.preRollFrames, []);
  }
  // 高于开门阈值的语音帧把 holdRemainingMs 重新刷满 100ms
  assert.equal(vox.push(makeFrame(960, 0.5)).active, true);

  // 低于开门阈值的 0.005 消耗保持（100ms / 20ms = 5 帧）。
  const low = makeFrame(960, 0.005);
  let closeFrame = -1;
  for (let i = 0; i < 10; i++) {
    const result = vox.push(low);
    assert.equal(result.send, true);
    if (!result.active) {
      closeFrame = i;
      break;
    }
  }
  assert.equal(closeFrame, 4);
  const afterClose = vox.push(low);
  assert.equal(afterClose.send, false);
  assert.equal(afterClose.active, false);
});

test("holdMs 300 with 20ms frames closes exactly on the 15th low frame, keeping that tail frame sent", () => {
  const vox = createVoiceActivation({ holdMs: 300, threshold: 0.01 });
  const loud = makeFrame(960, 0.5);
  const silent = new Float32Array(960);
  assert.equal(vox.push(loud).send, false);
  assert.equal(vox.push(loud).send, true);

  for (let i = 0; i < 14; i++) {
    const result = vox.push(silent);
    assert.equal(result.send, true, `hold frame ${i + 1}`);
    assert.equal(result.active, true, `hold frame ${i + 1}`);
  }
  const closing = vox.push(silent); // 第 15 帧：300ms 保持耗尽
  assert.equal(closing.send, true);
  assert.equal(closing.active, false);
  assert.deepEqual(closing.preRollFrames, []);

  const afterClose = vox.push(silent);
  assert.equal(afterClose.send, false);
  assert.equal(afterClose.active, false);
});

test("hold timing is millisecond-based for non-20ms frames (1024 and 1440 samples)", () => {
  // 1024 采样 ≈ 21.333ms：300ms 保持应在第 14–16 帧之间耗尽
  const vox = createVoiceActivation({ holdMs: 300, threshold: 0.01 });
  const loud = makeFrame(1024, 0.5);
  const silent = new Float32Array(1024);
  assert.equal(vox.push(loud).send, false);
  assert.equal(vox.push(loud).send, true);
  let closedAt = -1;
  for (let i = 1; i <= 30; i++) {
    if (!vox.push(silent).active) {
      closedAt = i;
      break;
    }
  }
  assert.ok(closedAt >= 14 && closedAt <= 16, `1024-sample frames closed at frame ${closedAt}`);

  // 1440 采样 = 30ms 帧、holdMs 350：350 / 30 = 11.67 → 第 12 帧耗尽（固定 15 次计数则会错成 15）
  const vox2 = createVoiceActivation({ holdMs: 350, threshold: 0.01, attackConfirmMs: 0 });
  const loud2 = makeFrame(1440, 0.5);
  const silent2 = new Float32Array(1440);
  assert.equal(vox2.push(loud2).send, true);
  let closedAt2 = -1;
  for (let i = 1; i <= 40; i++) {
    if (!vox2.push(silent2).active) {
      closedAt2 = i;
      break;
    }
  }
  assert.equal(closedAt2, 12);
});

test("attackConfirmMs rejects an isolated click and waits for a sustained attack", () => {
  const vox = createVoiceActivation(); // attackConfirmMs 40ms → 2 帧 20ms
  const loud = makeFrame(960, 0.5);
  const silent = new Float32Array(960);

  const click = vox.push(loud);
  assert.equal(click.send, false);
  assert.equal(click.active, false);
  for (let i = 0; i < 20; i++) {
    const result = vox.push(silent);
    assert.equal(result.send, false);
    assert.equal(result.active, false);
    assert.deepEqual(result.preRollFrames, []);
  }

  // 连续两帧高电平才会开门，且预滚里带着之前的历史（含第一帧高电平候选）
  assert.equal(vox.push(loud).send, false);
  const opened = vox.push(loud);
  assert.equal(opened.send, true);
  assert.equal(opened.active, true);
  assert.ok(opened.preRollFrames.length >= 10 && opened.preRollFrames.length <= 12);
  const lastPreRoll = opened.preRollFrames[opened.preRollFrames.length - 1];
  assert.ok(lastPreRoll);
  assert.equal(lastPreRoll[300], 0.5);
});

test("a sub-threshold frame resets attack accumulation and attackConfirmMs 0 opens on the first loud frame", () => {
  const vox = createVoiceActivation({ attackConfirmMs: 40 });
  const loud = makeFrame(960, 0.5);
  const silent = new Float32Array(960);
  assert.equal(vox.push(loud).send, false); // 累计 20ms
  assert.equal(vox.push(silent).send, false); // 重置
  assert.equal(vox.push(loud).send, false); // 重新累计 20ms，还不够
  assert.equal(vox.push(loud).send, true); // 累计 40ms → 开门

  const instant = createVoiceActivation({ attackConfirmMs: 0 });
  instant.push(silent);
  instant.push(silent);
  const opened = instant.push(loud);
  assert.equal(opened.send, true);
  assert.equal(opened.active, true);
  assert.equal(opened.preRollFrames.length, 2);
});

test("setThreshold validates input and reset clears state and pre-roll", () => {
  const guard = createVoiceActivation({ threshold: 0.02, attackConfirmMs: 0 });
  // 非法阈值被忽略，阈值仍为 0.02：0.01 不开门
  guard.setThreshold(Number.NaN);
  guard.setThreshold(0);
  guard.setThreshold(-0.5);
  guard.setThreshold(Number.POSITIVE_INFINITY);
  assert.equal(guard.push(makeFrame(960, 0.01)).send, false);
  assert.equal(guard.push(makeFrame(960, 0.01)).active, false);

  guard.setThreshold(0.005);
  const opened = guard.push(makeFrame(960, 0.01));
  assert.equal(opened.send, true);
  assert.equal(opened.active, true);
  assert.equal(opened.preRollFrames.length, 2);

  // reset 回到关门态、清空预滚与计时器；阈值保持 0.005
  guard.setThreshold(Number.NaN); // 忽略
  guard.reset();
  const quiet = guard.push(makeFrame(960, 0.004));
  assert.equal(quiet.send, false);
  assert.equal(quiet.active, false);
  assert.deepEqual(quiet.preRollFrames, []);
  const reopened = guard.push(makeFrame(960, 0.01));
  assert.equal(reopened.send, true);
  assert.equal(reopened.active, true);
  // 预滚里只有 reset 之后推入的那一帧，没有 reset 之前的历史
  assert.equal(reopened.preRollFrames.length, 1);
  assertClose(reopened.preRollFrames[0]?.[0], 0.004, "post-reset pre-roll");
});

test("changing the threshold starts a fresh attack confirmation", () => {
  const vox = createVoiceActivation({ threshold: 0.01, attackConfirmMs: 40 });
  assert.equal(vox.push(makeFrame(960, 0.02)).send, false);
  vox.setThreshold(0.03);
  assert.equal(vox.push(makeFrame(960, 0.05)).send, false);
  assert.equal(vox.push(makeFrame(960, 0.05)).send, true);
});

test("empty frames return the current snapshot and invalid sample rates fall back to 48000", () => {
  const vox = createVoiceActivation({ attackConfirmMs: 20, preRollMs: 0 });
  const empty = new Float32Array(0);

  const closedSnapshot = vox.push(empty);
  assert.equal(closedSnapshot.send, false);
  assert.equal(closedSnapshot.active, false);
  assert.deepEqual(closedSnapshot.preRollFrames, []);

  // 960 采样 @48000 = 20ms，正好满足 attackConfirmMs 20；NaN 采样率按 48000 处理
  const opened = vox.push(makeFrame(960, 0.5), Number.NaN);
  assert.equal(opened.send, true);
  assert.equal(opened.active, true);

  const openSnapshot = vox.push(empty);
  // 开门态空帧也不 send（避免对空帧编码 0 字节包），但 active 仍反映当前门状态
  assert.equal(openSnapshot.send, false);
  assert.equal(openSnapshot.active, true);
  assert.deepEqual(openSnapshot.preRollFrames, []);

  // 0 与负数采样率也按 48000 处理（若真按 -48000 算 dt 为负，就永远不会开门）
  const zeroRate = createVoiceActivation({ attackConfirmMs: 20, preRollMs: 0 });
  assert.equal(zeroRate.push(makeFrame(960, 0.5), 0).send, true);
  const negativeRate = createVoiceActivation({ attackConfirmMs: 20, preRollMs: 0 });
  assert.equal(negativeRate.push(makeFrame(960, 0.5), -48000).send, true);
});

test("out-of-range hold and pre-roll values are clamped to safe bounds", () => {
  const shortHold = createVoiceActivation({ holdMs: 10, attackConfirmMs: 0, threshold: 0.01 });
  assert.equal(shortHold.push(makeFrame(960, 0.5)).send, true);
  const mid = makeFrame(960, 0.005);
  assert.deepEqual(shortHold.push(mid), { send: true, active: true, preRollFrames: [] }); // hold clamps to 50 ms
  assert.deepEqual(shortHold.push(mid), { send: true, active: true, preRollFrames: [] });
  assert.deepEqual(shortHold.push(mid), { send: true, active: false, preRollFrames: [] });
  assert.deepEqual(shortHold.push(mid), { send: false, active: false, preRollFrames: [] });

  // holdMs 低于 50 夹到 50：20ms 帧 3 帧关门
  const minimumHold = createVoiceActivation({ holdMs: 10, attackConfirmMs: 0, threshold: 0.01 });
  minimumHold.push(makeFrame(960, 0.5));
  const silent = new Float32Array(960);
  assert.equal(minimumHold.push(silent).active, true); // 50 - 20 = 30
  assert.equal(minimumHold.push(silent).active, true); // 30 - 20 = 10
  assert.equal(minimumHold.push(silent).active, false); // 10 - 20 <= 0

  // holdMs 9999 夹到 3000ms：20ms 帧恰好 150 帧关门
  const longHold = createVoiceActivation({ holdMs: 9999, attackConfirmMs: 0, threshold: 0.01 });
  longHold.push(makeFrame(960, 0.5));
  let closedAt = 0;
  for (let i = 1; i <= 200; i++) {
    if (!longHold.push(silent).active) {
      closedAt = i;
      break;
    }
  }
  assert.equal(closedAt, 150);

  // preRollMs 9999 夹到 400ms：20ms 帧最多 20 帧预滚
  const longPreRoll = createVoiceActivation({ preRollMs: 9999, attackConfirmMs: 0 });
  for (let i = 0; i < 30; i++) longPreRoll.push(silent);
  const opened = longPreRoll.push(makeFrame(960, 0.5));
  assert.equal(opened.send, true);
  assert.equal(opened.preRollFrames.length, 20);
});

test("invalid config values fall back to defaults instead of breaking the state machine", () => {
  const vox = createVoiceActivation({
    threshold: Number.NaN,
    holdMs: Number.POSITIVE_INFINITY,
    preRollMs: Number.NaN,
    attackConfirmMs: Number.NaN,
  });
  const silent = new Float32Array(960);
  for (let i = 0; i < 12; i++) vox.push(silent);
  const loud = makeFrame(960, 0.5);
  assert.equal(vox.push(loud).send, false); // 默认 attackConfirmMs 40ms
  const opened = vox.push(loud);
  assert.equal(opened.send, true);
  assert.equal(opened.active, true);
  assert.ok(opened.preRollFrames.length >= 10 && opened.preRollFrames.length <= 12);
});

test("1024-sample frames accumulate to attackConfirmMs 64 without float drift (opens on frame 3)", () => {
  // 1024 / 48000 * 1000 = 21.333333333333332ms；3 帧累加为 63.99999999999999，需靠 epsilon 判定 >= 64
  const vox = createVoiceActivation({ attackConfirmMs: 64, preRollMs: 0 });
  const loud = makeFrame(1024, 0.5);
  assert.equal(vox.push(loud).send, false);
  assert.equal(vox.push(loud).send, false);
  const third = vox.push(loud);
  assert.equal(third.send, true);
  assert.equal(third.active, true);

  // 对照：60ms 帧单帧累计 60ms，加 epsilon 后仍低于 64ms，不会在第一帧就开门
  const slow = createVoiceActivation({ attackConfirmMs: 64, preRollMs: 0 });
  const chunk = makeFrame(2880, 0.5); // 2880 / 48000 * 1000 = 60ms
  assert.equal(slow.push(chunk).send, false);
  assert.equal(slow.push(chunk).send, true); // 累计 120ms >= 64ms → 开门
});

test("holdMs 320 with 1024-sample frames (21.333ms) closes on the 15th low frame, not the 16th", () => {
  // 15 × 21.333333333333332 = 319.99999999999994，相减后剩 ~5.7e-14 正数，需靠 epsilon 判定耗尽
  const vox = createVoiceActivation({ holdMs: 320, attackConfirmMs: 0, threshold: 0.01 });
  const loud = makeFrame(1024, 0.5);
  const silent = new Float32Array(1024);
  assert.equal(vox.push(loud).send, true);

  for (let i = 0; i < 14; i++) {
    const result = vox.push(silent);
    assert.equal(result.send, true, `hold frame ${i + 1}`);
    assert.equal(result.active, true, `hold frame ${i + 1}`);
  }
  const closing = vox.push(silent); // 第 15 帧
  assert.equal(closing.send, true);
  assert.equal(closing.active, false);
  assert.deepEqual(closing.preRollFrames, []);

  const afterClose = vox.push(silent);
  assert.equal(afterClose.send, false);
  assert.equal(afterClose.active, false);
});

test("empty frames in the open state do not send and leave hold and pre-roll state untouched", () => {
  const vox = createVoiceActivation({ attackConfirmMs: 0, holdMs: 100, threshold: 0.01 });
  const loud = makeFrame(960, 0.5);
  const silent = new Float32Array(960);
  assert.equal(vox.push(loud).send, true);

  const empty = vox.push(new Float32Array(0));
  assert.equal(empty.send, false);
  assert.equal(empty.active, true);
  assert.deepEqual(empty.preRollFrames, []);

  // 空帧没有消耗 hold：100ms / 20ms = 5 帧，前 4 帧仍 active，第 5 帧才关门
  for (let i = 0; i < 4; i++) {
    const result = vox.push(silent);
    assert.equal(result.send, true, `frame ${i + 1}`);
    assert.equal(result.active, true, `frame ${i + 1}`);
  }
  const closing = vox.push(silent);
  assert.equal(closing.send, true);
  assert.equal(closing.active, false);

  // 关门态空帧：不改变状态、不进入预滚
  const silentClosed = vox.push(silent);
  assert.equal(silentClosed.send, false);
  const closedEmpty = vox.push(new Float32Array(0));
  assert.equal(closedEmpty.send, false);
  assert.equal(closedEmpty.active, false);
  assert.deepEqual(closedEmpty.preRollFrames, []);
});

test("sustained below-threshold noise must close the gate instead of refreshing hold", () => {
  const vox = createVoiceActivation({ threshold: 0.008, holdMs: 350, attackConfirmMs: 0 });
  assert.equal(vox.push(makeFrame(960, 0.2)).active, true);

  // 0.006 低于开门阈值，不刷新 hold，按 20ms/帧递减。
  // 350 - 17 × 20 = 10ms > 0 → 前 17 帧仍保持；第 18 帧 10 - 20 = -10 <= 0 耗尽
  const hiss = makeFrame(960, 0.006);
  for (let i = 0; i < 17; i++) {
    const result = vox.push(hiss);
    assert.equal(result.send, true, `hold frame ${i + 1}`);
    assert.equal(result.active, true, `hold frame ${i + 1}`);
    assert.deepEqual(result.preRollFrames, []);
  }
  const closing = vox.push(hiss); // 第 18 帧（i = 17）
  assert.deepEqual(closing, { send: true, active: false, preRollFrames: [] });

  // 门真正关上：后续 20 帧 0.006 全部不发送，只进入预滚缓存
  for (let i = 0; i < 20; i++) {
    const result = vox.push(hiss);
    assert.equal(result.send, false, `closed frame ${i + 1}`);
    assert.equal(result.active, false, `closed frame ${i + 1}`);
    assert.deepEqual(result.preRollFrames, []);
  }
});

test("below-threshold audio cannot refresh hold, but a loud frame inside hold extends it", () => {
  const config = { threshold: 0.01, holdMs: 100, attackConfirmMs: 0 };
  const band = makeFrame(960, 0.006); // 低于开门阈值，不刷新 hold，只消耗。

  // A 路：4 帧低电平消耗后，第 5 帧高于开门阈值的 0.02 把 hold 重新刷满 100ms。
  const refreshed = createVoiceActivation(config);
  assert.equal(refreshed.push(makeFrame(960, 0.5)).active, true);
  for (let i = 0; i < 4; i++) {
    const result = refreshed.push(band);
    assert.equal(result.send, true, `A low frame ${i}`);
    assert.equal(result.active, true, `A low frame ${i}`);
    assert.deepEqual(result.preRollFrames, []);
  }
  const loud = refreshed.push(makeFrame(960, 0.02));
  assert.equal(loud.send, true);
  assert.equal(loud.active, true);
  assert.deepEqual(loud.preRollFrames, []);

  // 刷满后继续输入低于开门阈值的 0.004：100ms / 20ms = 5 帧，第 5 帧关门。
  const low = makeFrame(960, 0.004);
  for (let i = 0; i < 4; i++) {
    const result = refreshed.push(low);
    assert.equal(result.send, true, `A low frame ${i}`);
    assert.equal(result.active, true, `A low frame ${i}`);
  }
  const closedA = refreshed.push(low);
  assert.deepEqual(closedA, { send: true, active: false, preRollFrames: [] });

  // B 路：开门后全程只喂 0.006，不插高电平帧，不续命，同样在第 5 帧关门。
  const pureBand = createVoiceActivation(config);
  assert.equal(pureBand.push(makeFrame(960, 0.5)).active, true);
  for (let i = 0; i < 4; i++) {
    const result = pureBand.push(band);
    assert.equal(result.send, true, `B band frame ${i}`);
    assert.equal(result.active, true, `B band frame ${i}`);
    assert.deepEqual(result.preRollFrames, []);
  }
  const closedB = pureBand.push(band);
  assert.deepEqual(closedB, { send: true, active: false, preRollFrames: [] });
});

test("below-threshold noise closes with a single tail frame and reopening hands off fresh pre-roll frames", () => {
  const vox = createVoiceActivation({ threshold: 0.01, holdMs: 100, attackConfirmMs: 0 });
  const band = makeFrame(960, 0.006);
  assert.equal(vox.push(makeFrame(960, 0.5)).active, true);

  // 持续低电平 0.006：前 4 帧仍在 100ms 保持窗口内，第 5 帧发出唯一关门尾音帧。
  for (let i = 0; i < 4; i++) {
    const result = vox.push(band);
    assert.equal(result.send, true, `hold frame ${i}`);
    assert.equal(result.active, true, `hold frame ${i}`);
    assert.deepEqual(result.preRollFrames, []);
  }
  const tail = vox.push(band);
  assert.deepEqual(tail, { send: true, active: false, preRollFrames: [] });

  // 关门后底噪帧只进预滚、不再发送（尾音帧不重复发，也不回写预滚）
  for (let i = 0; i < 3; i++) {
    const result = vox.push(band);
    assert.deepEqual(result, { send: false, active: false, preRollFrames: [] });
  }

  // 大声重新开门：预滚只含关门后缓存的那 3 帧底噪，不含上一轮已发送过的尾音/语音帧
  const reopened = vox.push(makeFrame(960, 0.5));
  assert.equal(reopened.send, true);
  assert.equal(reopened.active, true);
  assert.equal(reopened.preRollFrames.length, 3);
  for (const frame of reopened.preRollFrames) {
    assert.equal(frame.length, 960);
    assertClose(frame[0], 0.006, "fresh pre-roll frame");
  }

  // 预滚 handoff 后清空，下一帧不再重复
  const next = vox.push(makeFrame(960, 0.5));
  assert.equal(next.send, true);
  assert.equal(next.active, true);
  assert.deepEqual(next.preRollFrames, []);
});

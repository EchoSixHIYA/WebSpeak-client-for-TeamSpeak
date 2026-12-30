import assert from "node:assert/strict";
import test from "node:test";
import { parseWebRtcStats, type WebRtcMediaStatsSnapshot } from "./webrtc-stats.js";

type Entry = Record<string, unknown> & { id: string };

function fullReportEntries(): Entry[] {
  return [
    { id: "T1", type: "transport", selectedCandidatePairId: "CP1", timestamp: 1_700_000_000_000 },
    {
      id: "CP1",
      type: "candidate-pair",
      state: "succeeded",
      nominated: true,
      selected: true,
      localCandidateId: "LC1",
      remoteCandidateId: "RC1",
      currentRoundTripTime: 0.045,
      availableOutgoingBitrate: 128_000,
      timestamp: 1_700_000_000_000,
    },
    {
      id: "LC1",
      type: "local-candidate",
      candidateType: "relay",
      address: "203.0.113.7",
      ip: "203.0.113.7",
      candidate: "candidate:1 1 udp 16777215 203.0.113.7 50000 typ relay raddr 0.0.0.0 rport 0",
    },
    {
      id: "RC1",
      type: "remote-candidate",
      candidateType: "host",
      address: "198.51.100.9",
      candidate: "candidate:2 1 udp 2122260223 198.51.100.9 50000 typ host",
    },
    {
      id: "in-audio",
      type: "inbound-rtp",
      kind: "audio",
      packetsReceived: 1000,
      packetsLost: 10,
      jitter: 0.012,
      concealedSamples: 480,
      concealmentEvents: 3,
      totalAudioEnergy: 0.0042,
    },
    { id: "in-video", type: "inbound-rtp", kind: "video", packetsReceived: 5, packetsLost: 999 },
    { id: "out-audio", type: "outbound-rtp", kind: "audio", packetsSent: 2000, retransmittedPacketsSent: 7 },
    { id: "out-video", type: "outbound-rtp", kind: "video", packetsSent: 11 },
    {
      id: "rem-audio",
      type: "remote-inbound-rtp",
      kind: "audio",
      packetsLost: 4,
      roundTripTime: 0.062,
      fractionLost: 64,
    },
  ];
}

function asMap(entries: Entry[]): Map<string, unknown> {
  return new Map(entries.map(entry => [entry.id, entry]));
}

function asDictionary(entries: Entry[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const entry of entries) result[entry.id] = entry;
  return result;
}

const expectedFullSnapshot: WebRtcMediaStatsSnapshot = {
  timestamp: 1_700_000_000_000,
  transport: "relay",
  rttMs: 45,
  availableOutgoingBitrateKbps: 128,
  inbound: {
    packetsReceived: 1000,
    packetsLost: 10,
    packetLossPercent: 0.99,
    jitterMs: 12,
    concealedSamples: 480,
    concealmentEvents: 3,
    totalAudioEnergy: 0.0042,
  },
  outbound: {
    packetsSent: 2000,
    retransmittedPacketsSent: 7,
  },
  remoteInbound: {
    packetsLost: 4,
    packetLossPercent: 25,
    roundTripTimeMs: 62,
    fractionLostPercent: 25,
  },
};

test("Map-style RTCStatsReport (forEach value,key) parses to the full snapshot", () => {
  // new Map() 的 forEach 回调顺序是 (value, key, map)，若实现写反了这里会全部解析失败
  const snapshot = parseWebRtcStats(asMap(fullReportEntries()));
  assert.deepEqual(snapshot, expectedFullSnapshot);
  assert.equal(snapshot.transport, "relay");
  assert.equal(snapshot.rttMs, 45);
  assert.equal(snapshot.availableOutgoingBitrateKbps, 128);
});

test("plain object dictionary and array reports parse identically to Map reports", () => {
  const entries = fullReportEntries();
  const fromMap = parseWebRtcStats(asMap(entries));
  const fromDictionary = parseWebRtcStats(asDictionary(entries));
  const fromArray = parseWebRtcStats(entries);
  assert.deepEqual(fromDictionary, expectedFullSnapshot);
  assert.deepEqual(fromArray, expectedFullSnapshot);
  assert.deepEqual(fromDictionary, fromMap);
});

test("nominated + succeeded candidate pair is preferred, with selected=true winning among several", () => {
  const snapshot = parseWebRtcStats([
    { id: "p1", type: "candidate-pair", state: "succeeded", nominated: true, localCandidateId: "lc1", currentRoundTripTime: 0.1 },
    { id: "p2", type: "candidate-pair", state: "succeeded", nominated: true, selected: true, localCandidateId: "lc2", currentRoundTripTime: 0.03 },
    { id: "lc1", type: "local-candidate", candidateType: "host" },
    { id: "lc2", type: "local-candidate", candidateType: "prflx" },
  ]);
  assert.equal(snapshot.transport, "prflx");
  assert.equal(snapshot.rttMs, 30);
});

test("transport falls back to transport.selectedCandidatePairId when no nominated pair exists", () => {
  const snapshot = parseWebRtcStats(new Map<string, unknown>([
    ["t", { id: "t", type: "transport", selectedCandidatePairId: "p2" }],
    ["p1", { id: "p1", type: "candidate-pair", state: "in-progress", nominated: false, localCandidateId: "lc-host" }],
    ["p2", { id: "p2", type: "candidate-pair", state: "waiting", localCandidateId: "lc-srflx", currentRoundTripTime: 0.02 }],
    ["lc-host", { id: "lc-host", type: "local-candidate", candidateType: "host" }],
    ["lc-srflx", { id: "lc-srflx", type: "local-candidate", candidateType: "srflx" }],
  ]));
  assert.equal(snapshot.transport, "srflx");
  assert.equal(snapshot.rttMs, 20);
});

test("object keys serve as entry ids when items omit their own id", () => {
  const snapshot = parseWebRtcStats({
    t: { type: "transport", selectedCandidatePairId: "p" },
    p: { type: "candidate-pair", state: "succeeded", localCandidateId: "lc", currentRoundTripTime: 0.01 },
    lc: { type: "local-candidate", candidateType: "srflx" },
  });
  assert.equal(snapshot.transport, "srflx");
  assert.equal(snapshot.rttMs, 10);
});

test("unknown transport and missing candidate types degrade to unknown", () => {
  const noPair = parseWebRtcStats({ a: { id: "a", type: "local-candidate", candidateType: "relay" } });
  assert.equal(noPair.transport, "unknown");

  const missingLocal = parseWebRtcStats({
    p: { id: "p", type: "candidate-pair", state: "succeeded", nominated: true, localCandidateId: "nope", currentRoundTripTime: 0.015 },
  });
  assert.equal(missingLocal.transport, "unknown");
  assert.equal(missingLocal.rttMs, 15);

  // 非白名单的 candidateType（含原型属性名）不能透传
  const weirdType = parseWebRtcStats([
    { id: "p", type: "candidate-pair", state: "succeeded", nominated: true, localCandidateId: "lc" },
    { id: "lc", type: "local-candidate", candidateType: "toString" },
  ]);
  assert.equal(weirdType.transport, "unknown");

  // nominated 为 true 但 state 不是 succeeded：按优先级 3 仍会选中（不要求 state，兼容缺 state 的精简报告）
  const nominatedWithoutSucceeded = parseWebRtcStats([
    { id: "p", type: "candidate-pair", state: "in-progress", nominated: true, localCandidateId: "lc", currentRoundTripTime: 0.2 },
    { id: "lc", type: "local-candidate", candidateType: "relay" },
  ]);
  assert.equal(nominatedWithoutSucceeded.transport, "relay");
  assert.equal(nominatedWithoutSucceeded.rttMs, 200);
});

test("rtt falls back to remote-inbound-rtp.roundTripTime when the candidate pair has none", () => {
  const snapshot = parseWebRtcStats({
    p: { id: "p", type: "candidate-pair", state: "succeeded", nominated: true, localCandidateId: "lc" },
    lc: { id: "lc", type: "local-candidate", candidateType: "host" },
    r: { id: "r", type: "remote-inbound-rtp", kind: "audio", roundTripTime: 0.062, packetsLost: 2, fractionLost: 0 },
  });
  assert.equal(snapshot.rttMs, 62);
  assert.equal(snapshot.remoteInbound?.roundTripTimeMs, 62);
  assert.equal(snapshot.remoteInbound?.fractionLostPercent, 0);
  assert.equal(snapshot.remoteInbound?.packetLossPercent, 0);

  // 候选对自带 RTT 时优先用候选对
  const pairRtt = parseWebRtcStats({
    p: { id: "p", type: "candidate-pair", state: "succeeded", nominated: true, localCandidateId: "lc", currentRoundTripTime: 0.02 },
    lc: { id: "lc", type: "local-candidate", candidateType: "host" },
    r: { id: "r", type: "remote-inbound-rtp", kind: "audio", roundTripTime: 0.5 },
  });
  assert.equal(pairRtt.rttMs, 20);
  assert.equal(pairRtt.remoteInbound?.roundTripTimeMs, 500);
});

test("incremental window loss percentage is preferred over cumulative when previous snapshot exists", () => {
  const prev = parseWebRtcStats({
    a: { id: "a", type: "inbound-rtp", kind: "audio", packetsReceived: 1000, packetsLost: 10 },
  });
  assert.equal(prev.inbound?.packetLossPercent, 0.99); // 无 previous → 累计 10/1010

  const next = parseWebRtcStats({
    b: { id: "b", type: "inbound-rtp", kind: "audio", packetsReceived: 1100, packetsLost: 20 },
  }, prev);
  // dLost=10, dReceived=100 → 100 * 10/110 ≈ 9.09%
  assert.ok(next.inbound);
  assert.ok(Math.abs((next.inbound?.packetLossPercent ?? -1) - 9.09) < 0.011, `got ${next.inbound?.packetLossPercent}`);
  // 累计率 30/1130 ≈ 2.65%，证明没有走累计分支
  const cumulative = (30 / 1130) * 100;
  assert.ok(Math.abs((next.inbound?.packetLossPercent ?? 0) - cumulative) > 5);
});

test("without previous snapshot the cumulative loss percentage is used", () => {
  const snapshot = parseWebRtcStats({
    a: { id: "a", type: "inbound-rtp", kind: "audio", packetsReceived: 770, packetsLost: 30 },
  });
  assert.equal(snapshot.inbound?.packetLossPercent, 3.75); // 30 / 800 * 100
  // 显式传 null previous 与不传等价
  const withNullPrevious = parseWebRtcStats({
    a: { id: "a", type: "inbound-rtp", kind: "audio", packetsReceived: 770, packetsLost: 30 },
  }, null);
  assert.equal(withNullPrevious.inbound?.packetLossPercent, 3.75);
});

test("zero denominators yield null loss percentages", () => {
  const zero = parseWebRtcStats({
    a: { id: "a", type: "inbound-rtp", kind: "audio", packetsReceived: 0, packetsLost: 0 },
  });
  assert.equal(zero.inbound?.packetsReceived, 0);
  assert.equal(zero.inbound?.packetsLost, 0);
  assert.equal(zero.inbound?.packetLossPercent, null);

  // 上一帧也为 0 时不产生增量窗口，累计分母仍为 0 → null
  const zeroAgain = parseWebRtcStats({
    a: { id: "a", type: "inbound-rtp", kind: "audio", packetsReceived: 0, packetsLost: 0 },
  }, zero);
  assert.equal(zeroAgain.inbound?.packetLossPercent, null);
});

test("counter resets fall back to cumulative loss", () => {
  const prev = parseWebRtcStats({
    a: { id: "a", type: "inbound-rtp", kind: "audio", packetsReceived: 1000, packetsLost: 10 },
  });

  // 收包数回退（如会话重建）：不能做差，回退累计 6 / 56 ≈ 10.71%
  const reset = parseWebRtcStats({
    a: { id: "a", type: "inbound-rtp", kind: "audio", packetsReceived: 50, packetsLost: 6 },
  }, prev);
  assert.ok(Math.abs((reset.inbound?.packetLossPercent ?? -1) - (6 / 56) * 100) < 0.01, `got ${reset.inbound?.packetLossPercent}`);

  // 丢包数回退：同样回退累计 5 / 1105
  const lostReset = parseWebRtcStats({
    a: { id: "a", type: "inbound-rtp", kind: "audio", packetsReceived: 1100, packetsLost: 5 },
  }, prev);
  assert.ok(Math.abs((lostReset.inbound?.packetLossPercent ?? -1) - (5 / 1105) * 100) < 0.01, `got ${lostReset.inbound?.packetLossPercent}`);
});

test("fractionLost prefers normalized browser ratios and tolerates raw RTCP values", () => {
  const cases: Array<[number, number]> = [
    [0, 0],
    [64, 25], // 64 / 256 * 100
    [1, 100], // 归一化的 1 表示完全丢包
    [255, 99.61], // 255 / 256 * 100 ≈ 99.61
    [0.05, 5], // getStats 归一化比例
    [0.5, 50],
  ];
  for (const [fractionLost, expected] of cases) {
    const snapshot = parseWebRtcStats({
      r: { id: "r", type: "remote-inbound-rtp", kind: "audio", fractionLost },
    });
    assert.equal(snapshot.remoteInbound?.fractionLostPercent, expected, `fractionLost=${fractionLost}`);
    assert.equal(snapshot.remoteInbound?.packetLossPercent, expected, `fractionLost=${fractionLost}`);
  }
});

test("remoteInbound packetLossPercent estimates from lost/packetsSent when fractionLost is absent, else null", () => {
  const withOutbound = parseWebRtcStats({
    o: { id: "o", type: "outbound-rtp", kind: "audio", packetsSent: 1000 },
    r: { id: "r", type: "remote-inbound-rtp", kind: "audio", packetsLost: 25 },
  });
  assert.equal(withOutbound.remoteInbound?.packetsLost, 25);
  assert.equal(withOutbound.remoteInbound?.fractionLostPercent, null);
  assert.equal(withOutbound.remoteInbound?.packetLossPercent, 2.5); // 25 / 1000 * 100
  assert.equal(withOutbound.remoteInbound?.roundTripTimeMs, null);

  const withoutOutbound = parseWebRtcStats({
    r: { id: "r", type: "remote-inbound-rtp", kind: "audio", packetsLost: 25 },
  });
  assert.equal(withoutOutbound.remoteInbound?.packetsLost, 25);
  assert.equal(withoutOutbound.remoteInbound?.packetLossPercent, null);
});

test("missing inbound/outbound/remoteInbound sections become null", () => {
  const snapshot = parseWebRtcStats({ lc: { id: "lc", type: "local-candidate", candidateType: "host" } });
  assert.equal(snapshot.inbound, null);
  assert.equal(snapshot.outbound, null);
  assert.equal(snapshot.remoteInbound, null);
  assert.equal(snapshot.rttMs, null);
  assert.equal(snapshot.availableOutgoingBitrateKbps, null);
});

test("audio entries are preferred over video and single untyped entries are accepted", () => {
  const snapshot = parseWebRtcStats([
    { id: "v", type: "inbound-rtp", kind: "video", packetsReceived: 999, packetsLost: 99 },
    { id: "a", type: "inbound-rtp", mediaType: "audio", packetsReceived: 500, packetsLost: 5, jitter: 0.004 },
    { id: "ov", type: "outbound-rtp", kind: "video", packetsSent: 111 },
    { id: "oa", type: "outbound-rtp", kind: "audio", packetsSent: 222 },
  ]);
  assert.equal(snapshot.inbound?.packetsReceived, 500);
  assert.equal(snapshot.inbound?.packetsLost, 5);
  assert.equal(snapshot.inbound?.jitterMs, 4);
  assert.equal(snapshot.outbound?.packetsSent, 222);

  // 只有一条未写 kind 的 inbound-rtp 时也采用
  const untyped = parseWebRtcStats({
    a: { id: "a", type: "inbound-rtp", packetsReceived: 42, packetsLost: 1, concealedSamples: 10 },
  });
  assert.equal(untyped.inbound?.packetsReceived, 42);
  assert.equal(untyped.inbound?.concealedSamples, 10);
  assert.equal(untyped.inbound?.concealmentEvents, null);
  assert.equal(untyped.inbound?.totalAudioEnergy, null);
  assert.equal(untyped.outbound, null);

  // 多条都不标 audio 时：带音频特征字段的胜出；都没有线索则不瞎猜
  const audioLike = parseWebRtcStats([
    { id: "x", type: "inbound-rtp", packetsReceived: 7 },
    { id: "y", type: "inbound-rtp", packetsReceived: 9, audioLevel: 0.1 },
  ]);
  assert.equal(audioLike.inbound?.packetsReceived, 9);
  const ambiguous = parseWebRtcStats([
    { id: "x", type: "inbound-rtp", packetsReceived: 7 },
    { id: "y", type: "inbound-rtp", packetsReceived: 9 },
  ]);
  assert.equal(ambiguous.inbound, null);
});

test("explicit video-only RTP reports do not supply audio quality hints", () => {
  const snapshot = parseWebRtcStats([
    { id: "v", type: "inbound-rtp", kind: "video", packetsReceived: 20, packetsLost: 10 },
    { id: "o", type: "outbound-rtp", mediaType: "video", packetsSent: 50 },
    { id: "r", type: "remote-inbound-rtp", kind: "video", fractionLost: 0.5 },
  ]);
  assert.equal(snapshot.inbound, null);
  assert.equal(snapshot.outbound, null);
  assert.equal(snapshot.remoteInbound, null);
});

test("missing, non-numeric and negative values are sanitized", () => {
  const snapshot = parseWebRtcStats({
    o: { id: "o", type: "outbound-rtp", kind: "audio", packetsSent: Number.NaN },
    i: {
      id: "i",
      type: "inbound-rtp",
      kind: "audio",
      packetsReceived: undefined,
      packetsLost: -5,
      jitter: Number.POSITIVE_INFINITY,
      concealedSamples: -1,
      concealmentEvents: "3",
      totalAudioEnergy: 0.25,
    },
  });
  assert.equal(snapshot.inbound?.packetsReceived, 0);
  assert.equal(snapshot.inbound?.packetsLost, 0);
  assert.equal(snapshot.inbound?.packetLossPercent, null);
  assert.equal(snapshot.inbound?.jitterMs, null);
  assert.equal(snapshot.inbound?.concealedSamples, null);
  assert.equal(snapshot.inbound?.concealmentEvents, null);
  assert.equal(snapshot.inbound?.totalAudioEnergy, 0.25);
  assert.equal(snapshot.outbound?.packetsSent, 0);
  assert.equal(snapshot.outbound?.retransmittedPacketsSent, null);
});

test("out-of-range stats cannot overflow the normalized milliseconds or loss fields", () => {
  const snapshot = parseWebRtcStats([
    { id: "pair", type: "candidate-pair", state: "succeeded", currentRoundTripTime: Number.MAX_VALUE },
    { id: "in", type: "inbound-rtp", kind: "audio", jitter: Number.MAX_VALUE },
    { id: "remote", type: "remote-inbound-rtp", kind: "audio", roundTripTime: Number.MAX_VALUE, fractionLost: 256 },
  ]);
  assert.equal(snapshot.rttMs, null);
  assert.equal(snapshot.inbound?.jitterMs, null);
  assert.equal(snapshot.remoteInbound?.roundTripTimeMs, null);
  assert.equal(snapshot.remoteInbound?.fractionLostPercent, null);
});

test("null, undefined, primitive and garbage reports never throw and return safe defaults", () => {
  const before = Date.now();
  const garbageInputs: unknown[] = [
    null,
    undefined,
    42,
    "stats",
    true,
    [],
    [null, 1, "x", undefined],
    { a: null, b: 3, c: "str" },
  ];
  for (const garbage of garbageInputs) {
    const snapshot = parseWebRtcStats(garbage);
    assert.equal(snapshot.transport, "unknown");
    assert.equal(snapshot.rttMs, null);
    assert.equal(snapshot.availableOutgoingBitrateKbps, null);
    assert.equal(snapshot.inbound, null);
    assert.equal(snapshot.outbound, null);
    assert.equal(snapshot.remoteInbound, null);
    assert.ok(typeof snapshot.timestamp === "number" && Number.isFinite(snapshot.timestamp));
    const after = Date.now();
    assert.ok(snapshot.timestamp >= before && snapshot.timestamp <= after);
  }
});

test("a malformed entry with a throwing getter is skipped without aborting the rest", () => {
  const bad: Record<string, unknown> = {};
  Object.defineProperty(bad, "type", {
    get() {
      throw new Error("boom");
    },
    enumerable: true,
  });
  Object.defineProperty(bad, "id", { value: "bad", enumerable: true });
  const report = new Map<string, unknown>([
    ["bad", bad],
    ["a", { id: "a", type: "inbound-rtp", kind: "audio", packetsReceived: 10, packetsLost: 0 }],
  ]);
  const snapshot = parseWebRtcStats(report);
  assert.equal(snapshot.inbound?.packetsReceived, 10);
  assert.equal(snapshot.transport, "unknown");
});

test("timestamp comes from the first item with a finite timestamp and falls back to now", () => {
  const withTimestamp = parseWebRtcStats([
    { id: "a", type: "inbound-rtp", kind: "audio", timestamp: Number.NaN },
    { id: "b", type: "inbound-rtp", kind: "audio", timestamp: 1_700_000_123_456, packetsReceived: 5, packetsLost: 0 },
  ]);
  assert.equal(withTimestamp.timestamp, 1_700_000_123_456);

  const before = Date.now();
  const without = parseWebRtcStats({
    a: { id: "a", type: "inbound-rtp", kind: "audio", packetsReceived: 5, packetsLost: 0 },
  });
  const after = Date.now();
  assert.ok(without.timestamp >= before && without.timestamp <= after);
});

test("availableOutgoingBitrate is converted from bps to kbps with one decimal", () => {
  const snapshot = parseWebRtcStats({
    p: { id: "p", type: "candidate-pair", state: "succeeded", nominated: true, localCandidateId: "lc", availableOutgoingBitrate: 128_456 },
    lc: { id: "lc", type: "local-candidate", candidateType: "host" },
  });
  assert.equal(snapshot.availableOutgoingBitrateKbps, 128.5);

  const invalid = parseWebRtcStats({
    p: { id: "p", type: "candidate-pair", state: "succeeded", nominated: true, localCandidateId: "lc", availableOutgoingBitrate: Number.NaN },
    lc: { id: "lc", type: "local-candidate", candidateType: "host" },
  });
  assert.equal(invalid.availableOutgoingBitrateKbps, null);
});

test("snapshot exposes only aggregated fields and never leaks raw candidate data", () => {
  const snapshot = parseWebRtcStats(asMap(fullReportEntries()));
  const json = JSON.stringify(snapshot);
  // 带引号检查键名/整词，避免把 roundTripTimeMs 里的 "ip" 误判为隐私字段
  const forbidden = [
    "\"ip\"",
    "\"address\"",
    "\"candidate\"",
    "\"port\"",
    "\"id\"",
    "localCandidateId",
    "remoteCandidateId",
    "candidateType",
    "203.0.113.7",
    "198.51.100.9",
    "typ relay",
  ];
  for (const needle of forbidden) {
    assert.ok(!json.includes(needle), `snapshot JSON must not contain ${needle}: ${json}`);
  }
  assert.deepEqual(Object.keys(snapshot).sort(), [
    "availableOutgoingBitrateKbps",
    "inbound",
    "outbound",
    "remoteInbound",
    "rttMs",
    "timestamp",
    "transport",
  ]);
  assert.deepEqual(Object.keys(snapshot.inbound ?? {}).sort(), [
    "concealedSamples",
    "concealmentEvents",
    "jitterMs",
    "packetLossPercent",
    "packetsLost",
    "packetsReceived",
    "totalAudioEnergy",
  ]);
  assert.deepEqual(Object.keys(snapshot.outbound ?? {}).sort(), [
    "packetsSent",
    "retransmittedPacketsSent",
  ]);
  assert.deepEqual(Object.keys(snapshot.remoteInbound ?? {}).sort(), [
    "fractionLostPercent",
    "packetLossPercent",
    "packetsLost",
    "roundTripTimeMs",
  ]);
});

test("transport.selectedCandidatePairId wins over a stale nominated pair after ICE restart", () => {
  const snapshot = parseWebRtcStats(new Map<string, unknown>([
    ["t", { id: "t", type: "transport", selectedCandidatePairId: "new-pair" }],
    ["old-pair", { id: "old-pair", type: "candidate-pair", state: "succeeded", nominated: true, localCandidateId: "lc-relay", currentRoundTripTime: 0.3 }],
    ["new-pair", { id: "new-pair", type: "candidate-pair", state: "succeeded", nominated: false, localCandidateId: "lc-host", currentRoundTripTime: 0.025 }],
    ["lc-relay", { id: "lc-relay", type: "local-candidate", candidateType: "relay" }],
    ["lc-host", { id: "lc-host", type: "local-candidate", candidateType: "host" }],
  ]));
  assert.equal(snapshot.transport, "host");
  assert.equal(snapshot.rttMs, 25);
});

test("a nominated pair without a state field still matches compact reports", () => {
  const snapshot = parseWebRtcStats([
    { id: "p", type: "candidate-pair", nominated: true, localCandidateId: "lc", currentRoundTripTime: 0.012 },
    { id: "lc", type: "local-candidate", candidateType: "srflx" },
  ]);
  assert.equal(snapshot.transport, "srflx");
  assert.equal(snapshot.rttMs, 12);
});

test("fallback selects a sole succeeded pair but refuses to guess among several", () => {
  // 唯一 succeeded 候选对（无 nominated / selected / transport 线索）→ 采用
  const sole = parseWebRtcStats([
    { id: "p", type: "candidate-pair", state: "succeeded", localCandidateId: "lc", currentRoundTripTime: 0.04 },
    { id: "lc", type: "local-candidate", candidateType: "relay" },
  ]);
  assert.equal(sole.transport, "relay");
  assert.equal(sole.rttMs, 40);

  // 多个 succeeded 且无 nominated / selected / transport 线索 → null，不瞎猜
  const several = parseWebRtcStats([
    { id: "p1", type: "candidate-pair", state: "succeeded", localCandidateId: "lc1", currentRoundTripTime: 0.04 },
    { id: "p2", type: "candidate-pair", state: "succeeded", localCandidateId: "lc2", currentRoundTripTime: 0.05 },
    { id: "lc1", type: "local-candidate", candidateType: "relay" },
    { id: "lc2", type: "local-candidate", candidateType: "host" },
  ]);
  assert.equal(several.transport, "unknown");
  assert.equal(several.rttMs, null);

  // succeeded 唯一、旁边还有非 succeeded 候选对时仍可用唯一的 succeeded
  const mixed = parseWebRtcStats([
    { id: "p1", type: "candidate-pair", state: "succeeded", localCandidateId: "lc1", currentRoundTripTime: 0.01 },
    { id: "p2", type: "candidate-pair", state: "waiting", localCandidateId: "lc2" },
    { id: "lc1", type: "local-candidate", candidateType: "prflx" },
    { id: "lc2", type: "local-candidate", candidateType: "host" },
  ]);
  assert.equal(mixed.transport, "prflx");
  assert.equal(mixed.rttMs, 10);
});

test("a stalled-receive window with rising loss reports the window loss instead of being diluted", () => {
  const prev = parseWebRtcStats({
    a: { id: "a", type: "inbound-rtp", kind: "audio", packetsReceived: 500, packetsLost: 2 },
  });

  // dReceived = 0, dLost = 5 → 窗口丢包率 5 / 5 * 100 = 100%
  const stalled = parseWebRtcStats({
    a: { id: "a", type: "inbound-rtp", kind: "audio", packetsReceived: 500, packetsLost: 7 },
  }, prev);
  assert.equal(stalled.inbound?.packetLossPercent, 100);
  // 累计率 7 / 507 ≈ 1.38%，证明没有退回累计被稀释
  assert.ok(Math.abs((stalled.inbound?.packetLossPercent ?? 0) - (7 / 507) * 100) > 50);

  // 窗口内两计数都没动（dReceived + dLost === 0）才回退累计率 2 / 502 ≈ 0.4%
  const idle = parseWebRtcStats({
    a: { id: "a", type: "inbound-rtp", kind: "audio", packetsReceived: 500, packetsLost: 2 },
  }, prev);
  assert.ok(Math.abs((idle.inbound?.packetLossPercent ?? -1) - (2 / 502) * 100) < 0.01, `got ${idle.inbound?.packetLossPercent}`);

  // 窗口内只收包不丢包 → 0%
  const clean = parseWebRtcStats({
    a: { id: "a", type: "inbound-rtp", kind: "audio", packetsReceived: 600, packetsLost: 2 },
  }, prev);
  assert.equal(clean.inbound?.packetLossPercent, 0);
});
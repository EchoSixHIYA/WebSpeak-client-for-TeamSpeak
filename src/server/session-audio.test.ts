import assert from "node:assert/strict";
import test from "node:test";
import { SessionAudioTransport } from "./session-audio.js";
import { createAudioFlowStats } from "./audio-stats.js";
import { COMPAT_DOWNLINK_MAX_BUFFERED_BYTES } from "./compat-downlink.js";
import { decodeVoiceV5Frame, VOICE_V5_FRAME_TAG } from "../shared/voice-audio.js";
import type { Logger as LoggerType } from "../logger.js";
import type { ServerMessage } from "../shared/server-messages.js";
import type { TSVoiceData } from "./ts-client.js";

function fixture(pacing = false) {
  const state = { current: true, ready: true, channelId: 1n, now: 0, version: 2 as 2 | 3 | 4 | 5, targets: null as number[] | null, disposed: 0,
    peer: null as { isConnected: boolean; pushTeamSpeakVoice(data: TSVoiceData): void } | null };
  const audio = createAudioFlowStats();
  const packets: Buffer[] = [];
  const encoded: Buffer[] = [];
  const forwarded: Array<{ data: Buffer; codec: number; targets?: number[] }> = [];
  const notices: ServerMessage[] = [];
  const warnings: Array<Record<string, unknown>> = [];
  const logger: LoggerType = {
    debug: () => {},
    info: () => {},
    error: () => {},
    warn: (objOrMsg: Record<string, unknown> | string) => { if (typeof objOrMsg !== "string") warnings.push(objOrMsg); },
    child: () => logger,
  };
  const socket = { readyState: 1 as 0 | 1 | 2 | 3, bufferedAmount: 0, send: (packet: Buffer) => { packets.push(packet); } };
  const client = {
    getChannelId: () => state.channelId,
    sendVoice: (data: Buffer, codec: number) => { forwarded.push({ data, codec }); },
    sendWhisper: (data: Buffer, targets: number[], codec: number) => { forwarded.push({ data, codec, targets }); },
  };
  const encoder = {
    encode(frame: Buffer) { encoded.push(frame); state.now += 3; return Buffer.from([9, 8, 7]); },
    dispose() { state.disposed++; },
  };
  const transport = new SessionAudioTransport({
    audio, socket, client, logger, isCurrent: () => state.current, isReady: () => state.ready,
    selfId: () => 1, peer: () => state.peer, whisperTargets: () => state.targets,
    compatProtocolVersion: () => state.version,
    sendJson: message => { notices.push(message); }, pacing,
  }, encoder, () => state.now, () => state.now);
  const remote = (clientId = 513) => ({ clientId, codec: 4, data: Buffer.from([11, 12, 13]) });
  return { transport, audio, state, socket, client, encoder, packets, encoded, forwarded, notices, warnings, remote };
}

test("PCM flooding is bounded before encoding while real-time, jitter and recovery remain usable", t => {
  const realtime = fixture();
  for (let i = 0; i < 1_000; i++) { realtime.state.now = i * 20; realtime.transport.receivePcm(Buffer.alloc(1_920)); }
  assert.equal(realtime.encoded.length, 1_000);
  const flood = fixture();
  t.mock.method(flood.encoder, "encode", () => { flood.encoded.push(Buffer.alloc(0)); return Buffer.alloc(10); });
  for (let i = 0; i < 1_000; i++) flood.transport.receivePcm(Buffer.alloc(1_920));
  assert.ok(flood.encoded.length <= 50);
  assert.equal(flood.audio.ingressDroppedFrames, 1_000 - flood.encoded.length);
  assert.equal(flood.warnings.filter(w => w.code === "AUDIO_RATE_EXCEEDED").length, 1);
  assert.equal(flood.notices.length, 0);
  flood.state.now = 10_000;
  const before = flood.forwarded.length;
  for (let i = 0; i < 50; i++) flood.transport.receivePcm(Buffer.alloc(1_920));
  assert.equal(flood.forwarded.length - before, 50, "one-second backlog after a stall is allowed");
  const recovered = flood.forwarded.length;
  for (let i = 1; i <= 100; i++) { flood.state.now = 10_000 + i * 20; flood.transport.receivePcm(Buffer.alloc(1_920)); }
  assert.equal(flood.forwarded.length - recovered, 100, "flood drops do not lock out subsequent real-time audio");
});

test("PCM budget uses a separate monotonic clock and cannot refill twice after a clock rollback", t => {
  const f = fixture();
  t.mock.method(f.encoder, "encode", () => { f.encoded.push(Buffer.alloc(0)); return Buffer.alloc(10); });
  for (let i = 0; i < 50; i++) f.transport.receivePcm(Buffer.alloc(1_920));
  f.state.now = -1_000;
  f.transport.receivePcm(Buffer.alloc(1_920));
  f.state.now = 0;
  f.transport.receivePcm(Buffer.alloc(1_920));
  assert.equal(f.encoded.length, 50);
  f.state.now = 100;
  for (let i = 0; i < 20; i++) f.transport.receivePcm(Buffer.alloc(1_920));
  assert.equal(f.encoded.length, 56);
});

test("PCM framing preserves codec, whisper routing and timing counters", () => {
  const f = fixture();
  f.transport.receivePcm(Buffer.alloc(1_920));
  f.state.now = 20;
  f.state.targets = [7, 8];
  f.transport.receivePcm(Buffer.alloc(1_920));
  assert.deepEqual(f.forwarded.map(({ codec, targets }) => ({ codec, targets })), [
    { codec: 4, targets: undefined }, { codec: 4, targets: [7, 8] },
  ]);
  assert.equal(f.audio.ingressFrames, 2);
  assert.equal(f.audio.ingressMaxGapMs, 20);
  assert.equal(f.audio.tsSendMaxGapMs, 20);
  assert.equal(f.audio.tsEncodeMaxMs, 3);
});

test("invalid PCM is rejected and reconnecting sessions do not encode audio", () => {
  const f = fixture();
  f.transport.receivePcm(Buffer.alloc(1_919));
  f.state.now = 5_000;
  f.transport.receivePcm(Buffer.alloc(1_921));
  assert.equal(f.notices.length, 2);
  assert.deepEqual(f.notices[0], { type: "error", error: { code: "INVALID_AUDIO_FRAME", message: "音频帧格式无效", recoverable: false } });
  assert.deepEqual(f.notices[1], f.notices[0]);
  f.state.ready = false;
  f.state.now = 10_000;
  f.transport.receivePcm(Buffer.alloc(1_919));
  assert.equal(f.notices.length, 2, "a frame the route discards must not be reported as malformed");
  assert.equal(f.warnings.length, 2, "a frame the route discards must not reach the operator log");
  f.transport.receivePcm(Buffer.alloc(1_920));
  f.transport.receiveWebRtc(Buffer.from([1]), 4);
  f.transport.receiveTeamSpeak(f.remote());
  assert.equal(f.audio.ingressDroppedFrames, 4);
  assert.equal(f.encoded.length, 0);
  assert.equal(f.forwarded.length, 0);
  assert.equal(f.packets.length, 0);
});

test("repeated malformed frames are counted in full but reported once per window", () => {
  const f = fixture();
  for (const now of [0, 1, 4_999, 5_000]) { f.state.now = now; f.transport.receivePcm(Buffer.alloc(1_919)); }
  assert.equal(f.audio.ingressDroppedFrames, 4, "every discarded frame still reaches the flow counters");
  assert.equal(f.notices.length, 2, "the browser sees one error per window, not one per frame");
  assert.deepEqual(f.warnings, [
    { code: "INVALID_AUDIO_FRAME", frameBytes: 1_919, expectedBytes: "1920 or tagged", droppedFrames: 1 },
    { code: "INVALID_AUDIO_FRAME", frameBytes: 1_919, expectedBytes: "1920 or tagged", droppedFrames: 4 },
  ], "operators get the same rate-limited view through the logger");
});

test("an encoder failure and a malformed frame do not suppress each other", t => {
  const f = fixture();
  t.mock.method(f.encoder, "encode", () => { throw new Error("Codec failed"); });
  f.transport.receivePcm(Buffer.alloc(1_919));
  f.transport.receivePcm(Buffer.alloc(1_920));
  assert.deepEqual(f.notices.map(message => message.type), ["error", "audioError"]);
  t.mock.restoreAll();
});

test("tagged PCM and pre-encoded Opus frames share the uplink without double encoding", () => {
  const f = fixture();
  f.transport.receivePcm(Buffer.concat([Buffer.from([1]), Buffer.alloc(1_920)]));
  f.transport.receivePcm(Buffer.concat([Buffer.from([2]), Buffer.from([1, 2, 3])]));
  assert.equal(f.encoded.length, 1);
  assert.equal(f.audio.ingressPcmFrames, 1);
  assert.equal(f.audio.ingressOpusFrames, 1);
  assert.deepEqual(f.forwarded.map(({ data, codec }) => ({ data: [...data], codec })), [
    { data: [9, 8, 7], codec: 4 },
    { data: [1, 2, 3], codec: 4 },
  ]);
});

test("WebRTC ingress excludes queued PCM and fallback re-enables PCM", () => {
  const f = fixture();
  f.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
  f.transport.receivePcm(Buffer.alloc(1_920));
  const opus = Buffer.from([3, 2, 1]);
  f.transport.receiveWebRtc(opus, 5);
  assert.equal(f.encoded.length, 0);
  assert.deepEqual(f.forwarded, [{ data: opus, codec: 5 }]);
  assert.equal(f.audio.ingressDroppedFrames, 1);
  f.state.peer = null;
  f.transport.receivePcm(Buffer.alloc(1_920));
  assert.equal(f.encoded.length, 1);
  assert.equal(f.audio.tsSendFrames, 2);
});

test("TeamSpeak packets keep the three-byte header and exclude self playback", () => {
  const f = fixture();
  f.transport.receiveTeamSpeak(f.remote(1));
  const remote = f.remote();
  f.transport.receiveTeamSpeak(remote);
  remote.data.fill(0);
  assert.deepEqual([...f.packets[0]!], [4, 2, 1, 11, 12, 13]);
  assert.equal(f.audio.tsReceiveFrames, 2);
  assert.equal(f.audio.egressFrames, 1);
  assert.deepEqual(f.audio.egressFramesByClient, { "513": 1 });
});

test("backpressure drops bursts above 4096 bytes and resumes without a retained queue", () => {
  const f = fixture();
  f.socket.bufferedAmount = 4_096;
  f.transport.receiveTeamSpeak(f.remote());
  f.socket.bufferedAmount = 4_097;
  for (let i = 0; i < 100; i++) f.transport.receiveTeamSpeak(f.remote());
  assert.equal(f.packets.length, 1);
  assert.equal(f.audio.egressDroppedFrames, 100);
  f.socket.bufferedAmount = 0;
  f.transport.receiveTeamSpeak(f.remote());
  assert.equal(f.packets.length, 2);
  assert.equal(f.audio.egressPeakBufferedBytes, 4_097);
});

test("WebRTC downlink owns egress without a duplicate WebSocket packet", () => {
  const f = fixture();
  const received: TSVoiceData[] = [];
  f.state.peer = { isConnected: true, pushTeamSpeakVoice: data => { received.push(data); } };
  f.transport.receiveTeamSpeak(f.remote());
  assert.equal(received.length, 1);
  assert.equal(f.packets.length, 0);
  f.state.peer = null;
  f.transport.receiveTeamSpeak(f.remote());
  assert.equal(received.length, 1);
  assert.equal(f.packets.length, 1);
});

test("negotiating WebRTC keeps both compatibility directions until the media path connects", () => {
  const f = fixture();
  const received: TSVoiceData[] = [];
  f.state.peer = { isConnected: false, pushTeamSpeakVoice: data => received.push(data) };
  f.transport.receivePcm(Buffer.alloc(1920));
  f.transport.receiveTeamSpeak(f.remote());
  assert.equal(f.forwarded.length, 1);
  assert.equal(f.packets.length, 1);
  assert.equal(received.length, 0);
  f.state.peer.isConnected = true;
  f.transport.receivePcm(Buffer.alloc(1920));
  f.transport.receiveTeamSpeak(f.remote());
  assert.equal(f.forwarded.length, 1);
  assert.equal(f.packets.length, 1);
  assert.equal(received.length, 1);
  f.state.peer.isConnected = false;
  f.transport.receivePcm(Buffer.alloc(1920));
  f.transport.receiveTeamSpeak(f.remote());
  assert.equal(f.forwarded.length, 2);
  assert.equal(f.packets.length, 2);
});

test("encoding failures are counted and reported at most once per five seconds", t => {
  const f = fixture();
  t.mock.method(f.encoder, "encode", () => { throw new Error("Codec failed"); });
  for (const now of [0, 1, 4_999, 5_000]) { f.state.now = now; f.transport.receivePcm(Buffer.alloc(1_920)); }
  assert.equal(f.audio.tsSendErrors, 4);
  assert.equal(f.audio.ingressDroppedFrames, 4);
  assert.equal(f.forwarded.length, 0);
  assert.equal(f.notices.length, 2);
  assert.deepEqual(f.notices[0], { type: "audioError", code: "AUDIO_ENCODER_UNAVAILABLE", detail: "Opus encoder unavailable" });
  t.mock.restoreAll();
  f.transport.receivePcm(Buffer.alloc(1_920));
  assert.equal(f.audio.tsSendFrames, 1);
});

test("SDK and downlink failures cannot escape the audio callbacks", t => {
  const f = fixture();
  t.mock.method(f.client, "sendVoice", () => { throw new Error("SDK disconnected"); });
  f.transport.receivePcm(Buffer.alloc(1_920));
  assert.equal(f.audio.tsSendErrors, 1);
  assert.equal(f.notices.length, 0, "SDK failure must not be reported as an encoder failure");
  t.mock.method(f.socket, "send", () => { throw new Error("Socket closed"); });
  f.transport.receiveTeamSpeak(f.remote());
  f.state.peer = { isConnected: true, pushTeamSpeakVoice() { throw new Error("Peer closed"); } };
  f.transport.receiveTeamSpeak(f.remote());
  assert.equal(f.audio.egressDroppedFrames, 2);
});

test("removed sessions and closed sockets ignore late frames without changing counters", () => {
  const f = fixture();
  const baseline = structuredClone(f.audio);
  const lateFrames = () => {
    f.transport.receivePcm(Buffer.alloc(1_920));
    f.transport.receiveWebRtc(Buffer.from([1]), 4);
    f.transport.receiveTeamSpeak(f.remote());
  };
  f.state.current = false;
  lateFrames();
  f.state.current = true;
  f.socket.readyState = 3;
  lateFrames();
  assert.deepEqual(f.audio, baseline);
  assert.equal(f.encoded.length, 0);
});

test("codec cleanup is idempotent even if disposal throws", t => {
  const f = fixture();
  let attempts = 0;
  t.mock.method(f.encoder, "dispose", () => { attempts++; throw new Error("Already closed"); });
  f.transport.close();
  f.transport.close();
  f.transport.receivePcm(Buffer.alloc(1_920));
  f.transport.receiveWebRtc(Buffer.from([1]), 4);
  f.transport.receiveTeamSpeak(f.remote());
  assert.equal(attempts, 1);
  assert.equal(f.audio.ingressFrames, 0);
  assert.equal(f.audio.tsReceiveFrames, 0);
});

test("invalid SDK speaker IDs and codecs cannot throw while packing the header", () => {
  const f = fixture();
  for (const clientId of [-1, 65_536, NaN]) f.transport.receiveTeamSpeak(f.remote(clientId));
  for (const codec of [-1, 256, NaN]) f.transport.receiveTeamSpeak({ ...f.remote(), codec });
  assert.equal(f.audio.egressDroppedFrames, 6);
  assert.equal(f.packets.length, 0);
});

test("a 40 ms PCM frame is split into two TeamSpeak frames and costs two rate tokens", () => {
  const f = fixture();
  f.transport.receivePcm(Buffer.alloc(3_840));
  assert.equal(f.encoded.length, 2);
  assert.deepEqual(f.forwarded.map(entry => entry.codec), [4, 4]);
  assert.equal(f.audio.ingressPcmFrames, 2);
  for (let index = 0; index < 24; index++) f.state.now = 20 + index * 20;
  for (let index = 0; index < 24; index++) f.transport.receivePcm(Buffer.alloc(3_840));
  assert.equal(f.audio.ingressDroppedFrames, 0, "40 ms frames consume their two tokens without exceeding the budget");
});

test("a v3 client gets one batched packet per audio tick instead of one message per speaker", t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const f = fixture();
  t.after(() => f.transport.close());
  f.transport.setDownlinkBatch(20);
  f.transport.receiveTeamSpeak({ clientId: 2, codec: 4, data: Buffer.from([1, 2]) });
  f.transport.receiveTeamSpeak({ clientId: 3, codec: 5, data: Buffer.from([3]) });
  f.transport.receiveTeamSpeak({ clientId: 4, codec: 4, data: Buffer.from([4]) });
  assert.equal(f.packets.length, 0, "no immediate small messages after negotiation");
  f.state.now = 20;
  t.mock.timers.tick(20);
  assert.equal(f.packets.length, 1);
  assert.equal(f.packets[0]![0], 0xf3);
  assert.equal(f.audio.egressFrames, 3, "flow counters still count frames, not batches");
  assert.equal(f.audio.downlinkBatchMessages, 1);
  assert.equal(f.audio.downlinkBatchEntries, 3);
});

test("a 40 ms v3 negotiation holds a batch for two 20 ms frames", t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const f = fixture();
  t.after(() => f.transport.close());
  f.transport.setDownlinkBatch(40);
  f.transport.receiveTeamSpeak({ clientId: 2, codec: 4, data: Buffer.from([1]) });
  f.state.now = 20;
  t.mock.timers.tick(20);
  assert.equal(f.packets.length, 0);
  f.state.now = 40;
  t.mock.timers.tick(20);
  assert.equal(f.packets.length, 1);
  assert.equal(f.audio.downlinkBatchEntries, 1);
});

for (const changedRoute of ["webrtc", "reconnecting", "backpressure"] as const) {
  test(`queued compatibility audio is discarded if ${changedRoute} changes before the batch tick`, t => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const f = fixture();
    t.after(() => f.transport.close());
    f.transport.setDownlinkBatch(20);
    f.transport.receiveTeamSpeak(f.remote());
    if (changedRoute === "webrtc") f.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
    else if (changedRoute === "reconnecting") f.state.ready = false;
    else f.socket.bufferedAmount = 64 * 1_024;
    f.state.now = 20;
    t.mock.timers.tick(20);
    assert.equal(f.packets.length, 0, "do not forward obsolete or congested audio");
    assert.equal(f.audio.egressFrames, 0);
    assert.equal(f.audio.downlinkBatchMessages, 0);
    assert.equal(f.audio.downlinkBatchDroppedFrames, 1);
    assert.equal(f.audio.egressDroppedFrames, 1);
    f.state.peer = null;
    f.state.ready = true;
    f.socket.bufferedAmount = 0;
    f.transport.receiveTeamSpeak(f.remote());
    f.state.now = 40;
    t.mock.timers.tick(20);
    assert.equal(f.packets.length, 1, "compatibility audio recovers at the next tick");
    assert.equal(f.audio.downlinkBatchMessages, 1);
  });
}

test("queued v3 audio is discarded if a dedicated compat socket attaches before the batch tick", t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const f = fixture();
  t.after(() => f.transport.close());
  f.transport.setDownlinkBatch(20);
  f.transport.receiveTeamSpeak(f.remote());
  const compat = {
    readyState: 1 as const,
    bufferedAmount: 0,
    sent: [] as Buffer[],
    send(packet: Buffer) { this.sent.push(packet); },
  };
  assert.equal(f.transport.attachCompatDownlink(compat), true);
  f.state.now = 20;
  t.mock.timers.tick(20);
  assert.equal(f.packets.length, 0, "old control-socket batch is not sent after compat attach");
  assert.equal(compat.sent.length, 0, "stale v3 batch is not forwarded to the compat socket");
  assert.equal(f.audio.downlinkBatchMessages, 0);
  assert.equal(f.audio.downlinkBatchDroppedFrames, 1);
  assert.equal(f.audio.egressDroppedFrames, 1);
  f.transport.detachCompatDownlink(compat);
  f.transport.receiveTeamSpeak(f.remote());
  f.state.now = 40;
  t.mock.timers.tick(20);
  assert.equal(f.packets.length, 1, "batch recovers after the compat socket detaches");
  assert.equal(f.audio.downlinkBatchMessages, 1);
});

test("batch drops accumulate across enqueue congestion, flush congestion and socket errors", t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const f = fixture();
  t.after(() => f.transport.close());
  f.transport.setDownlinkBatch(20);
  f.transport.receiveTeamSpeak(f.remote());
  f.socket.bufferedAmount = 64 * 1_024;
  f.transport.receiveTeamSpeak(f.remote());
  f.state.now = 20;
  t.mock.timers.tick(20);
  assert.equal(f.audio.downlinkBatchDroppedFrames, 2);
  f.socket.bufferedAmount = 0;
  t.mock.method(f.socket, "send", () => { throw new Error("socket write failed"); });
  f.transport.receiveTeamSpeak(f.remote());
  f.state.now = 40;
  t.mock.timers.tick(20);
  assert.equal(f.audio.downlinkBatchDroppedFrames, 3);
  assert.equal(f.audio.egressDroppedFrames, 3);
  assert.equal(f.audio.downlinkBatchMessages, 0);
  assert.equal(f.audio.downlinkBatchEntries, 0);
});

test("batch diagnostics stay cumulative when switching from v3 to v5 and back", t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const f = fixture();
  t.after(() => f.transport.close());
  f.state.version = 3;
  f.transport.setDownlinkBatch(20);
  f.transport.receiveTeamSpeak(f.remote());
  f.state.now = 20;
  t.mock.timers.tick(20);
  assert.equal(f.audio.downlinkBatchMessages, 1);
  assert.equal(f.audio.downlinkBatchEntries, 1);

  f.socket.bufferedAmount = 64 * 1_024;
  f.transport.receiveTeamSpeak(f.remote());
  f.socket.bufferedAmount = 0;
  f.transport.receiveTeamSpeak(f.remote()); // Queued when v3 is retired.
  f.state.version = 5;
  f.transport.stopDownlinkBatch();
  assert.equal(f.audio.downlinkBatchDroppedFrames, 2);
  assert.equal(f.audio.egressDroppedFrames, 2);

  f.state.version = 3;
  f.transport.setDownlinkBatch(20);
  f.transport.receiveTeamSpeak(f.remote());
  f.state.now = 40;
  t.mock.timers.tick(20);
  assert.equal(f.audio.downlinkBatchMessages, 2);
  assert.equal(f.audio.downlinkBatchEntries, 2);
  assert.equal(f.audio.downlinkBatchDroppedFrames, 2);
  assert.equal(f.audio.egressDroppedFrames, 2);
});

test("renegotiating v3 detaches the v4 socket and restores control socket audio", t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const f = fixture();
  t.after(() => f.transport.close());
  let closed = false;
  const compat = {
    readyState: 1 as const, bufferedAmount: 0,
    send() { assert.fail("no more dedicated packets after a downgrade"); },
    close() { closed = true; },
  };
  assert.equal(f.transport.attachCompatDownlink(compat), true);
  f.transport.setDownlinkBatch(20);
  assert.equal(closed, true);
  f.transport.receiveTeamSpeak(f.remote());
  f.state.now = 20;
  t.mock.timers.tick(20);
  assert.equal(f.packets.length, 1);
});

function v5CompatFixture() {
  const sent: Buffer[] = [];
  const compat = {
    readyState: 1 as const,
    bufferedAmount: 0,
    sent,
    send(packet: Buffer) { sent.push(packet); },
  };
  return compat;
}

test("a v5 compat downlink emits 0xF4 frames with per-speaker seq and a monotonic audio clock", t => {
  const f = fixture();
  t.after(() => f.transport.close());
  f.state.version = 5;
  const compat = v5CompatFixture();
  assert.equal(f.transport.attachCompatDownlink(compat), true);
  f.state.now = 100;
  f.transport.receiveTeamSpeak({ clientId: 513, codec: 4, data: Buffer.from([8, 20]) });
  f.state.now = 120;
  f.transport.receiveTeamSpeak({ clientId: 513, codec: 5, data: Buffer.from([8, 30]) });
  f.state.now = 118; // a clock that stalls or steps back still yields 20 ms steps per speaker
  f.transport.receiveTeamSpeak({ clientId: 513, codec: 4, data: Buffer.from([8, 31]) });
  f.transport.receiveTeamSpeak({ clientId: 900, codec: 4, data: Buffer.from([8, 40]) });
  assert.equal(f.packets.length, 0, "v5 frames only use the compat socket");
  assert.equal(compat.sent.length, 4);
  for (const frame of compat.sent) assert.equal(frame[0], VOICE_V5_FRAME_TAG);
  const decoded = compat.sent.map(frame => decodeVoiceV5Frame(frame)!);
  assert.deepEqual(decoded.map(({ codec, clientId, seq, audioMs, payload }) => ({ codec, clientId, seq, audioMs, payload: [...payload] })), [
    { codec: 4, clientId: 513, seq: 0, audioMs: 100, payload: [8, 20] },
    { codec: 5, clientId: 513, seq: 1, audioMs: 120, payload: [8, 30] },
    { codec: 4, clientId: 513, seq: 2, audioMs: 140, payload: [8, 31] },
    { codec: 4, clientId: 900, seq: 0, audioMs: 118, payload: [8, 40] },
  ]);
  assert.equal(f.audio.egressFrames, 4);
});

test("v5 sequence numbers wrap at 255 while audioMs stays strictly increasing", t => {
  const f = fixture();
  t.after(() => f.transport.close());
  f.state.version = 5;
  const compat = v5CompatFixture();
  assert.equal(f.transport.attachCompatDownlink(compat), true);
  for (let index = 0; index < 258; index++) {
    f.state.now = index * 5; // below the 20 ms cadence floor
    f.transport.receiveTeamSpeak({ clientId: 7, codec: 4, data: Buffer.from([0x08, index & 0xff]) });
  }
  const decoded = compat.sent.map(frame => decodeVoiceV5Frame(frame)!);
  assert.equal(decoded.length, 258);
  decoded.forEach((frame, index) => {
    assert.equal(frame.seq, index & 0xff);
    assert.equal(frame.audioMs, index * 20);
    assert.deepEqual([...frame.payload], [0x08, index & 0xff]);
  });
});

test("v5 audio clock follows variable Opus packet durations without accumulating drift", t => {
  const f = fixture();
  t.after(() => f.transport.close());
  f.state.version = 5;
  const compat = v5CompatFixture();
  assert.equal(f.transport.attachCompatDownlink(compat), true);
  // Simulate a whole burst arriving on the same gateway turn. The audio
  // clock must still reflect 10, 40 and fractional 2.5 ms packet durations.
  const tocs = [0x00, 0x10, 0x80, 0x80, 0x80, 0x80, 0x08];
  for (const toc of tocs) {
    f.transport.receiveTeamSpeak({ clientId: 2, codec: 4, data: Buffer.from([toc, 1, 2]) });
  }
  assert.deepEqual(compat.sent.map(frame => decodeVoiceV5Frame(frame)!.audioMs), [0, 10, 50, 53, 55, 58, 60]);
  assert.deepEqual(compat.sent.map(frame => decodeVoiceV5Frame(frame)!.seq), [0, 1, 2, 3, 4, 5, 6]);
});

test("a v4 compat downlink keeps the raw v2 packet bytes without a tag", t => {
  const f = fixture();
  t.after(() => f.transport.close());
  f.state.version = 4;
  const compat = v5CompatFixture();
  assert.equal(f.transport.attachCompatDownlink(compat), true);
  f.state.now = 500;
  f.transport.receiveTeamSpeak({ clientId: 513, codec: 4, data: Buffer.from([0xaa, 0xbb]) });
  f.transport.receiveTeamSpeak({ clientId: 900, codec: 5, data: Buffer.from([0xcc]) });
  assert.deepEqual(compat.sent, [Buffer.from([4, 0x02, 0x01, 0xaa, 0xbb]), Buffer.from([5, 0x03, 0x84, 0xcc])]);
  assert.equal(f.audio.egressFrames, 2);
});

test("v5 signals congestion drops but never counts invalid codecs or silence as lost audio", t => {
  const f = fixture();
  t.after(() => f.transport.close());
  f.state.version = 5;
  let buffered = 0;
  const sent: Buffer[] = [];
  const compat = {
    readyState: 1 as const,
    get bufferedAmount() { return buffered; },
    send(packet: Buffer) { sent.push(packet); },
  };
  assert.equal(f.transport.attachCompatDownlink(compat), true);
  f.state.now = 10;
  f.transport.receiveTeamSpeak({ clientId: 2, codec: 4, data: Buffer.from([1]) });
  buffered = COMPAT_DOWNLINK_MAX_BUFFERED_BYTES + 1;
  f.transport.receiveTeamSpeak({ clientId: 2, codec: 4, data: Buffer.from([2]) });
  assert.equal(sent.length, 1, "a congested compat socket drops instead of queueing");
  assert.equal(f.audio.egressDroppedFrames, 1);
  buffered = 0;
  f.state.now = 50;
  f.transport.receiveTeamSpeak({ clientId: 2, codec: 3, data: Buffer.from([3]) });
  assert.equal(f.audio.egressDroppedFrames, 2, "a codec v5 cannot represent is dropped, not thrown");
  f.transport.receiveTeamSpeak({ clientId: 2, codec: 4, data: Buffer.from([4]) });
  f.state.now = 2_050;
  f.transport.receiveTeamSpeak({ clientId: 2, codec: 4, data: Buffer.from([5]) });
  const decoded = sent.map(frame => decodeVoiceV5Frame(frame)!);
  assert.deepEqual(decoded.map(frame => frame.seq), [0, 2, 3]);
  assert.deepEqual(decoded.map(frame => frame.audioMs), [10, 50, 2_050]);
  assert.deepEqual([...decoded[1]!.payload], [4]);
});

test("renegotiating v3 closes the v5 compat socket so 0xF4 frames stop", t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const f = fixture();
  t.after(() => f.transport.close());
  f.state.version = 5;
  const closed: number[] = [];
  const sent: Buffer[] = [];
  const compat = {
    readyState: 1 as const,
    bufferedAmount: 0,
    send(packet: Buffer) { sent.push(packet); },
    close(code?: number) { closed.push(code ?? 0); },
  };
  assert.equal(f.transport.attachCompatDownlink(compat), true);
  f.state.now = 10;
  f.transport.receiveTeamSpeak(f.remote());
  assert.equal(sent.length, 1);
  assert.equal(sent[0]![0], VOICE_V5_FRAME_TAG);
  f.state.version = 3;
  f.transport.setDownlinkBatch(20);
  assert.deepEqual(closed, [4003]);
  f.transport.receiveTeamSpeak(f.remote());
  assert.equal(sent.length, 1, "no 0xF4 frame after the downgrade");
  assert.equal(f.packets.length, 0, "v3 waits for the batch tick");
  f.state.now = 20;
  t.mock.timers.tick(20);
  assert.equal(f.packets.length, 1);
  assert.equal(f.packets[0]![0], 0xf3);
});

test("v5 sequencing survives a compat socket reconnect and is released on close", t => {
  const f = fixture();
  f.state.version = 5;
  const first = v5CompatFixture();
  assert.equal(f.transport.attachCompatDownlink(first), true);
  f.state.now = 50;
  f.transport.receiveTeamSpeak({ clientId: 5, codec: 4, data: Buffer.from([1]) });
  assert.equal(decodeVoiceV5Frame(first.sent[0]!)?.seq, 0);
  f.transport.detachCompatDownlink(first);
  const reconnected = v5CompatFixture();
  assert.equal(f.transport.attachCompatDownlink(reconnected), true);
  f.state.now = 90;
  f.transport.receiveTeamSpeak({ clientId: 5, codec: 4, data: Buffer.from([2]) });
  const next = decodeVoiceV5Frame(reconnected.sent[0]!)!;
  assert.equal(next.seq, 1, "a reconnected compat socket keeps the per-speaker sequence");
  assert.equal(next.audioMs, 90);
  f.transport.close();
  assert.equal(f.transport.attachCompatDownlink(v5CompatFixture()), false, "a closed transport refuses the v5 socket");
});

for (const route of ["WebSocket", "WebRTC"]) {
  test(`${route} queued voice cannot follow a change of whisper recipients or channel`, t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const f = fixture(true);
    t.after(() => f.transport.close());
    if (route === "WebRTC") f.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
    const send = (id: number) => route === "WebRTC"
      ? f.transport.receiveWebRtc(Buffer.from([0x08, id]), 4)
      : f.transport.receivePcm(Buffer.from([2, 0x08, id]));
    f.state.targets = [12];
    send(1);
    f.state.targets = null;
    t.mock.timers.tick(1);
    assert.equal(f.forwarded.length, 0, "a queued whisper must never be broadcast");
    send(2);
    f.state.channelId = 2n;
    t.mock.timers.tick(20);
    assert.equal(f.forwarded.length, 0, "old audio must not reach the new channel");
    f.state.targets = [12];
    send(3);
    f.state.targets = [13];
    send(4);
    t.mock.timers.tick(1);
    assert.deepEqual(f.forwarded, [{ data: Buffer.from([0x08, 4]), codec: 4, targets: [13] }]);
  });
}

test("a short WebRTC takeover cannot replay a queued WebSocket burst on fallback", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(true);
  t.after(() => f.transport.close());
  f.transport.receivePcm(Buffer.from([2, 0x08, 1]));
  f.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
  f.transport.receiveWebRtc(Buffer.from([0x08, 2]), 4);
  f.state.peer = null;
  f.transport.onMediaRouteChange(false);
  f.transport.receivePcm(Buffer.from([2, 0x08, 3]));
  t.mock.timers.tick(1);
  assert.deepEqual(f.forwarded, [{ data: Buffer.from([0x08, 3]), codec: 4 }]);
});

test("WebRTC uplink is paced on its own pacer while a media peer is connected and keeps the codec", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(true);
  t.after(() => f.transport.close());
  f.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
  const opus = Buffer.from([3, 2, 1]);
  const music = Buffer.from([0x08, 9]);
  f.transport.receiveWebRtc(opus, 5);
  f.transport.receiveWebRtc(music, 4);
  assert.equal(f.forwarded.length, 0, "frames wait for the pacer instead of hitting TeamSpeak synchronously");
  assert.equal(f.audio.ingressFrames, 2);
  t.mock.timers.tick(1);
  assert.deepEqual(f.forwarded, [{ data: opus, codec: 5 }], "a connected media peer never mutes WebRTC uplink");
  f.state.now = 20;
  t.mock.timers.tick(20);
  assert.deepEqual(f.forwarded, [{ data: opus, codec: 5 }, { data: music, codec: 4 }]);
  assert.equal(f.audio.tsSendFrames, 2);
  assert.equal(f.audio.uplinkQueuePeakFrames, 2);
});

test("WebRTC pacing caps its queue at six frames and stops once the session closes", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(true);
  f.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
  for (let index = 0; index < 8; index++) f.transport.receiveWebRtc(Buffer.from([0x08, index]), 4);
  assert.equal(f.audio.uplinkQueuePeakFrames, 6, "the WebRTC pacer caps the queue at 6 frames");
  assert.equal(f.audio.uplinkQueueDroppedFrames, 2);
  t.mock.timers.tick(1);
  assert.deepEqual(f.forwarded.map(entry => entry.data[1]), [2], "the oldest frames are dropped first");
  f.transport.close();
  f.state.now = 100;
  t.mock.timers.tick(100);
  assert.equal(f.forwarded.length, 1, "close cancels pending paced WebRTC frames");
});

test("WebRTC ingress ignores empty frames and codecs outside 4/5", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(true);
  t.after(() => f.transport.close());
  f.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
  f.transport.receiveWebRtc(Buffer.alloc(0), 4);
  f.transport.receiveWebRtc(Buffer.from([1]), 3);
  f.transport.receiveWebRtc(Buffer.from([1]), 6);
  assert.equal(f.audio.ingressDroppedFrames, 3);
  assert.equal(f.audio.ingressFrames, 0);
  t.mock.timers.tick(1);
  assert.equal(f.forwarded.length, 0);
});

test("tearing down the media peer discards queued WebRTC frames", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(true);
  t.after(() => f.transport.close());
  f.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
  f.transport.receiveWebRtc(Buffer.from([1]), 4);
  f.transport.receiveWebRtc(Buffer.from([2]), 4);
  assert.equal(f.audio.uplinkQueueCurrentFrames, 2);
  // stopWebRtc clears entry.webrtc and then resets the WebRTC uplink pacer.
  f.state.peer = null;
  f.transport.onMediaRouteChange(false);
  assert.equal(f.audio.uplinkQueueCurrentFrames, 0, "clear reports an empty queue at once");
  t.mock.timers.tick(1);
  assert.equal(f.forwarded.length, 0, "stale WebRTC frames never reach TeamSpeak after the peer is gone");
  // Even without the reset, the route guard stops a delayed tick from sending.
  f.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
  f.transport.receiveWebRtc(Buffer.from([0x08, 3]), 4);
  f.state.peer = null;
  t.mock.timers.tick(1);
  assert.equal(f.forwarded.length, 0, "the WebRTC pacer callback is muted once the media peer disappears");
});

test("uplink queue counters aggregate both pacers so a route switch never resets dropped frames", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(true);
  t.after(() => f.transport.close());
  // WS pacer: 28 tagged Opus frames overflow the 26-frame WS queue by two.
  const wsOpus = Buffer.concat([Buffer.from([2]), Buffer.from([1])]);
  for (let index = 0; index < 28; index++) f.transport.receivePcm(wsOpus);
  assert.equal(f.audio.uplinkQueueDroppedFrames, 2);
  assert.equal(f.audio.uplinkQueueCurrentFrames, 26);
  // Switch to the WebRTC pacer while the WS queue is still untouched.
  f.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
  f.transport.receiveWebRtc(Buffer.from([0x08, 100]), 4);
  assert.equal(f.audio.uplinkQueueDroppedFrames, 28, "the old queue is discarded on takeover");
  assert.equal(f.audio.uplinkQueueCurrentFrames, 1, "only active audio is still queued");
  for (let index = 0; index < 7; index++) f.transport.receiveWebRtc(Buffer.from([0x08, index]), 4);
  assert.equal(f.audio.uplinkQueueDroppedFrames, 30, "both pacers' drops add up monotonically");
  assert.equal(f.audio.uplinkQueuePeakFrames, 26, "the previous peak survives the switch");
});

test("a synchronous compat write failure leaves one v5 media gap", t => {
  const f = fixture();
  t.after(() => f.transport.close());
  f.state.version = 5;
  const sent: Buffer[] = [];
  let attempts = 0;
  const compat = {
    readyState: 1 as const,
    bufferedAmount: 0,
    send(packet: Buffer) {
      attempts++;
      if (attempts === 2) throw new Error("socket write failed");
      sent.push(packet);
    },
  };
  assert.equal(f.transport.attachCompatDownlink(compat), true);
  f.state.now = 10;
  f.transport.receiveTeamSpeak({ clientId: 513, codec: 4, data: Buffer.from([1]) });
  f.state.now = 30;
  f.transport.receiveTeamSpeak({ clientId: 513, codec: 4, data: Buffer.from([2]) });
  f.state.now = 50;
  f.transport.receiveTeamSpeak({ clientId: 513, codec: 4, data: Buffer.from([3]) });
  assert.equal(f.audio.egressDroppedFrames, 1);
  assert.equal(f.audio.egressFrames, 2);
  const decoded = sent.map(frame => decodeVoiceV5Frame(frame)!);
  assert.deepEqual(decoded.map(({ seq, audioMs, payload }) => ({ seq, audioMs, payload: [...payload] })), [
    { seq: 0, audioMs: 10, payload: [1] },
    { seq: 2, audioMs: 50, payload: [3] },
  ]);
  assert.ok(decoded[1]!.audioMs > decoded[0]!.audioMs, "audioMs stays strictly increasing across the failed write");
});

test("stopDownlinkBatch drops the v3 batch timer and restores per-packet control-socket audio", t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const f = fixture();
  t.after(() => f.transport.close());
  f.transport.setDownlinkBatch(20);
  f.transport.receiveTeamSpeak({ clientId: 2, codec: 4, data: Buffer.from([1]) });
  assert.equal(f.packets.length, 0, "v3 queues until its tick");
  f.state.version = 5;
  f.transport.stopDownlinkBatch();
  f.state.now = 20;
  t.mock.timers.tick(20);
  assert.equal(f.packets.length, 0, "the stopped batch timer never flushes queued frames");
  f.transport.receiveTeamSpeak({ clientId: 2, codec: 4, data: Buffer.from([2]) });
  assert.deepEqual(f.packets, [Buffer.from([4, 0, 2, 2])], "without a compat socket the control socket sends v2 packets directly");
  f.state.now = 40;
  t.mock.timers.tick(20);
  assert.equal(f.packets.length, 1, "no 0xF3 batches after the batch path was stopped");
});

test("legacy WebRTC ingress keeps the baseline forward-every-packet contract", t => {
  const f = fixture();
  t.after(() => f.transport.close());
  const opus = Buffer.from([3, 2, 1]);
  f.transport.receiveWebRtc(opus, 4);
  assert.deepEqual(f.forwarded, [{ data: opus, codec: 4 }], "legacy forwards synchronously without a pacer");
  assert.equal(f.audio.ingressFrames, 1);
  assert.equal(f.audio.tsSendFrames, 1);
  // Baseline accepted every payload and codec without validation.
  f.transport.receiveWebRtc(Buffer.alloc(0), 4);
  f.transport.receiveWebRtc(Buffer.from([7]), 3);
  f.transport.receiveWebRtc(Buffer.from([8]), 6);
  assert.equal(f.audio.ingressDroppedFrames, 0, "legacy never counts ingress drops for WebRTC payloads");
  assert.equal(f.audio.ingressFrames, 4, "every legacy WebRTC packet still records ingress");
  assert.equal(f.forwarded.length, 4, "every legacy WebRTC packet still reaches TeamSpeak");
  assert.deepEqual(f.forwarded.slice(1).map(({ codec }) => codec), [4, 3, 6]);
  // A closed route still drops before recording ingress, exactly like baseline.
  f.state.ready = false;
  f.transport.receiveWebRtc(Buffer.from([1]), 4);
  assert.equal(f.audio.ingressFrames, 4);
  assert.equal(f.forwarded.length, 4);
  assert.equal(f.audio.ingressDroppedFrames, 0);
});

test("adaptive WebRTC ingress rejects empty payloads and non-Opus codecs before pacing", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(true);
  t.after(() => f.transport.close());
  f.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
  f.transport.receiveWebRtc(Buffer.alloc(0), 4);
  f.transport.receiveWebRtc(Buffer.from([1]), 3);
  f.transport.receiveWebRtc(Buffer.from([1]), 6);
  assert.equal(f.audio.ingressDroppedFrames, 3);
  assert.equal(f.audio.ingressFrames, 0, "dropped WebRTC frames never record ingress");
  const opus = Buffer.from([5, 4, 3]);
  f.transport.receiveWebRtc(opus, 5);
  assert.equal(f.audio.ingressDroppedFrames, 3);
  assert.equal(f.audio.ingressFrames, 1);
  assert.equal(f.forwarded.length, 0, "valid adaptive frames wait for the WebRTC pacer");
  t.mock.timers.tick(1);
  assert.deepEqual(f.forwarded, [{ data: opus, codec: 5 }]);
});

test("a VOX pre-roll burst of WS Opus frames is absorbed by the enlarged WS pacer queue without loss", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(true);
  t.after(() => f.transport.close());
  const burst = (count: number) => Array.from({ length: count }, (_, index) => Buffer.concat([Buffer.from([2]), Buffer.from([index])]));
  const frames = burst(13);
  for (const frame of frames) f.transport.receivePcm(frame);
  assert.equal(f.audio.uplinkQueueDroppedFrames, 0, "13 pre-roll frames fit the WS pacer queue");
  assert.equal(f.audio.uplinkQueueCurrentFrames, 13, "the burst is queued instead of forwarded all at once");
  assert.equal(f.forwarded.length, 0, "paced frames wait for the first tick");
  t.mock.timers.tick(1);
  for (let step = 1; step <= 14; step++) {
    f.state.now = step * 20;
    t.mock.timers.tick(20);
  }
  assert.deepEqual(f.forwarded.map(entry => entry.data[0]), frames.map(frame => frame[1]), "all 13 frames arrive exactly once in original order");
  assert.equal(f.forwarded.length, 13);
  assert.ok(f.forwarded.every(entry => entry.codec === 4));

  const second = fixture(true);
  t.after(() => second.transport.close());
  const frames23 = burst(23);
  for (const frame of frames23) second.transport.receivePcm(frame);
  assert.equal(second.audio.uplinkQueueDroppedFrames, 0, "23 pre-roll frames still fit the WS pacer queue");
  assert.equal(second.audio.uplinkQueueCurrentFrames, 23);
  t.mock.timers.tick(1);
  for (let step = 1; step <= 24; step++) {
    second.state.now = step * 20;
    t.mock.timers.tick(20);
  }
  assert.deepEqual(second.forwarded.map(entry => entry.data[0]), frames23.map(frame => frame[1]), "all 23 frames arrive exactly once in original order");
  assert.equal(second.forwarded.length, 23);
  assert.equal(second.audio.uplinkQueueDroppedFrames, 0);
});

test("WS pacing still caps its queue at 26 frames and drops only the overflow", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(true);
  t.after(() => f.transport.close());
  for (let index = 0; index < 40; index++) f.transport.receivePcm(Buffer.concat([Buffer.from([2]), Buffer.from([index])]));
  assert.equal(f.audio.uplinkQueueCurrentFrames, 26, "the WS pacer queue stays bounded at 26 frames");
  assert.equal(f.audio.uplinkQueuePeakFrames, 26);
  assert.equal(f.audio.uplinkQueueDroppedFrames, 14, "the 40 - 26 overflow frames are dropped");
  f.transport.close();
});

test("sub-20ms WebRTC Opus packets bypass the 20ms pacer and arrive in full order without loss", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(true);
  t.after(() => f.transport.close());
  f.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
  const packets: Buffer[] = [];
  const codecs: number[] = [];
  for (let index = 0; index < 200; index++) {
    const packet = Buffer.concat([Buffer.from([0x00]), Buffer.alloc(20, index & 0xff)]);
    const codec = index % 2 === 0 ? 4 : 5;
    packets.push(packet);
    codecs.push(codec);
    f.transport.receiveWebRtc(packet, codec);
    t.mock.timers.tick(10);
  }
  t.mock.timers.tick(2_000);
  assert.equal(f.forwarded.length, 200, "every 10 ms packet reaches TeamSpeak");
  assert.deepEqual(f.forwarded, packets.map((data, index) => ({ data, codec: codecs[index] })));
  assert.equal(f.audio.uplinkQueueDroppedFrames, 0, "the 20 ms pacer queue never sees the 10 ms stream");
  assert.equal(f.audio.ingressFrames, 200);
  assert.equal(f.audio.ingressDroppedFrames, 0);

  const celt = fixture(true);
  t.after(() => celt.transport.close());
  celt.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
  const celtFrames = Array.from({ length: 40 }, (_, index) => Buffer.concat([Buffer.from([128]), Buffer.from([index & 0xff, 7])]));
  for (const packet of celtFrames) celt.transport.receiveWebRtc(packet, 5);
  t.mock.timers.tick(100);
  assert.deepEqual(celt.forwarded, celtFrames.map(data => ({ data, codec: 5 })), "2.5 ms CELT packets bypass the pacer too");
  assert.equal(celt.audio.uplinkQueueDroppedFrames, 0);
});

test("WebRTC packetization changes preserve queued audio order and cancel the old tick", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(true);
  t.after(() => f.transport.close());
  f.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
  const packets = [
    Buffer.from([0x08, 1]),
    Buffer.from([0x08, 2]),
    Buffer.from([0x00, 3]),
    Buffer.from([0x08, 4]),
    Buffer.from([0x10, 5]),
  ];
  for (const packet of packets) f.transport.receiveWebRtc(packet, 4);
  assert.deepEqual(f.forwarded, packets.map(data => ({ data, codec: 4 })));
  assert.equal(f.audio.uplinkQueueCurrentFrames, 0);
  t.mock.timers.tick(100);
  assert.equal(f.forwarded.length, packets.length, "the previous timer cannot replay frames");
});

test("20 ms and TOC-boundary WebRTC packets still wait for the WebRTC pacer", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(true);
  t.after(() => f.transport.close());
  f.state.peer = { isConnected: true, pushTeamSpeakVoice() {} };
  const silk20 = Buffer.from([0x08, 10]);
  const twoFrames = Buffer.from([5, 4, 3]);
  const code3Two = Buffer.from([3, 2, 77]);
  for (const packet of [silk20, twoFrames, code3Two]) f.transport.receiveWebRtc(packet, 4);
  assert.equal(f.forwarded.length, 0, "20 ms packets queue in the pacer instead of bypassing it");
  assert.equal(f.audio.uplinkQueueCurrentFrames, 3);
  t.mock.timers.tick(1);
  assert.deepEqual(f.forwarded, [{ data: silk20, codec: 4 }]);
  f.state.now = 20;
  t.mock.timers.tick(20);
  f.state.now = 40;
  t.mock.timers.tick(20);
  assert.deepEqual(f.forwarded, [
    { data: silk20, codec: 4 }, { data: twoFrames, codec: 4 }, { data: code3Two, codec: 4 },
  ]);
  assert.equal(f.audio.uplinkQueueDroppedFrames, 0);

  const malformedCode3 = Buffer.from([3]);
  f.transport.receiveWebRtc(malformedCode3, 4);
  f.transport.receiveWebRtc(Buffer.alloc(1_276), 4);
  assert.equal(f.audio.ingressDroppedFrames, 2, "reject invalid frame counts and oversized payloads");
  t.mock.timers.tick(1);
  assert.equal(f.forwarded.length, 3);

  const code3One = Buffer.from([3, 1, 99]);
  f.transport.receiveWebRtc(code3One, 4);
  assert.equal(f.forwarded.length, 4, "a single-frame code-3 10 ms packet bypasses the pacer");
  assert.deepEqual(f.forwarded[3], { data: code3One, codec: 4 });
  assert.equal(f.audio.uplinkQueueCurrentFrames, 0);
});

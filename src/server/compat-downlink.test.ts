import assert from "node:assert/strict";
import test from "node:test";
import { CompatDownlinkTicketRateLimitError, CompatDownlinkTicketStore, COMPAT_DOWNLINK_MAX_BUFFERED_BYTES, encodeCompatDownlinkPacket } from "./compat-downlink.js";
import { SessionAudioTransport } from "./session-audio.js";
import { createAudioFlowStats } from "./audio-stats.js";

test("compat downlink tickets are one-time, expire and can be revoked with their session", () => {
  const store = new CompatDownlinkTicketStore();
  const issued = store.issue("w-1", 1_000, 30_000);
  assert.equal(store.consume(issued.ticket, 1_001)?.entryId, "w-1");
  assert.equal(store.consume(issued.ticket, 1_002), null, "a ticket cannot be replayed");

  const expired = store.issue("w-2", 1_000, 100);
  assert.equal(store.consume(expired.ticket, 1_101), null);

  const revoked = store.issue("w-3", 1_000);
  store.revokeEntry("w-3");
  assert.equal(store.consume(revoked.ticket, 1_001), null);
});

test("raw compatibility packets keep the three-byte header and bypass the batch timer", () => {
  const audio = createAudioFlowStats();
  const controlPackets: Buffer[] = [];
  const compatPackets: Buffer[] = [];
  const socket = { readyState: 1 as const, bufferedAmount: 0, send: (packet: Buffer) => { controlPackets.push(packet); } };
  let compatBuffered = 0;
  const compat = {
    readyState: 1 as const,
    get bufferedAmount() { return compatBuffered; },
    send: (packet: Buffer) => { compatPackets.push(packet); },
    close: () => {},
  };
  const transport = new SessionAudioTransport({
    audio,
    socket,
    client: { getChannelId: () => 1n, sendVoice: () => {}, sendWhisper: () => {} },
    isCurrent: () => true,
    isReady: () => true,
    selfId: () => 1,
    peer: () => null,
    whisperTargets: () => null,
    sendJson: () => {},
    pacing: false,
  }, { encode: () => Buffer.from([1]), dispose: () => {} });
  transport.setDownlinkBatch(20);
  assert.equal(transport.attachCompatDownlink(compat), true);

  const first = { clientId: 513, codec: 4, data: Buffer.from([0xaa, 0xbb]) };
  const second = { clientId: 900, codec: 5, data: Buffer.from([0xcc]) };
  transport.receiveTeamSpeak(first);
  transport.receiveTeamSpeak(second);

  assert.equal(controlPackets.length, 0, "v3 batching must not receive raw compatibility audio");
  assert.equal(compatPackets.length, 2, "both frames leave in the same turn, with no batch timer");
  assert.deepEqual(compatPackets[0], Buffer.from([4, 0x02, 0x01, 0xaa, 0xbb]));
  assert.deepEqual(compatPackets[1], Buffer.from([5, 0x03, 0x84, 0xcc]));
  assert.equal(audio.egressFrames, 2);

  compatBuffered = COMPAT_DOWNLINK_MAX_BUFFERED_BYTES + 1;
  transport.receiveTeamSpeak(first);
  assert.equal(compatPackets.length, 2, "a congested compat socket drops instead of queueing");
  assert.equal(audio.egressDroppedFrames, 1);

  transport.close();
});

test("encodeCompatDownlinkPacket preserves arbitrary codec client ids and payloads", () => {
  const payload = Buffer.from([1, 2, 3, 4]);
  assert.deepEqual(encodeCompatDownlinkPacket(5, 65_535, payload), Buffer.from([5, 0xff, 0xff, 1, 2, 3, 4]));
  assert.throws(() => encodeCompatDownlinkPacket(4, 1, Buffer.alloc(0)), RangeError);
  assert.throws(() => encodeCompatDownlinkPacket(4, 1, Buffer.alloc(1_276)), RangeError);
});

test("compat downlink tickets cap pending tickets per entry and rate-limit bursts", () => {
  const store = new CompatDownlinkTicketStore();
  const first = store.issue("w-1", 1_000);
  const second = store.issue("w-1", 1_001);
  const third = store.issue("w-1", 1_002);
  const fourth = store.issue("w-1", 1_003);
  assert.equal(store.consume(first.ticket, 1_004), null, "oldest same-entry ticket is evicted first");
  assert.equal(store.consume(second.ticket, 1_004)?.entryId, "w-1");
  assert.ok(store.consume(third.ticket, 1_004));
  assert.ok(store.consume(fourth.ticket, 1_004));

  store.issue("w-1", 1_010);
  store.issue("w-1", 1_011);
  assert.throws(() => store.issue("w-1", 1_012), CompatDownlinkTicketRateLimitError);
  assert.ok(store.issue("w-1", 12_000), "the issue window resets after ten seconds");
});

test("active WebRTC detaches the compat socket and oversized Opus frames are dropped", () => {
  const audio = createAudioFlowStats();
  const compatPackets: Buffer[] = [];
  const closed: number[] = [];
  let peer: { isConnected: boolean; pushTeamSpeakVoice: (data: unknown) => void; pushed: unknown[] } | null = null;
  const compat = {
    readyState: 1 as const,
    bufferedAmount: 0,
    send: (packet: Buffer) => { compatPackets.push(packet); },
    close: (code: number) => { closed.push(code); },
  };
  const transport = new SessionAudioTransport({
    audio,
    socket: { readyState: 1 as const, bufferedAmount: 0, send: () => {} },
    client: { getChannelId: () => 1n, sendVoice: () => {}, sendWhisper: () => {} },
    isCurrent: () => true,
    isReady: () => true,
    selfId: () => 1,
    peer: () => peer as never,
    whisperTargets: () => null,
    sendJson: () => {},
    pacing: false,
  }, { encode: () => Buffer.from([1]), dispose: () => {} });
  assert.equal(transport.attachCompatDownlink(compat), true);
  transport.receiveTeamSpeak({ clientId: 2, codec: 4, data: Buffer.alloc(1_276) });
  assert.equal(compatPackets.length, 0);
  assert.equal(audio.egressDroppedFrames, 1);

  const pushed: unknown[] = [];
  peer = { isConnected: true, pushed, pushTeamSpeakVoice(data: unknown) { pushed.push(data); } };
  transport.receiveTeamSpeak({ clientId: 2, codec: 4, data: Buffer.from([1, 2, 3]) });
  assert.equal(pushed.length, 1);
  assert.deepEqual(closed, [4009]);
  assert.equal(transport.attachCompatDownlink(compat), false, "no compat socket while WebRTC is active");
});

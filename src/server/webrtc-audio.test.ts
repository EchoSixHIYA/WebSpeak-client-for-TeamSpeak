import assert from "node:assert/strict";
import test from "node:test";
import { createSocket } from "node:dgram";
import pino from "pino";
import { RTCPeerConnection, RtpHeader, RtpPacket, useOPUS, usePCMU } from "werift";
import { OpusEncoder } from "./opus-codec.js";
import { softLimitSample } from "./mixer-dsp.js";
import { ADAPTIVE_DTX_HOLD_MS, ADAPTIVE_STEADY_MAX_FRAMES, PARTIAL_PCM_MAX_GAP_MS, WebRtcAudioSession } from "./webrtc-audio.js";

test("configured STUN is actually queried and contributes srflx candidates", async t => {
  const stun = createSocket("udp4");
  await new Promise<void>(resolve => stun.bind(0, "127.0.0.1", resolve));
  t.after(() => stun.close());
  let requests = 0;
  stun.on("message", (request, remote) => {
    if (request.length < 20 || request.readUInt16BE(0) !== 1) return;
    requests++;
    const response = Buffer.alloc(32);
    response.writeUInt16BE(0x0101, 0);
    response.writeUInt16BE(12, 2);
    request.copy(response, 4, 4, 20);
    response.writeUInt16BE(0x0020, 20); // XOR-MAPPED-ADDRESS
    response.writeUInt16BE(8, 22);
    response[25] = 1;
    response.writeUInt16BE(remote.port ^ 0x2112, 26);
    remote.address.split(".").map(Number).forEach((octet, index) => { response[28 + index] = octet ^ request[4 + index]!; });
    stun.send(response, remote.port, remote.address);
  });
  const session = new WebRtcAudioSession({ connectionId: "configured-ice", logger: pino({ enabled: false }),
    stunServer: `stun:127.0.0.1:${stun.address().port}`, ipv6Enabled: true, publicAddresses: ["127.0.0.1"],
    onVoiceFrame() {}, onVoiceActivity() {} });
  const source = new RTCPeerConnection({ iceServers: [], codecs: { audio: [useOPUS()] } });
  t.after(async () => { await session.close(); await source.close(); });
  source.addTransceiver("audio", { direction: "sendrecv" });
  const offer = await source.createOffer();
  const answer = await session.createAnswer({ type: "offer", sdp: offer.sdp });
  assert.ok(requests > 0);
  assert.match(answer.sdp, / typ srflx /);
  assert.equal(session.peer.iceTransports[0]!.connection.options.useIpv6, true);
});

test("WebRTC rejects an offer without negotiated audio instead of returning an empty answer", async t => {
  const session = new WebRtcAudioSession({ connectionId: "invalid-offer", logger: pino({ enabled: false }), onVoiceFrame() {}, onVoiceActivity() {} });
  t.after(() => session.close());
  await assert.rejects(session.createAnswer({ type: "offer", sdp: "invalid sdp" }), /did not negotiate Opus audio/);
});

for (const scenario of ["PCMU only", "Opus only", "PCMU before Opus"] as const) {
  test(`WebRTC negotiates only supported audio with ${scenario}`, async t => {
    const codecs = scenario === "PCMU only" ? [usePCMU()]
      : scenario === "Opus only" ? [useOPUS({ payloadType: 109 })]
      : [usePCMU(), useOPUS({ payloadType: 109 })];
    const source = new RTCPeerConnection({ iceServers: [], codecs: { audio: codecs } });
    const session = new WebRtcAudioSession({ connectionId: scenario, logger: pino({ enabled: false }), onVoiceFrame() {}, onVoiceActivity() {} });
    t.after(async () => { await session.close(); await source.close(); });
    source.addTransceiver("audio", { direction: "sendrecv" });
    const offer = await source.createOffer();
    if (scenario === "PCMU only") {
      await assert.rejects(session.createAnswer({ type: "offer", sdp: offer.sdp }));
      return;
    }
    const answer = await session.createAnswer({ type: "offer", sdp: offer.sdp });
    assert.equal(answer.type, "answer");
    assert.match(answer.sdp, /a=rtpmap:109 opus\/48000\/2/i);
    assert.doesNotMatch(answer.sdp, /PCMU/i);
    const audio = session.peer.getTransceivers().find(transceiver => transceiver.kind === "audio")!;
    assert.deepEqual(audio.codecs.map(codec => codec.payloadType), [109]);
  });
}

function rms(pcm: Buffer): number {
  let energy = 0;
  for (let index = 0; index < pcm.length; index += 2) energy += pcm.readInt16LE(index) ** 2;
  return Math.sqrt(energy / (pcm.length / 2));
}

for (const scenario of ["silence gaps", "alternating speakers", "volume changes"] as const) {
  test(`WebRTC output preserves audible Opus across ${scenario}`, async t => {
    const session = new WebRtcAudioSession({ connectionId: scenario, logger: pino({ enabled: false }), onVoiceFrame() {}, onVoiceActivity() {} });
    const source = [new OpusEncoder(48000, 1), new OpusEncoder(48000, 1)];
    const receiver = new OpusEncoder(48000, 1);
    t.after(async () => { source.forEach(codec => codec.dispose()); receiver.dispose(); await session.close(); });
    // Advance the real mixer explicitly so network/timer jitter cannot hide
    // codec-state discontinuities. Encoding and decoding remain native Opus.
    const mixer = session as unknown as {
      audioTimer: ReturnType<typeof setTimeout>; activityTimer: ReturnType<typeof setInterval>;
      outgoingTrack: { writeRtp(packet: RtpPacket): void }; mixAndSendAudio(): void;
    };
    clearTimeout(mixer.audioTimer);
    clearInterval(mixer.activityTimer);
    let level = 0;
    mixer.outgoingTrack.writeRtp = packet => { level = rms(receiver.decode(packet.payload)); };
    for (let tick = 0; tick < 50; tick++) mixer.mixAndSendAudio();
    for (let frame = 0; frame < 50; frame++) {
      const speaker = scenario === "alternating speakers" ? frame % 2 : 0;
      const gain = scenario === "volume changes" && frame % 2 === 1 ? 0.5 : 1;
      session.setMemberVolume(speaker + 2, gain);
      const pcm = Buffer.alloc(1920);
      const frequency = speaker === 0 ? 660 : 440;
      for (let sample = 0; sample < 960; sample++) pcm.writeInt16LE(Math.round(1800 * Math.sin(2 * Math.PI * frequency * (frame * 960 + sample) / 48000)), sample * 2);
      session.pushTeamSpeakVoice({ clientId: speaker + 2, codec: 4, data: source[speaker]!.encode(pcm) });
      mixer.mixAndSendAudio();
      assert.ok(level > 500 * gain, `${scenario}, frame ${frame}: unexpectedly quiet RMS ${level}`);
      if (scenario === "silence gaps") mixer.mixAndSendAudio();
    }
    const stats = session.getStats();
    assert.equal(stats.webrtcDownlinkDecodedFrames, 50);
    assert.equal(stats.webrtcDownlinkDecodeErrors, 0);
    assert.equal(stats.webrtcQueueDroppedFrames, 0);
  });
}

test("WebRTC marks only the first audible RTP packet after a gap", () => {
  const packets: RtpPacket[] = [];
  const session = Object.assign(Object.create(WebRtcAudioSession.prototype), {
    closed: false,
    outgoingPayloadType: 111,
    sequenceNumber: 0,
    timestamp: 0,
    ssrc: 7,
    lastAudioRtpAt: null as number | null,
    lastEgressRtpAt: null as number | null,
    outgoingTrack: { writeRtp(packet: RtpPacket) { packets.push(packet); } },
    stats: { webrtcEgressRtpFrames: 0, webrtcEgressRtpMaxGapMs: 0, webrtcEgressRtpFirstAt: null, webrtcEgressRtpLastAt: null },
  }) as unknown as WebRtcAudioSession;
  const send = (session as unknown as { sendRtpAudio(payload: Buffer, hasAudio: boolean): void }).sendRtpAudio.bind(session);
  send(Buffer.from([1]), true);
  send(Buffer.from([2]), true);
  send(Buffer.from([3]), false);
  assert.deepEqual(packets.map(packet => packet.header.marker), [true, false, false]);
  (session as unknown as { lastAudioRtpAt: number | null }).lastAudioRtpAt = performance.now() - 50;
  send(Buffer.from([4]), true);
  send(Buffer.from([5]), true);
  assert.deepEqual(packets.map(packet => packet.header.marker), [true, false, false, true, false]);
});

test("legacy RTP pacing keeps the original marker on every packet", () => {
  const packets: RtpPacket[] = [];
  const session = Object.assign(Object.create(WebRtcAudioSession.prototype), {
    closed: false,
    outgoingPayloadType: 111,
    sequenceNumber: 0,
    timestamp: 0,
    ssrc: 7,
    lastAudioRtpAt: null as number | null,
    lastEgressRtpAt: null as number | null,
    rtpMarkerAlways: true,
    outgoingTrack: { writeRtp(packet: RtpPacket) { packets.push(packet); } },
    stats: { webrtcEgressRtpFrames: 0, webrtcEgressRtpMaxGapMs: 0, webrtcEgressRtpFirstAt: null, webrtcEgressRtpLastAt: null },
  }) as unknown as WebRtcAudioSession;
  const send = (session as unknown as { sendRtpAudio(payload: Buffer, hasAudio: boolean): void }).sendRtpAudio.bind(session);
  send(Buffer.from([1]), true);
  send(Buffer.from([2]), false);
  assert.deepEqual(packets.map(packet => packet.header.marker), [true, true]);
});

test("legacy WebRTC profile selects the original bounded mixer constants", async t => {
  const session = new WebRtcAudioSession({ connectionId: "legacy-mixer", logger: pino({ enabled: false }), onVoiceFrame() {}, onVoiceActivity() {} });
  t.after(() => session.close());
  const internals = session as unknown as { mixerQueueFrames: number; maxMixerFrameAgeMs: number; mixerQueueAfterLateTick: number; rtpMarkerAlways: boolean };
  assert.equal(internals.mixerQueueFrames, 4);
  assert.equal(internals.maxMixerFrameAgeMs, 80);
  assert.equal(internals.mixerQueueAfterLateTick, 1);
  assert.equal(internals.rtpMarkerAlways, true);
});

test("adaptive WebRTC profile keeps the longer queue and corrected marker", async t => {
  const session = new WebRtcAudioSession({ connectionId: "adaptive-mixer", profile: "adaptive", logger: pino({ enabled: false }), onVoiceFrame() {}, onVoiceActivity() {} });
  t.after(() => session.close());
  const internals = session as unknown as { mixerQueueFrames: number; maxMixerFrameAgeMs: number; mixerQueueAfterLateTick: number; rtpMarkerAlways: boolean };
  assert.equal(internals.mixerQueueFrames, 6);
  assert.equal(internals.maxMixerFrameAgeMs, 200);
  assert.equal(internals.mixerQueueAfterLateTick, 2);
  assert.equal(internals.rtpMarkerAlways, false);
});

test("late-tick trimming keeps legacy queue bounds and clears adaptive stale frames", () => {
  for (const [profile, queueAfterLateTick, frameAgeMs, frameCount, expectedRemaining, expectedDropped] of [
    ["legacy", 1, 0, 3, 1, 2],
    ["legacy", 1, 100, 1, 0, 1],
    ["adaptive", 2, 100, 3, 0, 3],
  ] as const) {
    const queue = Array.from({ length: frameCount }, () => ({ pcm: Buffer.alloc(4), receivedAt: performance.now() - frameAgeMs - 1 }));
    const session = Object.assign(Object.create(WebRtcAudioSession.prototype), {
      pendingFrames: new Map([["speaker", queue]]),
      mixerQueueAfterLateTick: queueAfterLateTick,
      maxMixerFrameAgeMs: 100,
      stats: { webrtcQueueDroppedFrames: 0 },
    }) as WebRtcAudioSession;
    (session as unknown as { trimQueuesAfterLateTick(): void }).trimQueuesAfterLateTick();
    assert.equal(queue.length, expectedRemaining, profile);
    assert.equal((session as unknown as { stats: { webrtcQueueDroppedFrames: number } }).stats.webrtcQueueDroppedFrames, expectedDropped, profile);
  }
});

function fixture() {
  const released: string[] = [];
  // Exercise the real close path with failures at codec/track/peer boundaries.
  const resources = {
    closed: false, closePromise: null, audioTimer: null, activityTimer: undefined,
    pendingFrames: new Map([[1, []]]), memberVolumes: new Map([[1, 1]]),
    partialPcmByClient: new Map([[1, Buffer.alloc(2)]]), activeSpeakerIds: new Set([1]),
    decoderCodecByClient: new Map([[1, 4], [2, 5]]),
    decoderByClient: new Map([
      [1, { dispose() { released.push("decoder-1"); throw new Error("Decoder failed"); } }],
      [2, { dispose() { released.push("decoder-2"); } }],
    ]),
    encoder: { dispose(): void { released.push("encoder"); throw new Error("Encoder failed"); } },
    outgoingTrack: { stop(): void { released.push("track"); throw new Error("Track failed"); } },
    peer: { async close() { released.push("peer"); } },
  };
  const session = Object.assign(Object.create(WebRtcAudioSession.prototype), resources) as WebRtcAudioSession;
  return { session, resources, released };
}

test("WebRTC close releases remaining codecs, track and peer after disposal failures", async () => {
  const f = fixture();
  await f.session.close();
  await f.session.close();
  assert.deepEqual(f.released, ["decoder-1", "decoder-2", "encoder", "track", "peer"]);
  assert.equal(f.resources.decoderByClient.size, 0);
  assert.equal(f.resources.pendingFrames.size, 0);
  assert.equal(f.resources.memberVolumes.size, 0);
  assert.equal(f.resources.partialPcmByClient.size, 0);
  assert.equal(f.resources.activeSpeakerIds.size, 0);
});

test("concurrent WebRTC close callers await the same pending peer shutdown", async () => {
  const f = fixture();
  f.resources.decoderByClient.clear();
  f.resources.encoder.dispose = () => {};
  f.resources.outgoingTrack.stop = () => {};
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let closes = 0;
  f.resources.peer.close = async () => { closes++; await pending; };
  const first = f.session.close();
  let secondCompleted = false;
  const second = f.session.close().then(() => { secondCompleted = true; });
  await Promise.resolve();
  const completedEarly = secondCompleted;
  release();
  await Promise.all([first, second]);
  assert.equal(completedEarly, false);
  assert.equal(closes, 1);
});

test("a rejected peer shutdown is shared without repeating partial cleanup", async () => {
  const f = fixture();
  const failure = new Error("Peer shutdown failed");
  f.resources.peer.close = async () => { f.released.push("peer"); throw failure; };
  const first = f.session.close();
  const second = f.session.close();
  assert.equal(first, second);
  await assert.rejects(first, error => error === failure);
  await assert.rejects(second, error => error === failure);
  await assert.rejects(f.session.close(), error => error === failure);
  assert.deepEqual(f.released, ["decoder-1", "decoder-2", "encoder", "track", "peer"]);
  assert.equal(f.resources.decoderByClient.size, 0);
});

test("an unavailable mixer encoder closes the half-built peer before the constructor throws", () => {
  // The constructor never returns when the codec is missing, so the caller's
  // `peer?.close()` is a no-op. Instrument the prototype to observe that the
  // rollback happens inside the constructor instead. Count distinct peers:
  // werift re-enters close() on the same instance while tearing ICE down.
  const originalClose = RTCPeerConnection.prototype.close;
  const closedPeers = new Set<RTCPeerConnection>();
  RTCPeerConnection.prototype.close = function patchedClose(this: RTCPeerConnection): Promise<void> {
    closedPeers.add(this);
    return originalClose.call(this);
  };
  try {
    assert.throws(
      () => new WebRtcAudioSession({
        connectionId: "encoder-unavailable",
        logger: pino({ enabled: false }),
        createEncoder: () => { throw new Error("Opus codec is unavailable"); },
        onVoiceFrame() {},
        onVoiceActivity() {},
      }),
      /WebRTC Opus codec is unavailable/,
    );
  } finally {
    RTCPeerConnection.prototype.close = originalClose;
  }
  assert.equal(closedPeers.size, 1, "the constructor must roll back the peer it already created");
});

test("removeClient releases only the leaving speaker's decoder and buffered state", () => {
  const f = fixture();
  f.resources.pendingFrames.set(2, []);
  f.resources.memberVolumes.set(2, 0.5);
  f.resources.partialPcmByClient.set(2, Buffer.alloc(2));
  f.resources.activeSpeakerIds.add(2);

  f.session.removeClient(1);

  assert.deepEqual(f.released, ["decoder-1"]);
  assert.equal(f.resources.decoderByClient.has(1), false);
  assert.equal(f.resources.pendingFrames.has(1), false);
  assert.equal(f.resources.partialPcmByClient.has(1), false);
  assert.equal(f.resources.memberVolumes.has(1), false);
  assert.equal(f.resources.activeSpeakerIds.has(1), false);
  assert.equal(f.resources.decoderByClient.has(2), true);
  assert.equal(f.resources.pendingFrames.has(2), true);
  assert.equal(f.resources.partialPcmByClient.has(2), true);
  assert.equal(f.resources.memberVolumes.has(2), true);
  assert.equal(f.resources.activeSpeakerIds.has(2), true);
});

test("removeClient is idempotent and tolerates a throwing decoder disposal", () => {
  const f = fixture();

  f.session.removeClient(1);
  f.session.removeClient(1);

  assert.deepEqual(f.released, ["decoder-1"]);
  assert.equal(f.resources.decoderByClient.has(1), false);
});

interface DeterministicMixerOptions {
  onVoiceFrame?: (data: Buffer, codec: 4 | 5) => void;
}

function deterministicMixer(profile: "legacy" | "adaptive", start = 1_000, options: DeterministicMixerOptions = {}) {
  let now = start;
  let encodeCalls = 0;
  const packets: RtpPacket[] = [];
  const encodedPcm: Buffer[] = [];
  const forwarded: Buffer[] = [];
  const session = new WebRtcAudioSession({
    connectionId: `deterministic-${profile}`,
    profile,
    logger: pino({ enabled: false }),
    now: () => now,
    createEncoder: () => ({
      encode(pcm: Buffer) {
        encodeCalls++;
        encodedPcm.push(Buffer.from(pcm));
        return Buffer.from([0x01, encodeCalls & 0xff]);
      },
      dispose() {},
    }),
    onVoiceFrame(data, codec) {
      forwarded.push(Buffer.from(data));
      options.onVoiceFrame?.(data, codec);
    },
    onVoiceActivity() {},
  });
  const internals = session as unknown as {
    audioTimer: ReturnType<typeof setTimeout>;
    activityTimer: ReturnType<typeof setInterval>;
    outgoingTrack: { writeRtp(packet: RtpPacket): void };
    pendingFrames: Map<number, { pcm: Buffer; receivedAt: number }[]>;
    partialPcmByClient: Map<number, Buffer>;
    decoderByClient: Map<number, { decode(data: Buffer): Buffer; dispose(): void }>;
    decoderCodecByClient: Map<number, 4 | 5>;
    opusPayloadTypes: Set<number>;
    mixAndSendAudio(): void;
    handleIngressRtp(rtp: RtpPacket): void;
  };
  clearTimeout(internals.audioTimer);
  clearInterval(internals.activityTimer);
  internals.outgoingTrack.writeRtp = packet => { packets.push(packet); };
  return {
    session,
    internals,
    packets,
    encodedPcm,
    forwarded,
    encodeCalls: () => encodeCalls,
    now: () => now,
    advance(ms: number) { now += ms; },
  };
}

function monoPcm(samples: number, value: number): Buffer {
  const pcm = Buffer.allocUnsafe(samples * 2);
  for (let index = 0; index < samples; index++) pcm.writeInt16LE(value, index * 2);
  return pcm;
}

function constantStereoSamples(value: number): Buffer {
  return monoPcm(960 * 2, value);
}

function installDecoder(mixer: ReturnType<typeof deterministicMixer>, clientId: number, produce: () => Buffer): void {
  mixer.internals.decoderByClient.set(clientId, { decode: () => produce(), dispose() {} });
  mixer.internals.decoderCodecByClient.set(clientId, 4);
}

function pushDecodedFrame(mixer: ReturnType<typeof deterministicMixer>, clientId = 2): void {
  mixer.session.pushTeamSpeakVoice({ clientId, codec: 4, data: Buffer.from([0x51]) });
}

function deliverRtp(mixer: ReturnType<typeof deterministicMixer>, sequenceNumber: number, payload = Buffer.from([sequenceNumber & 0xff]), ssrc = 42): void {
  mixer.internals.opusPayloadTypes.add(111);
  mixer.internals.handleIngressRtp(new RtpPacket(new RtpHeader({
    payloadType: 111,
    sequenceNumber,
    timestamp: 0,
    ssrc,
  }), payload));
}

test("adaptive silence DTX skips encoding and keeps RTP sequence/time continuity on resume", async t => {
  const previousDtx = process.env.WEBSPEAK_VOICE_DTX;
  delete process.env.WEBSPEAK_VOICE_DTX;
  const mixer = deterministicMixer("adaptive");
  t.after(async () => {
    if (previousDtx === undefined) delete process.env.WEBSPEAK_VOICE_DTX;
    else process.env.WEBSPEAK_VOICE_DTX = previousDtx;
    await mixer.session.close();
  });
  let value = 1_000;
  installDecoder(mixer, 2, () => monoPcm(960, value));

  // Active frame at t=1000.
  pushDecodedFrame(mixer);
  mixer.internals.mixAndSendAudio();
  assert.equal(mixer.encodeCalls(), 1);
  assert.equal(mixer.packets.length, 1);
  assert.equal(mixer.packets[0]!.header.marker, true);

  // ADAPTIVE_DTX_HOLD_MS of silence stays inside the hold window (10 ticks).
  const holdTicks = ADAPTIVE_DTX_HOLD_MS / 20;
  for (let tick = 0; tick < holdTicks; tick++) {
    mixer.advance(20);
    mixer.internals.mixAndSendAudio();
  }
  assert.equal(mixer.encodeCalls(), 1 + holdTicks);
  assert.equal(mixer.packets.length, 1 + holdTicks);
  assert.equal(mixer.packets[holdTicks]!.header.marker, false);
  const lastBeforeDtx = mixer.packets[holdTicks]!;
  assert.equal(mixer.session.getStats().dtxSkippedPackets, 0);

  // Another 400 ms of silence (20 ticks) enters DTX: no encode, no RTP packet.
  for (let tick = 0; tick < 20; tick++) {
    mixer.advance(20);
    mixer.internals.mixAndSendAudio();
  }
  assert.equal(mixer.encodeCalls(), 1 + holdTicks);
  assert.equal(mixer.packets.length, 1 + holdTicks);
  assert.equal(mixer.session.getStats().dtxSkippedPackets, 20);
  assert.equal(mixer.session.getStats().webrtcEgressRtpFrames, 1 + holdTicks);

  // Speech resumes at t=1620: exactly 21 ticks after the last sent packet.
  mixer.advance(20);
  value = 2_000;
  pushDecodedFrame(mixer);
  mixer.internals.mixAndSendAudio();
  assert.equal(mixer.encodeCalls(), 2 + holdTicks);
  assert.equal(mixer.packets.length, 2 + holdTicks);
  const resumed = mixer.packets[1 + holdTicks]!;
  assert.equal(resumed.header.marker, true);
  const seqDiff = (resumed.header.sequenceNumber - lastBeforeDtx.header.sequenceNumber) & 0xffff;
  const tsDiff = (resumed.header.timestamp - lastBeforeDtx.header.timestamp) >>> 0;
  // Only one new RTP packet was sent, but 21 frame intervals elapsed.
  assert.equal(seqDiff, 1);
  assert.equal(tsDiff, 20_160);
  assert.equal(mixer.session.getStats().dtxSkippedPackets, 20);

  // Subsequent speech frames resume normal one-per-tick pacing.
  mixer.advance(20);
  value = 2_100;
  pushDecodedFrame(mixer);
  mixer.internals.mixAndSendAudio();
  assert.equal(mixer.packets.length, 3 + holdTicks);
  assert.equal(mixer.packets[2 + holdTicks]!.header.marker, false);
  assert.equal((mixer.packets[2 + holdTicks]!.header.sequenceNumber - resumed.header.sequenceNumber) & 0xffff, 1);
  assert.equal((mixer.packets[2 + holdTicks]!.header.timestamp - resumed.header.timestamp) >>> 0, 960);
});

test("WEBSPEAK_VOICE_DTX=0 disables adaptive DTX and legacy never suppresses silence", async t => {
  const previousDtx = process.env.WEBSPEAK_VOICE_DTX;
  t.after(() => {
    if (previousDtx === undefined) delete process.env.WEBSPEAK_VOICE_DTX;
    else process.env.WEBSPEAK_VOICE_DTX = previousDtx;
  });
  for (const [profile, env] of [["adaptive", "0"], ["legacy", "1"]] as const) {
    process.env.WEBSPEAK_VOICE_DTX = env;
    const mixer = deterministicMixer(profile);
    try {
      installDecoder(mixer, 3, () => monoPcm(960, 1_000));
      pushDecodedFrame(mixer, 3);
      mixer.internals.mixAndSendAudio();
      for (let tick = 0; tick < 30; tick++) {
        mixer.advance(20);
        mixer.internals.mixAndSendAudio();
      }
      assert.equal(mixer.encodeCalls(), 31, profile);
      assert.equal(mixer.packets.length, 31, profile);
      assert.equal(mixer.session.getStats().dtxSkippedPackets, 0, profile);
      for (let index = 1; index < mixer.packets.length; index++) {
        assert.equal((mixer.packets[index]!.header.sequenceNumber - mixer.packets[index - 1]!.header.sequenceNumber) & 0xffff, 1, profile);
      }
    } finally {
      await mixer.session.close();
    }
  }
});

test("adaptive mixer converges burst queues while legacy drains one frame per tick", async t => {
  const adaptive = deterministicMixer("adaptive");
  t.after(() => adaptive.session.close());
  const burstValues = [1_000, 1_100, 1_200, 1_300, 1_400];
  let call = 0;
  installDecoder(adaptive, 4, () => monoPcm(960, burstValues[Math.min(call++, burstValues.length - 1)]!));
  for (let frame = 0; frame < 5; frame++) pushDecodedFrame(adaptive, 4);
  assert.equal(adaptive.session.getStats().webrtcQueueCurrentFrames, 5);
  assert.equal(adaptive.session.getStats().webrtcQueuePeakFrames, 5);

  adaptive.internals.mixAndSendAudio();
  assert.equal(adaptive.session.getStats().webrtcQueueCurrentFrames, 2);
  assert.ok(adaptive.session.getStats().webrtcQueueCurrentFrames <= ADAPTIVE_STEADY_MAX_FRAMES);
  assert.equal(adaptive.session.getStats().webrtcQueueDroppedFrames, 2);
  adaptive.advance(20);
  adaptive.internals.mixAndSendAudio();
  assert.ok(adaptive.session.getStats().webrtcQueueCurrentFrames <= ADAPTIVE_STEADY_MAX_FRAMES);
  assert.equal(adaptive.session.getStats().webrtcQueueCurrentFrames, 1);
  assert.equal(adaptive.session.getStats().webrtcQueueDroppedFrames, 2);
  adaptive.advance(20);
  adaptive.internals.mixAndSendAudio();
  assert.equal(adaptive.session.getStats().webrtcQueueCurrentFrames, 0);
  assert.equal(adaptive.encodeCalls(), 3);
  assert.deepEqual(adaptive.encodedPcm.map(pcm => pcm.readInt16LE(0)), [1_000, 1_300, 1_400]);

  const legacy = deterministicMixer("legacy");
  t.after(() => legacy.session.close());
  let legacyCall = 0;
  installDecoder(legacy, 4, () => monoPcm(960, 1_000 + legacyCall++));
  for (let frame = 0; frame < 3; frame++) pushDecodedFrame(legacy, 4);
  legacy.internals.mixAndSendAudio();
  legacy.advance(20);
  legacy.internals.mixAndSendAudio();
  assert.equal(legacy.session.getStats().webrtcQueueCurrentFrames, 1);
  assert.equal(legacy.session.getStats().webrtcQueueDroppedFrames, 0);
  assert.equal(legacy.encodeCalls(), 2);
});

test("adaptive mixer drops expired queued frames before mixing", async t => {
  const mixer = deterministicMixer("adaptive", 1_000);
  t.after(() => mixer.session.close());
  installDecoder(mixer, 5, () => monoPcm(960, 1_500));
  for (let frame = 0; frame < 5; frame++) pushDecodedFrame(mixer, 5);
  mixer.advance(300);
  mixer.internals.mixAndSendAudio();
  const stats = mixer.session.getStats();
  assert.equal(stats.webrtcQueueDroppedFrames, 5);
  assert.equal(stats.webrtcQueueCurrentFrames, 0);
  assert.equal(mixer.encodeCalls(), 0);
  assert.equal(mixer.packets.length, 0);
  // Silence after the stale burst also enters DTX instead of encoding zero PCM.
  assert.equal(stats.dtxSkippedPackets, 1);
});

test("adaptive mixer discards stale partial PCM tails between utterances", async t => {
  const mixer = deterministicMixer("adaptive", 1_000);
  t.after(() => mixer.session.close());
  let samples = 480; // 10 ms mono frame -> 1920-byte stereo tail
  let value = 5_000;
  installDecoder(mixer, 4, () => monoPcm(samples, value));
  pushDecodedFrame(mixer, 4);
  assert.equal(mixer.internals.partialPcmByClient.has(4), true);
  assert.equal(mixer.session.getStats().webrtcQueueCurrentFrames, 0);

  // Advancing past PARTIAL_PCM_MAX_GAP_MS and ticking removes the stale tail.
  mixer.advance(PARTIAL_PCM_MAX_GAP_MS + 10);
  mixer.internals.mixAndSendAudio();
  assert.equal(mixer.internals.partialPcmByClient.has(4), false);
  assert.equal(mixer.encodedPcm.length, 0);

  // A new full frame must be mixed alone, without the old 5000-amplitude tail.
  samples = 960;
  value = 1_200;
  pushDecodedFrame(mixer, 4);
  mixer.internals.mixAndSendAudio();
  assert.equal(mixer.encodeCalls(), 1);
  const pcm = mixer.encodedPcm[0]!;
  assert.equal(pcm.length, 3_840);
  for (let offset = 0; offset < pcm.length; offset += 2) {
    assert.equal(pcm.readInt16LE(offset), 1_200, `sample at byte ${offset}`);
  }

  // The push path also drops an expired tail even if no mixer tick ran.
  const direct = deterministicMixer("adaptive", 2_000);
  t.after(() => direct.session.close());
  let directSamples = 480;
  let directValue = 7_000;
  installDecoder(direct, 9, () => monoPcm(directSamples, directValue));
  pushDecodedFrame(direct, 9);
  assert.equal(direct.internals.partialPcmByClient.has(9), true);
  direct.advance(PARTIAL_PCM_MAX_GAP_MS + 1);
  directSamples = 960;
  directValue = 900;
  pushDecodedFrame(direct, 9);
  assert.equal(direct.internals.partialPcmByClient.has(9), false);
  assert.equal(direct.session.getStats().webrtcQueueCurrentFrames, 1);
  direct.internals.mixAndSendAudio();
  assert.equal(direct.encodedPcm.length, 1);
  const directPcm = direct.encodedPcm[0]!;
  for (let offset = 0; offset < directPcm.length; offset += 2) {
    assert.equal(directPcm.readInt16LE(offset), 900, `direct sample at byte ${offset}`);
  }
});

test("soft limiter is transparent at normal levels, bounded and monotonic under overload", () => {
  for (const sample of [-26_214, -20_000, -10_000, -1, 0, 1, 10_000, 20_000, 26_214]) {
    assert.equal(softLimitSample(sample), sample, `sample ${sample}`);
  }
  assert.ok(softLimitSample(26_215) >= 26_214);
  let previous = Number.NEGATIVE_INFINITY;
  for (let sample = -131_068; sample <= 131_068; sample += 37) {
    const limited = softLimitSample(sample);
    assert.ok(Number.isInteger(limited));
    assert.ok(limited >= -32_768 && limited <= 32_767, `bounds at ${sample}: ${limited}`);
    assert.ok(limited >= previous, `monotonic at ${sample}: ${limited} < ${previous}`);
    previous = limited;
  }
  // Hard clipping would map 35000, 40000 and 65534 all to 32767.
  assert.ok(softLimitSample(35_000) > 26_214 && softLimitSample(35_000) < 32_767);
  assert.ok(softLimitSample(40_000) < 32_767);
  assert.ok(softLimitSample(35_000) < softLimitSample(40_000));
  assert.ok(softLimitSample(40_000) < softLimitSample(65_534));
  assert.ok(softLimitSample(65_534) < 32_767);
  assert.equal(softLimitSample(131_068), 32_767);
  for (const sample of [26_215, 30_000, 35_000, 40_000, 65_534, 131_068]) {
    assert.equal(softLimitSample(-sample), -softLimitSample(sample));
  }
});

test("adaptive mixer soft-limits mixed overflow while legacy keeps hard clipping", async t => {
  const adaptiveNormal = deterministicMixer("adaptive");
  t.after(() => adaptiveNormal.session.close());
  adaptiveNormal.internals.pendingFrames.set(1, [{ pcm: constantStereoSamples(10_000), receivedAt: 1_000 }]);
  adaptiveNormal.internals.mixAndSendAudio();
  assert.equal(adaptiveNormal.encodeCalls(), 1);
  const normalPcm = adaptiveNormal.encodedPcm[0]!;
  for (let offset = 0; offset < normalPcm.length; offset += 2) {
    assert.equal(normalPcm.readInt16LE(offset), 10_000);
  }

  const adaptiveTwo = deterministicMixer("adaptive");
  t.after(() => adaptiveTwo.session.close());
  adaptiveTwo.internals.pendingFrames.set(1, [{ pcm: constantStereoSamples(32_767), receivedAt: 1_000 }]);
  adaptiveTwo.internals.pendingFrames.set(2, [{ pcm: constantStereoSamples(32_767), receivedAt: 1_000 }]);
  adaptiveTwo.internals.mixAndSendAudio();
  const twoWay = adaptiveTwo.encodedPcm[0]!.readInt16LE(0);
  assert.equal(twoWay, softLimitSample(65_534));
  assert.ok(twoWay > 26_214 && twoWay < 32_767);

  const adaptiveFour = deterministicMixer("adaptive");
  t.after(() => adaptiveFour.session.close());
  for (let clientId = 1; clientId <= 4; clientId++) {
    adaptiveFour.internals.pendingFrames.set(clientId, [{ pcm: constantStereoSamples(32_767), receivedAt: 1_000 }]);
  }
  adaptiveFour.internals.mixAndSendAudio();
  const fourWayPcm = adaptiveFour.encodedPcm[0]!;
  for (let offset = 0; offset < fourWayPcm.length; offset += 2) {
    assert.equal(fourWayPcm.readInt16LE(offset), 32_767);
  }

  const legacyTwo = deterministicMixer("legacy");
  t.after(() => legacyTwo.session.close());
  legacyTwo.internals.pendingFrames.set(1, [{ pcm: constantStereoSamples(32_767), receivedAt: 1_000 }]);
  legacyTwo.internals.pendingFrames.set(2, [{ pcm: constantStereoSamples(32_767), receivedAt: 1_000 }]);
  legacyTwo.internals.mixAndSendAudio();
  assert.equal(legacyTwo.encodedPcm[0]!.readInt16LE(0), 32_767);
});

test("ingress RTP sequence tracking reports loss, duplicates and reordering without breaking legacy forwarding", async t => {
  const adaptive = deterministicMixer("adaptive");
  t.after(() => adaptive.session.close());
  const adaptiveSeqs = [0, 1, 2, 4, 5, 5, 4];
  adaptiveSeqs.forEach((seq, index) => deliverRtp(adaptive, seq, Buffer.from([index])));
  let stats = adaptive.session.getStats();
  assert.equal(stats.webrtcIngressRtpFrames, 7);
  assert.equal(stats.ingressRtpPacketsLost, 1);
  assert.equal(stats.ingressRtpDuplicates, 2);
  assert.equal(stats.ingressRtpOutOfOrder, 0);
  assert.deepEqual(adaptive.forwarded.map(buffer => buffer[0]), [0, 1, 2, 3, 4]);

  const wrap = deterministicMixer("adaptive");
  t.after(() => wrap.session.close());
  for (const seq of [65_534, 65_535, 0, 2]) deliverRtp(wrap, seq);
  stats = wrap.session.getStats();
  assert.equal(stats.webrtcIngressRtpFrames, 4);
  assert.equal(stats.ingressRtpPacketsLost, 1);
  assert.equal(stats.ingressRtpDuplicates, 0);
  assert.equal(stats.ingressRtpOutOfOrder, 0);
  assert.equal(wrap.forwarded.length, 4);

  const reset = deterministicMixer("adaptive");
  t.after(() => reset.session.close());
  for (const seq of [40_000, 9_500, 9_501]) deliverRtp(reset, seq);
  stats = reset.session.getStats();
  assert.equal(stats.webrtcIngressRtpFrames, 3);
  assert.equal(stats.ingressRtpPacketsLost, 0);
  assert.equal(stats.ingressRtpDuplicates, 0);
  assert.equal(stats.ingressRtpOutOfOrder, 0);
  assert.equal(reset.forwarded.length, 3);

  const legacy = deterministicMixer("legacy");
  t.after(() => legacy.session.close());
  for (const seq of [10, 10, 11]) deliverRtp(legacy, seq);
  stats = legacy.session.getStats();
  assert.equal(stats.webrtcIngressRtpFrames, 3);
  assert.equal(stats.ingressRtpDuplicates, 1);
  // Legacy keeps forwarding every received packet, including duplicates.
  assert.equal(legacy.forwarded.length, 3);
});

test("soft limiter maps non-finite samples to silence and preserves finite symmetry", () => {
  assert.equal(softLimitSample(Number.NaN), 0);
  assert.equal(softLimitSample(Number.POSITIVE_INFINITY), 0);
  assert.equal(softLimitSample(Number.NEGATIVE_INFINITY), 0);
  assert.equal(softLimitSample(0), 0);
  assert.equal(softLimitSample(26_214), 26_214);
  assert.equal(softLimitSample(-26_214), -26_214);
  const positivePeak = softLimitSample(32_767);
  const negativePeak = softLimitSample(-32_767);
  assert.ok(Number.isInteger(positivePeak) && Number.isInteger(negativePeak));
  assert.ok(positivePeak > 26_214 && positivePeak <= 32_767);
  assert.ok(negativePeak >= -32_767 && negativePeak < -26_214);
  assert.equal(negativePeak, -positivePeak);
  assert.ok(softLimitSample(-32_767) < softLimitSample(32_767));
});

test("WEBSPEAK_VOICE_DTX trims whitespace and keeps adaptive DTX active for normal values", async t => {
  const previousDtx = process.env.WEBSPEAK_VOICE_DTX;
  t.after(() => {
    if (previousDtx === undefined) delete process.env.WEBSPEAK_VOICE_DTX;
    else process.env.WEBSPEAK_VOICE_DTX = previousDtx;
  });

  process.env.WEBSPEAK_VOICE_DTX = "0 ";
  const disabled = deterministicMixer("adaptive");
  t.after(() => disabled.session.close());
  installDecoder(disabled, 3, () => monoPcm(960, 1_000));
  pushDecodedFrame(disabled, 3);
  disabled.internals.mixAndSendAudio();
  for (let tick = 0; tick < 30; tick++) {
    disabled.advance(20);
    disabled.internals.mixAndSendAudio();
  }
  assert.equal(disabled.encodeCalls(), 31);
  assert.equal(disabled.packets.length, 31);
  assert.equal(disabled.session.getStats().dtxSkippedPackets, 0);

  process.env.WEBSPEAK_VOICE_DTX = "1";
  const enabled = deterministicMixer("adaptive");
  t.after(() => enabled.session.close());
  installDecoder(enabled, 4, () => monoPcm(960, 1_200));
  pushDecodedFrame(enabled, 4);
  enabled.internals.mixAndSendAudio();
  const holdTicks = ADAPTIVE_DTX_HOLD_MS / 20;
  for (let tick = 0; tick < holdTicks + 20; tick++) {
    enabled.advance(20);
    enabled.internals.mixAndSendAudio();
  }
  assert.equal(enabled.encodeCalls(), 1 + holdTicks);
  assert.equal(enabled.session.getStats().dtxSkippedPackets, 20);
});

test("late Opus packets fill a gap only once, including across sequence wrap", async t => {
  const mixer = deterministicMixer("adaptive");
  t.after(() => mixer.session.close());
  for (const seq of [65_534, 0, 1]) deliverRtp(mixer, seq);
  assert.equal(mixer.session.getStats().ingressRtpPacketsLost, 1);
  for (const seq of [65_535, 65_535, 0, 2]) deliverRtp(mixer, seq);
  const stats = mixer.session.getStats();
  assert.equal(stats.ingressRtpPacketsLost, 0);
  assert.equal(stats.ingressRtpOutOfOrder, 1);
  assert.equal(stats.ingressRtpDuplicates, 2);
  assert.deepEqual(mixer.forwarded.map(buffer => buffer[0]), [254, 0, 1, 255, 2]);
});

test("old packets outside the history window cannot overwrite a newer packet's slot", async t => {
  const mixer = deterministicMixer("adaptive");
  t.after(() => mixer.session.close());
  for (const seq of [10, 210, 82, 210, 209]) deliverRtp(mixer, seq);
  const stats = mixer.session.getStats();
  // 199 missing packets, minus the late packet still in the window.
  assert.equal(stats.ingressRtpPacketsLost, 198);
  assert.equal(stats.ingressRtpDuplicates, 1);
  assert.equal(stats.ingressRtpOutOfOrder, 2);
});

test("unsupported payloads and a previous SSRC cannot suppress the first Opus packet", async t => {
  const mixer = deterministicMixer("adaptive");
  t.after(() => mixer.session.close());
  mixer.internals.handleIngressRtp(new RtpPacket(new RtpHeader({
    payloadType: 0, sequenceNumber: 10, ssrc: 42,
  }), Buffer.from([0])));
  deliverRtp(mixer, 10, Buffer.from([1]), 42);
  deliverRtp(mixer, 10, Buffer.from([2]), 43);
  deliverRtp(mixer, 12, Buffer.from([3]), 43);
  deliverRtp(mixer, 20_000, Buffer.from([4]), 44);
  const stats = mixer.session.getStats();
  assert.equal(stats.ingressRtpPacketsLost, 1);
  assert.equal(stats.ingressRtpDuplicates, 0);
  assert.deepEqual(mixer.forwarded.map(buffer => buffer[0]), [1, 2, 3, 4]);
});

test("ingress RTP tracking handles wrap, backward late packets and repeated duplicates", async t => {
  const wrapForward = deterministicMixer("adaptive");
  t.after(() => wrapForward.session.close());
  for (const seq of [65_535, 0, 1]) deliverRtp(wrapForward, seq);
  let stats = wrapForward.session.getStats();
  assert.equal(stats.ingressRtpPacketsLost, 0);
  assert.equal(stats.ingressRtpOutOfOrder, 0);
  assert.equal(stats.ingressRtpDuplicates, 0);
  assert.equal(wrapForward.forwarded.length, 3);

  const wrapLate = deterministicMixer("adaptive");
  t.after(() => wrapLate.session.close());
  for (const seq of [0, 65_535]) deliverRtp(wrapLate, seq);
  stats = wrapLate.session.getStats();
  assert.equal(stats.ingressRtpPacketsLost, 0);
  assert.equal(stats.ingressRtpOutOfOrder, 1);
  assert.equal(stats.ingressRtpDuplicates, 0);
  assert.equal(wrapLate.forwarded.length, 2);

  const duplicates = deterministicMixer("adaptive");
  t.after(() => duplicates.session.close());
  for (const seq of [10, 10, 10, 11]) deliverRtp(duplicates, seq);
  stats = duplicates.session.getStats();
  assert.equal(stats.ingressRtpDuplicates, 2);
  assert.equal(stats.ingressRtpPacketsLost, 0);
  assert.equal(stats.ingressRtpOutOfOrder, 0);
  assert.deepEqual(duplicates.forwarded.map(buffer => buffer[0]), [10, 11]);
});

test("adaptive DTX recovery wraps RTP sequence near 65535 and marks the resumed packet", async t => {
  const previousDtx = process.env.WEBSPEAK_VOICE_DTX;
  delete process.env.WEBSPEAK_VOICE_DTX;
  const mixer = deterministicMixer("adaptive");
  t.after(async () => {
    if (previousDtx === undefined) delete process.env.WEBSPEAK_VOICE_DTX;
    else process.env.WEBSPEAK_VOICE_DTX = previousDtx;
    await mixer.session.close();
  });
  const rawSession = mixer.session as unknown as { sequenceNumber: number; timestamp: number };
  const holdTicks = ADAPTIVE_DTX_HOLD_MS / 20;
  rawSession.sequenceNumber = 65_535 - holdTicks;
  rawSession.timestamp = 0xffff_ffff - (holdTicks + 1) * 960;
  let value = 1_000;
  installDecoder(mixer, 6, () => monoPcm(960, value));
  pushDecodedFrame(mixer, 6);
  mixer.internals.mixAndSendAudio();
  for (let tick = 0; tick < holdTicks; tick++) {
    mixer.advance(20);
    mixer.internals.mixAndSendAudio();
  }
  const lastBeforeDtx = mixer.packets.at(-1)!;
  assert.equal(lastBeforeDtx.header.sequenceNumber, 65_535);
  assert.equal(lastBeforeDtx.header.timestamp, 0xffff_ffff - 960);

  for (let tick = 0; tick < 20; tick++) {
    mixer.advance(20);
    mixer.internals.mixAndSendAudio();
  }
  assert.equal(mixer.session.getStats().dtxSkippedPackets, 20);
  assert.equal(mixer.packets.length, 1 + holdTicks);

  mixer.advance(20);
  value = 2_000;
  pushDecodedFrame(mixer, 6);
  mixer.internals.mixAndSendAudio();
  const resumed = mixer.packets.at(-1)!;
  assert.equal(resumed.header.sequenceNumber, 0);
  assert.equal(resumed.header.marker, true);
  assert.equal((resumed.header.sequenceNumber - lastBeforeDtx.header.sequenceNumber) & 0xffff, 1);
  assert.equal((resumed.header.timestamp - lastBeforeDtx.header.timestamp) >>> 0, 20_160);

  mixer.advance(20);
  value = 2_100;
  pushDecodedFrame(mixer, 6);
  mixer.internals.mixAndSendAudio();
  const afterResume = mixer.packets.at(-1)!;
  assert.equal(afterResume.header.sequenceNumber, 1);
  assert.equal(afterResume.header.marker, false);
});

test("adaptive partial PCM expiry also removes matching lastEnqueueAtMs entries", async t => {
  const mixer = deterministicMixer("adaptive", 1_000);
  t.after(() => mixer.session.close());
  const maps = mixer.session as unknown as { lastEnqueueAtMs: Map<number, number> };
  installDecoder(mixer, 7, () => monoPcm(480, 3_000));
  pushDecodedFrame(mixer, 7);
  assert.equal(mixer.internals.partialPcmByClient.has(7), true);
  assert.equal(maps.lastEnqueueAtMs.has(7), true);

  mixer.advance(PARTIAL_PCM_MAX_GAP_MS + 10);
  mixer.internals.mixAndSendAudio();
  assert.equal(mixer.internals.partialPcmByClient.has(7), false);
  assert.equal(maps.lastEnqueueAtMs.has(7), false);

  const direct = deterministicMixer("adaptive", 2_000);
  t.after(() => direct.session.close());
  const directMaps = direct.session as unknown as { lastEnqueueAtMs: Map<number, number> };
  let directSamples = 480;
  installDecoder(direct, 8, () => monoPcm(directSamples, 4_000));
  pushDecodedFrame(direct, 8);
  assert.equal(direct.internals.partialPcmByClient.has(8), true);
  assert.equal(directMaps.lastEnqueueAtMs.get(8), 2_000);

  direct.advance(PARTIAL_PCM_MAX_GAP_MS + 1);
  directSamples = 960;
  pushDecodedFrame(direct, 8);
  assert.equal(direct.internals.partialPcmByClient.has(8), false);
  assert.equal(directMaps.lastEnqueueAtMs.get(8), 2_000 + PARTIAL_PCM_MAX_GAP_MS + 1);
});

test("adaptive mixer plays 60 ms TeamSpeak packets at steady state without pre-consume drops", async t => {
  const previousDtx = process.env.WEBSPEAK_VOICE_DTX;
  process.env.WEBSPEAK_VOICE_DTX = "0";
  const start = 1_000;
  const packetCount = 600;
  const mixer = deterministicMixer("adaptive", start);
  t.after(async () => {
    if (previousDtx === undefined) delete process.env.WEBSPEAK_VOICE_DTX;
    else process.env.WEBSPEAK_VOICE_DTX = previousDtx;
    await mixer.session.close();
  });
  let decodes = 0;
  installDecoder(mixer, 2, () => {
    const base = 1_000 + decodes * 3;
    decodes++;
    const pcm = Buffer.allocUnsafe(2_880 * 2);
    for (let sample = 0; sample < 2_880; sample++) pcm.writeInt16LE(base + Math.floor(sample / 960), sample * 2);
    return pcm;
  });
  let packetsPushed = 0;
  let nextPacketAt = start;
  let nextTickAt = start;
  for (let tick = 0; tick < packetCount * 3; tick++) {
    while (packetsPushed < packetCount && nextPacketAt <= nextTickAt) {
      mixer.advance(nextPacketAt - mixer.now());
      pushDecodedFrame(mixer, 2);
      packetsPushed++;
      nextPacketAt = start + packetsPushed * 60;
    }
    mixer.advance(nextTickAt - mixer.now());
    mixer.internals.mixAndSendAudio();
    nextTickAt += 20;
  }
  const stats = mixer.session.getStats();
  assert.equal(stats.webrtcQueueDroppedFrames, 0);
  const expected: number[] = [];
  for (let packet = 0; packet < packetCount; packet++) {
    const base = 1_000 + packet * 3;
    expected.push(base, base + 1, base + 2);
  }
  const played = mixer.encodedPcm.map(pcm => pcm.readInt16LE(0));
  assert.ok(played.length >= 1_795, `played only ${played.length} frames`);
  assert.deepEqual(played, expected.slice(0, played.length));
  const remaining = stats.webrtcQueueCurrentFrames;
  assert.ok(remaining <= 2, `remaining ${remaining} frames`);
  assert.equal(played.length + remaining, expected.length);
});

test("adaptive mixer absorbs 40 ms packets across periodic event-loop stalls without dropping frames", async t => {
  const previousDtx = process.env.WEBSPEAK_VOICE_DTX;
  process.env.WEBSPEAK_VOICE_DTX = "0";
  const start = 1_000;
  const packetCount = 600;
  const frameCount = packetCount * 2;
  const tickIntervals = [45, 5, 15, 15];
  const mixer = deterministicMixer("adaptive", start);
  t.after(async () => {
    if (previousDtx === undefined) delete process.env.WEBSPEAK_VOICE_DTX;
    else process.env.WEBSPEAK_VOICE_DTX = previousDtx;
    await mixer.session.close();
  });
  let decodes = 0;
  installDecoder(mixer, 2, () => {
    const base = 1_000 + decodes * 2;
    decodes++;
    const pcm = Buffer.allocUnsafe(1_920 * 2);
    for (let sample = 0; sample < 1_920; sample++) pcm.writeInt16LE(base + (sample < 960 ? 0 : 1), sample * 2);
    return pcm;
  });
  let packetsPushed = 0;
  let ticksFired = 0;
  let nextTickAt = start;
  while (packetsPushed < packetCount || ticksFired < frameCount) {
    const packetAt = packetsPushed < packetCount ? start + packetsPushed * 40 : Number.POSITIVE_INFINITY;
    if (packetsPushed < packetCount && packetAt <= nextTickAt) {
      mixer.advance(packetAt - mixer.now());
      pushDecodedFrame(mixer, 2);
      packetsPushed++;
    } else if (ticksFired < frameCount) {
      mixer.advance(nextTickAt - mixer.now());
      mixer.internals.mixAndSendAudio();
      nextTickAt += tickIntervals[ticksFired % tickIntervals.length]!;
      ticksFired++;
    } else {
      break;
    }
  }
  const stats = mixer.session.getStats();
  assert.equal(stats.webrtcQueueDroppedFrames, 0);
  const expected: number[] = [];
  for (let frame = 0; frame < frameCount; frame++) expected.push(1_000 + frame);
  const encodedSamples = mixer.encodedPcm.map(pcm => pcm.readInt16LE(0));
  assert.equal(encodedSamples.length, frameCount);
  // 每个假时钟 tick 都会编码一帧；空队列静音帧的首样本为 0，过滤后即真实播放帧序列。
  const played = encodedSamples.filter(sample => sample !== 0);
  assert.ok(played.length >= 1_198, `played only ${played.length} frames`);
  assert.deepEqual(played, expected.slice(0, played.length));
  const remaining = stats.webrtcQueueCurrentFrames;
  assert.ok(remaining <= 1, `remaining ${remaining} frames`);
  assert.equal(played.length + remaining, expected.length);
});

test("WEBSPEAK_VOICE_DTX falsy spellings disable adaptive DTX while empty/1/true keep it enabled", async t => {
  const previousDtx = process.env.WEBSPEAK_VOICE_DTX;
  t.after(() => {
    if (previousDtx === undefined) delete process.env.WEBSPEAK_VOICE_DTX;
    else process.env.WEBSPEAK_VOICE_DTX = previousDtx;
  });
  for (const env of ["false", "FALSE", "off", "OFF", "no", "No", " 0 "]) {
    process.env.WEBSPEAK_VOICE_DTX = env;
    const mixer = deterministicMixer("adaptive");
    try {
      installDecoder(mixer, 3, () => monoPcm(960, 1_000));
      pushDecodedFrame(mixer, 3);
      mixer.internals.mixAndSendAudio();
      for (let tick = 0; tick < 30; tick++) {
        mixer.advance(20);
        mixer.internals.mixAndSendAudio();
      }
      assert.equal(mixer.encodeCalls(), 31, env);
      assert.equal(mixer.session.getStats().dtxSkippedPackets, 0, env);
    } finally {
      await mixer.session.close();
    }
  }
  for (const env of ["", "1", "true"]) {
    process.env.WEBSPEAK_VOICE_DTX = env;
    const mixer = deterministicMixer("adaptive");
    try {
      installDecoder(mixer, 4, () => monoPcm(960, 1_200));
      pushDecodedFrame(mixer, 4);
      mixer.internals.mixAndSendAudio();
      const holdTicks = ADAPTIVE_DTX_HOLD_MS / 20;
      for (let tick = 0; tick < holdTicks + 30; tick++) {
        mixer.advance(20);
        mixer.internals.mixAndSendAudio();
      }
      assert.equal(mixer.encodeCalls(), 1 + holdTicks, env);
      assert.equal(mixer.session.getStats().dtxSkippedPackets, 30, env);
    } finally {
      await mixer.session.close();
    }
  }
});

test("adaptive DTX keeps the egress RTP gap clock in step across long silences", async t => {
  const previousDtx = process.env.WEBSPEAK_VOICE_DTX;
  delete process.env.WEBSPEAK_VOICE_DTX;
  const mixer = deterministicMixer("adaptive");
  t.after(async () => {
    if (previousDtx === undefined) delete process.env.WEBSPEAK_VOICE_DTX;
    else process.env.WEBSPEAK_VOICE_DTX = previousDtx;
    await mixer.session.close();
  });
  let value = 1_000;
  installDecoder(mixer, 6, () => monoPcm(960, value));
  pushDecodedFrame(mixer, 6);
  mixer.internals.mixAndSendAudio();
  const holdTicks = ADAPTIVE_DTX_HOLD_MS / 20;
  for (let tick = 0; tick < holdTicks; tick++) {
    mixer.advance(20);
    mixer.internals.mixAndSendAudio();
  }
  for (let tick = 0; tick < 250; tick++) {
    mixer.advance(20);
    mixer.internals.mixAndSendAudio();
  }
  let stats = mixer.session.getStats();
  assert.equal(stats.dtxSkippedPackets, 250);
  assert.equal(stats.webrtcEgressRtpFrames, 1 + holdTicks);
  mixer.advance(20);
  value = 2_000;
  pushDecodedFrame(mixer, 6);
  mixer.internals.mixAndSendAudio();
  stats = mixer.session.getStats();
  assert.ok(stats.webrtcEgressRtpMaxGapMs <= 25, `egress max gap ${stats.webrtcEgressRtpMaxGapMs}ms`);
  assert.equal(stats.webrtcEgressRtpFrames, 2 + holdTicks);
});

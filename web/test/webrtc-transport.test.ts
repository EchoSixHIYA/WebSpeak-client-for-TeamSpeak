import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { createWebRtcTransport } from "../src/voice/webrtc-transport.ts";

interface FakeTimerEntry {
  callback: () => void;
  ms: number;
}

function installFakeWindow() {
  const timers = new Map<number, FakeTimerEntry>();
  const intervals = new Map<number, FakeTimerEntry>();
  let nextId = 1;
  const previous = (globalThis as unknown as { window?: unknown }).window;
  const fakeWindow = {
    setTimeout(callback: () => void, ms = 0) {
      const id = nextId++;
      timers.set(id, { callback, ms });
      return id;
    },
    clearTimeout(id: number) { timers.delete(id); },
    setInterval(callback: () => void, ms = 0) {
      const id = nextId++;
      intervals.set(id, { callback, ms });
      return id;
    },
    clearInterval(id: number) { intervals.delete(id); },
    addEventListener() {},
    removeEventListener() {},
  };
  (globalThis as unknown as { window: unknown }).window = fakeWindow;
  return {
    timers,
    intervals,
    pending(): number { return timers.size + intervals.size; },
    find(ms: number): [number, FakeTimerEntry] | undefined {
      return [...timers.entries()].find(([, entry]) => entry.ms === ms);
    },
    run(ms: number): boolean {
      const entry = [...timers.entries()].find(([, timer]) => timer.ms === ms);
      if (!entry) return false;
      timers.delete(entry[0]);
      entry[1].callback();
      return true;
    },
    runInterval(ms: number): boolean {
      const entry = [...intervals.values()].find(timer => timer.ms === ms);
      if (!entry) return false;
      entry.callback();
      return true;
    },
    restore() {
      if (previous === undefined) delete (globalThis as unknown as { window?: unknown }).window;
      else (globalThis as unknown as { window: unknown }).window = previous;
    },
  };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
  await nextTurn();
}

function fakeTrack() {
  return { kind: "audio", readyState: "live", enabled: true };
}

function fakeStream() {
  const track = fakeTrack();
  return { getAudioTracks: () => [track], getTracks: () => [track] };
}

class FakePeer {
  static instances: FakePeer[] = [];
  static failCreateOffer = false;
  connectionState = "new";
  iceGatheringState = "complete";
  localDescription: unknown = null;
  remoteDescription: unknown = null;
  onconnectionstatechange: (() => void) | null = null;
  ontrack: ((event: { streams: MediaStream[] }) => void) | null = null;
  onicecandidateerror: ((event: { errorCode: number; url?: string }) => void) | null = null;
  offers: Array<{ iceRestart?: boolean } | undefined> = [];
  restartIceCalls = 0;
  closed = false;
  statsCalls = 0;
  statsShouldReject = false;
  statsReport: unknown = new Map<string, unknown>();
  sender = { track: null as unknown, replaceTrack: async (track: unknown) => { this.sender.track = track; } };
  constructor(public config: unknown) { FakePeer.instances.push(this); }
  addTrack(track: unknown) { this.sender.track = track; return this.sender; }
  async createOffer(options?: { iceRestart?: boolean }) {
    if (FakePeer.failCreateOffer) throw new Error("createOffer failed");
    this.offers.push(options);
    return { type: "offer", sdp: `test-offer-${this.offers.length}` };
  }
  async setLocalDescription(description: unknown) { this.localDescription = description; }
  async setRemoteDescription(description: unknown) { this.remoteDescription = description; }
  restartIce() { this.restartIceCalls++; }
  async getStats() {
    this.statsCalls++;
    if (this.statsShouldReject) throw new Error("getStats failed");
    return this.statsReport;
  }
  close() { this.closed = true; this.connectionState = "closed"; }
  addEventListener() {}
  removeEventListener() {}
}

function fakeConnection() {
  const messages: Array<Record<string, any>> = [];
  const connection = {
    messages,
    isCurrent: () => true,
    send: (message: Record<string, unknown>) => { messages.push(message); },
  };
  return { messages, connection };
}

function transportOptions(overrides: Record<string, unknown> = {}) {
  const events = {
    ready: 0,
    reconnecting: 0,
    states: [] as string[],
    failures: [] as string[],
    stats: [] as Array<Record<string, any>>,
  };
  const options = {
    prepareMicrophone: async () => ({ context: null, stream: fakeStream(), processedStream: fakeStream() }),
    muted: () => false,
    inputVolume: () => 1,
    accompanimentActive: () => false,
    releaseAccompaniment: () => {},
    onLevel: () => {},
    onReady: () => { events.ready++; },
    onReconnecting: () => { events.reconnecting++; },
    onConnectionState: (state: string) => { events.states.push(state); },
    onFailure: async (reason: string, isCurrent: () => boolean) => { events.failures.push(`${reason}:${isCurrent()}`); },
    onQualityStats: (snapshot: Record<string, any>) => { events.stats.push(snapshot); },
    playback: { context: () => null, volume: () => 1, onEndpoint: () => {}, onBlocked: () => {}, onPlaying: () => {} },
    ...overrides,
  };
  return { options, events };
}

async function connectTransport(transport: ReturnType<typeof createWebRtcTransport>, connection: ReturnType<typeof fakeConnection>["connection"]) {
  await transport.start(connection);
  const peer = FakePeer.instances.at(-1)!;
  const offer = connection.messages.find(message => message.type === "webrtcOffer");
  assert.ok(offer, "initial offer sent");
  await transport.applyAnswer({ type: "answer", sdp: "test-answer" }, offer.requestId);
  peer.connectionState = "connected";
  peer.onconnectionstatechange?.();
  await flushMicrotasks();
  return { peer, offer };
}

test("a native-only sender keeps its microphone without route swaps or duplicate mute writes", async () => {
  const w = installFakeWindow();
  const previousPeer = globalThis.RTCPeerConnection;
  Object.assign(globalThis, { RTCPeerConnection: FakePeer });
  const stream = fakeStream();
  const writes: boolean[] = [];
  Object.defineProperty(stream.getAudioTracks()[0], "enabled", { set: value => writes.push(value) });
  const { options } = transportOptions({
    prepareMicrophone: async () => ({ stream, processedStream: stream, context: null }),
  });
  const transport = createWebRtcTransport(options as never);
  try {
    const { peer } = await connectTransport(transport, fakeConnection().connection);
    let swaps = 0;
    peer.sender.replaceTrack = async () => { swaps++; };
    transport.input!.setVolume(0);
    assert.equal(await transport.setBackgrounded(true), true);
    assert.equal(await transport.setBackgrounded(false), true);
    transport.input!.setVolume(1);
    assert.equal(peer.sender.track, stream.getAudioTracks()[0]);
    assert.equal(swaps, 0);
    assert.deepEqual(writes, [true, false, true]);
    transport.stop();
    assert.equal(await transport.setBackgrounded(true), false);
  } finally {
    transport.stop();
    w.restore();
    if (previousPeer === undefined) Reflect.deleteProperty(globalThis, "RTCPeerConnection");
    else globalThis.RTCPeerConnection = previousPeer;
  }
});

test("WebRTC transport: disconnected keeps the route during grace, then reconnects with a fresh peer", async () => {
  const w = installFakeWindow();
  const previousPeer = (globalThis as unknown as { RTCPeerConnection?: unknown }).RTCPeerConnection;
  (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = FakePeer;
  FakePeer.instances = [];
  FakePeer.failCreateOffer = false;
  try {
    const { options, events } = transportOptions({ disconnectedGraceMs: 5_000, qualityPollIntervalMs: 2_500 });
    const transport = createWebRtcTransport(options as never);
    const first = fakeConnection();
    const { peer: peerA, offer: offerA } = await connectTransport(transport, first.connection);
    assert.equal(transport.active, true);
    assert.equal(events.ready, 1);
    assert.equal(first.messages.filter(message => message.type === "webrtcOffer").length, 1);

    // Enter disconnected: no immediate failure, audio route stays active,
    // grace timer starts and no replacement peer/offer is created yet.
    peerA.connectionState = "disconnected";
    peerA.onconnectionstatechange?.();
    assert.equal(events.failures.length, 0, "disconnected must not fail immediately");
    assert.equal(transport.active, true, "disconnected must not flip the audio route");
    assert.ok(w.find(5_000), "disconnected grace timer scheduled");
    await flushMicrotasks();
    assert.equal(FakePeer.instances.length, 1, "no replacement peer during grace");
    assert.equal(peerA.restartIceCalls, 0, "no in-place ICE restart is attempted");
    assert.equal(peerA.offers.length, 1, "no second offer on the same peer");
    assert.equal(first.messages.filter(message => message.type === "webrtcOffer").length, 1);
    assert.equal(first.messages.some(message => message.type === "webrtcStop"), false, "no premature webrtcStop");

    // Repeated disconnected events do not restart or extend the episode.
    peerA.onconnectionstatechange?.();
    peerA.onconnectionstatechange?.();
    await flushMicrotasks();
    assert.equal(peerA.offers.length, 1);
    assert.equal([...w.timers.values()].filter(timer => timer.ms === 5_000).length, 1);

    // Recovery inside the grace window clears the timer without a new peer.
    peerA.connectionState = "connected";
    peerA.onconnectionstatechange?.();
    assert.equal(w.find(5_000), undefined, "recovery clears the disconnected timer");
    assert.equal(events.failures.length, 0);
    assert.equal(transport.active, true);
    assert.equal(FakePeer.instances.length, 1);

    // A new disconnected episode starts a fresh 5 s grace period; expiry
    // launches a brand-new attempt with a fresh RTCPeerConnection.
    peerA.connectionState = "disconnected";
    peerA.onconnectionstatechange?.();
    assert.ok(w.find(5_000), "new episode arms the grace timer again");
    assert.equal(w.run(5_000), true);
    await flushMicrotasks();
    assert.equal(peerA.closed, true, "old peer is closed by the replacement attempt");
    assert.equal(FakePeer.instances.length, 2, "a fresh RTCPeerConnection is created");
    const peerB = FakePeer.instances[1]!;
    assert.equal(transport.peer, peerB);
    const offers = first.messages.filter(message => message.type === "webrtcOffer");
    assert.equal(offers.length, 2, "replacement sends a new offer");
    assert.notEqual(offers[1]!.requestId, offerA!.requestId, "replacement uses a new requestId");
    assert.equal(offers[1]!.requestId, "rtc-2");
    assert.equal(peerB.offers[0]?.iceRestart, undefined, "fresh peer negotiation is a normal offer");
    assert.deepEqual(first.messages.map(message => message.type), ["webrtcOffer", "webrtcStop", "webrtcOffer"],
      "release the gateway media route before offering the replacement");
    assert.equal(events.reconnecting, 1);
    assert.equal(transport.active, false, "replacement attempt is not active before it connects");

    // A late answer tied to the old requestId is ignored.
    await transport.applyAnswer({ type: "answer", sdp: "stale-answer" }, offers[0]!.requestId);
    assert.equal(peerB.remoteDescription, null, "stale answer must not touch the new peer");
    assert.equal(events.failures.length, 0);

    // The new offer completes normally and activates the route.
    await transport.applyAnswer({ type: "answer", sdp: "fresh-answer" }, offers[1]!.requestId);
    assert.equal((peerB.remoteDescription as { sdp?: string } | null)?.sdp, "fresh-answer");
    peerB.connectionState = "connected";
    peerB.onconnectionstatechange?.();
    assert.equal(transport.active, true, "replacement peer becomes active");
    assert.equal(events.ready, 2);
    assert.equal(events.failures.length, 0);

    transport.stop();
    assert.equal(w.pending(), 0, "stop clears every transport timer");
  } finally {
    w.restore();
    FakePeer.failCreateOffer = false;
    if (previousPeer === undefined) delete (globalThis as unknown as { RTCPeerConnection?: unknown }).RTCPeerConnection;
    else (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = previousPeer;
  }
});

test("WebRTC transport: failed state still fails immediately and clears timers", async () => {
  const w = installFakeWindow();
  const previousPeer = (globalThis as unknown as { RTCPeerConnection?: unknown }).RTCPeerConnection;
  (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = FakePeer;
  FakePeer.instances = [];
  try {
    const { options, events } = transportOptions({ disconnectedGraceMs: 5_000, qualityPollIntervalMs: 2_500 });
    const transport = createWebRtcTransport(options as never);
    const first = fakeConnection();
    const { peer } = await connectTransport(transport, first.connection);
    peer.connectionState = "failed";
    peer.onconnectionstatechange?.();
    await flushMicrotasks();
    assert.deepEqual(events.failures, ["WEBRTC_CONNECTION_FAILED:true"]);
    assert.equal(peer.closed, true);
    assert.equal(w.pending(), 0);
  } finally {
    w.restore();
    if (previousPeer === undefined) delete (globalThis as unknown as { RTCPeerConnection?: unknown }).RTCPeerConnection;
    else (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = previousPeer;
  }
});

test("WebRTC transport: stale peer timers/handlers/offers never affect a replacement peer", async () => {
  const w = installFakeWindow();
  const previousPeer = (globalThis as unknown as { RTCPeerConnection?: unknown }).RTCPeerConnection;
  (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = FakePeer;
  FakePeer.instances = [];
  FakePeer.failCreateOffer = false;
  try {
    const iceErrors: Array<[number, string | undefined]> = [];
    const { options, events } = transportOptions({
      disconnectedGraceMs: 5_000, qualityPollIntervalMs: 2_500,
      onIceCandidateError: (errorCode: number, url?: string) => { iceErrors.push([errorCode, url]); },
    });
    const transport = createWebRtcTransport(options as never);
    const first = fakeConnection();
    const { peer: peerA } = await connectTransport(transport, first.connection);
    const staleHandler = peerA.onconnectionstatechange!;
    const staleIceHandler = peerA.onicecandidateerror!;
    assert.ok(staleIceHandler, "peer A exposes an ICE candidate error handler");
    peerA.connectionState = "disconnected";
    peerA.onconnectionstatechange?.();
    const staleGraceEntry = w.find(5_000);
    assert.ok(staleGraceEntry, "first peer has a grace timer");
    const staleGraceCallback = staleGraceEntry[1].callback;

    // Replacement attempt retires peer A and all its timers.
    const second = fakeConnection();
    const { peer: peerB } = await connectTransport(transport, second.connection);
    assert.notEqual(peerA, peerB);
    assert.equal(peerA.closed, true);
    assert.equal(w.find(5_000), undefined, "old grace timer cleared on replacement");
    assert.equal(transport.active, true);
    assert.equal(events.ready, 2);

    // Even a delayed callback from peer A cannot fail peer B or leak ICE errors.
    const failuresBefore = events.failures.length;
    staleGraceCallback();
    peerA.connectionState = "failed";
    staleHandler();
    staleIceHandler({ errorCode: 701, url: "stun:old.example" });
    await flushMicrotasks();
    assert.equal(events.failures.length, failuresBefore);
    assert.equal(transport.active, true);
    assert.equal(peerB.closed, false);
    assert.equal(events.failures.length, 0);
    assert.deepEqual(iceErrors, [], "stale peer ICE errors are ignored");
    peerB.onicecandidateerror?.({ errorCode: 701, url: "stun:new.example" });
    assert.deepEqual(iceErrors, [[701, "stun:new.example"]], "the current peer still reports ICE errors");

    // stop()/close cleans every remaining timer (quality poll).
    assert.ok(w.pending() > 0);
    transport.stop();
    assert.equal(w.pending(), 0);
    assert.equal(peerB.closed, true);
  } finally {
    w.restore();
    FakePeer.failCreateOffer = false;
    if (previousPeer === undefined) delete (globalThis as unknown as { RTCPeerConnection?: unknown }).RTCPeerConnection;
    else (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = previousPeer;
  }
});

test("WebRTC transport: grace expiry reconnects a fresh peer from connecting and disconnected states alike", async () => {
  for (const expiryState of ["connecting", "disconnected"] as const) {
    const w = installFakeWindow();
    const previousPeer = (globalThis as unknown as { RTCPeerConnection?: unknown }).RTCPeerConnection;
    (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = FakePeer;
    FakePeer.instances = [];
    FakePeer.failCreateOffer = false;
    try {
      const { options, events } = transportOptions({ disconnectedGraceMs: 5_000, qualityPollIntervalMs: 2_500 });
      const transport = createWebRtcTransport(options as never);
      const first = fakeConnection();
      const { peer: peerA, offer: offerA } = await connectTransport(transport, first.connection);

      peerA.connectionState = "disconnected";
      peerA.onconnectionstatechange?.();
      // The browser can move from disconnected into another intermediate
      // state (e.g. ICE checks resuming -> "connecting") before the grace ends.
      peerA.connectionState = expiryState;
      peerA.onconnectionstatechange?.();
      assert.ok(w.find(5_000), `${expiryState}: grace timer stays armed`);
      assert.equal(w.run(5_000), true);
      await flushMicrotasks();

      assert.equal(FakePeer.instances.length, 2, `${expiryState}: fresh RTCPeerConnection created`);
      const peerB = FakePeer.instances[1]!;
      assert.equal(peerA.closed, true, `${expiryState}: old peer closed`);
      assert.equal(transport.peer, peerB);
      const offers = first.messages.filter(message => message.type === "webrtcOffer");
      assert.equal(offers.length, 2, `${expiryState}: new offer sent`);
      assert.notEqual(offers[1]!.requestId, offerA!.requestId, `${expiryState}: new requestId`);
      // Old requestId answers are still rejected while the new one resolves.
      await transport.applyAnswer({ type: "answer", sdp: "stale" }, offerA!.requestId);
      assert.equal(peerB.remoteDescription, null, `${expiryState}: old answer ignored`);
      await transport.applyAnswer({ type: "answer", sdp: "fresh" }, offers[1]!.requestId);
      peerB.connectionState = "connected";
      peerB.onconnectionstatechange?.();
      assert.equal(transport.active, true, `${expiryState}: replacement recovers`);
      assert.equal(events.failures.length, 0);
      transport.stop();
      assert.equal(w.pending(), 0, `${expiryState}: all timers cleared on stop`);
    } finally {
      w.restore();
      FakePeer.failCreateOffer = false;
      if (previousPeer === undefined) delete (globalThis as unknown as { RTCPeerConnection?: unknown }).RTCPeerConnection;
      else (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = previousPeer;
    }
  }
});

test("WebRTC transport: a failed replacement attempt reports failure and never leaves active without timers", async () => {
  const w = installFakeWindow();
  const previousPeer = (globalThis as unknown as { RTCPeerConnection?: unknown }).RTCPeerConnection;
  (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = FakePeer;
  try {
    // Case 1: prepareMicrophone rejects during the replacement start().
    FakePeer.instances = [];
    FakePeer.failCreateOffer = false;
    let microphoneCalls = 0;
    const first = transportOptions({
      disconnectedGraceMs: 5_000, qualityPollIntervalMs: 2_500,
      prepareMicrophone: async () => {
        microphoneCalls++;
        if (microphoneCalls > 1) throw new Error("microphone unavailable");
        return { context: null, stream: fakeStream(), processedStream: fakeStream() };
      },
    });
    const t1 = createWebRtcTransport(first.options as never);
    const c1 = fakeConnection();
    const { peer: p1 } = await connectTransport(t1, c1.connection);
    p1.connectionState = "disconnected";
    p1.onconnectionstatechange?.();
    assert.equal(w.run(5_000), true);
    await flushMicrotasks();
    assert.deepEqual(first.events.failures, ["WEBRTC_DISCONNECTED:true"]);
    assert.equal(t1.active, false, "a failed replacement is not reported active");
    assert.equal(t1.peer, null);
    assert.equal(w.pending(), 0, "no timers remain after the failed replacement");

    // Case 2: the fresh peer's createOffer rejects.
    FakePeer.instances = [];
    FakePeer.failCreateOffer = false;
    const second = transportOptions({ disconnectedGraceMs: 5_000, qualityPollIntervalMs: 2_500 });
    const t2 = createWebRtcTransport(second.options as never);
    const c2 = fakeConnection();
    const { peer: p2 } = await connectTransport(t2, c2.connection);
    FakePeer.failCreateOffer = true;
    p2.connectionState = "disconnected";
    p2.onconnectionstatechange?.();
    assert.equal(w.run(5_000), true);
    await flushMicrotasks();
    assert.equal(FakePeer.instances.length, 2, "the replacement peer was created before the offer failed");
    assert.deepEqual(second.events.failures, ["WEBRTC_NEGOTIATION_FAILED:true"]);
    assert.equal(t2.active, false);
    assert.equal(t2.peer, null);
    assert.equal(w.pending(), 0, "no timers remain after a failed offer");
  } finally {
    w.restore();
    FakePeer.failCreateOffer = false;
    if (previousPeer === undefined) delete (globalThis as unknown as { RTCPeerConnection?: unknown }).RTCPeerConnection;
    else (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = previousPeer;
  }
});

function makeStatsReport(options: { packetsReceived: number; packetsLost: number; jitter?: number; rtt?: number }) {
  const entries = new Map<string, Record<string, unknown>>();
  entries.set("pair-1", {
    id: "pair-1", type: "candidate-pair", nominated: true, state: "succeeded", selected: true,
    currentRoundTripTime: options.rtt ?? 0.12, availableOutgoingBitrate: 48_000, localCandidateId: "cand-1",
  });
  entries.set("cand-1", {
    id: "cand-1", type: "local-candidate", candidateType: "srflx",
    address: "203.0.113.9", candidate: "candidate:1 1 UDP 2122260223 203.0.113.9 50000 typ srflx",
  });
  entries.set("tr-1", { id: "tr-1", type: "transport", selectedCandidatePairId: "pair-1" });
  entries.set("in-1", {
    id: "in-1", type: "inbound-rtp", kind: "audio",
    packetsReceived: options.packetsReceived, packetsLost: options.packetsLost,
    jitter: options.jitter ?? 0.02, concealedSamples: 5, concealmentEvents: 1, totalAudioEnergy: 0.3,
  });
  entries.set("out-1", { id: "out-1", type: "outbound-rtp", kind: "audio", packetsSent: 50, retransmittedPacketsSent: 1 });
  entries.set("ri-1", {
    id: "ri-1", type: "remote-inbound-rtp", kind: "audio",
    packetsLost: 2, fractionLost: 0.125, roundTripTime: 0.15,
  });
  return entries;
}

test("WebRTC transport: periodic getStats reports delta loss without leaking addressing data", async () => {
  const w = installFakeWindow();
  const previousPeer = (globalThis as unknown as { RTCPeerConnection?: unknown }).RTCPeerConnection;
  (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = FakePeer;
  FakePeer.instances = [];
  try {
    const { options, events } = transportOptions({ qualityPollIntervalMs: 2_500, disconnectedGraceMs: 5_000 });
    const transport = createWebRtcTransport(options as never);
    const first = fakeConnection();
    const { peer } = await connectTransport(transport, first.connection);
    peer.statsReport = makeStatsReport({ packetsReceived: 100, packetsLost: 10 });

    assert.equal(w.runInterval(2_500), true);
    await flushMicrotasks();
    assert.equal(events.stats.length, 1);
    const firstSnapshot = events.stats[0]! as any;
    assert.equal(firstSnapshot.transport, "srflx");
    assert.equal(firstSnapshot.rttMs, 120);
    assert.equal(firstSnapshot.availableOutgoingBitrateKbps, 48);
    assert.equal(firstSnapshot.inbound.packetsReceived, 100);
    assert.equal(firstSnapshot.inbound.packetsLost, 10);
    assert.equal(firstSnapshot.inbound.packetLossPercent, 9.09);
    assert.equal(firstSnapshot.inbound.jitterMs, 20);
    assert.equal(firstSnapshot.remoteInbound.fractionLostPercent, 12.5);
    assert.equal(firstSnapshot.remoteInbound.roundTripTimeMs, 150);
    assert.equal(firstSnapshot.outbound.packetsSent, 50);
    const serialized = JSON.stringify(firstSnapshot);
    assert.equal(serialized.includes("203.0.113.9"), false);
    assert.equal(serialized.includes("candidate"), false);
    assert.equal(serialized.includes("cand-1"), false);
    assert.equal(serialized.includes("pair-1"), false);

    // Next poll compares against the previous snapshot and reports window loss.
    peer.statsReport = makeStatsReport({ packetsReceived: 190, packetsLost: 20 });
    assert.equal(w.runInterval(2_500), true);
    await flushMicrotasks();
    assert.equal(events.stats.length, 2);
    const secondSnapshot = events.stats[1]! as any;
    assert.equal(secondSnapshot.inbound.packetLossPercent, 10);

    // A rejecting getStats() is swallowed and never fails the call.
    peer.statsShouldReject = true;
    assert.equal(w.runInterval(2_500), true);
    await flushMicrotasks();
    assert.equal(events.stats.length, 2);
    assert.equal(transport.active, true);
    assert.equal(events.failures.length, 0);

    transport.stop();
    assert.equal(w.pending(), 0);
  } finally {
    w.restore();
    if (previousPeer === undefined) delete (globalThis as unknown as { RTCPeerConnection?: unknown }).RTCPeerConnection;
    else (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = previousPeer;
  }
});


test("quality polling is single-flight and ignores an in-flight sample after peer teardown", async () => {
  const w = installFakeWindow();
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.RTCPeerConnection = FakePeer as never;
  FakePeer.instances = [];
  try {
    const { options, events } = transportOptions({ qualityPollIntervalMs: 2_500 });
    const transport = createWebRtcTransport(options as never);
    const first = fakeConnection();
    const { peer } = await connectTransport(transport, first.connection);
    let resolveSample!: (report: unknown) => void;
    peer.statsReport = new Promise(resolve => { resolveSample = resolve; });
    assert.equal(w.runInterval(2_500), true);
    assert.equal(w.runInterval(2_500), true);
    assert.equal(peer.statsCalls, 1, "a slow sample cannot trigger another getStats call");
    resolveSample(makeStatsReport({ packetsReceived: 100, packetsLost: 10 }));
    await flushMicrotasks();
    assert.equal(events.stats.length, 1);

    let resolveLate!: (report: unknown) => void;
    peer.statsReport = new Promise(resolve => { resolveLate = resolve; });
    assert.equal(w.runInterval(2_500), true);
    assert.equal(peer.statsCalls, 2);
    transport.stop();
    resolveLate(makeStatsReport({ packetsReceived: 200, packetsLost: 15 }));
    await flushMicrotasks();
    assert.equal(events.stats.length, 1, "retired peer cannot publish network hints");
    assert.equal(w.pending(), 0);
  } finally {
    w.restore();
    globalThis.RTCPeerConnection = previousPeer;
  }
});

test("an attempt that never connected cannot start an endless grace reconnect loop", async () => {
  const w = installFakeWindow();
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.RTCPeerConnection = FakePeer as never;
  FakePeer.instances = [];
  try {
    const { options, events } = transportOptions({ disconnectedGraceMs: 5_000 });
    const transport = createWebRtcTransport(options as never);
    const first = fakeConnection();
    await transport.start(first.connection);
    const peer = FakePeer.instances.at(-1)!;
    peer.connectionState = "disconnected";
    peer.onconnectionstatechange?.();
    assert.equal(w.run(5_000), true);
    await flushMicrotasks();
    assert.equal(FakePeer.instances.length, 1);
    assert.deepEqual(events.failures, ["WEBRTC_DISCONNECTED:true"]);
    assert.equal(transport.peer, null);
    assert.equal(w.pending(), 0);
  } finally {
    w.restore();
    globalThis.RTCPeerConnection = previousPeer;
  }
});

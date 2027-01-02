import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { afterEach, beforeEach, test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { createScreenShareController } from "../src/voice/screen-share.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

class Track extends EventTarget {
  kind = "video";
  readyState = "live";
  stop() { this.readyState = "ended"; }
  getSettings() { return { width: 1920, height: 1080, frameRate: 60 }; }
}
function stream() {
  const track = new Track();
  return { track, getTracks: () => [track], getVideoTracks: () => [track], getAudioTracks: () => [] };
}

class Peer {
  static instances: Peer[] = [];
  static offer = () => Promise.resolve({ type: "offer", sdp: "offer" });
  static stats = () => Promise.resolve(new Map());
  connectionState = "new";
  iceConnectionState = "new";
  localDescription: unknown;
  parameters: RTCRtpSendParameters | null = null;
  codecPreferences: RTCRtpCodecCapability[] = [];
  private readonly transceivers: Array<{
    direction?: RTCRtpTransceiverDirection;
    sender: { track: { kind: string } | null };
    receiver: { track: { kind: string } | null };
    setCodecPreferences: (codecs: RTCRtpCodecCapability[]) => void;
  }> = [];
  closed = false;
  constructor(public configuration: RTCConfiguration) { Peer.instances.push(this); }
  createOffer() { return Peer.offer(); }
  createAnswer() { return Promise.resolve({ type: "answer", sdp: "answer" }); }
  setLocalDescription(description: unknown) { this.localDescription = description; return Promise.resolve(); }
  setRemoteDescription() { return Promise.resolve(); }
  addIceCandidate() { return Promise.resolve(); }
  addTransceiver(kind: string, options?: RTCRtpTransceiverInit) {
    const transceiver = {
      direction: options?.direction ?? 'sendrecv',
      sender: { track: null },
      receiver: { track: { kind } },
      setCodecPreferences: (codecs: RTCRtpCodecCapability[]) => { this.codecPreferences = codecs; },
    };
    this.transceivers.push(transceiver);
    return transceiver;
  }
  addTrack(track: Track) {
    const sender = { track, getParameters: () => ({ encodings: [] }), setParameters: async (parameters: RTCRtpSendParameters) => { this.parameters = parameters; } };
    this.transceivers.push({
      sender,
      receiver: { track: null },
      setCodecPreferences: (codecs) => { this.codecPreferences = codecs; },
    });
    return sender;
  }
  getTransceivers() { return this.transceivers; }
  getStats() { return Peer.stats(); }
  close() { this.closed = true; this.connectionState = "closed"; }
}

let controller: ReturnType<typeof createScreenShareController>;
let sent: Array<{ type: string; requestId?: string; audio?: boolean }>;
const globals = new Map<string, PropertyDescriptor | undefined>();
function replaceGlobal(name: string, value: unknown) {
  globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}
beforeEach(() => {
  Peer.instances = [];
  Peer.offer = () => Promise.resolve({ type: "offer", sdp: "offer" });
  Peer.stats = () => Promise.resolve(new Map());
  replaceGlobal("RTCPeerConnection", Peer);
  replaceGlobal("navigator", { mediaDevices: { getDisplayMedia: async () => stream() } });
  sent = [];
  controller = createScreenShareController({ isOpen: () => true, send: message => sent.push(message) });
});
afterEach(() => {
  controller.stopTransport(false);
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  globals.clear();
});

const remote = { streamId: "remote-1", ownerPeerId: "owner", ownerNickname: "Owner", name: "Screen", source: "browser" as const, audio: false, createdAt: 1, viewerCount: 0 };
function confirmStart(streamId: string, requestId = sent.findLast(message => message.type === "screenShareStart")?.requestId) {
  controller.handleMessage({ type: "screenShareStarted", owner: true, requestId, stream: { ...remote, streamId } });
}

test("cancelling a pending offer cannot send signaling or restore diagnostics after exit", async () => {
  const offer = deferred<{ type: string; sdp: string }>();
  const stats = deferred<Map<string, unknown>>();
  Peer.offer = () => offer.promise;
  Peer.stats = () => stats.promise;
  controller.handleMessage({ type: "screenShareJoined", stream: remote });
  controller.stopTransport(false);
  offer.resolve({ type: "offer", sdp: "obsolete" });
  stats.resolve(new Map());
  await nextTurn();
  assert.equal(Peer.instances[0]?.closed, true);
  assert.deepEqual(sent, []);
  assert.equal(controller.api.screenShareWebRtcStats.updatedAt, null);
  assert.deepEqual(controller.api.screenShareWebRtcStats.peers, []);
});

test("the local preview follows the acknowledged capture independently of the viewer", async () => {
  const capture = stream();
  Object.assign(navigator.mediaDevices, { getDisplayMedia: async () => capture });
  await controller.api.startScreenShare();
  assert.equal(controller.api.screenSharePreview.value, null);
  confirmStart("local");
  assert.equal(controller.api.screenSharePreview.value, capture);
  controller.handleMessage({ type: "screenShareJoined", stream: remote });
  assert.equal(controller.api.screenSharePreview.value, capture);
  controller.api.stopScreenShare();
  assert.equal(controller.api.screenSharePreview.value, null);
  assert.equal(controller.api.screenShareViewing.value, true);
});

test("closing a viewer retires detached tracks, listeners and stats while our publication stays live", async () => {
  const own = stream();
  Object.assign(navigator.mediaDevices, { getDisplayMedia: async () => own });
  await controller.api.startScreenShare();
  confirmStart("local");
  controller.handleMessage({ type: "screenShareSignal", streamId: "local", fromPeerId: "subscriber", signal: { kind: "offer", sdp: "sdp" } });
  await nextTurn();
  const sender = Peer.instances[0]!;
  assert.equal(getEventListeners(own.track, "ended").length, 1);
  for (let i = 0; i < 12; i++) {
    controller.handleMessage({ type: "screenShareJoined", stream: remote });
    await nextTurn();
    const peer = Peer.instances.at(-1)!;
    const video = new Track(), audio = Object.assign(new Track(), { kind: "audio" });
    const tracks = [audio, video];
    const media = { getTracks: () => tracks };
    const ontrack = (peer as unknown as RTCPeerConnection).ontrack!;
    for (const track of tracks) ontrack.call(peer as unknown as RTCPeerConnection, { track, streams: [media] } as unknown as RTCTrackEvent);
    assert.equal(getEventListeners(video, "ended").length, 1);
    tracks.pop(); // The browser may remove a track before the player closes.
    const stats = controller.api.screenShareWebRtcStats;
    stats.peers = [{ peerId: "subscriber", role: "owner" }, { peerId: remote.ownerPeerId, role: "viewer" }] as typeof stats.peers;
    if (i % 3 === 0) controller.api.leaveScreenShare();
    else if (i % 3 === 1) controller.handleMessage({ type: "screenShareStopped", streamId: remote.streamId });
    else {
      peer.connectionState = "closed";
      const pc = peer as unknown as RTCPeerConnection;
      pc.onconnectionstatechange?.(new Event("connectionstatechange"));
    }
    assert.equal(getEventListeners(video, "ended").length, 0);
    assert.equal(video.readyState, "ended");
    assert.equal(audio.readyState, "ended");
    assert.equal(controller.api.screenShareRemoteStream.value, null);
    assert.equal(controller.api.screenShareViewing.value, false);
    assert.equal(peer.closed, true);
    assert.equal(sender.closed, false);
    assert.equal(own.track.readyState, "live");
    assert.deepEqual(stats.peers.map(p => p.role), ["owner"]);
  }
  controller.api.stopScreenShare();
  assert.equal(getEventListeners(own.track, "ended").length, 0);
  assert.equal(own.track.readyState, "ended");
  assert.equal(sender.closed, true);
  assert.equal(controller.api.screenShareWebRtcStats.updatedAt, null);
});

test("a late start acknowledgement cannot cancel a newer capture", async () => {
  await controller.api.startScreenShare();
  const oldRequest = sent.at(-1)?.requestId;
  controller.api.stopScreenShare();
  await controller.api.startScreenShare();
  const newRequest = sent.at(-1)?.requestId;
  confirmStart("old", oldRequest);
  assert.equal(controller.api.screenShareStarting.value, true);
  confirmStart("new", newRequest);
  assert.equal(controller.api.screenShareActive.value, true);
  assert.equal(controller.api.screenShareActiveStreamId.value, "new");
});

test("a superseded permission result preserves the newer capture's output settings", async () => {
  const oldCapture = deferred<ReturnType<typeof stream>>();
  Object.assign(navigator.mediaDevices, { getDisplayMedia: () => oldCapture.promise });
  const oldStart = controller.api.startScreenShare(true, { maxWidth: 960 });
  controller.api.stopScreenShare();
  Object.assign(navigator.mediaDevices, { getDisplayMedia: async () => stream() });
  await controller.api.startScreenShare(true, { maxWidth: 640 });
  confirmStart("new");
  const oldStream = stream();
  oldCapture.resolve(oldStream);
  await oldStart;
  controller.handleMessage({ type: "screenShareSignal", streamId: "new", fromPeerId: "viewer", signal: { kind: "offer", sdp: "offer" } });
  await nextTurn();
  assert.equal(oldStream.track.readyState, "ended");
  assert.equal(Peer.instances[0]?.parameters?.encodings[0]?.scaleResolutionDownBy, 3);
});

test("invalid capture without a video track still releases every returned track", async () => {
  const capture = stream();
  Object.assign(navigator.mediaDevices, { getDisplayMedia: async () => ({ ...capture, getVideoTracks: () => [] }) });
  await controller.api.startScreenShare();
  assert.equal(capture.track.readyState, "ended");
  assert.equal(controller.api.screenShareStarting.value, false);
});

test("ICE configuration belongs to each controller independently", async () => {
  const second = createScreenShareController({ isOpen: () => true, send() {} });
  controller.setIceServers([{ urls: "stun:first.example" }]);
  second.setIceServers([{ urls: "stun:second.example" }]);
  try {
    controller.handleMessage({ type: "screenShareJoined", stream: remote });
    second.handleMessage({ type: "screenShareJoined", stream: remote });
    await nextTurn();
    assert.deepEqual(Peer.instances.map(peer => peer.configuration.iceServers), [
      [{ urls: "stun:first.example" }], [{ urls: "stun:second.example" }],
    ]);
  } finally { second.stopTransport(false); }
});

test("browser viewers prefer H.264, AV1, then VP8 independent of browser order", async () => {
  const codecs = [
    { mimeType: "video/vp8", clockRate: 90_000 },
    { mimeType: "video/rtx", clockRate: 90_000, sdpFmtpLine: "apt=96" },
    { mimeType: "video/av1", clockRate: 90_000 },
    { mimeType: "video/h264", clockRate: 90_000, sdpFmtpLine: "packetization-mode=1;profile-level-id=42e01f" },
  ] satisfies RTCRtpCodecCapability[];
  replaceGlobal("RTCRtpSender", { getCapabilities: () => ({ codecs }) });

  controller.handleMessage({ type: "screenShareJoined", stream: remote });
  await nextTurn();

  assert.deepEqual(Peer.instances[0]?.codecPreferences.map((codec) => codec.mimeType), [
    "video/h264",
    "video/av1",
    "video/vp8",
    "video/rtx",
  ]);
});

test("native TeamSpeak viewers prefer VP8 for decoder compatibility", async () => {
  const codecs = [
    { mimeType: "video/h264", clockRate: 90_000, sdpFmtpLine: "packetization-mode=1;profile-level-id=42e01f" },
    { mimeType: "video/rtx", clockRate: 90_000, sdpFmtpLine: "apt=96" },
    { mimeType: "video/av1", clockRate: 90_000 },
    { mimeType: "video/vp8", clockRate: 90_000 },
  ] satisfies RTCRtpCodecCapability[];
  replaceGlobal("RTCRtpSender", { getCapabilities: () => ({ codecs }) });

  await controller.api.startScreenShare();
  const requestId = sent.at(-1)?.requestId;
  controller.handleMessage({
    type: "screenShareStarted",
    owner: true,
    requestId,
    stream: { ...remote, streamId: "local", ownerPeerId: "local-owner" },
  });
  controller.handleMessage({ type: "screenShareNativeViewerJoined", streamId: "local", viewerPeerId: "ts-viewer-7" });
  await nextTurn();

  assert.deepEqual(Peer.instances[0]?.codecPreferences.map((codec) => codec.mimeType), [
    "video/vp8",
    "video/h264",
    "video/av1",
    "video/rtx",
  ]);
});

for (const surface of ['window', 'monitor', 'browser']) {
  test(`native viewing of ${surface} capture without audio still negotiates an audio section`, async () => {
    const capture = stream();
    Object.assign(capture.track, { getSettings: () => ({ displaySurface: surface }) });
    Object.assign(navigator.mediaDevices, { getDisplayMedia: async () => capture });
    await controller.api.startScreenShare(false); confirmStart('local');
    assert.equal(sent.find(message => message.type === 'screenShareStart')?.audio, false);
    controller.handleMessage({ type: 'screenShareNativeViewerJoined', streamId: 'local', viewerPeerId: 'ts-viewer-7' });
    await nextTurn();
    const transceivers = Peer.instances[0].getTransceivers();
    assert.equal(transceivers.length, 2);
    assert.equal(transceivers[0].sender.track?.kind, 'video');
    assert.equal(transceivers[1].receiver.track?.kind, 'audio');
    assert.equal(transceivers[1].direction, 'sendonly');
    assert.equal(transceivers[1].sender.track, null, 'negotiating audio must not start a microphone or synthesize captured audio');
    assert.equal(capture.getTracks().length, 1);
  });
}

test('native viewing retains actual captured audio without adding a duplicate audio section', async () => {
  const capture = stream(), audio = new Track(); audio.kind = 'audio';
  Object.assign(navigator.mediaDevices, { getDisplayMedia: async () => ({ ...capture, getTracks: () => [audio, capture.track], getAudioTracks: () => [audio] }) });
  await controller.api.startScreenShare(); confirmStart('local');
  controller.handleMessage({ type: 'screenShareNativeViewerJoined', streamId: 'local', viewerPeerId: 'ts-viewer-7' });
  await nextTurn();
  const transceivers = Peer.instances[0].getTransceivers();
  assert.deepEqual(transceivers.map(item => item.sender.track?.kind), ['video', 'audio']);
  assert.equal(sent.find(message => message.type === 'screenShareStart')?.audio, true);
});

test('browser viewers do not get a synthetic audio section for video-only sharing', async () => {
  await controller.api.startScreenShare(false); confirmStart('local');
  controller.handleMessage({ type: 'screenShareSignal', streamId: 'local', fromPeerId: 'web-viewer', signal: { kind: 'offer', sdp: 'browser offer' } });
  await nextTurn();
  assert.equal(Peer.instances[0].getTransceivers().length, 1);
  assert.equal(Peer.instances[0].getTransceivers()[0].sender.track?.kind, 'video');
});

test("viewer visibility follows the selected stream so the player and card cannot disagree", async () => {
  assert.equal(controller.api.screenShareViewing.value, false);
  assert.equal(controller.api.screenShareViewingStreamId.value, "");

  controller.handleMessage({ type: "screenShareJoined", stream: remote });
  assert.equal(controller.api.screenShareViewing.value, true);
  assert.equal(controller.api.screenShareViewingStreamId.value, remote.streamId);

  controller.handleMessage({ type: "screenShareStopped", streamId: remote.streamId });
  assert.equal(controller.api.screenShareViewing.value, false);
  assert.equal(controller.api.screenShareViewingStreamId.value, "");
});

for (const action of ["stop", "leave", "viewerLeft", "remoteStopped", "switch", "disconnect"]) {
  test("mutual sharing with the same peer isolates " + action, async () => {
    await controller.api.startScreenShare();
    confirmStart("local");
    const other = { ...remote, ownerPeerId: "remote-peer" };
    controller.handleMessage({ type: "screenShareSignal", streamId: "local", fromPeerId: other.ownerPeerId, signal: { kind: "offer", sdp: "offer" } });
    await nextTurn();
    controller.handleMessage({ type: "screenShareJoined", stream: other });
    await nextTurn();
    const [sender, receiver] = Peer.instances;
    assert.equal(Peer.instances.length, 2);
    assert.equal(sender.closed, false);
    assert.equal(receiver.closed, false);
    switch (action) {
      case "stop": controller.api.stopScreenShare(); break;
      case "leave": controller.api.leaveScreenShare(); break;
      case "viewerLeft": controller.handleMessage({ type: "screenShareViewerLeft", streamId: "local", viewerPeerId: other.ownerPeerId }); break;
      case "remoteStopped": controller.handleMessage({ type: "screenShareStopped", streamId: other.streamId }); break;
      case "switch": controller.handleMessage({ type: "screenShareJoined", stream: { ...remote, streamId: "next" } }); break;
      case "disconnect": controller.stopTransport(false); break;
    }
    assert.equal(sender.closed, ["stop", "viewerLeft", "disconnect"].includes(action));
    assert.equal(receiver.closed, !["stop", "viewerLeft"].includes(action));
    assert.equal(Boolean(controller.api.screenSharePreview.value), !["stop", "disconnect"].includes(action));
    assert.equal(controller.api.screenShareViewingStreamId.value, action === "switch" ? "next" : receiver.closed ? "" : other.streamId);
  });
}

test("capture requests native 1080p60 and clean audio, and reports missing audio without using the mic", async () => {
  const capture = stream();
  Object.assign(capture.track, { contentHint: "" });
  let requested: DisplayMediaStreamOptions | undefined;
  Object.assign(navigator.mediaDevices, { getDisplayMedia: async (options: DisplayMediaStreamOptions) => {
    requested = options;
    return capture;
  } });
  await controller.api.startScreenShare();
  assert.deepEqual(requested?.video, { width: { max: 1920 }, height: { max: 1080 }, frameRate: { ideal: 60, max: 60 } });
  assert.deepEqual(requested?.audio, { echoCancellation: false, noiseSuppression: false, autoGainControl: false });
  assert.equal(Reflect.get(capture.track, "contentHint"), "motion");
  assert.equal(sent.at(-1)?.audio, false);
  assert.equal(controller.api.screenShareMissingAudio.value, true);
});

test("hardware preference probing is bounded to RTC capabilities and safely falls back", async () => {
  const { preferredCodec } = await import("../src/voice/screen-share-quality.js");
  const codecs = [{ mimeType: "video/H264" }, { mimeType: "video/VP8" }];
  replaceGlobal("RTCRtpSender", { getCapabilities: () => ({ codecs }) });
  const probed: string[] = [];
  replaceGlobal("VideoEncoder", { isConfigSupported: async (config: VideoEncoderConfig) => {
    assert.equal(config.hardwareAcceleration, "prefer-hardware");
    probed.push(config.codec);
    if (config.codec !== "vp8") throw Error("unavailable");
    return { supported: true };
  } });
  assert.equal(await preferredCodec({}, {}), "vp8");
  assert.equal(probed.length, 2);
  assert.equal(await preferredCodec({ codec: "av1" }, {}), "av1");
  assert.equal(probed.length, 2);
  Object.assign(VideoEncoder, { isConfigSupported: async () => ({ supported: false }) });
  assert.equal(await preferredCodec({}, {}), "h264");
});

test("explicit caps, audio limits and detail preference survive optional parameter rejection", async () => {
  const { configureSender, captureOptions } = await import("../src/voice/screen-share-quality.js");
  const applied: RTCRtpSendParameters[] = [];
  const sender = (track: Track) => ({
    track,
    getParameters: () => ({ encodings: [{}] }),
    async setParameters(params: RTCRtpSendParameters) {
      applied.push(params);
      if (params.degradationPreference) throw Error("unsupported");
    },
  }) as unknown as RTCRtpSender;
  assert.equal(captureOptions(false, {}).audio, false);
  assert.equal(await configureSender(sender(new Track()), { maxBitrate: 3_000_000, preference: "detail", maxHeight: 720 }), true);
  assert.equal(applied[0].degradationPreference, "maintain-resolution");
  assert.equal(applied[1].encodings[0].scaleResolutionDownBy, 1.5);
  assert.equal(applied[1].encodings[0].maxBitrate, 3_000_000);
  await configureSender(sender(Object.assign(new Track(), { kind: "audio" })), {});
  assert.equal(applied[2].encodings[0].maxBitrate, 128_000);
});

test("going back to automatic bitrate removes a previous cap and restores the original dimensions", async () => {
  const { configureSender } = await import("../src/voice/screen-share-quality.js");
  const params: RTCRtpSendParameters = { transactionId: "1", codecs: [], headerExtensions: [], rtcp: {},
    encodings: [{ maxBitrate: 3_000_000, scaleResolutionDownBy: 1.5 }] };
  const sender = { track: new Track(), getParameters: () => params, setParameters: async () => {} } as unknown as RTCRtpSender;
  assert.equal(await configureSender(sender, { preference: "balanced" }), true);
  assert.equal(params.degradationPreference, "balanced");
  assert.equal(params.encodings[0].scaleResolutionDownBy, 1);
  assert.ok(!("maxBitrate" in params.encodings[0]));
});

test("encoder health ignores static content, resets, slow networks and isolated slow samples", async () => {
  const { EncoderHealth, lowerProfile } = await import("../src/voice/screen-share-quality.js");
  const monitor = new EncoderHealth();
  let time = 0;
  let captured = 0;
  const tick = (frames: number, limitation = "none", outbound = "sender") => monitor.observe({
    time: time += 2000, captured: captured += frames, encoded: time / 100, source: "track", outbound, limitation,
  }, 60);
  assert.equal(tick(120), false);
  assert.equal(tick(120), false);
  assert.equal(tick(4), false);
  assert.equal(tick(120, "bandwidth"), false);
  assert.equal(tick(120, "cpu"), false);
  assert.equal(tick(120, "cpu", "new"), false);
  assert.equal(tick(120, "cpu", "new"), false);
  assert.equal(tick(120, "cpu", "new"), true);
  for (const [w, h, fps, nextHeight, nextFps] of [[1920,1080,60,1080,30], [2560,1440,60,1440,30], [1920,1080,30,720,30], [3840,2160,30,1440,30]]) {
    const next = lowerProfile({ maxWidth: w, maxHeight: h, maxFrameRate: fps }, {});
    assert.equal(next?.maxHeight, nextHeight);
    assert.equal(next?.maxFrameRate, nextFps);
  }
  assert.equal(lowerProfile({ maxWidth: 1280, maxHeight: 720, maxFrameRate: 30 }, {}), null);
  const output = { maxWidth: 1920, maxHeight: 1080, maxFrameRate: 60 };
  assert.equal(lowerProfile({ ...output, autoDowngrade: false }, {}), null);
  const fpsOnly = { ...output, onlyReduceFrameRate: true };
  assert.deepEqual(lowerProfile(fpsOnly, {}), { ...fpsOnly, maxFrameRate: 30 });
  assert.equal(lowerProfile(fpsOnly, { frameRate: 30 }), null);
  assert.equal(lowerProfile({ ...fpsOnly, maxFrameRate: 24 }, {}), null);
});

test("two consecutive windows lower the entire session just once including late viewers", async t => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  t.mock.timers.enable({ apis: ["setInterval"] });
  Peer.stats = async () => new Map([
    ["src", { id: "src", type: "media-source", kind: "video", frames: now * .06 }],
    ["out", { id: "out", type: "outbound-rtp", kind: "video", mediaSourceId: "src", framesEncoded: now * .01, qualityLimitationReason: "cpu" }],
  ]);
  const connect = async (fromPeerId: string) => {
    controller.handleMessage({ type: "screenShareSignal", streamId: "local", fromPeerId, signal: { kind: "offer", sdp: "offer" } });
    await nextTurn();
    const peer = Peer.instances.at(-1)!;
    peer.connectionState = "connected";
    return peer;
  };
  const tick = async () => { now += 2000; t.mock.timers.tick(2000); await nextTurn(); };
  await controller.api.startScreenShare();
  confirmStart("local");
  const peer = await connect("viewer");
  assert.equal(peer.parameters?.encodings[0].maxBitrate, undefined);
  assert.equal(peer.parameters?.encodings[0].maxFramerate, 60);
  assert.equal(peer.parameters?.degradationPreference, "maintain-framerate");
  await tick(); await tick();
  assert.equal(controller.api.screenShareReduced.value, false);
  await tick();
  assert.equal(controller.api.screenShareReduced.value, true);
  const late = await connect("late");
  await tick(); await tick(); await tick();
  for (const p of [peer, late]) {
    assert.equal(p.parameters?.encodings[0].maxFramerate, 30);
    assert.equal(p.parameters?.encodings[0].scaleResolutionDownBy, undefined);
  }
  const source = controller.api.screenSharePreview.value;
  const update = { preference: "detail" as const, autoDowngrade: false, maxBitrate: 8_000_000 };
  assert.equal(await controller.api.updateScreenShareQuality(update), true);
  const latest = await connect("latest");
  await tick(); await tick(); await tick(); await tick();
  assert.equal(controller.api.screenSharePreview.value, source);
  assert.equal(controller.api.screenShareReduced.value, false);
  for (const p of [peer, late, latest]) {
    assert.equal(p.parameters?.encodings[0].maxFramerate, 60);
    assert.equal(p.parameters?.encodings[0].maxBitrate, 8_000_000);
    assert.equal(p.parameters?.degradationPreference, "maintain-resolution");
  }
  controller.api.stopScreenShare();
  assert.equal(await controller.api.updateScreenShareQuality(update), false);
  await controller.api.startScreenShare();
  assert.equal(controller.api.screenShareReduced.value, false);
});

test("live quality updates serialize, ignore a departing viewer and roll back on rejection", async () => {
  await controller.api.startScreenShare(false, { preference: "motion", maxBitrate: 5_000_000 });
  confirmStart("local");
  const connect = async (fromPeerId: string) => {
    controller.handleMessage({ type: "screenShareSignal", streamId: "local", fromPeerId, signal: { kind: "offer", sdp: "offer" } });
    await nextTurn();
    return Peer.instances.at(-1)!;
  };
  const peer = await connect("stays");
  const leaving = await connect("leaves");
  const first = controller.api.updateScreenShareQuality({ preference: "balanced" });
  const second = controller.api.updateScreenShareQuality({ preference: "detail", maxBitrate: 8_000_000 });
  controller.handleMessage({ type: "screenShareViewerLeft", streamId: "local", viewerPeerId: "leaves" });
  assert.equal(await first, false);
  assert.equal(await second, true);
  assert.ok(leaving.closed);
  assert.equal(peer.parameters?.degradationPreference, "maintain-resolution");
  const rejecting = await connect("rejects");
  const sender = rejecting.getTransceivers()[0].sender as unknown as RTCRtpSender;
  sender.setParameters = async () => { throw Error("unsupported"); };
  assert.equal(await controller.api.updateScreenShareQuality({ preference: "motion" }), false);
  assert.equal(peer.parameters?.degradationPreference, "maintain-resolution");
  assert.equal(peer.parameters?.encodings[0].maxBitrate, 8_000_000);
  assert.equal((await connect("late")).parameters?.degradationPreference, "maintain-resolution");
});

test("late joins and route failures cannot replace a newer viewing session", async () => {
  controller.api.joinScreenShare("old");
  const oldRequest = sent.at(-1)?.requestId;
  controller.api.joinScreenShare(remote.streamId);
  const requestId = sent.at(-1)?.requestId;
  assert.deepEqual(sent.map(m => m.type), ["screenShareJoin", "screenShareLeave", "screenShareJoin"]);
  controller.handleMessage({ type: "screenShareJoined", requestId: oldRequest, stream: { ...remote, streamId: "old" } });
  assert.equal(Peer.instances.length, 0);
  controller.handleMessage({ type: "screenShareJoined", requestId, stream: remote, upstreamPeerId: remote.ownerPeerId });
  await nextTurn();
  controller.handleMessage({ type: "screenShareError", requestId: "screen-route-old", code: "SCREEN_SHARE_ROUTE_FAILED" });
  controller.handleMessage({ type: "screenShareJoined", rerouted: true, stream: { ...remote, streamId: "old" }, upstreamPeerId: "other" });
  assert.equal(controller.api.screenShareViewingStreamId.value, remote.streamId);
  assert.equal(Peer.instances.length, 1);
});

test("direct viewers announce relay once after video arrives and remember opting out", async t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const storage = new Map<string, string>();
  replaceGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  let frames = 0;
  Peer.stats = async () => new Map([["v", { type: "inbound-rtp", kind: "video", framesDecoded: frames }]]);
  const tick = async () => { t.mock.timers.tick(1000); await nextTurn(); };
  const openViewer = async () => {
    controller.stopTransport(false);
    controller = createScreenShareController({ isOpen: () => true, send: message => sent.push(message) });
    controller.handleMessage({ type: "screenShareJoined", stream: remote, upstreamPeerId: remote.ownerPeerId });
    await nextTurn();
    Peer.instances.at(-1)!.connectionState = "connected";
    await tick();
  };
  const announcements = () => sent.filter(m => m.type === "screenShareAssist");
  await openViewer();
  assert.deepEqual(announcements(), []);
  frames++;
  await tick();
  await tick();
  assert.deepEqual(announcements(), [{ type: "screenShareAssist", streamId: remote.streamId, enabled: true }]);
  controller.api.setScreenShareAssist(false);
  assert.deepEqual(announcements().at(-1), { type: "screenShareAssist", streamId: remote.streamId, enabled: false });
  await openViewer();
  assert.equal(controller.api.screenShareCanAssist.value, true);
  assert.equal(controller.api.screenShareAssisting.value, false);
  assert.equal(announcements().length, 2);
  controller.api.setScreenShareAssist(true);
  await openViewer();
  assert.equal(controller.api.screenShareAssisting.value, true);
  assert.equal(announcements().length, 4);
});

import assert from "node:assert/strict";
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

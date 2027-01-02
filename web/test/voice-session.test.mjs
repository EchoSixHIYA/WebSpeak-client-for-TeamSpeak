import assert from "node:assert/strict";
import { before, after, beforeEach, afterEach, test } from "node:test";
import { setImmediate as nextTurn, setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { createServer, resolveConfig } from "vite";
import { plainClient } from "../build/plain-client.ts";
import { computed, effectScope, nextTick, ref } from "vue";
import { encodeVoiceBatch, encodeVoiceV5Frame } from "../../src/shared/voice-audio.ts";
import { channelSoundUrl, channelSoundUrlFor, CHANNEL_SOUND_URLS, loadChannelSoundManifest } from "../src/voice/notification-sounds.ts";
import { existsSync } from "node:fs";

// Exercise the actual composable and shared wire parser. Only browser/network
// boundaries are simulated; these tests make no claim about real audio quality.
class TestSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances = [];
  readyState = TestSocket.OPEN;
  bufferedAmount = 0;
  messages = [];
  constructor(url) { this.url = url; TestSocket.instances.push(this); }
  send(raw) { this.messages.push(typeof raw === "string" ? JSON.parse(raw) : raw); }
  close(code = 1000, reason = "") { this.readyState = TestSocket.CLOSED; this.onclose?.({ code, reason }); }
  receive(message) { this.onmessage?.({ data: JSON.stringify(message) }); }
}

class TestTrack extends EventTarget {
  kind = "video";
  readyState = "live";
  stopped = 0;
  stop() { this.stopped++; this.readyState = "ended"; }
  clone() {
    const copy = new TestTrack();
    copy.kind = this.kind;
    copy.readyState = this.readyState;
    return copy;
  }
  getSettings() { return { displaySurface: "monitor", width: 1920, height: 1080, frameRate: 60 }; }
  async applyConstraints() {}
}

class AudioNodeStub {
  gain = { value: 1 };
  disconnects = 0;
  connect() {}
  disconnect() { this.disconnects++; }
}
class AudioSourceStub extends EventTarget {
  static failStart = false;
  stopped = 0;
  disconnects = 0;
  connect() {}
  disconnect() { this.disconnects++; }
  start(time) { if (AudioSourceStub.failStart) throw new Error("Source cannot start"); this.startedAt = time; }
  stop() { this.stopped++; }
}
class AudioDecoderStub {
  static instances = [];
  static failConfigure = false;
  decodeQueueSize = 0;
  closed = 0;
  constructor(callbacks) { this.callbacks = callbacks; AudioDecoderStub.instances.push(this); }
  configure() { if (AudioDecoderStub.failConfigure) throw new Error("Codec unavailable"); }
  decode(chunk) { this.lastChunk = chunk; }
  close() { this.closed++; }
}
class AudioEncoderStub {
  static instances = [];
  static async isConfigSupported() { return { supported: true }; }
  state = "unconfigured";
  configurations = [];
  resets = 0;
  pending = [];
  deferOutput = false;
  get encodeQueueSize() { return this.pending.length; }
  constructor(callbacks) { this.callbacks = callbacks; AudioEncoderStub.instances.push(this); }
  configure(config) { this.configurations.push(config); this.state = "configured"; }
  encode(data) {
    const sample = Math.round(Math.max(0, data.samples[0]) * 200);
    if (this.deferOutput) this.pending.push(sample);
    else this.emit(sample);
  }
  emit(sample) { this.callbacks.output({ byteLength: 3, copyTo(target) { target.set([sample, 1, 2]); } }); }
  completeOne() { assert.ok(this.pending.length); this.emit(this.pending.shift()); }
  reset() { this.resets++; this.pending.length = 0; this.state = "unconfigured"; }
  close() { this.pending.length = 0; this.state = "closed"; }
}

function enableOpusEncoder() {
  replaceGlobal("AudioEncoder", AudioEncoderStub);
  replaceGlobal("AudioData", class {
    constructor(init) { this.samples = new Float32Array(init.data); }
    close() {}
  });
}

class RecorderStub {
  static instances = [];
  static failStart = false;
  state = "inactive";
  mimeType = "audio/webm";
  stops = 0;
  finished = false;
  constructor(stream) { this.stream = stream; RecorderStub.instances.push(this); }
  start() { if (RecorderStub.failStart) throw new Error("Recorder start failed"); this.state = "recording"; }
  stop() { this.stops++; this.state = "inactive"; }
  finish() {
    // A/B tests start two recorders; finishing simulates both stopping together.
    for (const recorder of RecorderStub.instances) {
      if (recorder.finished) continue;
      recorder.finished = true;
      recorder.state = "inactive";
      recorder.ondataavailable?.({ data: new Blob(["audio"]) });
      recorder.onstop?.();
    }
  }
}
function decodedChunk() {
  return { sampleRate: 48000, numberOfChannels: 1, numberOfFrames: 960, closed: 0, copyTo() {}, close() { this.closed++; } };
}
let compatibilityAudioClientId = 7;
function receiveAudio(socket, clientId = 7) {
  socket.onmessage({ data: new Uint8Array([4, clientId >> 8, clientId & 255, 1, 2, 3]).buffer });
}
function assertCompatibilityAudio(socket) {
  const sentBefore = socket.messages.length;
  for (let frame = 0; frame < 2; frame++) {
    for (const processor of AudioContextStub.processors) {
      processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => new Float32Array(960).fill(0.2) } });
    }
  }
  assert.ok(socket.messages.slice(sentBefore).some(message => message instanceof ArrayBuffer && message.byteLength === 1920));
  const decodersBefore = AudioDecoderStub.instances.length;
  receiveAudio(socket, compatibilityAudioClientId++);
  assert.equal(AudioDecoderStub.instances.length, decodersBefore + 1);
}
function assertNoCompatibilityAudio(socket) {
  const sentBefore = socket.messages.length;
  const decodersBefore = AudioDecoderStub.instances.length;
  for (let frame = 0; frame < 2; frame++) {
    for (const processor of AudioContextStub.processors) {
      processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => new Float32Array(960).fill(0.2) } });
    }
  }
  assert.equal(socket.messages.slice(sentBefore).some(message => message instanceof ArrayBuffer), false);
  receiveAudio(socket);
  assert.equal(AudioDecoderStub.instances.length, decodersBefore);
}
class AudioContextStub extends EventTarget {
  static instances = [];
  static processors = [];
  static sources = [];
  static gains = [];
  static mediaSources = [];
  static destinations = [];
  state = "running";
  currentTime = 0;
  sampleRate = 48000;
  destination = new AudioNodeStub();
  constructor() { super(); AudioContextStub.instances.push(this); }
  async setSinkId(id) { this.sinkId = id; }
  close() { this.state = "closed"; return Promise.resolve(); }
  createMediaStreamSource(stream) {
    if (this.state === "closed") throw new Error("Audio context closed");
    const node = Object.assign(new AudioNodeStub(), { stream });
    AudioContextStub.mediaSources.push(node);
    return node;
  }
  createMediaStreamDestination() {
    const node = Object.assign(new AudioNodeStub(), { stream: microphoneStream() });
    AudioContextStub.destinations.push(node);
    return node;
  }
  createGain() { const node = new AudioNodeStub(); AudioContextStub.gains.push(node); return node; }
  createAnalyser() { throw new Error("Analyser unavailable"); }
  async decodeAudioData() { return { duration: 1 }; }
  createBuffer(channels, frames, sampleRate) { return { duration: frames / sampleRate, copyToChannel() {} }; }
  createBufferSource() { const node = new AudioSourceStub(); AudioContextStub.sources.push(node); return node; }
  createScriptProcessor() { const node = new AudioNodeStub(); AudioContextStub.processors.push(node); return node; }
}
function microphoneStream() {
  const track = new TestTrack();
  track.kind = "audio";
  const stream = {
    track,
    getTracks: () => [track],
    getVideoTracks: () => [],
    getAudioTracks: () => [track],
    clone() {
      const copy = microphoneStream();
      copy.track.kind = "audio";
      return copy;
    },
  };
  return stream;
}

function displayStream() {
  const track = new TestTrack();
  return { track, getTracks: () => [track], getVideoTracks: () => [track], getAudioTracks: () => [] };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

class TestPeer extends EventTarget {
  static instances = [];
  static connectOnAnswer = true;
  iceGatheringState = "complete";
  connectionState = "new";
  localDescription = null;
  remoteDescription = null;
  sender = { track: null, replaceTrack: async track => { this.sender.track = track; } };
  constructor(config) { super(); this.config = config; TestPeer.instances.push(this); }
  addTrack(track) { this.sender.track = track; return this.sender; }
  getSenders() { return [this.sender]; }
  async createOffer() { return { type: "offer", sdp: "test-offer" }; }
  async setLocalDescription(description) { this.localDescription = description; }
  async setRemoteDescription(description) {
    this.remoteDescription = description;
    if (TestPeer.connectOnAnswer) {
      this.connectionState = "connected";
      this.onconnectionstatechange?.();
    }
  }
  close() { this.connectionState = "closed"; }
}

const browserTimers = new Set();
const audioElements = new Set();
class TestAudioElement extends EventTarget {
  style = {};
  async play() {}
  pause() {}
  setAttribute() {}
  remove() { audioElements.delete(this); }
}

let vite;
let useVoiceWebSocket;
let useWebClientAudioControls;
let useWebClientI18n;
let useWebClientChat;
let useWebClientChannels;
let webClientTranslations;
let resolvePlatform;
let readPlatformSignals;
let voice;
let voiceScope;
const savedGlobals = new Map();
function replaceGlobal(name, value) {
  if (!savedGlobals.has(name)) savedGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

// Platform signals exposed on the test navigator. The default mirrors the
// mobile branch so the existing mobile assertions keep their behavior;
// `createVoiceWithPlatform` rebuilds the composable with an explicit platform
// injection for the desktop cases (see IMPLEMENTATION_CONTRACT §7).
const PLATFORM_SIGNALS = {
  mobile: {
    userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36",
    platform: "Android",
    maxTouchPoints: 5,
  },
  desktop: {
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
    platform: "Win32",
    maxTouchPoints: 0,
  },
};
let testPlatform;

function applyPlatformSignals(profile) {
  Object.assign(navigator, PLATFORM_SIGNALS[profile]);
}

function createVoiceWithPlatform(profile, options = {}) {
  testPlatform = profile;
  voice?.stopMicrophoneTest();
  voice?.disconnect();
  voiceScope?.stop();
  voiceScope = effectScope();
  voice = voiceScope.run(() => useVoiceWebSocket({ platform: profile, ...options }));
  applyPlatformSignals(profile);
}

// Mirrors WebClient: the platform arrives as an accessor over a shared profile, so the
// composable must read it at use time instead of capturing it when it is created.
function createVoiceWithAccessor(getter) {
  testPlatform = undefined;
  voice?.stopMicrophoneTest();
  voice?.disconnect();
  voiceScope?.stop();
  voiceScope = effectScope();
  voice = voiceScope.run(() => useVoiceWebSocket({ platform: getter }));
}

before(async () => {
  // The noise-suppression library declares a worklet subclass at import time.
  replaceGlobal("AudioWorkletNode", class {});
  vite = await createServer({
    configFile: false,
    plugins: [plainClient()],
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: "custom",
  });
  ({ useVoiceWebSocket } = await vite.ssrLoadModule("/src/composables/useVoiceWebSocket.ts"));
  ({ useWebClientAudioControls } = await vite.ssrLoadModule("/src/composables/useWebClientAudioControls.ts"));
  ({ useWebClientI18n } = await vite.ssrLoadModule("/src/composables/useWebClientI18n.ts"));
  ({ useWebClientChat } = await vite.ssrLoadModule("/src/composables/useWebClientChat.ts"));
  ({ useWebClientChannels } = await vite.ssrLoadModule("/src/composables/useWebClientChannels.ts"));
  ({ webClientTranslations } = await vite.ssrLoadModule("/src/i18n/web-client.ts"));
  ({ resolvePlatform, readPlatformSignals } = await vite.ssrLoadModule("/src/services/platform-profile.ts"));
});

beforeEach(() => {
  compatibilityAudioClientId = 7;
  TestSocket.instances.length = 0;
  TestPeer.instances.length = 0;
  TestPeer.connectOnAnswer = true;
  AudioContextStub.processors.length = 0;
  AudioContextStub.instances.length = 0;
  AudioContextStub.prototype.decodeAudioData = async () => ({ duration: 1 });
  AudioContextStub.sources.length = 0;
  AudioContextStub.gains.length = 0;
  AudioContextStub.mediaSources.length = 0;
  AudioContextStub.destinations.length = 0;
  AudioDecoderStub.instances.length = 0;
  AudioDecoderStub.failConfigure = false;
  AudioEncoderStub.instances.length = 0;
  AudioSourceStub.failStart = false;
  RecorderStub.instances.length = 0;
  RecorderStub.failStart = false;
  audioElements.clear();
  replaceGlobal("RTCPeerConnection", TestPeer);
  replaceGlobal("window", Object.assign(new EventTarget(), {
    setTimeout(callback, ms) {
      const timer = setTimeout(() => { browserTimers.delete(timer); callback(); }, ms);
      browserTimers.add(timer);
      return timer;
    },
    clearTimeout(timer) { clearTimeout(timer); browserTimers.delete(timer); },
  }));
  replaceGlobal("document", Object.assign(new EventTarget(), {
    visibilityState: "visible",
    createElement: () => new TestAudioElement(),
    body: { append: element => audioElements.add(element) },
  }));
  replaceGlobal("WebSocket", TestSocket);
  replaceGlobal("location", { protocol: "https:", host: "gateway.example" });
  replaceGlobal("fetch", async () => ({ ok: true, json: async () => ({ ticket: "test-ticket" }) }));
  replaceGlobal("AudioContext", AudioContextStub);
  replaceGlobal("AudioWorkletNode", class {});
  replaceGlobal("AudioDecoder", AudioDecoderStub);
  replaceGlobal("AudioEncoder", undefined);
  replaceGlobal("AudioData", undefined);
  replaceGlobal("MediaRecorder", RecorderStub);
  const storage = new Map();
  replaceGlobal("localStorage", { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: key => storage.delete(key) });
  replaceGlobal("EncodedAudioChunk", class { constructor(init) { Object.assign(this, init); } });
  replaceGlobal("HTMLMediaElement", class {});
  testPlatform = undefined;
  replaceGlobal("navigator", {
    mediaDevices: {
      getDisplayMedia: async () => displayStream(),
      getUserMedia: async () => microphoneStream(),
      enumerateDevices: async () => [],
    },
    ...PLATFORM_SIGNALS.mobile,
  });
  voiceScope = effectScope();
  voice = voiceScope.run(() => useVoiceWebSocket(testPlatform ? { platform: testPlatform } : undefined));
});

afterEach(() => {
  voice?.stopMicrophoneTest();
  voice?.disconnect();
  voiceScope?.stop();
  for (const timer of browserTimers) clearTimeout(timer);
  browserTimers.clear();
});
after(async () => {
  await vite?.close();
  for (const [name, descriptor] of savedGlobals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
});

async function connect() {
  voice.connect("voice.example:9987", "", "Visitor");
  await nextTurn();
  const socket = TestSocket.instances.at(-1);
  assert.ok(socket, "join ticket should open a voice socket");
  return socket;
}

test("accelerated voice signaling connects directly to the configured relay gateway", async () => {
  globalThis.fetch = async url => {
    assert.equal(url, "/api/join-ticket", "the page and join-ticket API stay on the ingress gateway");
    return { ok: true, json: async () => ({ ticket: "relay-ticket", voiceEndpoint: "https://voice-de.example.com" }) };
  };
  voice.connect("voice.example:9987", "", "Visitor", "", "", false, "", true, "relay-de");
  await nextTurn();
  assert.equal(TestSocket.instances.at(-1)?.url, "wss://voice-de.example.com/ws/voice?ticket=relay-ticket");
  assert.equal(location.host, "gateway.example", "the browser address remains on the ingress gateway");
});

test("secure pages reject insecure remote voice gateway endpoints", async () => {
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ ticket: "relay-ticket", voiceEndpoint: "http://voice-de.example.com" }) });
  voice.connect("voice.example:9987", "", "Visitor", "", "", false, "", true, "relay-de");
  await nextTurn();
  assert.equal(TestSocket.instances.length, 0);
  assert.equal(voice.state.errorCode, "VOICE_GATEWAY_UNAVAILABLE");
});

test("directory snapshots keep member names, flags and identity-scoped volume in sync", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [{ id: 7, uid: "old-user", nickname: "Before" }] });
  voice.setVolume(7, 0.3);
  const memberList = voice.members;
  const channelList = voice.channels;
  socket.receive({ type: "channelList", channels: [{ id: "1", parentID: "0", name: "Lobby", members: [
    { id: 7, uid: "old-user", nickname: "Renamed", away: true, awayMessage: "Lunch", inputMuted: true, outputMuted: true, channelCommander: true },
    { id: 1, uid: "self", nickname: "Visitor" },
  ] }] });
  assert.equal(voice.members, memberList);
  assert.equal(voice.channels, channelList);
  assert.equal(voice.members.find(member => member.id === 7).nickname, "Renamed");
  assert.equal(voice.members.find(member => member.id === 7).awayMessage, "Lunch");
  assert.equal(voice.members.find(member => member.id === 7).inputMuted, true);
  assert.equal(voice.members.find(member => member.id === 1).isSelf, true);
  assert.equal(voice.volumes[7], 0.3);
  socket.receive({ type: "channelList", channels: [{ id: "1", parentID: "0", name: "Lobby", members: [
    { id: 7, uid: "replacement-user", nickname: "Replacement" },
  ] }] });
  assert.deepEqual(voice.members.map(member => member.id), [7]);
  assert.equal(voice.members[0].uid, "replacement-user");
  assert.equal(voice.members[0].away, undefined);
  assert.equal(voice.volumes[7] ?? 1, 1, "a reused numeric ID must not inherit the previous member's gain");
});

test("member-enter preserves status fields and updates an already listed member", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  socket.receive({ type: "memberEnter", id: 7, uid: "user", nickname: "Before", away: true,
    awayMessage: "Away", inputMuted: true, outputMuted: true, channelCommander: true });
  assert.equal(voice.members[0].awayMessage, "Away");
  assert.equal(voice.members[0].outputMuted, true);
  assert.equal(voice.members[0].channelCommander, true);
  socket.receive({ type: "channelList", channels: [{ id: "1", parentID: "0", name: "Lobby", members: [...voice.members] }] });
  socket.receive({ type: "memberEnter", id: 7, uid: "user", nickname: "After", away: false, inputMuted: false });
  assert.equal(voice.members.length, 1);
  assert.equal(voice.members[0].nickname, "After");
  assert.equal(voice.channels[0].members[0].nickname, "After");
  assert.equal(voice.channels[0].members[0].inputMuted, false);
});

test("member departure immediately removes every directory projection and per-ID state", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [{ id: 7, uid: "user", nickname: "Leaving" }] });
  socket.receive({ type: "channelList", channels: [{ id: "1", parentID: "0", name: "Lobby", members: [...voice.members] }] });
  socket.receive({ type: "whisperTargets", targetIds: [7], active: true });
  voice.setVolume(7, 0.5);
  socket.receive({ type: "memberLeave", id: 7 });
  assert.equal(voice.members.length, 0);
  assert.equal(voice.channels[0].members.length, 0);
  assert.equal(voice.volumes[7], undefined);
  assert.equal(voice.whisperTargetIds.has(7), false);
  assert.equal(voice.whisperActive.value, false);
});

test("omitted channel members preserve known data and avatars reject a different UID", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [{ id: 7, uid: "user", nickname: "Visitor" }] });
  socket.receive({ type: "channelList", channels: [{ id: "1", parentID: "0", name: "Lobby", members: [...voice.members] }] });
  socket.receive({ type: "channelList", channels: [{ id: "1", parentID: "0", name: "Renamed lobby" }] });
  assert.equal(voice.members.length, 1);
  assert.equal(voice.channels[0].members?.[0]?.nickname, "Visitor");
  socket.receive({ type: "memberAvatar", id: 7, uid: "other-user", avatar: "wrong" });
  assert.equal(voice.members[0].avatar, undefined);
  socket.receive({ type: "memberAvatar", id: 7, uid: "user", avatar: "correct" });
  assert.equal(voice.members[0].avatar, "correct");
  assert.equal(voice.channels[0].members[0].avatar, "correct");
});

test("directory refresh retains an incremental avatar only for the same identity", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [{ id: 7, uid: "user", nickname: "Visitor" }] });
  socket.receive({ type: "memberAvatar", id: 7, uid: "user", avatar: "correct" });
  const directory = (uid, avatar) => ({ type: "channelList", channels: [{
    id: "1", parentID: "0", name: "Lobby", members: [{
      id: 7, uid, nickname: "Renamed", ...(avatar === undefined ? {} : { avatar }),
    }],
  }] });
  socket.receive(directory("user"));
  assert.equal(voice.members[0].avatar, "correct");
  assert.equal(voice.channels[0].members[0].avatar, "correct");
  socket.receive(directory("user", "new"));
  assert.equal(voice.members[0].avatar, "new");
  socket.receive({ type: "memberAvatar", id: 7, uid: "user", avatar: "" });
  socket.receive(directory("user"));
  assert.equal(voice.members[0].avatar, undefined);
  socket.receive({ type: "memberAvatar", id: 7, uid: "user", avatar: "old" });
  socket.receive(directory("different-user"));
  assert.equal(voice.members[0].avatar, undefined);
  assert.equal(voice.channels[0].members[0].avatar, undefined);
});

test("explicit disconnect and replacement target clear all session history and notifications", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const history = voice.serverEvents;
  const pokes = voice.pokeNotifications;
  socket.receive({ type: "serverEvent", event: { id: "event", kind: "joined", message: "Old server", timestamp: 1 } });
  socket.receive({ type: "pokeReceived", invokerId: 7, invokerUid: "old-user", invokerName: "Old user", message: "Old poke" });
  voice.disconnect();
  assert.equal(history.length, 0);
  assert.equal(pokes.length, 0);
  await connect();
  assert.equal(voice.serverEvents, history);
  assert.equal(voice.pokeNotifications, pokes);
  assert.equal(pokes.length, 0);
});

test("channel entry and exit events feed transient channel activity only from live messages", async () => {
  const socket = await connect();
  socket.receive({
    type: "connected",
    tsClientId: 1,
    serverEventLog: [{ id: "history-1", kind: "channelEnter", message: "Historic entry", timestamp: 1 }],
  });
  assert.equal(voice.channelActivity.length, 0, "replayed history must not chime");
  socket.receive({ type: "serverEvent", event: { id: "event-1", kind: "channelEnter", message: "Into Lobby", timestamp: 2, cause: "connection" } });
  socket.receive({ type: "serverEvent", event: { id: "event-2", kind: "channelExit", message: "Out of Lobby", timestamp: 3, cause: "switch" } });
  socket.receive({ type: "serverEvent", event: { id: "event-3", kind: "joined", message: "Joined server", timestamp: 4 } });
  assert.deepEqual(voice.channelActivity.map(item => item.kind), ["channelEnter", "channelExit"]);
  assert.deepEqual(voice.channelActivity.map(item => item.cause), ["connection", "switch"]);
  voice.disconnect();
  assert.equal(voice.channelActivity.length, 0);
});

test("channel prompts map to the bundled TeamSpeak zh-CN sounds", () => {
  assert.equal(channelSoundUrl("channelEnter", "connection"), "/sounds/ts3-zh/channel-enter.wav");
  assert.equal(channelSoundUrl("channelEnter", "switch"), "/sounds/ts3-zh/channel-enter.wav");
  assert.equal(channelSoundUrl("channelEnter"), "/sounds/ts3-zh/channel-enter.wav");
  assert.equal(channelSoundUrl("channelExit", "connection"), "/sounds/ts3-zh/channel-disconnect.wav");
  assert.equal(channelSoundUrl("channelExit", "switch"), "/sounds/ts3-zh/channel-exit.wav");
  assert.equal(new Set(CHANNEL_SOUND_URLS).size, 3);
  for (const url of CHANNEL_SOUND_URLS) {
    assert.ok(existsSync(new URL(`../public${url}`, import.meta.url)), url);
  }
});

test("custom channel prompts override the bundled defaults per slot", async () => {
  const version = "a".repeat(64);
  const manifest = await loadChannelSoundManifest(async () => new Response(JSON.stringify({
    sounds: {
      "channel-enter": { url: `/api/channel-sounds/channel-enter?v=${version}` },
      "channel-exit": { url: "https://evil.example/exit.wav" },
      "../channel-disconnect": { url: `/api/channel-sounds/channel-disconnect?v=${version}` },
    },
  }), { status: 200, headers: { "content-type": "application/json" } }));
  assert.equal(channelSoundUrlFor("channel-enter", manifest), `/api/channel-sounds/channel-enter?v=${version}`);
  assert.equal(channelSoundUrlFor("channel-exit", manifest), "/sounds/ts3-zh/channel-exit.wav");
  assert.equal(channelSoundUrlFor("channel-disconnect", manifest), "/sounds/ts3-zh/channel-disconnect.wav");
  assert.equal(Object.keys(manifest.sounds).length, 1);
});

test("channel prompt manifest can select the bundled English defaults", async () => {
  const manifest = await loadChannelSoundManifest(async () => new Response(JSON.stringify({
    defaultLanguage: "en",
    sounds: {
      "channel-enter": { url: "/sounds/ts3-en/channel-enter.wav" },
      "channel-exit": { url: "/sounds/ts3-en/channel-exit.wav" },
      "channel-disconnect": { url: "https://evil.example/disconnect.wav" },
    },
  }), { status: 200, headers: { "content-type": "application/json" } }));
  assert.equal(channelSoundUrlFor("channel-enter", manifest), "/sounds/ts3-en/channel-enter.wav");
  assert.equal(channelSoundUrlFor("channel-exit", manifest), "/sounds/ts3-en/channel-exit.wav");
  assert.equal(channelSoundUrlFor("channel-disconnect", manifest), "/sounds/ts3-en/channel-disconnect.wav");
  assert.equal(Object.keys(manifest.sounds).length, 2);
});

test("channel prompt manifest failures keep every default", async () => {
  assert.deepEqual(await loadChannelSoundManifest(async () => new Response("", { status: 503 })), { defaultLanguage: "zh", sounds: {} });
  assert.deepEqual(await loadChannelSoundManifest(async () => { throw new Error("offline"); }), { defaultLanguage: "zh", sounds: {} });
  assert.deepEqual(await loadChannelSoundManifest(async () => new Response("{}", { status: 200 })), { defaultLanguage: "zh", sounds: {} });
});

// The notification master switch is the single door for every non-voice prompt.
test("the notification master switch cancels channel prompts before any fetch or source", async () => {
  const requests = [];
  replaceGlobal("fetch", async url => { requests.push(String(url)); throw new Error("offline"); });
  voice.setNotificationVolume(0.8);
  assert.equal(voice.notificationSoundsEnabled.value, true, "prompts stay on unless the profile says otherwise");

  voice.setNotificationSoundsEnabled(false);
  voice.playNotification("channelEnter", "switch");
  await nextTurn();
  assert.deepEqual(requests, [], "a client with prompts off must not fetch a prompt buffer");
  assert.equal(AudioContextStub.sources.length, 0, "and must not allocate a prompt source");

  voice.setNotificationSoundsEnabled(true);
  voice.playNotification("channelEnter", "switch");
  await nextTurn();
  assert.ok(requests.some(url => url.includes("channel-enter")), "the prompt loads again once the switch is back on");
});

test("an undecodable upload falls back to the instance's chosen language", async () => {
  const requests = [];
  const custom = `/api/channel-sounds/channel-enter?v=${"a".repeat(64)}`;
  AudioContextStub.prototype.decodeAudioData = async data => {
    if (new Uint8Array(data)[0] === 1) throw new Error("Unsupported custom codec");
    return { duration: 1 };
  };
  globalThis.fetch = async url => {
    requests.push(url);
    if (url === "/api/channel-sounds") {
      return new Response(JSON.stringify({ defaultLanguage: "en", sounds: { "channel-enter": { url: custom } } }));
    }
    return new Response(new Uint8Array([url === custom ? 1 : 2]));
  };
  voice.preloadChannelSounds();
  await nextTurn();
  voice.playNotification("channelEnter");
  await nextTurn();
  assert.ok(requests.includes(custom));
  assert.ok(requests.includes("/sounds/ts3-en/channel-enter.wav"));
  assert.ok(!requests.includes("/sounds/ts3-zh/channel-enter.wav"));
});

test("speaker mute stops a playing channel prompt", async () => {
  globalThis.fetch = async () => new Response(new Uint8Array([1]));
  voice.playNotification("channelEnter");
  await nextTurn();
  const prompt = AudioContextStub.sources.at(-1);
  assert.ok(prompt && "startedAt" in prompt);
  voice.toggleOutputMute();
  assert.equal(prompt.stopped, 1);
});

test("the notification master switch keeps the volume across toggles", async () => {
  voice.setNotificationVolume(0.35);
  voice.setNotificationSoundsEnabled(false);
  assert.equal(voice.notificationVolume.value, 0.35, "switching prompts off must not zero the level");
  assert.equal(voice.notificationSoundsEnabled.value, false);
  voice.setNotificationSoundsEnabled(true);
  assert.equal(voice.notificationVolume.value, 0.35, "switching back on restores the same level, not a fixed default");
});

test("the notification master switch leaves voice capture and accompaniment alone", async () => {
  const { peer } = await connectWebRtc();
  const processed = peer.sender.track;
  voice.setNotificationSoundsEnabled(false);
  assert.equal(peer.sender.track, processed, "the processing track keeps feeding the call");
  assert.equal(voice.outputMuted.value, false);
  assert.equal(voice.outputVolume.value, 1);
  const source = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = async () => source;
  await voice.startAccompaniment();
  assert.equal(voice.accompanimentActive.value, true, "accompaniment is not a notification");
  await voice.stopAccompaniment();
});

test("a recovered session replaces its directory even when the gateway omits members", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [{ id: 7, uid: "old-user", nickname: "Previous" }] });
  socket.receive({ type: "channelList", channels: [{ id: "1", parentID: "0", name: "Lobby", members: [...voice.members] }] });
  socket.receive({ type: "chatMessage", invokerId: 7, invokerName: "Previous", message: "Keep room history", scope: "channel" });
  socket.receive({ type: "disconnected", recoverable: true });
  assert.equal(voice.chatMessages.length, 1);
  socket.receive({ type: "connected", tsClientId: 2 });
  assert.equal(voice.members.length, 0);
  assert.equal(voice.channels.length, 0);
  assert.equal(voice.chatMessages.length, 1, "same-socket recovery may retain historical messages");
});

function chatView(t, overrides = {}) {
  const scope = effectScope();
  t.after(() => scope.stop());
  return scope.run(() => useWebClientChat({
    messages: voice.chatMessages, members: voice.members,
    currentChannel: ref({ id: "1", parentID: "0", name: "Lobby" }), currentChannelName: ref("Lobby"),
    selectedChannelId: ref("1"), clientId: computed(() => voice.state.tsClientId),
    connected: computed(() => voice.state.connected), sessionEpoch: voice.sessionEpoch, serverKey: ref("example.test:9987"),
    memberConversationKey: id => voice.memberConversationKey(id),
    isMobileViewport: ref(false), mobileSection: ref("chat"), closeMemberMenu() {}, notifyPrivateMessage() {},
    sendTextMessage: voice.sendTextMessage, sendServerMessage: voice.sendServerMessage, sendPrivateMessage: voice.sendPrivateMessage,
    t: key => key, ...overrides,
  }));
}

function chatScroller(chat) {
  const calls = [];
  chat.listElement.value = {
    scrollHeight: 1200, clientHeight: 400, scrollTop: 800,
    scrollTo(options) { calls.push(options); this.scrollTop = this.scrollHeight - this.clientHeight; },
  };
  return calls;
}

test("incoming chat preserves history reading and follows again when the reader returns to the bottom", async t => {
  const chat = chatView(t);
  const calls = chatScroller(chat);
  chat.listElement.value.scrollTop = 100;
  chat.onScroll();
  voice.chatMessages.push({ id: "incoming-1", scope: "channel", message: "Hello", timestamp: 1 });
  await nextTick();
  await nextTick();
  assert.equal(calls.length, 0);
  chat.scrollIfFollowing(); // Keyboard resizing must also preserve the reading position.
  await nextTick();
  assert.equal(calls.length, 0);
  chat.listElement.value.scrollTop = 800;
  chat.onScroll();
  voice.chatMessages.push({ id: "incoming-2", scope: "channel", message: "Latest", timestamp: 2 });
  await nextTick();
  await nextTick();
  assert.deepEqual(calls, [{ top: 1200, behavior: "auto" }]);
});

test("own messages and conversation switches reveal the latest message, unrelated chat does not move the list", async t => {
  const chat = chatView(t);
  const calls = chatScroller(chat);
  chat.listElement.value.scrollTop = 100;
  chat.onScroll();
  voice.chatMessages.push({ id: "elsewhere", scope: "server", message: "Other conversation", timestamp: 1 });
  await nextTick();
  await nextTick();
  assert.equal(calls.length, 0);
  voice.chatMessages.push({ id: "own", scope: "channel", message: "Sent", timestamp: 2, isSelf: true });
  await nextTick();
  await nextTick();
  assert.equal(calls.length, 1);
  chat.listElement.value.scrollTop = 100;
  chat.onScroll();
  chat.tab.value = "server";
  await nextTick();
  await nextTick();
  assert.ok(calls.length > 1);
  assert.equal(chat.listElement.value.scrollTop, 800);
});

test("chat history stays scoped to its channel, server, or private conversation", async t => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [{ id: 7, uid: "alice", nickname: "Alice" }] });
  const chat = chatView(t, { currentChannel: ref(undefined) });
  voice.chatMessages.push(
    { id: "history-channel-current", scope: "channel", targetId: "1", invokerName: "Alice", message: "Current room", timestamp: 1, isHistory: true },
    { id: "history-channel-other", scope: "channel", targetId: "2", invokerName: "Alice", message: "Other room", timestamp: 2, isHistory: true },
    { id: "history-channel-legacy", scope: "channel", invokerName: "Alice", message: "Legacy room message", timestamp: 3, isHistory: true },
    { id: "history-server", scope: "server", invokerName: "Alice", message: "Server message", timestamp: 4, isHistory: true },
    { id: "history-private", scope: "private", conversationId: "7", conversationKey: "uid:alice", conversationName: "Alice", invokerName: "Alice", message: "Private message", timestamp: 5, isHistory: true },
  );

  assert.deepEqual(chat.visibleMessages.value.map(message => message.id), ["history-channel-current", "history-channel-legacy"]);
  chat.tab.value = "server";
  assert.deepEqual(chat.visibleMessages.value.map(message => message.id), ["history-server"]);
  chat.openPrivateChat(7);
  assert.deepEqual(chat.visibleMessages.value.map(message => message.id), ["history-private"]);
  assert.equal(chat.conversations.value[0].name, "Alice");
});

test("opening a first private chat creates its tab and expands a collapsed chat panel", async t => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [{ id: 7, uid: "alice", nickname: "Alice" }] });
  const chat = chatView(t);
  chat.togglePanel();
  assert.equal(chat.panelOpen.value, false);

  chat.openPrivateChat(7);
  assert.equal(chat.tab.value, "private");
  assert.equal(chat.panelOpen.value, true);
  assert.deepEqual(chat.conversations.value.map(conversation => conversation.name), ["Alice"]);
  assert.equal(chat.visibleMessages.value.length, 0, "a new conversation still renders its empty state");
});

test("hidden mobile chat defers scrolling until shown and ignores zero-height scroll events", async t => {
  const section = ref("voice");
  const chat = chatView(t, { isMobileViewport: ref(true), mobileSection: section });
  const calls = chatScroller(chat);
  chat.listElement.value.clientHeight = 0;
  chat.onScroll();
  voice.chatMessages.push({ id: "mobile", scope: "channel", message: "Hello", timestamp: 1 });
  await nextTick();
  await nextTick();
  assert.equal(calls.length, 0);
  chat.listElement.value.clientHeight = 400;
  section.value = "chat";
  await nextTick();
  await nextTick();
  assert.equal(calls.length, 1);
});

test("chat cannot create a local success while disconnected or recovering", async () => {
  await assert.rejects(async () => voice.sendServerMessage("Offline"));
  assert.equal(voice.chatMessages.length, 0);
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  socket.receive({ type: "reconnecting", attempt: 1 });
  await assert.rejects(async () => voice.sendTextMessage("Recovering", "1"));
  assert.equal(socket.messages.some(message => message.type === "sendTextMessage"), false);
  assert.equal(voice.chatMessages.length, 0);
});

test("chat waits for acknowledgement and keeps server rejection out of successful history", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const sent = voice.sendServerMessage(" Hello ");
  assert.equal(voice.chatMessages.length, 0);
  const command = socket.messages.at(-1);
  assert.ok(command.requestId);
  socket.receive({ type: "chatMessage", invokerId: 1, message: "Hello", scope: "server" });
  socket.receive({ type: "commandCompleted", requestId: command.requestId });
  await sent;
  assert.equal(voice.chatMessages.length, 1);
  assert.equal(voice.chatMessages[0].message, "Hello");
  const rejected = voice.sendServerMessage("Refused");
  const rejection = assert.rejects(rejected, error => error.code === "PERMISSION_DENIED");
  socket.receive({ type: "error", requestId: socket.messages.at(-1).requestId, error: { code: "PERMISSION_DENIED", message: "Refused" } });
  await rejection;
  assert.equal(voice.chatMessages.length, 1);
});

test("acknowledgement queued immediately before replacement cannot append into the new room", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const sent = voice.sendServerMessage("Old room");
  const rejected = assert.rejects(sent);
  socket.receive({ type: "commandCompleted", requestId: socket.messages.at(-1).requestId });
  voice.disconnect();
  await rejected;
  assert.equal(voice.chatMessages.length, 0);
});

test("chat submission keeps rejected drafts, coalesces clicks and preserves newer typing", async t => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  let pending = deferred(), calls = 0;
  const chat = chatView(t, { sendTextMessage: () => { calls++; return pending.promise; } });
  chat.messageDraft.value = "Keep this";
  const first = chat.submitMessage();
  const duplicate = chat.submitMessage();
  assert.equal(calls, 1);
  pending.reject(new Error("Rejected"));
  await Promise.all([first, duplicate]);
  assert.equal(chat.messageDraft.value, "Keep this");
  assert.equal(chat.sendError.value, "chatSendFailed");
  pending = deferred();
  const next = chat.submitMessage();
  chat.messageDraft.value = "New typing";
  pending.resolve();
  await next;
  assert.equal(chat.messageDraft.value, "New typing");
  pending = deferred();
  const final = chat.submitMessage();
  pending.resolve();
  await final;
  assert.equal(chat.messageDraft.value, "");
});

test("changing servers resets private selection and draft before another member reuses the ID", async t => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [{ id: 7, uid: "old", nickname: "Old" }] });
  const chat = chatView(t);
  chat.openPrivateChat(7);
  chat.messageDraft.value = "Old private draft";
  voice.connect("different.example:9987", "", "Visitor");
  await nextTurn();
  TestSocket.instances.at(-1).receive({ type: "connected", tsClientId: 1, members: [{ id: 7, uid: "new", nickname: "New" }] });
  await nextTick();
  assert.equal(chat.privateClientId.value, 0);
  assert.equal(chat.tab.value, "channel");
  assert.equal(chat.messageDraft.value, "");
});

test("private history and selection do not follow a reused client ID", async t => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [{ id: 7, uid: "old", nickname: "Old" }] });
  const chat = chatView(t);
  socket.receive({ type: "chatMessage", scope: "private", invokerId: 7, senderUid: "old", invokerName: "Old", message: "Old private message" });
  chat.openPrivateChat(7);
  chat.messageDraft.value = "For old user";
  socket.receive({ type: "memberLeave", id: 7 });
  socket.receive({ type: "memberEnter", id: 7, uid: "new", nickname: "New" });
  await nextTick();
  await chat.submitMessage();
  assert.equal(socket.messages.some(message => message.type === "sendPrivateMessage"), false);
  assert.equal(chat.messageDraft.value, "For old user");
  assert.equal(chat.conversations.value[0].name, "Old");
  chat.openPrivateChat(7);
  assert.equal(chat.visibleMessages.value.length, 0, "the new member does not inherit the old member's private history");
});

test("a retired chat submission cannot clear or report errors in the next session", async t => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const pending = deferred();
  const chat = chatView(t, { sendTextMessage: () => pending.promise });
  chat.messageDraft.value = "Same text";
  const submitting = chat.submitMessage();
  voice.disconnect();
  await nextTick();
  chat.messageDraft.value = "Same text";
  pending.resolve();
  await submitting;
  assert.equal(chat.messageDraft.value, "Same text");
  assert.equal(chat.sendError.value, "");
});

test("private sends carry the recipient UID and confirmed history keeps the recipient name", async t => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [{ id: 7, uid: "recipient", nickname: "Alice" }] });
  const chat = chatView(t);
  chat.openPrivateChat(7);
  chat.messageDraft.value = "Private";
  const sent = chat.submitMessage();
  const command = socket.messages.at(-1);
  assert.equal(command.payload.clientUid, "recipient");
  socket.receive({ type: "commandCompleted", requestId: command.requestId });
  await sent;
  socket.receive({ type: "memberLeave", id: 7 });
  assert.equal(chat.conversations.value[0].name, "Alice");
  assert.equal(chat.visibleMessages.value[0].message, "Private");
  assert.equal(chat.messageDraft.value, "");
});

test("legacy members without UIDs get fresh private scopes after departure and recovery", async t => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [{ id: 7, nickname: "Legacy" }] });
  const chat = chatView(t);
  chat.openPrivateChat(7);
  const before = chat.privateConversationKey.value;
  assert.equal(before, voice.memberConversationKey(7));
  socket.receive({ type: "chatMessage", scope: "private", invokerId: 7, invokerName: "Legacy", message: "Old" });
  assert.equal(chat.visibleMessages.value.length, 1);
  socket.receive({ type: "memberLeave", id: 7 });
  socket.receive({ type: "memberEnter", id: 7, nickname: "Another" });
  chat.openPrivateChat(7);
  assert.notEqual(chat.privateConversationKey.value, before);
  assert.equal(chat.visibleMessages.value.length, 0);
  const second = chat.privateConversationKey.value;
  socket.receive({ type: "disconnected", recoverable: true });
  socket.receive({ type: "connected", tsClientId: 2, members: [{ id: 7, nickname: "Recovered" }] });
  assert.notEqual(voice.memberConversationKey(7), second);
  assert.equal(chat.canSend.value, false);
});

test("leaving the chat scope retires pending feedback and manual submission", async t => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const pending = deferred();
  let calls = 0;
  const scope = effectScope();
  const chat = scope.run(() => chatView({ after: cleanup => t.after(cleanup) }, { sendTextMessage: () => { calls++; return pending.promise; } }));
  chat.messageDraft.value = "Keep";
  const sent = chat.submitMessage();
  scope.stop();
  pending.reject(new Error("Late rejection"));
  await sent;
  await chat.submitMessage();
  assert.equal(calls, 1);
  assert.equal(chat.messageDraft.value, "Keep");
  assert.equal(chat.sendError.value, "");
});

test("chat feedback is translated in all five languages", () => {
  for (const key of ["chatSending", "chatSendFailed", "chatNotConnected", "chatTargetUnavailable", "chatChannelChanged"]) {
    const values = ["zh", "en", "de", "ru", "ja"].map(language => webClientTranslations[language][key]);
    assert.ok(values.every(value => typeof value === "string" && value.length > 0));
    assert.equal(new Set(values).size, 5);
  }
});

test("returning to a pending conversation cannot submit it twice", async t => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  let calls = 0;
  const pending = deferred();
  const chat = chatView(t, { sendTextMessage: () => { calls++; return pending.promise; } });
  chat.messageDraft.value = "In flight";
  const sending = chat.submitMessage();
  chat.tab.value = "server";
  chat.messageDraft.value = "Server draft";
  chat.tab.value = "channel";
  const duplicate = chat.submitMessage();
  assert.equal(calls, 1);
  chat.tab.value = "server";
  pending.resolve();
  await Promise.all([sending, duplicate]);
  assert.equal(chat.messageDraft.value, "Server draft");
  chat.tab.value = "channel";
  assert.equal(chat.messageDraft.value, "", "acknowledgement clears only the submitted conversation's unchanged draft");
});

test("an unidentified private sender cannot become a later member with the same numeric ID", async t => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const chat = chatView(t);
  socket.receive({ type: "chatMessage", scope: "private", invokerId: 7, invokerName: "Unknown old sender", message: "Old" });
  socket.receive({ type: "memberEnter", id: 7, nickname: "New legacy member" });
  chat.openPrivateChat(7);
  assert.equal(chat.visibleMessages.value.length, 0);
  assert.equal(chat.conversations.value[0].name, "Unknown old sender");
});

function channelView(t, channels, selectedChannelId = ref("")) {
  const scope = effectScope();
  t.after(() => scope.stop());
  return scope.run(() => useWebClientChannels({ channels, members: [], clientId: ref(1), selectedChannelId,
    channelName: ref(""), memberQuery: ref(""), whisperTargetIds: new Set(), t: key => key }));
}

test("current channel and member cards follow confirmed membership, including external moves", async t => {
  const socket = await connect();
  const self = { id: 1, uid: "self", nickname: "Self" };
  const peer = { id: 2, uid: "peer", nickname: "Peer" };
  socket.receive({ type: "connected", tsClientId: 1, members: [self, peer] });
  const directory = (selfChannelId) => ({ type: "channelList", channels: [
    { id: "1", parentID: "0", name: "Lobby", members: selfChannelId === "1" ? [self] : [] },
    { id: "2", parentID: "0", name: "Room", members: selfChannelId === "2" ? [self, peer] : [peer] },
  ] });
  socket.receive(directory("1"));
  const selection = ref("1");
  const view = channelView(t, voice.channels, selection);
  selection.value = "2";
  assert.equal(view.currentChannel.value.id, "1");
  assert.deepEqual(view.currentMembers.value.map(member => member.id), [1]);
  socket.receive({ type: "channelSwitched", channelId: "2" });
  assert.equal(view.currentChannelName.value, "Lobby", "the stage waits for confirmed directory membership");
  socket.receive(directory("2"));
  assert.equal(view.currentChannelName.value, "Room");
  assert.deepEqual(view.currentMembers.value.map(member => member.id), [1, 2]);
  socket.receive(directory("1"));
  assert.equal(view.currentChannel.value.id, "1", "an external move overrides the earlier selection");
});

test("cyclic, orphaned and duplicate channel entries produce a finite unique tree", t => {
  const view = channelView(t, [
    { id: "1", parentID: "1", name: "Self cycle" },
    { id: "2", parentID: "3", name: "Cycle A" }, { id: "3", parentID: "2", name: "Cycle B" },
    { id: "4", parentID: "99", name: "Orphan" }, { id: "4", parentID: "0", name: "Duplicate" },
  ]);
  assert.equal(view.channelTree.value.length, 4);
  assert.equal(new Set(view.channelTree.value.map(channel => channel.id)).size, 4);
  assert.equal(view.channelTree.value.find(channel => channel.id === "4").name, "Orphan");
  assert.ok(view.channelTree.value.every(channel => channel.depth >= 0 && channel.depth <= 1));
});

test("channel traversal preserves sibling predecessors and handles a deep directory without recursion", t => {
  const normal = channelView(t, [
    { id: "3", parentID: "0", order: "2", name: "Third" }, { id: "2", parentID: "0", order: "1", name: "Second" },
    { id: "1", parentID: "0", order: "0", name: "First" }, { id: "4", parentID: "1", name: "Child" },
  ]);
  assert.deepEqual(normal.channelTree.value.map(channel => [channel.id, channel.depth]), [["1", 0], ["4", 1], ["2", 0], ["3", 0]]);
  const deep = channelView(t, Array.from({ length: 5_000 }, (_, index) => ({ id: String(index + 1), parentID: String(index), name: "Deep" })).reverse());
  assert.equal(deep.channelTree.value.length, 5_000);
  assert.equal(deep.channelTree.value.at(-1).depth, 4_999);
});

async function connectWebRtc({ negotiateOnly = false } = {}) {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  await nextTurn();
  assert.ok(socket.messages.some(message => message.type === "webrtcOffer"));
  if (!negotiateOnly) {
    socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "connected-answer" } } });
    await nextTurn();
  }
  return { socket, peer: TestPeer.instances.at(-1) };
}

test("plain HTML batches chat, bounds retained rows and cancels queued writes on server switch", async () => {
  const { createVoiceSessionState } = await vite.ssrLoadModule("/src/voice/session-state.ts");
  let updates = 0;
  const session = createVoiceSessionState({
    compact: true, selfId: () => 1, onMembersChanged() {}, onMemberRemoved() {},
    onChatFlushed() { updates++; },
  });
  const receive = message => session.receive({ type: "chatMessage", invokerId: 2, invokerName: "Guest", scope: "channel", message });
  for (let i = 0; i < 1000; i++) receive(String(i));
  await nextTurn();
  assert.equal(updates, 1);
  assert.equal(session.chatMessages.length, 50);
  assert.equal(session.chatMessages[0].message, "950");
  receive("discard me");
  session.reset();
  await nextTurn();
  assert.equal(updates, 1);
  assert.equal(session.chatMessages.length, 0);
  receive("new session");
  await nextTurn();
  assert.deepEqual(session.chatMessages.map(m => m.message), ["new session"]);
  assert.equal(updates, 2);
});

async function plainAudio() {
  navigator.language = "en";
  const elements = new Map();
  document.documentElement = {};
  document.querySelectorAll = () => [];
  document.getElementById = id => {
    if (!elements.has(id)) elements.set(id, new TestAudioElement());
    return elements.get(id);
  };
  const { createAudio } = await vite.ssrLoadModule("/src/plain/audio.ts");
  return createAudio(() => {}, () => {});
}

test("plain HTML reuses a single muted microphone across peer replacement and releases it on exit", async t => {
  const audio = await plainAudio();
  const captures = [];
  navigator.mediaDevices.getUserMedia = async () => {
    const stream = microphoneStream();
    captures.push(stream);
    return stream;
  };
  const socket = new TestSocket("test");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    audio.preferences(true);
    audio.connect(socket, { type: "connected" });
    await nextTurn();
    for (let i = 0; i < 3; i++) {
      const offer = socket.messages.at(-1);
      assert.equal(offer.type, "webrtcOffer");
      audio.handle({ type: "webrtcAnswer", requestId: offer.requestId, payload: { sdp: { type: "answer", sdp: "answer" } } });
      await nextTurn();
      const peer = TestPeer.instances[i];
      assert.equal(peer.sender.track, captures[0].track);
      assert.equal(peer.sender.track.enabled, false);
      assert.equal(captures.length, 1);
      if (i === 2) break;
      peer.connectionState = "disconnected";
      peer.onconnectionstatechange();
      t.mock.timers.tick(5_000);
      await nextTurn();
      assert.equal(peer.connectionState, "closed");
    }
    document.getElementById("mic").onclick();
    assert.equal(captures[0].track.enabled, true);
  } finally {
    audio.stop();
  }
  assert.equal(captures[0].track.stopped, 1);
  assert.equal(captures[0].track.onended, null);
});

test("plain HTML retries an ended microphone and discards a late permission result after exit", async () => {
  const audio = await plainAudio();
  const first = microphoneStream();
  const late = microphoneStream();
  const request = deferred();
  navigator.mediaDevices.getUserMedia = async () => first;
  audio.connect(new TestSocket("test"), { type: "connected" });
  await nextTurn();
  first.track.readyState = "ended";
  first.track.onended();
  assert.equal(TestPeer.instances[0].connectionState, "closed");
  navigator.mediaDevices.getUserMedia = () => request.promise;
  document.getElementById("mic").onclick();
  audio.stop();
  request.resolve(late);
  await nextTurn();
  assert.equal(late.track.stopped, 1);
  assert.equal(TestPeer.instances.length, 1);
});

test("plain HTML cancels pending capture when negotiation fails before permission resolves", async () => {
  const audio = await plainAudio();
  const request = deferred();
  const late = microphoneStream();
  navigator.mediaDevices.getUserMedia = () => request.promise;
  audio.connect(new TestSocket("test"), { type: "connected" });
  audio.handle({ type: "webrtcError", code: "WEBRTC_DISABLED" });
  request.resolve(late);
  await nextTurn();
  assert.equal(late.track.stopped, 1);
  assert.equal(TestPeer.instances.length, 0);
  audio.stop();
});

test("Lite sends the PC microphone directly, honors mute and releases the native track", async () => {
  createVoiceWithPlatform("desktop", { minimalAudio: true, compactSession: true });
  const stream = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => stream;
  const { peer } = await connectWebRtc();
  assert.equal(peer.sender.track, stream.track);
  assert.equal(voice.noiseSuppressionMode.value, "browser");
  assert.equal(voice.notificationSoundsEnabled.value, false);
  assert.equal(AudioContextStub.instances.length, 0);
  voice.setMicrophoneMuted(true);
  assert.equal(stream.track.enabled, false);
  voice.setMicrophoneMuted(false);
  assert.equal(stream.track.enabled, true);
  voice.disconnect();
  assert.equal(stream.track.stopped, 1);
  assert.equal(peer.connectionState, "closed");
  assert.equal(voice.sessionTrace.snapshot().length, 0);
});

test("Lite starts compatibility audio only on WebRTC failure, with one microphone acquisition", async () => {
  createVoiceWithPlatform("desktop", { minimalAudio: true });
  const stream = microphoneStream();
  let requests = 0;
  navigator.mediaDevices.getUserMedia = async () => { requests++; return stream; };
  const { peer, socket } = await connectWebRtc();
  peer.connectionState = "failed";
  peer.onconnectionstatechange();
  await nextTurn();
  assertCompatibilityAudio(socket);
  assert.equal(requests, 1);
  voice.disconnect();
  assert.equal(stream.track.stopped, 1);
});

test("Lite bounds received and sent messages, drafts and unused event data across sessions", async t => {
  createVoiceWithPlatform("desktop", { compactSession: true, minimalAudio: true });
  const { socket } = await connectWebRtc();
  const currentChannel = ref({ id: "1", parentID: "0", name: "Lobby" });
  const chat = chatView(t, { ephemeral: true, currentChannel });
  socket.receive({ type: "channelList", channels: [{ ...currentChannel.value, members: [
    { id: 1, nickname: "Me" }, { id: 2, nickname: "Other", avatar: "data:image/png;base64,AAAA" },
  ] }] });
  assert.equal(voice.members.length, 2);
  assert.equal(voice.members[1].avatar, undefined);
  for (let i = 0; i < 1000; i++) {
    socket.receive({ type: "chatMessage", invokerId: 2, invokerName: "Other", message: String(i), scope: "channel" });
    socket.receive({ type: "serverEvent", event: { kind: "channelEnter", message: String(i), timestamp: i + 1 } });
    socket.receive({ type: "pokeReceived", invokerId: 2, invokerName: "Other", message: "Ping" });
  }
  const sent = voice.sendServerMessage("last");
  socket.receive({ type: "commandCompleted", requestId: socket.messages.at(-1).requestId });
  await sent;
  assert.equal(voice.chatMessages.length, 50);
  assert.equal(voice.chatMessages[0].message, "951");
  assert.equal(voice.chatMessages.at(-1).message, "last");
  assert.equal(voice.serverEvents.length + voice.pokeNotifications.length + voice.channelActivity.length, 0);
  for (let i = 1; i < 30; i++) {
    chat.messageDraft.value = "draft " + i;
    currentChannel.value = { ...currentChannel.value, id: String(i + 1) };
  }
  currentChannel.value = { ...currentChannel.value, id: "29" };
  assert.equal(chat.messageDraft.value, "draft 29");
  currentChannel.value = { ...currentChannel.value, id: "1" };
  assert.equal(chat.messageDraft.value, "");
  voice.disconnect();
  assert.equal(voice.chatMessages.length + voice.members.length + voice.channels.length, 0);
});

test("background calls automatically send the existing raw mic and preserve mute", async () => {
  const stream = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => stream;
  assert.equal(voice.setBackgroundCallEnabled, undefined);
  document.visibilityState = "hidden";
  const { peer, socket } = await connectWebRtc();
  assert.equal(voice.backgroundCallActive.value, true);
  assert.equal(peer.sender.track, stream.track);
  assert.ok(AudioContextStub.instances.length > 0, "retain the foreground processing graph for restoration");
  assert.equal(voice.microphoneProcessing.engine, "browser");
  voice.setMicrophoneMuted(true);
  assert.equal(stream.track.enabled, false);
  assert.ok(socket.messages.some(m => m.type === "setMicrophoneMuted" && m.payload.muted));
  voice.setMicrophoneMuted(false);
  assert.equal(stream.track.enabled, true);
  await assert.rejects(voice.startAccompaniment(), /unavailable/);
  assert.equal(voice.accompanimentErrorCode.value, "backgroundMode");
  voice.disconnect();
  assert.equal(stream.track.readyState, "ended");
  assert.equal(peer.connectionState, "closed");
  assert.equal(voice.backgroundCallActive.value, false);
});

test("native capture selects play-and-record before permission and announces capture after permission", async () => {
  const permission = deferred();
  const intents = [];
  navigator.audioSession = { type: "auto" };
  navigator.mediaSession = { metadata: null, playbackState: "none", setActionHandler() {},
    setMicrophoneActive(value) { intents.push(value); } };
  navigator.mediaDevices.getUserMedia = () => {
    assert.equal(navigator.audioSession.type, "play-and-record");
    return permission.promise;
  };
  document.visibilityState = "hidden";
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  await nextTurn();
  assert.ok(!intents.includes(true), "do not announce a microphone that is still waiting on permission");
  permission.resolve(microphoneStream());
  await nextTurn();
  assert.ok(intents.includes(true), "successful acquisition must synchronize the OS microphone state");
});

test("native background snapshots preserve mute and report real uplink counters", async () => {
  document.visibilityState = "hidden";
  const { peer } = await connectWebRtc();
  peer.getStats = async () => new Map([
    ["audio", { type: "outbound-rtp", kind: "audio", packetsSent: 123, bytesSent: 4567 }],
    ["source", { type: "media-source", kind: "audio", audioLevel: 0.003, totalAudioEnergy: 0.0004, totalSamplesDuration: 3 }],
  ]);
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  let trace = voice.sessionTrace.snapshot();
  assert.ok(trace.some(event => event.event === "call.capture" && event.data.visibility === "hidden" && event.data.enabled));
  assert.ok(trace.some(event => event.event === "call.uplink" && event.data.packets === 123));
  assert.ok(trace.some(event => event.event === "call.uplink" && event.data.levelPermille === 3 && event.data.energyMicro === 400));
  assert.equal(voice.microphoneMuted.value, false);
  voice.setMicrophoneMuted(true);
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(voice.microphoneMuted.value, true);
  assert.equal(voice.microphoneMuted.value, true, "visibility recovery cannot unmute the user");
  assert.ok(AudioContextStub.gains.some(node => node.gain.value === 0));
});

test("background lifecycle evidence survives a five-minute screen-off interval within a bounded trace", t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 9).getTime() });
  voice.sessionTrace.record("call.capture", { visibility: "hidden", track: "live" });
  voice.sessionTrace.record("audio.sample", { uplinkPackets: 100 });
  t.mock.timers.tick(5 * 60_000);
  voice.sessionTrace.record("call.capture", { visibility: "visible", track: "live" });
  let trace = voice.sessionTrace.snapshot();
  assert.ok(trace.some(event => event.event === "call.capture" && event.data.visibility === "hidden"));
  assert.ok(!trace.some(event => event.event === "audio.sample"));
  for (let index = 0; index < 300; index++) voice.sessionTrace.record("audio.sample", { uplinkPackets: index });
  trace = voice.sessionTrace.snapshot();
  assert.ok(trace.length <= 240);
  assert.ok(trace.some(event => event.event === "call.capture" && event.data.visibility === "hidden"));
});

test("calls automatically exchange processed and native input on one live peer", async () => {
  const stream = microphoneStream();
  let requests = 0;
  navigator.mediaDevices.getUserMedia = async () => { requests++; return stream; };
  const { peer } = await connectWebRtc();
  const processed = peer.sender.track;
  assert.notEqual(processed, stream.track);
  assert.equal(voice.backgroundCallAvailable.value, true);
  assert.equal(voice.backgroundCallActive.value, false);
  voice.setInputVolume(0.35);
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(peer.sender.track, stream.track);
  assert.equal(voice.backgroundCallActive.value, true);
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(peer.sender.track, processed);
  assert.equal(voice.backgroundCallActive.value, false);
  assert.equal(voice.inputVolume.value, 0.35);
  assert.equal(requests, 1, "visibility changes must not request another microphone");
  assert.equal(TestPeer.instances.length, 1, "no renegotiation or replacement peer");
  assert.equal(stream.track.readyState, "live");
});

test("native input at zero gain stays silent and scope disposal releases the microphone", async () => {
  document.visibilityState = "hidden";
  voice.setInputVolume(0);
  const { peer } = await connectWebRtc();
  assert.equal(peer.sender.track.enabled, false);
  voice.setMicrophoneMuted(true);
  voice.setMicrophoneMuted(false);
  assert.equal(peer.sender.track.enabled, false, "unmute must preserve a zero input level");
  voiceScope.stop();
  assert.equal(peer.sender.track.readyState, "ended");
  assert.equal(peer.connectionState, "closed");
});

test("a delayed foreground context resume cannot override a newer background transition", async () => {
  const { peer } = await connectWebRtc();
  const processed = peer.sender.track;
  const context = AudioContextStub.instances.at(-1), resume = deferred();
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  const raw = peer.sender.track;
  context.state = "suspended";
  context.resume = () => resume.promise;
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(peer.sender.track, raw, "keep native capture while foreground processing cannot run");
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  context.state = "running";
  resume.resolve();
  await nextTurn();
  assert.equal(peer.sender.track, raw, "a stale resume must not route background audio through Web Audio");
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(peer.sender.track, processed);
});

test("background capture bypasses but preserves foreground accompaniment and user mute", async () => {
  const { peer, socket } = await connectWebRtc();
  const processed = peer.sender.track, source = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = async () => source;
  await voice.startAccompaniment();
  voice.setMicrophoneMuted(true);
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.notEqual(peer.sender.track, processed);
  assert.equal(peer.sender.track.enabled, false);
  assert.equal(source.track.readyState, "live");
  assert.equal(voice.accompanimentActive.value, true);
  const state = () => socket.messages.filter(message => message.type === "setAccompanimentActive").at(-1).payload.active;
  assert.equal(state(), false, "raw background input must not be advertised as an active accompaniment mix");
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(peer.sender.track, processed);
  assert.equal(source.track.readyState, "live");
  assert.equal(state(), true);
  assert.equal(voice.microphoneMuted.value, true);
});

test("failed automatic input replacement is reported without re-acquiring or ending capture", async () => {
  const { peer } = await connectWebRtc();
  const processed = peer.sender.track;
  peer.sender.replaceTrack = async () => { throw new Error("replacement interrupted"); };
  navigator.mediaDevices.getUserMedia = async () => { throw new Error("unexpected new permission"); };
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(peer.sender.track, processed);
  assert.equal(peer.connectionState, "connected");
  assert.equal(voice.backgroundCallInterrupted.value, true);
  assert.ok(voice.sessionTrace.snapshot().some(event => event.event === "call.input" && event.data.result === "failed"));
});

test("a replaced call cannot be changed by an older input-switch completion", async () => {
  const { peer } = await connectWebRtc(), pending = deferred();
  peer.sender.replaceTrack = () => pending.promise;
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  document.visibilityState = "visible";
  const { peer: replacement } = await connectWebRtc();
  const processed = replacement.sender.track;
  pending.resolve();
  await nextTurn();
  assert.equal(voice.backgroundCallActive.value, false);
  assert.equal(replacement.sender.track, processed);
  assert.equal(replacement.connectionState, "connected");
});

test("native system microphone interruption is reported without changing user mute", async () => {
  document.visibilityState = "hidden";
  const { peer } = await connectWebRtc();
  const track = peer.sender.track;
  track.muted = true;
  track.dispatchEvent(new Event("mute"));
  assert.equal(voice.backgroundCallInterrupted.value, true);
  voice.setMicrophoneMuted(true);
  track.muted = false;
  track.dispatchEvent(new Event("unmute"));
  assert.equal(voice.backgroundCallInterrupted.value, false);
  assert.equal(voice.microphoneMuted.value, true);
  assert.equal(track.enabled, false);
});

test("OS acknowledgement of a user mute is not reported as a background capture interruption", async () => {
  document.visibilityState = "hidden";
  const { peer } = await connectWebRtc();
  voice.setMicrophoneMuted(true);
  peer.sender.track.muted = true;
  peer.sender.track.dispatchEvent(new Event("mute"));
  assert.equal(voice.backgroundCallInterrupted.value, false);
  voice.setMicrophoneMuted(false);
  await nextTurn();
  assert.equal(voice.backgroundCallInterrupted.value, true, "a still-muted source after unmute remains visible as an interruption");
});

test("automatic calls retire a processing preview still waiting on permission", async () => {
  const permission = deferred();
  const preview = microphoneStream();
  const native = microphoneStream();
  let requests = 0;
  navigator.mediaDevices.getUserMedia = () => ++requests === 1 ? permission.promise : Promise.resolve(native);
  const preparation = voice.prepareInputDevices();
  document.visibilityState = "hidden";
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  permission.resolve(preview);
  await preparation.catch(() => {});
  await nextTurn();
  assert.equal(preview.track.readyState, "ended");
  assert.equal(TestPeer.instances.at(-1).sender.track, native.track);
  assert.equal(voice.backgroundCallActive.value, true);
});

test("WebRTC failure reuses the retained processed capture for compatibility audio", async () => {
  const streams = [];
  navigator.mediaDevices.getUserMedia = async () => { const stream = microphoneStream(); streams.push(stream); return stream; };
  document.visibilityState = "hidden";
  const { peer, socket } = await connectWebRtc();
  peer.connectionState = "failed";
  peer.onconnectionstatechange();
  await nextTurn();
  assert.equal(voice.backgroundCallActive.value, false);
  assert.equal(streams[0].track.readyState, "live");
  assert.equal(streams.length, 1, "fallback must not re-acquire the microphone");
  assert.equal(streams.at(-1).track.readyState, "live");
  assert.ok(AudioContextStub.processors.length > 0);
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assertCompatibilityAudio(socket);
});

// Desktop platform cases (IMPLEMENTATION_CONTRACT §7). The mobile/壳 branch
// above keeps its assertions byte-for-byte; these cases run against the
// explicit desktop injection and never replace the processed track on hide.
test("desktop hidden keeps the processed track and leaves the background call inactive", async () => {
  createVoiceWithPlatform("desktop");
  const { peer } = await connectWebRtc();
  const processed = peer.sender.track;
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(peer.sender.track, processed);
  assert.equal(voice.backgroundCallActive.value, false);
  assert.ok(AudioContextStub.instances.length > 0, "retain the foreground processing graph");
});

test("desktop onReady starting hidden keeps the processed track", async () => {
  createVoiceWithPlatform("desktop");
  document.visibilityState = "hidden";
  const { peer } = await connectWebRtc();
  const processed = peer.sender.track;
  await nextTurn();
  assert.equal(peer.sender.track, processed);
  assert.equal(voice.backgroundCallActive.value, false);
});

test("desktop pagehide keeps the processed track", async () => {
  createVoiceWithPlatform("desktop");
  const { peer } = await connectWebRtc();
  const processed = peer.sender.track;
  window.dispatchEvent(new Event("pagehide"));
  await nextTurn();
  assert.equal(peer.sender.track, processed);
  assert.equal(voice.backgroundCallActive.value, false);
});

test("desktop visibility round-trip keeps the processed track", async () => {
  createVoiceWithPlatform("desktop");
  const { peer } = await connectWebRtc();
  const processed = peer.sender.track;
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(peer.sender.track, processed);
  assert.equal(voice.backgroundCallActive.value, false);
});

test("desktop hidden stops sending accompaniment by default", async () => {
  createVoiceWithPlatform("desktop");
  const { socket } = await connectWebRtc();
  const source = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = async () => source;
  await voice.startAccompaniment();
  assert.equal(voice.accompanimentActive.value, true);
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  const lastActive = socket.messages.filter(message => message.type === "setAccompanimentActive").at(-1);
  assert.ok(lastActive, "an accompaniment advertisement is sent on hide");
  assert.equal(lastActive.payload.active, false);
});

test("desktop accompaniment resumes for a muted microphone, even if stats are delayed", async () => {
  createVoiceWithPlatform("desktop");
  const { peer, socket } = await connectWebRtc();
  const source = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = async () => source;
  await voice.startAccompaniment();
  voice.setMicrophoneMuted(true);
  const active = () => socket.messages.filter(message => message.type === "setAccompanimentActive").at(-1).payload.active;
  const mixSources = () => AudioContextStub.mediaSources.filter(node => node.stream === source && node.disconnects === 0);

  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(active(), false);
  assert.equal(mixSources().length, 0);
  const pendingStats = deferred();
  peer.getStats = () => pendingStats.promise;
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(active(), true, "the gateway must forward the accompaniment while the microphone is muted");
  assert.equal(mixSources().length, 1);

  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  pendingStats.resolve(statsReport(20, 2000, 20, 0.02));
  await nextTurn();
  assert.equal(active(), false);
  assert.equal(mixSources().length, 0);
});

test("voice transport and desktop accompaniment preferences persist independently", async () => {
  let stored;
  // Exercise the real preference transaction and simulate reopening the page.
  const database = {
    transaction: () => {
      const transaction = {
        objectStore: () => ({
          get() {
            const request = { result: stored };
            queueMicrotask(() => {
              request.onsuccess();
              queueMicrotask(() => transaction.oncomplete());
            });
            return request;
          },
          put(value) {
            stored = value;
            const request = {};
            queueMicrotask(() => request.onsuccess());
            return request;
          },
        }),
      };
      return transaction;
    },
  };
  replaceGlobal("indexedDB", {
    open() {
      const request = { result: database };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  });
  window.location = { search: "" };
  const originalComposable = useVoiceWebSocket;
  const isolatedVite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: "custom",
  });
  try {
    // Keep this test's IndexedDB connection out of the other test sessions.
    ({ useVoiceWebSocket } = await isolatedVite.ssrLoadModule("/src/composables/useVoiceWebSocket.ts"));
    createVoiceWithPlatform("desktop");
    await nextTurn();
    voice.voiceTransport.setPreference("websocket");
    await nextTurn();
    voice.setAccompanimentWhileHidden(true);
    await nextTurn();
    assert.equal(stored?.accompanimentWhileHidden, true);
    assert.equal(stored?.voiceTransport, "websocket");
    createVoiceWithPlatform("desktop");
    const socket = await connect();
    socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
    await nextTurn();
    assert.equal(voice.voiceTransport.preference, "websocket");
    assert.equal(TestPeer.instances.length, 0);
    assertCompatibilityAudio(socket);
    assert.equal(voice.accompanimentWhileHidden.value, true);
    stored.voiceTransport = "unknown";
    createVoiceWithPlatform("desktop");
    await nextTurn();
    assert.equal(voice.voiceTransport.preference, "auto");
  } finally {
    voiceScope.stop();
    useVoiceWebSocket = originalComposable;
    replaceGlobal("indexedDB", savedGlobals.get("indexedDB")?.value);
    await isolatedVite.close();
  }
});

test("desktop keeps accompaniment when the hidden preference is enabled", async () => {
  createVoiceWithPlatform("desktop");
  const { socket } = await connectWebRtc();
  const source = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = async () => source;
  await voice.startAccompaniment();
  voice.setAccompanimentWhileHidden(true);
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  const stopped = socket.messages.some(message => message.type === "setAccompanimentActive" && message.payload.active === false);
  assert.equal(stopped, false);
  assert.equal(voice.accompanimentActive.value, true);
});

function statsReport(packetsSent, bytesSent, samplesDuration, audioEnergy) {
  return new Map([
    ["audio", { type: "outbound-rtp", kind: "audio", packetsSent, bytesSent }],
    ["source", { type: "media-source", kind: "audio", totalSamplesDuration: samplesDuration, totalAudioEnergy: audioEnergy }],
  ]);
}

test("desktop context-or-track switches to the raw mic on the same foreground pass", async () => {
  createVoiceWithPlatform("desktop");
  const mic = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => mic;
  const { peer } = await connectWebRtc();
  const processed = peer.sender.track;
  peer.getStats = async () => statsReport(123, 4567, 3, 0.0004);

  // Hidden records the baseline; suspend the context before returning to foreground.
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  const context = AudioContextStub.instances.at(-1);
  context.state = "suspended";

  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();

  const trace = voice.sessionTrace.snapshot();
  const health = trace.filter(event => event.event === "call.health").at(-1);
  assert.equal(health.data.reason, "context-or-track");
  assert.equal(health.data.degrade, true);
  assert.equal(voice.state.audioNoticeCode, "BACKGROUND_PROCESSING_STALLED");
  // The notice claims "已切回系统原始输入", so the sender must already carry the raw mic
  // on this pass instead of waiting for a later hide.
  assert.notEqual(peer.sender.track, processed);
  assert.equal(peer.sender.track, mic.track);
  assert.equal(voice.backgroundCallActive.value, true);

  // A still-stalled chain neither repeats the notice nor drifts off the raw mic.
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(voice.state.audioNoticeCode, "BACKGROUND_PROCESSING_STALLED");
  assert.equal(peer.sender.track, mic.track);
});

test("desktop degraded call heals back to the processed track once the chain reports healthy", async () => {
  createVoiceWithPlatform("desktop");
  const mic = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => mic;
  const { peer } = await connectWebRtc();
  const processed = peer.sender.track;
  let packets = 100;
  let samples = 10;
  peer.getStats = async () => statsReport(packets, 4000, samples, 0.0004);

  // Degrade: hidden baseline, suspended context, foreground sample.
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  const context = AudioContextStub.instances.at(-1);
  context.state = "suspended";
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(peer.sender.track, mic.track);
  assert.equal(voice.state.audioNoticeCode, "BACKGROUND_PROCESSING_STALLED");

  // The chain recovers: the next foreground pass samples health inside the legacy
  // branch and returns to the processed track instead of staying raw for the session.
  context.state = "running";
  packets = 150;
  samples = 15;
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  packets = 200;
  samples = 20;
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();

  const trace = voice.sessionTrace.snapshot();
  const health = trace.filter(event => event.event === "call.health").at(-1);
  assert.equal(health.data.reason, "healthy");
  assert.equal(peer.sender.track, processed, "self-heal restores the processed track");
  assert.equal(voice.backgroundCallActive.value, false);
  assert.equal(voice.state.audioNoticeCode, "", "the stall notice clears with the heal");

  // Within the same visible cycle the restored chain is not degraded again...
  context.state = "suspended";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(peer.sender.track, processed, "one visible cycle must not flap back to raw");
  assert.equal(voice.state.audioNoticeCode, "");

  // ...while a new hidden period re-arms the check, so the next stall degrades again.
  context.state = "running";
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  context.state = "suspended";
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(peer.sender.track, mic.track);
  assert.equal(voice.state.audioNoticeCode, "BACKGROUND_PROCESSING_STALLED");
});

test("the voice path reads the shared platform accessor, so a late mobile flag becomes shell", async () => {
  applyPlatformSignals("desktop");
  let profile = resolvePlatform(readPlatformSignals({ publicConfigMobile: false }));
  assert.equal(profile, "desktop");
  const shell = resolvePlatform(readPlatformSignals({ publicConfigMobile: true }));
  assert.equal(shell, "shell", "publicConfig.mobile must win over a desktop UA");
  createVoiceWithAccessor(() => profile);
  const mic = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => mic;
  const { peer } = await connectWebRtc();
  const processed = peer.sender.track;

  // Browser signals alone say desktop, so hiding keeps the processed chain.
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(peer.sender.track, processed);

  // The server's mobile flag lands after the call started: the voice side must read the
  // same "shell" the settings UI does and hand the call back to the official path.
  profile = shell;
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(peer.sender.track, mic.track);
  assert.equal(voice.backgroundCallActive.value, true);
});

test("desktop no-rtp stalls keep the processed track and do not raise the stall notice", async () => {
  createVoiceWithPlatform("desktop");
  const { peer } = await connectWebRtc();
  peer.getStats = async () => statsReport(123, 4567, 3, 0.0004);

  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();

  const trace = voice.sessionTrace.snapshot();
  const health = trace.filter(event => event.event === "call.health").at(-1);
  assert.equal(health.data.reason, "no-rtp");
  assert.equal(health.data.degrade, false);
  assert.equal(health.data.networkSuspect, true);
  assert.equal(voice.state.audioNoticeCode, "");
  assert.equal(voice.backgroundCallActive.value, false);
});

test("desktop healthy self-heal keeps the processed track and writes no persisted heal state", async () => {
  createVoiceWithPlatform("desktop");
  const { peer } = await connectWebRtc();
  let packets = 100;
  let samples = 10;
  peer.getStats = async () => statsReport(packets, 4000, samples, 0.0004);

  const writes = [];
  const stored = localStorage;
  localStorage = {
    getItem: key => stored.getItem(key),
    setItem: (key, value) => { writes.push(key); stored.setItem(key, value); },
    removeItem: key => stored.removeItem(key),
  };

  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  packets = 150;
  samples = 15;
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();

  const trace = voice.sessionTrace.snapshot();
  const health = trace.filter(event => event.event === "call.health").at(-1);
  assert.equal(health.data.reason, "healthy");
  assert.equal(health.data.degrade, false);

  // Self-heal state (legacy override, baseline, stall notice flag) is pure memory:
  // no heal-state key may be written to localStorage during the cycle.
  for (const key of writes) {
    assert.ok(!/background|stall|legacy|health|heal/i.test(key), `self-heal state must not be persisted: ${key}`);
  }

  // Healthy self-heal clears the legacy override; another hide keeps the processed track.
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(voice.backgroundCallActive.value, false);
});

test("a gateway without WebRTC retains compatibility capture automatically", async () => {
  document.visibilityState = "hidden";
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await nextTurn();
  assert.equal(voice.backgroundCallActive.value, false);
  assert.ok(AudioContextStub.processors.length > 0);
  assert.equal(TestPeer.instances.length, 0);
});

test("disconnect retires a pending native microphone permission request", async () => {
  const pending = deferred();
  navigator.mediaDevices.getUserMedia = () => pending.promise;
  document.visibilityState = "hidden";
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  await nextTurn();
  voice.disconnect();
  const stream = microphoneStream();
  pending.resolve(stream);
  await nextTurn();
  assert.equal(stream.track.readyState, "ended");
  assert.equal(TestPeer.instances.length, 0);
  assert.equal(voice.backgroundCallActive.value, false);
});

test("native remote playback does not wait for a suspended capture context to resume", async () => {
  const { peer } = await connectWebRtc();
  const context = AudioContextStub.instances.at(-1);
  context.state = "suspended";
  context.resume = () => new Promise(() => {});
  let plays = 0;
  const output = new TestAudioElement();
  output.play = async () => { plays++; };
  document.createElement = () => output;
  peer.ontrack({ streams: [microphoneStream()] });
  await nextTurn();
  assert.equal(plays, 1);
});

test("OS playback resume and page restoration never unmute a native call", async () => {
  const handlers = new Map();
  navigator.mediaSession = { metadata: null, playbackState: "none", setActionHandler: (action, handler) => handlers.set(action, handler) };
  navigator.audioSession = { type: "auto" };
  document.visibilityState = "hidden";
  const { peer } = await connectWebRtc();
  const rawTrack = peer.sender.track;
  handlers.get("pause")();
  await nextTurn();
  assert.equal(rawTrack.enabled, false);
  handlers.get("play")();
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(voice.microphoneMuted.value, true);
  assert.equal(rawTrack.enabled, false);
  handlers.get("togglemicrophone")();
  assert.equal(rawTrack.enabled, true);
  handlers.get("hangup")();
  assert.equal(peer.connectionState, "closed");
  assert.equal(navigator.audioSession.type, "auto");
});

test("an unadvertised WebRTC session stays on compatibility audio without a failure banner", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: false, webrtcUnavailableReason: "NO_MEDIA_PATH" });
  voice.voiceTransport.setPreference("webrtc");
  assert.equal(voice.voiceTransport.webRtcAvailable, false);
  await nextTurn();
  assert.equal(TestPeer.instances.length, 0);
  assert.equal(voice.state.audioNoticeCode, "");
  assert.equal(voice.state.webrtcReconnecting, false);
  assertCompatibilityAudio(socket);
  assert.equal((await audioSample(socket)).transport, "websocket");
});

test("voice mode switches live without rejoining or losing the microphone and mute state", async () => {
  const stream = microphoneStream();
  let acquisitions = 0;
  navigator.mediaDevices.getUserMedia = async () => { acquisitions++; return stream; };
  const { socket, peer } = await connectWebRtc();
  assert.equal(voice.voiceTransport.preference, "auto");
  voice.voiceTransport.setPreference("webrtc");
  assert.equal(TestPeer.instances.length, 1, "a working peer is reused");
  voice.setMicrophoneMuted(true);
  voice.voiceTransport.setPreference("websocket");
  assert.equal(peer.connectionState, "closed");
  assert.equal(voice.backgroundCallAvailable.value, false);
  assert.equal(voice.microphoneMuted.value, true);
  assert.equal(stream.track.enabled, false);
  assert.equal(socket.messages.filter(message => message.type === "webrtcStop").length, 1);
  assert.equal((await audioSample(socket)).transport, "websocket");
  voice.setMicrophoneMuted(false);
  assert.equal(stream.track.enabled, true);
  assertCompatibilityAudio(socket);
  await voice.reconnectWebRtc();
  assert.equal(TestPeer.instances.length, 1, "manual retry respects WebSocket mode");
  voice.voiceTransport.setPreference("auto");
  await nextTurn();
  assert.equal(TestPeer.instances.length, 2);
  assertCompatibilityAudio(socket);
  socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "new-peer" } } });
  await nextTurn();
  assertNoCompatibilityAudio(socket);
  assert.equal(voice.backgroundCallAvailable.value, true);
  assert.equal((await audioSample(socket)).transport, "webrtc");
  assert.equal(acquisitions, 1);
  assert.equal(TestSocket.instances.length, 1);
  assert.equal(voice.state.tsClientId, 1);
});

test("rapid voice mode changes ignore answers and errors queued for the previous offer", async () => {
  const { socket } = await connectWebRtc({ negotiateOnly: true });
  const first = socket.messages.find(message => message.type === "webrtcOffer");
  voice.voiceTransport.setPreference("websocket");
  voice.voiceTransport.setPreference("auto");
  await nextTurn();
  const second = socket.messages.filter(message => message.type === "webrtcOffer").at(-1);
  const peer = TestPeer.instances.at(-1);
  socket.receive({ type: "webrtcAnswer", requestId: first.requestId, payload: { sdp: { type: "answer", sdp: "stale" } } });
  await nextTurn();
  assert.equal(peer.remoteDescription, null);
  socket.receive({ type: "webrtcError", requestId: first.requestId, code: "WEBRTC_NEGOTIATION_FAILED" });
  await nextTurn();
  assert.notEqual(peer.connectionState, "closed");
  assertCompatibilityAudio(socket);
  assert.equal(typeof first.requestId, "string");
  assert.notEqual(first.requestId, second.requestId);
  socket.receive({ type: "webrtcAnswer", requestId: second.requestId, payload: { sdp: { type: "answer", sdp: "current" } } });
  await nextTurn();
  assert.equal(peer.remoteDescription.sdp, "current");
  assertNoCompatibilityAudio(socket);
});

test("a gateway disabling WebRTC falls back immediately without relay or preference retries", async t => {
  voice.voiceTransport.setPreference("webrtc");
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true,
    voiceIceServers: [{ urls: ["turn:turn.example.com:3478"], username: "test", credential: "test" }] });
  await nextTurn();
  const offer = socket.messages.find(message => message.type === "webrtcOffer");
  const schedule = t.mock.method(window, "setTimeout");
  socket.receive({ type: "webrtcError", requestId: offer.requestId, code: "WEBRTC_DISABLED" });
  await nextTurn();
  assert.equal(TestPeer.instances.at(-1).connectionState, "closed");
  assert.equal(voice.state.webrtcReconnecting, false);
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assertCompatibilityAudio(socket);
  assert.ok(!schedule.mock.calls.some(call => [3_000, 10_000].includes(call.arguments[1])));
});

test("WebRTC preference retries once after fallback while WebSocket keeps carrying audio", async t => {
  const retries = [];
  const schedule = window.setTimeout.bind(window);
  t.mock.method(window, "setTimeout", (callback, ms) => {
    if (ms === 10_000) retries.push(callback);
    return schedule(callback, ms);
  });
  voice.voiceTransport.setPreference("webrtc");
  const { socket } = await connectWebRtc();
  const failure = { type: "webrtcError", code: "WEBRTC_CONNECTION_FAILED" };
  socket.receive(failure);
  assert.equal(retries.length, 1);
  assertCompatibilityAudio(socket);
  retries[0]();
  await nextTurn();
  assert.equal(TestPeer.instances.length, 2);
  assertCompatibilityAudio(socket);
  socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "recovered" } } });
  await nextTurn();
  assertNoCompatibilityAudio(socket);
  socket.receive(failure);
  assert.equal(retries.length, 2, "a successful recovery re-arms the next outage's retry");
  retries[1]();
  await nextTurn();
  assert.equal(TestPeer.instances.length, 3);
  socket.receive(failure);
  assert.equal(retries.length, 2, "an unreachable peer must not start a retry loop");
  assert.equal(voice.state.webrtcReconnecting, false);
  assertCompatibilityAudio(socket);
  voice.voiceTransport.setPreference("auto");
  voice.voiceTransport.setPreference("webrtc");
  await nextTurn();
  socket.receive(failure);
  assert.equal(retries.length, 3);
  voice.voiceTransport.setPreference("websocket");
  retries[2]();
  await nextTurn();
  assert.equal(TestPeer.instances.length, 4, "an obsolete automatic retry cannot override the mode");
  assert.equal(voice.state.audioNoticeCode, "");
});

test("WebSocket mode cancels a pending TURN retry and ignores late negotiation messages", async t => {
  const schedule = window.setTimeout.bind(window);
  let retry;
  t.mock.method(window, "setTimeout", (callback, ms) => {
    if (ms === 3_000) retry = callback;
    return schedule(callback, ms);
  });
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true,
    voiceIceServers: [{ urls: ["turn:turn.example.com:3478"], username: "test", credential: "test" }] });
  await nextTurn();
  socket.receive({ type: "webrtcError", code: "WEBRTC_CONNECTION_FAILED" });
  assert.equal(voice.state.webrtcReconnecting, true);
  voice.voiceTransport.setPreference("websocket");
  retry();
  socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "late" } } });
  await nextTurn();
  assert.equal(voice.state.webrtcReconnecting, false);
  assert.equal(voice.state.audioNoticeCode, "");
  assert.equal(TestPeer.instances.length, 1);
  assertCompatibilityAudio(socket);
});

test("the WebRTC failure banner compiles with a localized in-session reconnect action", async () => {
  const source = await readFile(new URL("../src/views/WebClient.vue", import.meta.url), "utf8");
  const { parse, compileTemplate } = await import("@vue/compiler-sfc");
  const { descriptor, errors } = parse(source);
  assert.deepEqual(errors, []);
  const template = compileTemplate({ source: descriptor.template.content, filename: "WebClient.vue", id: "webrtc-reconnect-test" });
  assert.deepEqual(template.errors, []);
  assert.match(source, /data-action="reconnect-webrtc"/);
  assert.match(source, /@click="reconnectWebRtc"/);
  assert.match(source, /:disabled="voiceState\.webrtcReconnecting"/);
  const notice = "实时语音（WebRTC）不可用（错误代码：WEBRTC_NO_RELAY）。已自动切换到兼容传输（PCM/Opus over WebSocket）保通话；你仍在当前语音会话中，可点击“重新连接 WebRTC”重试";
  for (const language of ["zh", "en", "de", "ru", "ja"]) {
    const translations = webClientTranslations[language];
    assert.ok(translations.reconnectWebRtc);
    assert.ok(translations.reconnectingWebRtc);
    const localized = useWebClientI18n(ref(language)).localizedAudioNotice("WEBRTC_FAILED", notice);
    assert.match(localized, /WEBRTC_NO_RELAY/);
    assert.match(localized, language === "zh" ? /已自动切换到兼容传输/ : /PCM\/Opus/);
  }
  assert.equal(new Set(["zh", "en", "de", "ru", "ja"].map(language => webClientTranslations[language].reconnectWebRtc)).size, 5);
});

function enableMicrophoneMeter(t) {
  const analysers = [];
  const intervals = [];
  const cleared = [];
  t.mock.method(AudioContextStub.prototype, "createAnalyser", () => {
    const analyser = Object.assign(new AudioNodeStub(), { fftSize: 512, level: 0.1, reads: 0,
      getFloatTimeDomainData(samples) { this.reads++; samples.fill(this.level); } });
    analysers.push(analyser);
    return analyser;
  });
  t.mock.method(globalThis, "setInterval", (callback, delay) => {
    const timer = { callback, delay };
    intervals.push(timer);
    return timer;
  });
  t.mock.method(globalThis, "clearInterval", timer => { cleared.push(timer); });
  return { analysers, intervals, cleared };
}

function controlRequestTimers(t) {
  const active = new Set();
  const scheduled = [];
  const set = globalThis.setTimeout;
  const clear = globalThis.clearTimeout;
  t.mock.method(globalThis, "setTimeout", (callback, delay, ...args) => {
    if (delay !== 8_000 && delay !== 15_000) return set(callback, delay, ...args);
    const timer = { delay, callback };
    active.add(timer);
    scheduled.push(timer);
    return timer;
  });
  t.mock.method(globalThis, "clearTimeout", timer => {
    if (scheduled.includes(timer)) active.delete(timer);
    else clear(timer);
  });
  return { active, scheduled, fire(timer) { assert.ok(timer, "a request deadline must exist"); active.delete(timer); timer.callback(); } };
}

test("a command send failure rejects immediately and releases its deadline", async t => {
  const socket = await connect();
  const timers = controlRequestTimers(t);
  socket.send = () => { throw new Error("Socket cannot send"); };
  await assert.rejects(voice.moveClient(2, "1"), /Socket cannot send/);
  assert.equal(timers.active.size, 0);
});

test("confirmed and rejected commands release deadlines and preserve server error codes", async t => {
  const socket = await connect();
  const timers = controlRequestTimers(t);
  const moved = voice.moveClient(2, "1");
  const request = socket.messages.at(-1);
  assert.equal(request.type, "moveClient");
  socket.receive({ type: "commandCompleted", requestId: request.requestId });
  socket.receive({ type: "commandCompleted", requestId: request.requestId });
  await moved;
  assert.equal(timers.active.size, 0);
  const rejected = assert.rejects(voice.moveClient(3, "1"), { code: "PERMISSION_DENIED" });
  socket.receive({ type: "error", requestId: socket.messages.at(-1).requestId,
    error: { code: "PERMISSION_DENIED", message: "Permission denied" } });
  await rejected;
  assert.equal(timers.active.size, 0);
});

test("a stale or mismatched channel confirmation cannot commit a switch or clear another error", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [] });
  let settled = false;
  const switching = voice.switchChannel("2").then(() => { settled = true; });
  const { requestId } = socket.messages.at(-1);
  socket.receive({ type: "error", error: { code: "CHANNEL_FULL", message: "Full" } });
  socket.receive({ type: "channelSwitched", requestId: "stale", channelId: "3" });
  socket.receive({ type: "channelSwitched", requestId, channelId: "3" });
  socket.receive({ type: "commandCompleted", requestId });
  await nextTurn();
  const previous = { settled, error: voice.state.errorCode, channel: voice.state.channelSwitchedChannelId };
  socket.receive({ type: "channelSwitched", requestId, channelId: "2" });
  await switching;
  assert.deepEqual(previous, { settled: false, error: "CHANNEL_FULL", channel: "" });
  assert.equal(voice.state.channelSwitchedChannelId, "2");
});

test("a 9,942 ms channel switch still accepts its reply and other commands keep the 8 s deadline", async t => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [] });
  const timers = controlRequestTimers(t);
  const switching = voice.switchChannel("2");
  const { requestId } = socket.messages.at(-1);
  const move = assert.rejects(voice.moveClient(3, "1"), /操作超时/);
  assert.deepEqual(timers.scheduled.map(timer => timer.delay), [15_000, 8_000]);
  for (const timer of timers.scheduled) if (timer.delay <= 9_942) timers.fire(timer);
  await move;
  socket.receive({ type: "channelSwitched", requestId, channelId: "2" });
  await switching;
  assert.equal(voice.state.channelSwitchedChannelId, "2");
  const timeout = assert.rejects(voice.switchChannel("3"), { code: "CHANNEL_SWITCH_TIMEOUT" });
  timers.fire(timers.scheduled.at(-1));
  await timeout;
  assert.equal(timers.active.size, 0);
});

test("channel switches wait for their matching gateway acknowledgement and return correlated failures", async t => {
  const socket = await connect();
  await assert.rejects(voice.switchChannel("2"), { code: "SESSION_NOT_READY" });
  socket.receive({ type: "connected", tsClientId: 1, members: [] });
  const timers = controlRequestTimers(t);
  let settled = false;
  const switching = voice.switchChannel("2", "secret").then(() => { settled = true; });
  const request = socket.messages.at(-1);
  assert.equal(request.type, "switchChannel");
  assert.deepEqual(request.payload, { channelId: "2", password: "secret" });
  assert.ok(request.requestId);
  socket.receive({ type: "channelSwitched", requestId: "other-request", channelId: "2" });
  await nextTurn();
  assert.equal(settled, false);
  assert.equal(timers.active.size, 1);
  socket.receive({ type: "channelSwitched", requestId: request.requestId, channelId: "2" });
  await switching;
  assert.equal(timers.active.size, 0);
  const denied = assert.rejects(voice.switchChannel("3"), { code: "CHANNEL_PASSWORD_REQUIRED" });
  socket.receive({ type: "error", requestId: socket.messages.at(-1).requestId, error: { code: "CHANNEL_PASSWORD_REQUIRED", message: "Password required" } });
  await denied;
  assert.equal(timers.active.size, 0);
});

test("command timeout and disconnect settle once without touching replacement commands", async t => {
  const old = await connect();
  const oldMessage = old.onmessage;
  const timers = controlRequestTimers(t);
  const expired = assert.rejects(voice.moveClient(2, "1"), /操作超时/);
  const expiredRequest = old.messages.at(-1);
  timers.fire(timers.scheduled.at(-1));
  await expired;
  old.receive({ type: "commandCompleted", requestId: expiredRequest.requestId });
  const closed = assert.rejects(voice.moveClient(3, "1"), /语音连接已关闭/);
  const oldRequest = old.messages.at(-1);
  const oldTimer = timers.scheduled.at(-1);
  const current = await connect();
  await closed;
  assert.equal(timers.active.size, 0);
  let completed = false;
  const moved = voice.moveClient(4, "2").then(() => { completed = true; });
  const currentRequest = current.messages.at(-1);
  oldTimer.callback();
  oldMessage({ data: JSON.stringify({ type: "commandCompleted", requestId: currentRequest.requestId }) });
  current.receive({ type: "commandCompleted", requestId: oldRequest.requestId });
  await nextTurn();
  assert.equal(completed, false);
  assert.equal(timers.active.size, 1);
  current.receive({ type: "commandCompleted", requestId: currentRequest.requestId });
  await moved;
  assert.equal(timers.active.size, 0);
});

test("disconnect immediately aborts a pending join request and releases its deadline", async t => {
  const timers = controlRequestTimers(t);
  const response = deferred();
  let signal;
  globalThis.fetch = (_, options) => { signal = options.signal; return response.promise; };
  voice.connect("voice.example:9987", "", "Visitor");
  await nextTurn();
  voice.disconnect();
  assert.equal(signal?.aborted, true);
  assert.equal(timers.active.size, 0);
  response.reject(new Error("Late network failure"));
  await nextTurn();
  assert.equal(voice.state.errorCode, "");
  assert.equal(voice.state.connecting, false);
});

test("a replaced join request cannot read an old body or alter the new target", async t => {
  const timers = controlRequestTimers(t);
  const response = deferred();
  const requests = [];
  globalThis.fetch = (_, options) => {
    requests.push(options);
    return requests.length === 1 ? response.promise : Promise.resolve({ ok: true, json: async () => ({ ticket: "new-ticket" }) });
  };
  voice.connect("old.example:9987", "", "Old");
  await nextTurn();
  voice.connect("new.example:9987", "2", "New", "password", "identity", true, "invite", true, "relay");
  await nextTurn();
  assert.equal(requests[0].signal?.aborted, true);
  assert.deepEqual(JSON.parse(requests[1].body), { target: "new.example:9987", channel: "2", nickname: "New", serverPassword: "password", identity: "identity", rememberIdentity: true, invite: "invite", accelerated: true, accelerationRelayId: "relay" });
  let oldBodyReads = 0;
  response.resolve({ ok: true, json: async () => { oldBodyReads++; return { ticket: "old-ticket" }; } });
  await nextTurn();
  assert.equal(oldBodyReads, 0);
  assert.equal(TestSocket.instances.length, 1);
  assert.match(voice.ws.value.url, /ticket=new-ticket$/);
  assert.equal(timers.active.size, 0);
});

for (const phase of ["request", "body"]) {
  test(`the join deadline covers a hanging ${phase} and rejects its late result`, async t => {
    const timers = controlRequestTimers(t);
    const pending = deferred();
    let signal;
    globalThis.fetch = (_, options) => {
      signal = options.signal;
      return phase === "request" ? pending.promise : Promise.resolve({ ok: true, json: () => pending.promise });
    };
    voice.connect("voice.example:9987", "", "Visitor");
    await nextTurn();
    assert.equal(voice.state.connecting, true);
    timers.fire(timers.scheduled.at(-1));
    assert.equal(signal.aborted, true);
    assert.equal(voice.state.connecting, false);
    assert.equal(voice.state.errorCode, "REQUEST_TIMEOUT");
    assert.equal(timers.active.size, 0);
    pending.resolve(phase === "request" ? { ok: true, json: async () => ({ ticket: "late-ticket" }) } : { ticket: "late-ticket" });
    await nextTurn();
    assert.equal(TestSocket.instances.length, 0);
    assert.equal(voice.state.errorCode, "REQUEST_TIMEOUT");
  });
}

test("cancelling response-body parsing cannot report a failure in the replacement session", async t => {
  const timers = controlRequestTimers(t);
  const body = deferred();
  let signal;
  globalThis.fetch = async (_, options) => { signal = options.signal; return { ok: true, json: () => body.promise }; };
  voice.connect("old.example:9987", "", "Old");
  await nextTurn();
  const oldSignal = signal;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ ticket: "new-ticket" }) });
  const current = await connect();
  assert.equal(oldSignal?.aborted, true);
  body.reject(new Error("Old body failed"));
  await nextTurn();
  assert.equal(voice.ws.value, current);
  assert.equal(voice.state.errorCode, "");
  assert.equal(timers.active.size, 0);
});

test("a rejected join request preserves its public error and clears its deadline", async t => {
  const timers = controlRequestTimers(t);
  globalThis.fetch = async () => ({ ok: false, json: async () => ({ code: "INVITE_INVALID" }) });
  voice.connect("voice.example:9987", "", "Visitor");
  await nextTurn();
  assert.equal(voice.state.errorCode, "INVITE_INVALID");
  assert.equal(voice.state.connecting, false);
  assert.equal(TestSocket.instances.length, 0);
  assert.equal(timers.active.size, 0);
});

test("join timeouts explain the gateway wait in all five languages", async t => {
  const timers = controlRequestTimers(t);
  globalThis.fetch = () => new Promise(() => {});
  voice.connect("voice.example:9987", "", "Visitor");
  await nextTurn();
  timers.fire(timers.scheduled.at(-1));
  for (const language of ["zh", "en", "de", "ru", "ja"]) {
    const expected = webClientTranslations[language].joinRequestTimeout;
    assert.ok(expected, `${language} explicitly translates the request timeout`);
    assert.equal(useWebClientI18n(ref(language)).localizedMessage(voice.state.error), expected);
  }
});

test("a queued old join deadline cannot abort the replacement request", async t => {
  const timers = controlRequestTimers(t);
  const signals = [];
  const pending = deferred();
  globalThis.fetch = (_, options) => { signals.push(options.signal); return pending.promise; };
  voice.connect("old.example:9987", "", "Old");
  await nextTurn();
  const oldTimer = timers.scheduled.at(-1);
  voice.connect("new.example:9987", "", "New");
  await nextTurn();
  oldTimer.callback();
  assert.equal(signals[0].aborted, true);
  assert.equal(signals[1].aborted, false);
  assert.equal(voice.state.connecting, true);
  assert.equal(voice.state.errorCode, "");
  assert.equal(timers.active.size, 1);
  pending.resolve({ ok: true, json: async () => ({ ticket: "current-ticket" }) });
  await nextTurn();
  assert.equal(TestSocket.instances.length, 1);
  assert.equal(timers.active.size, 0);
});

test("gateway close reasons survive generic errors and stale close callbacks", async () => {
  const old = await connect();
  const lateClose = old.onclose;
  old.onerror({});
  assert.equal(voice.state.errorCode, "");
  old.close(4005);
  assert.equal(voice.state.errorCode, "IDENTITY_IN_USE");
  const current = await connect();
  lateClose({ code: 4004, reason: "SERVER_REJECTED" });
  assert.equal(voice.ws.value, current);
  assert.equal(voice.state.errorCode, "");
});

test("a socket close failure cannot leave the session connected or retain socket handlers", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [{ id: 1, nickname: "Self" }] });
  await nextTurn();
  socket.close = () => { throw new Error("Already disposed"); };
  assert.doesNotThrow(() => voice.disconnect());
  assert.equal(voice.ws.value, null);
  assert.equal(voice.state.connected, false);
  assert.equal(voice.members.length, 0);
  assert.equal(socket.onmessage, null);
  assert.equal(socket.onclose, null);
});

test("late control messages from a replaced socket cannot change the new session", async () => {
  const old = await connect();
  const lateMessage = old.onmessage;
  const current = await connect();
  current.receive({ type: "memberEnter", id: 2, nickname: "Current" });
  lateMessage({ data: JSON.stringify({ type: "memberEnter", id: 3, nickname: "Previous" }) });
  assert.deepEqual(voice.members.map(member => member.nickname), ["Current"]);
});

test("an established session sends its first application heartbeat on connect", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const ping = socket.messages.find(message => message.type === "clientPing");
  assert.ok(ping);
  assert.equal(ping.payload.visibility, "visible");
});

test("an abnormal gateway close reconnects the same session and restores its state", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  assert.equal(voice.state.connected, true);
  const created = TestSocket.instances.length;

  socket.close(1006);
  assert.equal(voice.state.connected, false);
  assert.equal(voice.state.reconnecting, true);
  assert.equal(voice.state.reconnectAttempt, 1);

  await delay(1500);
  assert.equal(TestSocket.instances.length, created + 1);
  const reconnected = TestSocket.instances.at(-1);
  assert.notEqual(reconnected, socket);
  reconnected.receive({ type: "connected", tsClientId: 2 });
  assert.equal(voice.state.connected, true);
  assert.equal(voice.state.reconnecting, false);
  assert.equal(voice.state.reconnectAttempt, 0);
});

test("a deliberate disconnect never reconnects", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const created = TestSocket.instances.length;
  voice.disconnect();
  await delay(1200);
  assert.equal(TestSocket.instances.length, created);
  assert.equal(voice.state.reconnecting, false);
});

test("a rejected gateway close stays terminal and asks for a manual retry", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const created = TestSocket.instances.length;
  socket.close(4004);
  await delay(1200);
  assert.equal(TestSocket.instances.length, created);
  assert.equal(voice.state.reconnectFailed, true);
  assert.equal(voice.state.errorCode, "SERVER_REJECTED");
});

test("a kicked session keeps its reason and does not auto reconnect", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const created = TestSocket.instances.length;
  socket.receive({ type: "connectionFailed", code: "KICKED" });
  socket.close(1000, "teamSpeak-kicked");
  assert.equal(voice.state.reconnectFailed, true);
  assert.equal(voice.state.errorCode, "KICKED");
  await delay(1200);
  assert.equal(TestSocket.instances.length, created);
});

test("an identity conflict retries on its short delay and stops after three attempts", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const created = TestSocket.instances.length;

  socket.close(4005);
  assert.equal(voice.state.reconnecting, true);
  await delay(2700);
  assert.equal(TestSocket.instances.length, created + 1);

  TestSocket.instances.at(-1).close(4005);
  await delay(2700);
  assert.equal(TestSocket.instances.length, created + 2);

  TestSocket.instances.at(-1).close(4005);
  await delay(2700);
  assert.equal(TestSocket.instances.length, created + 3);

  TestSocket.instances.at(-1).close(4005);
  await delay(1200);
  assert.equal(TestSocket.instances.length, created + 3);
  assert.equal(voice.state.reconnecting, false);
  assert.equal(voice.state.reconnectFailed, true);
  assert.equal(voice.state.errorCode, "IDENTITY_IN_USE");
});

test("returning to the foreground revives a socket that died without a close event", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const created = TestSocket.instances.length;

  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  socket.readyState = TestSocket.CLOSED;
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));

  assert.equal(voice.state.reconnecting, true);
  await delay(1500);
  assert.equal(TestSocket.instances.length, created + 1);
  assert.equal(voice.state.reconnectAttempt, 1);
});

test("pageshow runs the same foreground recovery and does not double the attempt", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  socket.readyState = TestSocket.CLOSED; // died silently, no close event
  const created = TestSocket.instances.length;

  window.dispatchEvent(new Event("pageshow"));
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(voice.state.reconnecting, true);

  await delay(1500);
  assert.equal(TestSocket.instances.length, created + 1, "the debounce keeps one socket per foreground event");
  TestSocket.instances.at(-1).receive({ type: "connected", tsClientId: 2 });
  assert.equal(voice.state.connected, true);
  assert.equal(voice.state.reconnecting, false);
});

test("returning to the foreground leaves TeamSpeak recovery on the existing socket", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  socket.receive({ type: "disconnected", recoverable: true });
  socket.receive({ type: "reconnecting", attempt: 4 });
  window.dispatchEvent(new Event("pageshow"));
  assert.equal(voice.state.reconnectAttempt, 4);
  const ping = socket.messages.find(message => message.type === "clientPing" && message.requestId);
  socket.receive({ type: "commandCompleted", requestId: ping.requestId });
  socket.receive({ type: "connected", tsClientId: 2 });
  await nextTurn();
  assert.equal(voice.state.connected, true);
  assert.equal(TestSocket.instances.at(-1), socket);
});

test("a TeamSpeak reconnect rejection survives a missing close reason and a pageshow", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  socket.receive({ type: "reconnectFailed", code: "BANNED" });
  socket.close(1006);
  window.dispatchEvent(new Event("pageshow"));
  await nextTurn();
  assert.equal(voice.state.errorCode, "BANNED");
  assert.equal(voice.state.reconnectFailed, true);
  assert.equal(voice.state.reconnecting, false);
  assert.equal(TestSocket.instances.at(-1), socket);
});

test("an interrupted invite never silently joins the unrelated form target", async () => {
  const bodies = [];
  globalThis.fetch = async (_, init) => {
    bodies.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ ticket: "invite-ticket" }) };
  };
  voice.connect("unrelated.example", "", "Visitor", "", "", false, "invite-once");
  await nextTurn();
  const socket = TestSocket.instances.at(-1);
  socket.receive({ type: "connected", tsClientId: 1 });
  socket.close(1006);
  window.dispatchEvent(new Event("pageshow"));
  await nextTurn();
  assert.equal(voice.state.reconnectFailed, true);
  assert.equal(bodies.length, 1);
  voice.reconnectNow("invite-once");
  await nextTurn();
  assert.equal(bodies[1].invite, "invite-once");
});

test("an automatic attempt reuses the original join parameters", async () => {
  const bodies = [];
  globalThis.fetch = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ ticket: `ticket-${bodies.length}` }) };
  };
  voice.connect("voice.example:9987", "Lobby", "Visitor", "secret", "", true);
  await nextTurn();
  const socket = TestSocket.instances.at(-1);
  socket.receive({ type: "connected", tsClientId: 1 });
  assert.equal(bodies[0].invite, undefined);

  socket.close(1006);
  await delay(1500);
  assert.equal(TestSocket.instances.length, 2);
  const reconnect = bodies.at(-1);
  assert.equal(reconnect.target, "voice.example:9987");
  assert.equal(reconnect.channel, "Lobby");
  assert.equal(reconnect.nickname, "Visitor");
  assert.equal(reconnect.serverPassword, "secret");
  assert.equal(reconnect.rememberIdentity, true);
  assert.equal(reconnect.invite, undefined, "the single-use invite must never be replayed");
});

test("an invite rejection during an automatic attempt ends the flow immediately", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const created = TestSocket.instances.length;
  globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => ({ ok: false, code: "INVITE_INVALID" }) });

  socket.close(1006);
  assert.equal(voice.state.reconnecting, true);
  await delay(1500);

  assert.equal(TestSocket.instances.length, created, "a static rejection must not create another socket");
  assert.equal(voice.state.reconnecting, false);
  assert.equal(voice.state.reconnectFailed, true);
  assert.equal(voice.state.errorCode, "INVITE_INVALID");
});

test("a transport-level join failure keeps the automatic flow going", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const created = TestSocket.instances.length;
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    if (attempts === 1) throw new TypeError("network down");
    return { ok: true, json: async () => ({ ticket: "retry-ticket" }) };
  };

  socket.close(1006);
  await delay(1500);
  assert.equal(voice.state.reconnecting, true, "a network failure stays recoverable");
  assert.equal(voice.state.reconnectFailed, false);

  await delay(2700);
  assert.equal(TestSocket.instances.length, created + 1);
  TestSocket.instances.at(-1).receive({ type: "connected", tsClientId: 2 });
  assert.equal(voice.state.connected, true);
});

test("a foreground probe that is never answered rebuilds the socket", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const created = TestSocket.instances.length;

  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  const probe = socket.messages.find(message => message.type === "clientPing" && message.requestId);
  assert.ok(probe, "a foreground probe carries a request id so it can time out");

  await delay(4200);
  assert.equal(voice.state.reconnecting, true);
  await delay(1500);
  assert.equal(TestSocket.instances.length, created + 1);
});

test("the automatic reconnect budget ends after ten attempts", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  const created = TestSocket.instances.length;

  // Manual clock: only the reconnect backoff is driven forward, so the ten
  // attempts do not cost the real 1+2+4+8+15*6 seconds of wall time.
  const pending = [];
  let handle = 1;
  const realSetTimeout = window.setTimeout;
  const realClearTimeout = window.clearTimeout;
  window.setTimeout = (callback) => { const timer = { id: handle++, callback }; pending.push(timer); return timer.id; };
  window.clearTimeout = (id) => { const index = pending.findIndex(timer => timer.id === id); if (index >= 0) pending.splice(index, 1); };
  try {
    socket.close(1006);
    for (let attempt = 1; attempt <= 10; attempt++) {
      const timer = pending.shift();
      assert.ok(timer, `attempt ${attempt} should be scheduled`);
      timer.callback();
      await nextTurn();
      assert.equal(TestSocket.instances.length, created + attempt);
      TestSocket.instances.at(-1).close(1006);
    }
    window.dispatchEvent(new Event("pageshow"));
    await nextTurn();
    assert.equal(TestSocket.instances.length, created + 10);
    assert.equal(pending.length, 0, "the exhausted budget schedules nothing");
    assert.equal(voice.state.reconnecting, false);
    assert.equal(voice.state.reconnectFailed, true, "the banner takes over after the budget");
    assert.equal(voice.state.errorCode, "GATEWAY_NETWORK_LOST");
  } finally {
    window.setTimeout = realSetTimeout;
    window.clearTimeout = realClearTimeout;
  }
});

test("unexpected socket closure releases active screen capture and pending commands", async () => {
  const stream = displayStream();
  navigator.mediaDevices.getDisplayMedia = async () => stream;
  const socket = await connect();
  await voice.startScreenShare();
  const start = socket.messages.find(message => message.type === "screenShareStart");
  socket.receive({ type: "screenShareStarted", requestId: start.requestId, owner: true,
    stream: { streamId: "share-1", ownerPeerId: "owner" } });
  assert.equal(voice.screenShareActive.value, true);
  const command = assert.rejects(voice.moveClient(2, "1"), /语音连接已关闭/);
  socket.close(1006);
  await command;
  assert.equal(stream.track.readyState, "ended");
  assert.equal(voice.screenShareActive.value, false);
  assert.equal(voice.screenShareStreams.length, 0);
  assert.equal(voice.ws.value, null);
});

test("screen permission resolved after socket closure releases the late stream", async () => {
  const capture = deferred();
  const stream = displayStream();
  navigator.mediaDevices.getDisplayMedia = () => capture.promise;
  const socket = await connect();
  const pendingStart = voice.startScreenShare();
  socket.close(1006);
  capture.resolve(stream);
  await pendingStart;
  assert.equal(stream.track.readyState, "ended");
  assert.equal(voice.screenShareStarting.value, false);
  assert.equal(socket.messages.some(message => message.type === "screenShareStart"), false);
});

test("shared message validation rejects malformed directories without disturbing valid state", async () => {
  const socket = await connect();
  socket.receive({ type: "channelList", channels: [{ id: "1", parentID: "0", name: "Lobby" }] });
  socket.receive({ type: "channelList", channels: [{ id: "1", parentID: "0", name: { invalid: true } }] });
  assert.deepEqual(voice.channels.map(channel => channel.name), ["Lobby"]);
});

test("a microphone permission result after disconnect is cancelled and its track stopped", async () => {
  const permission = deferred();
  const stream = microphoneStream();
  navigator.mediaDevices.getUserMedia = () => permission.promise;
  const pending = voice.ensureMicrophone();
  const cancelled = assert.rejects(pending, { name: "AbortError" });
  voice.disconnect();
  permission.resolve(stream);
  await cancelled;
  assert.equal(stream.track.readyState, "ended");
  assert.equal(voice.state.microphoneErrorCode, "");
});

test("a new connection acquires its own microphone while old permission is still pending", async () => {
  const oldPermission = deferred();
  const oldStream = microphoneStream();
  let requests = 0;
  navigator.mediaDevices.getUserMedia = () => ++requests === 1 ? oldPermission.promise : Promise.resolve(microphoneStream());
  const first = await connect();
  first.receive({ type: "connected", tsClientId: 1 });
  await nextTurn();
  const second = await connect();
  second.receive({ type: "connected", tsClientId: 2 });
  await nextTurn();
  const observedRequests = requests;
  oldPermission.resolve(oldStream);
  await nextTurn();
  assert.equal(observedRequests, 2);
  assert.equal(oldStream.track.readyState, "ended");
  assert.equal(voice.state.microphoneErrorCode, "");
});

test("accompaniment permission arriving after disconnect releases every returned track", async () => {
  await connectWebRtc();
  const permission = deferred();
  const stream = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = () => permission.promise;
  const pending = voice.startAccompaniment();
  voice.disconnect();
  permission.resolve(stream);
  await pending;
  assert.equal(stream.track.readyState, "ended");
  assert.equal(voice.accompanimentActive.value, false);
});

test("a superseded accompaniment capture cannot replace or stop its successor", async () => {
  await connectWebRtc();
  const firstPermission = deferred();
  const old = microphoneStream();
  const current = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = () => firstPermission.promise;
  const first = voice.startAccompaniment();
  navigator.mediaDevices.getDisplayMedia = async () => current;
  await voice.startAccompaniment();
  firstPermission.resolve(old);
  await first;
  assert.equal(old.track.readyState, "ended");
  assert.equal(current.track.readyState, "live");
  assert.equal(voice.accompanimentActive.value, true);
});

test("stopping accompaniment while constraints are pending cancels the capture", async () => {
  await connectWebRtc();
  const constraints = deferred();
  const stream = microphoneStream();
  stream.track.applyConstraints = () => constraints.promise;
  navigator.mediaDevices.getDisplayMedia = async () => stream;
  const pending = voice.startAccompaniment();
  await nextTurn();
  await voice.stopAccompaniment();
  const stateAtStop = stream.track.readyState;
  constraints.resolve();
  await pending;
  assert.equal(stateAtStop, "ended", "cancellation must release capture before constraints settle");
  assert.equal(stream.track.readyState, "ended");
  assert.equal(voice.accompanimentActive.value, false);
});

test("an old accompaniment ended event cannot stop the replacement track", async () => {
  await connectWebRtc();
  const old = microphoneStream();
  const current = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = async () => old;
  await voice.startAccompaniment();
  navigator.mediaDevices.getDisplayMedia = async () => current;
  await voice.startAccompaniment();
  old.track.dispatchEvent(new Event("ended"));
  await nextTurn();
  assert.equal(current.track.readyState, "live");
  assert.equal(voice.accompanimentActive.value, true);
});

test("accompaniment allocation failure preserves the live microphone sender", async t => {
  const { socket, peer } = await connectWebRtc();
  const originalTrack = peer.sender.track;
  const candidate = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = async () => candidate;
  const context = AudioContextStub.instances.at(-1);
  const createSource = context.createMediaStreamSource.bind(context);
  t.mock.method(context, "createMediaStreamSource", stream => {
    if (stream === candidate) throw new Error("Cannot allocate accompaniment source");
    return createSource(stream);
  });
  await assert.rejects(voice.startAccompaniment(), /Cannot allocate/);
  assert.equal(originalTrack.readyState, "live");
  assert.equal(peer.sender.track, originalTrack);
  assert.equal(candidate.track.readyState, "ended");
  assert.equal(voice.accompanimentActive.value, false);
  assert.equal(socket.messages.some(message => message.type === "setAccompanimentActive" && message.payload.active), false);
});

test("failed accompaniment replacement keeps the previous capture and disconnects the candidate node", async t => {
  const { peer } = await connectWebRtc();
  const current = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = async () => current;
  await voice.startAccompaniment();
  const originalTrack = peer.sender.track;
  const candidate = microphoneStream();
  const failedNode = new AudioNodeStub();
  failedNode.connect = () => { throw new Error("Cannot connect accompaniment source"); };
  navigator.mediaDevices.getDisplayMedia = async () => candidate;
  const context = AudioContextStub.instances.at(-1);
  const createSource = context.createMediaStreamSource.bind(context);
  t.mock.method(context, "createMediaStreamSource", stream => stream === candidate ? failedNode : createSource(stream));
  await assert.rejects(voice.startAccompaniment(), /Cannot connect/);
  assert.equal(current.track.readyState, "live");
  assert.equal(voice.accompanimentActive.value, true);
  assert.equal(originalTrack.readyState, "live");
  assert.equal(candidate.track.readyState, "ended");
  assert.equal(failedNode.disconnects, 1);
});

test("starting and stopping accompaniment never ends the microphone sender track", async () => {
  const { peer } = await connectWebRtc();
  const originalTrack = peer.sender.track;
  const stream = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = async () => stream;
  await voice.startAccompaniment();
  assert.equal(originalTrack.readyState, "live");
  assert.equal(peer.sender.track, originalTrack);
  await voice.stopAccompaniment();
  assert.equal(originalTrack.readyState, "live");
  assert.equal(peer.sender.track, originalTrack);
  assert.equal(stream.track.readyState, "ended");
});

test("stopping accompaniment succeeds even when another output cannot be allocated", async t => {
  const { peer } = await connectWebRtc();
  const stream = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = async () => stream;
  await voice.startAccompaniment();
  const originalTrack = peer.sender.track;
  t.mock.method(AudioContextStub.instances.at(-1), "createMediaStreamDestination", () => { throw new Error("No output available"); });
  await voice.stopAccompaniment();
  assert.equal(originalTrack.readyState, "live");
  assert.equal(peer.sender.track, originalTrack);
  assert.equal(stream.track.readyState, "ended");
});

test("disconnect releases pending accompaniment without waiting for constraints", async () => {
  await connectWebRtc();
  const constraints = deferred();
  const stream = microphoneStream();
  stream.track.applyConstraints = () => constraints.promise;
  navigator.mediaDevices.getDisplayMedia = async () => stream;
  const pending = voice.startAccompaniment();
  await nextTurn();
  voice.disconnect();
  const stateAtDisconnect = stream.track.readyState;
  constraints.resolve();
  await pending;
  assert.equal(stateAtDisconnect, "ended");
  assert.equal(voice.accompanimentActive.value, false);
});

test("a newer accompaniment request immediately releases an older pending candidate", async () => {
  await connectWebRtc();
  const constraints = deferred();
  const old = microphoneStream();
  old.track.applyConstraints = () => constraints.promise;
  navigator.mediaDevices.getDisplayMedia = async () => old;
  const pending = voice.startAccompaniment();
  await nextTurn();
  const current = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = async () => current;
  await voice.startAccompaniment();
  const oldStateAtReplacement = old.track.readyState;
  constraints.resolve();
  await pending;
  assert.equal(oldStateAtReplacement, "ended");
  assert.equal(current.track.readyState, "live");
  assert.equal(voice.accompanimentActive.value, true);
});

test("capture ended during accompaniment preparation is never announced as active", async () => {
  const { socket } = await connectWebRtc();
  const constraints = deferred();
  const stream = microphoneStream();
  stream.track.applyConstraints = () => constraints.promise;
  navigator.mediaDevices.getDisplayMedia = async () => stream;
  const pending = voice.startAccompaniment();
  await nextTurn();
  stream.track.readyState = "ended";
  stream.track.dispatchEvent(new Event("ended"));
  constraints.resolve();
  await pending;
  assert.equal(voice.accompanimentActive.value, false);
  assert.equal(socket.messages.some(message => message.type === "setAccompanimentActive" && message.payload.active), false);
});

test("an optional content hint failure does not abandon or fail accompaniment capture", async () => {
  await connectWebRtc();
  const stream = microphoneStream();
  Object.defineProperty(stream.track, "contentHint", { set() { throw new Error("Hint unavailable"); } });
  navigator.mediaDevices.getDisplayMedia = async () => stream;
  await voice.startAccompaniment();
  assert.equal(voice.accompanimentActive.value, true);
  await voice.stopAccompaniment();
  assert.equal(stream.track.readyState, "ended");
});

test("failed initial WebRTC input allocation releases partial nodes and restores PCM fallback", async t => {
  const createGain = AudioContextStub.prototype.createGain;
  let gainCalls = 0;
  t.mock.method(AudioContextStub.prototype, "createGain", function () {
    if (++gainCalls === 3) throw new Error("Mixed input gain unavailable");
    return createGain.call(this);
  });
  const getUserMedia = navigator.mediaDevices.getUserMedia;
  let microphoneRequests = 0;
  navigator.mediaDevices.getUserMedia = async (...args) => { microphoneRequests++; return getUserMedia(...args); };
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  await nextTurn();
  assert.equal(TestPeer.instances[0].connectionState, "closed");
  const destinationStates = AudioContextStub.destinations.map(node => node.stream.track.readyState);
  assert.ok(destinationStates.includes("ended"), "failed WebRTC mix destination is released");
  assert.ok(destinationStates.filter(state => state === "live").length >= 2, "dry and processed capture taps stay live for PCM fallback");
  assert.ok(AudioContextStub.mediaSources[1].disconnects > 0);
  assert.equal(voice.state.microphoneErrorCode, "");
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assert.match(voice.state.audioNotice, /WEBRTC_NEGOTIATION_FAILED/);
  assert.match(voice.state.audioNotice, /已自动切换到兼容传输/);
  assert.equal(microphoneRequests, 1);
  assert.equal(AudioContextStub.processors.length, 1);
  assertCompatibilityAudio(socket);
  assert.equal(voice.state.connected, true);
  assert.equal(voice.state.tsClientId, 1);
  assert.equal(TestSocket.instances.length, 1);
});

test("a failing mix-node disconnect cannot prevent peer and microphone cleanup", async t => {
  const microphone = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => microphone;
  const { peer } = await connectWebRtc();
  const outputTrack = peer.sender.track;
  t.mock.method(AudioContextStub.mediaSources[1], "disconnect", () => { throw new Error("Node already unavailable"); }, { times: 1 });
  assert.doesNotThrow(() => voice.disconnect());
  assert.equal(peer.connectionState, "closed");
  assert.equal(outputTrack.readyState, "ended");
  assert.equal(microphone.track.readyState, "ended");
});

test("audio setup failure shows a distinct accompaniment message in every language", async t => {
  await connectWebRtc();
  navigator.mediaDevices.getDisplayMedia = async () => microphoneStream();
  t.mock.method(AudioContextStub.instances.at(-1), "createMediaStreamSource", () => { throw new Error("Source unavailable"); });
  const scope = effectScope();
  t.after(() => scope.stop());
  for (const language of ["zh", "en", "de", "ru", "ja"]) {
    const messages = [];
    const translations = webClientTranslations[language];
    const controls = scope.run(() => useWebClientAudioControls({ ...voice, settingsOpen: ref(false),
      localizedMessage: value => value, showToast: message => messages.push(message), t: key => translations[key] }));
    await controls.toggleAccompaniment();
    assert.equal(voice.accompanimentErrorCode.value, "audio");
    assert.equal(messages.at(-1), translations.accompanimentAudioFailed);
    assert.ok(messages.at(-1));
    assert.notEqual(messages.at(-1), translations.accompanimentPermissionDenied);
  }
});

test("accompaniment keeps display processing off and preserves microphone mute and gain", async () => {
  const { peer, socket } = await connectWebRtc();
  const originalTrack = peer.sender.track;
  const micGain = AudioContextStub.gains.at(-1);
  voice.setInputVolume(0.4);
  const audio = microphoneStream();
  const video = displayStream();
  audio.track.contentHint = "";
  let applied, requested;
  audio.track.applyConstraints = async value => { applied = value; throw new Error("Optional constraints unavailable"); };
  navigator.mediaDevices.getSupportedConstraints = () => ({ restrictOwnAudio: true });
  navigator.mediaDevices.getDisplayMedia = async options => {
    requested = options;
    return { getTracks: () => [audio.track, video.track], getAudioTracks: () => [audio.track], getVideoTracks: () => [video.track] };
  };
  await voice.startAccompaniment();
  assert.deepEqual(applied, { autoGainControl: false, echoCancellation: false, noiseSuppression: false });
  assert.deepEqual(requested.audio, { ...applied, restrictOwnAudio: true });
  assert.equal(requested.selfBrowserSurface, "exclude");
  assert.equal(requested.systemAudio, "include");
  assert.equal(requested.windowAudio, "window");
  assert.equal(audio.track.contentHint, "music");
  assert.equal(video.track.readyState, "ended");
  assert.equal(micGain.gain.value, 0.4);
  voice.setMicrophoneMuted(true);
  assert.equal(micGain.gain.value, 0);
  assert.equal(audio.track.readyState, "live");
  voice.setInputVolume(0.7);
  assert.equal(micGain.gain.value, 0);
  voice.setMicrophoneMuted(false);
  assert.equal(micGain.gain.value, 0.7);
  audio.track.readyState = "ended";
  audio.track.dispatchEvent(new Event("ended"));
  assert.equal(voice.accompanimentActive.value, false);
  assert.equal(peer.sender.track, originalTrack);
  assert.equal(originalTrack.readyState, "live");
  assert.deepEqual(socket.messages.filter(message => message.type === "setAccompanimentActive").map(message => message.payload.active), [true, false]);
});

test("an old accompaniment permission rejection cannot change a successful replacement", async () => {
  await connectWebRtc();
  const permission = deferred();
  navigator.mediaDevices.getDisplayMedia = () => permission.promise;
  const old = voice.startAccompaniment();
  const stream = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = async () => stream;
  await voice.startAccompaniment();
  permission.reject(new DOMException("Old permission denied", "NotAllowedError"));
  await old;
  assert.equal(voice.accompanimentActive.value, true);
  assert.equal(voice.accompanimentErrorCode.value, "");
  assert.equal(stream.track.readyState, "live");
});

test("a failed source selection preserves active accompaniment and disconnect clears its error", async () => {
  const { peer } = await connectWebRtc();
  const stream = microphoneStream();
  navigator.mediaDevices.getDisplayMedia = async () => stream;
  await voice.startAccompaniment();
  const rejected = displayStream();
  navigator.mediaDevices.getDisplayMedia = async () => rejected;
  await assert.rejects(voice.startAccompaniment(), /no audio/);
  assert.equal(voice.accompanimentErrorCode.value, "noAudio");
  assert.equal(rejected.track.readyState, "ended");
  assert.equal(stream.track.readyState, "live");
  assert.equal(peer.sender.track.readyState, "live");
  assert.equal(voice.accompanimentActive.value, true);
  voice.disconnect();
  assert.equal(voice.accompanimentActive.value, false);
  assert.equal(voice.accompanimentErrorCode.value, "");
});

test("an unavailable microphone analyser releases its partial source without failing voice", async () => {
  const { peer } = await connectWebRtc();
  assert.equal(AudioContextStub.mediaSources[2].disconnects, 1);
  assert.notEqual(peer.connectionState, "closed");
  assert.equal(peer.sender.track.readyState, "live");
});

test("a failed microphone meter connection releases all prepared meter nodes", async t => {
  const analyser = new AudioNodeStub();
  analyser.connect = () => { throw new Error("Meter unavailable"); };
  t.mock.method(AudioContextStub.prototype, "createAnalyser", () => analyser);
  const { peer } = await connectWebRtc();
  assert.equal(AudioContextStub.mediaSources[2].disconnects, 1);
  assert.equal(analyser.disconnects, 1);
  assert.equal(AudioContextStub.gains.at(-1).disconnects, 1);
  assert.equal(peer.sender.track.readyState, "live");
});

test("a queued old microphone meter tick cannot read or change a replacement session", async t => {
  const meter = enableMicrophoneMeter(t);
  await connectWebRtc();
  const oldTick = meter.intervals[0].callback;
  await connectWebRtc();
  const current = meter.analysers.at(-1);
  oldTick();
  assert.equal(current.reads, 0);
  assert.equal(voice.micLevel.value, 0);
  assert.ok(meter.cleared.includes(meter.intervals[0]));
});

test("WebRTC metering and speaking detection follow the manual microphone gain", async t => {
  const meter = enableMicrophoneMeter(t);
  await connectWebRtc();
  voice.setVoxThreshold(0.04);
  voice.setInputVolume(0.25);
  meter.intervals[0].callback();
  assert.ok(Math.abs(voice.micLevel.value - 0.15) < 0.00001);
  assert.equal(voice.speakingIds.has(1), false);
  voice.setInputVolume(1);
  meter.intervals[0].callback();
  assert.ok(Math.abs(voice.micLevel.value - 0.6) < 0.00001);
  assert.equal(voice.speakingIds.has(1), true);
  voice.setInputVolume(0);
  meter.intervals[0].callback();
  assert.equal(voice.micLevel.value, 0);
  assert.equal(voice.speakingIds.has(1), false);
});

test("a microphone analyser read failure stops only the meter and clears its level", async t => {
  const meter = enableMicrophoneMeter(t);
  const { peer } = await connectWebRtc();
  meter.intervals[0].callback();
  assert.ok(voice.micLevel.value > 0);
  meter.analysers[0].getFloatTimeDomainData = () => { throw new Error("Analyser closed"); };
  assert.doesNotThrow(() => meter.intervals[0].callback());
  assert.equal(voice.micLevel.value, 0);
  assert.ok(meter.cleared.includes(meter.intervals[0]));
  assert.equal(meter.analysers[0].disconnects, 1);
  assert.equal(AudioContextStub.mediaSources[2].disconnects, 1);
  assert.equal(AudioContextStub.gains.at(-1).disconnects, 1);
  assert.notEqual(peer.connectionState, "closed");
  assert.equal(peer.sender.track.readyState, "live");
});

test("a meter disconnect failure cannot interrupt the remaining session cleanup", async t => {
  const meter = enableMicrophoneMeter(t);
  const microphone = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => microphone;
  const { peer } = await connectWebRtc();
  t.mock.method(AudioContextStub.mediaSources[2], "disconnect", () => { throw new Error("Meter already closed"); }, { times: 1 });
  assert.doesNotThrow(() => voice.disconnect());
  assert.equal(peer.connectionState, "closed");
  assert.equal(microphone.track.readyState, "ended");
  assert.equal(meter.analysers[0].disconnects, 1);
  assert.equal(AudioContextStub.gains.at(-1).disconnects, 1);
});

test("microphone metering preserves its cadence and bounded level and stops on disconnect", async t => {
  const meter = enableMicrophoneMeter(t);
  await connectWebRtc();
  assert.equal(meter.intervals[0].delay, 50);
  meter.intervals[0].callback();
  assert.ok(Math.abs(voice.micLevel.value - 0.6) < 0.00001);
  meter.analysers[0].level = 0.8;
  meter.intervals[0].callback();
  assert.equal(voice.micLevel.value, 1);
  voice.disconnect();
  assert.equal(voice.micLevel.value, 0);
  const reads = meter.analysers[0].reads;
  meter.intervals[0].callback();
  assert.equal(meter.analysers[0].reads, reads);
});

test("a rejected old WebRTC answer cannot force the new peer into failure", async () => {
  const first = await connectWebRtc();
  const answer = deferred();
  first.peer.setRemoteDescription = () => answer.promise;
  first.socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "old-answer" } } });
  const current = await connectWebRtc();
  answer.reject(new Error("old peer closed"));
  await nextTurn();
  assert.notEqual(current.peer.connectionState, "closed");
  assert.equal(current.socket.messages.some(message => message.type === "webrtcStop"), false);
  assert.equal(voice.state.audioNoticeCode, "");
});

test("a successful old WebRTC answer cannot activate WebRTC for a replacement compatibility session", async () => {
  const first = await connectWebRtc();
  const answer = deferred();
  first.peer.setRemoteDescription = () => answer.promise;
  first.socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "old-answer" } } });
  const current = await connect();
  current.receive({ type: "connected", tsClientId: 2 });
  await nextTurn();
  answer.resolve();
  await nextTurn();
  voice.setVolume(9, 0.4);
  assert.equal(current.messages.some(message => message.type === "setMemberVolume"), false);
  assert.equal(voice.state.audioNoticeCode, "");
  AudioContextStub.processors.at(-1).onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(960).fill(0.2) } });
  assert.ok(current.messages.some(message => message instanceof ArrayBuffer && message.byteLength === 1920));
});

test("an answer without connected media keeps compatibility audio and a retry can time out", async t => {
  const deadlines = [];
  const setTimer = window.setTimeout.bind(window);
  t.mock.method(window, "setTimeout", (callback, ms) => {
    if (ms === 15_000) deadlines.push(callback);
    return setTimer(callback, ms);
  });
  TestPeer.connectOnAnswer = false;
  const {socket,peer} = await connectWebRtc({ negotiateOnly: true });
  peer.connectionState = "connecting";
  socket.receive({type:"webrtcAnswer",payload:{sdp:{type:"answer",sdp:"no-media"}}});
  await nextTurn();
  assertCompatibilityAudio(socket);
  assert.equal((await audioSample(socket)).transport, "negotiating");
  assert.equal(deadlines.length, 1);
  deadlines[0]();
  await nextTurn();
  assert.equal(peer.connectionState, "closed");
  assert.match(voice.state.audioNotice, /WEBRTC_CONNECTION_TIMEOUT/);
  assertCompatibilityAudio(socket);
});

test("reconnect WebRTC keeps compatibility audio until ready without reconnecting TeamSpeak", async () => {
  const getUserMedia = navigator.mediaDevices.getUserMedia;
  let microphoneRequests = 0;
  navigator.mediaDevices.getUserMedia = async (...args) => { microphoneRequests++; return getUserMedia(...args); };
  const { socket, peer } = await connectWebRtc();
  socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "initial-answer" } } });
  await nextTurn();
  assertNoCompatibilityAudio(socket);
  peer.connectionState = "failed";
  peer.onconnectionstatechange();
  await nextTurn();
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assertCompatibilityAudio(socket);
  const pending = voice.reconnectWebRtc();
  assert.equal(voice.state.webrtcReconnecting, true);
  assert.equal(TestSocket.instances.length, 1);
  assert.equal(voice.state.connected, true);
  assert.equal(voice.state.tsClientId, 1);
  await pending;
  const current = TestPeer.instances.at(-1);
  assert.notEqual(current, peer);
  assert.notEqual(current.connectionState, "closed");
  assert.equal(socket.messages.filter(message => message.type === "webrtcOffer").length, 2);
  assert.equal(socket.messages.filter(message => message.type === "webrtcStop").length, 1);
  assert.equal(microphoneRequests, 1);
  assert.equal(voice.state.webrtcReconnecting, true);
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assertCompatibilityAudio(socket);
  TestPeer.connectOnAnswer = false;
  socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "reconnected-answer" } } });
  await nextTurn();
  assert.equal(current.remoteDescription.sdp, "reconnected-answer");
  assert.equal(voice.state.webrtcReconnecting, true);
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assertCompatibilityAudio(socket);
  current.connectionState = "connected";
  current.onconnectionstatechange();
  await nextTurn();
  assert.equal(voice.state.webrtcReconnecting, false);
  assert.equal(voice.state.audioNoticeCode, "");
  assert.equal(voice.state.connected, true);
  assert.equal(voice.state.tsClientId, 1);
  assert.equal(TestSocket.instances.length, 1);
  assertNoCompatibilityAudio(socket);
  assert.equal((await audioSample(socket)).transport, "webrtc");
});

test("a failed WebRTC reconnect keeps compatibility audio and the retry banner", async () => {
  const { socket, peer } = await connectWebRtc();
  peer.connectionState = "failed";
  peer.onconnectionstatechange();
  await nextTurn();
  assertCompatibilityAudio(socket);
  await voice.reconnectWebRtc();
  const retry = TestPeer.instances.at(-1);
  assert.equal(socket.messages.filter(message => message.type === "webrtcOffer").length, 2);
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assertCompatibilityAudio(socket);
  retry.connectionState = "failed";
  retry.onconnectionstatechange();
  await nextTurn();
  assert.equal(retry.connectionState, "closed");
  assert.equal(voice.state.webrtcReconnecting, false);
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assert.equal(voice.state.connected, true);
  assert.equal(TestSocket.instances.length, 1);
  assert.equal(socket.messages.filter(message => message.type === "webrtcStop").length, 2);
  assertCompatibilityAudio(socket);
  await voice.reconnectWebRtc();
  assert.equal(socket.messages.filter(message => message.type === "webrtcOffer").length, 3);
  assert.equal(TestSocket.instances.length, 1);
  assert.equal(voice.state.webrtcReconnecting, true);
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assertCompatibilityAudio(socket);
});

test("a stale answer from a failed attempt cannot complete a WebRTC reconnect", async () => {
  const first = await connectWebRtc();
  const answer = deferred();
  first.peer.setRemoteDescription = () => answer.promise;
  first.socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "old-answer" } } });
  first.peer.connectionState = "failed";
  first.peer.onconnectionstatechange();
  await nextTurn();
  await voice.reconnectWebRtc();
  const current = TestPeer.instances.at(-1);
  answer.resolve();
  await nextTurn();
  assert.equal(current.remoteDescription, null);
  assert.notEqual(current.connectionState, "closed");
  assert.equal(voice.state.webrtcReconnecting, true);
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assert.equal(first.socket.messages.filter(message => message.type === "webrtcStop").length, 1);
  assert.equal(first.socket.messages.filter(message => message.type === "webrtcOffer").length, 2);
  assertCompatibilityAudio(first.socket);
  first.socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "current-answer" } } });
  await nextTurn();
  assert.equal(current.remoteDescription.sdp, "current-answer");
  assert.equal(voice.state.webrtcReconnecting, false);
  assert.equal(voice.state.audioNoticeCode, "");
  assertNoCompatibilityAudio(first.socket);
});

test("a stale peer state event cannot fail a successful WebRTC reconnect", async () => {
  const first = await connectWebRtc();
  const staleStateChange = first.peer.onconnectionstatechange;
  first.peer.connectionState = "failed";
  first.peer.onconnectionstatechange();
  await nextTurn();
  await voice.reconnectWebRtc();
  const current = TestPeer.instances.at(-1);
  first.socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "current-answer" } } });
  await nextTurn();
  staleStateChange();
  await nextTurn();
  assert.notEqual(current.connectionState, "closed");
  assert.equal(voice.state.audioNoticeCode, "");
  assert.equal(first.socket.messages.filter(message => message.type === "webrtcStop").length, 1);
  assertNoCompatibilityAudio(first.socket);
});

test("a stale peer failure cannot disable a replacement compatibility session", async () => {
  const first = await connectWebRtc();
  const staleStateChange = first.peer.onconnectionstatechange;
  const current = await connect();
  current.receive({ type: "connected", tsClientId: 2 });
  await nextTurn();
  first.peer.connectionState = "failed";
  staleStateChange();
  await nextTurn();
  assert.equal(voice.state.audioNoticeCode, "");
  assert.equal(current.messages.some(message => message.type === "webrtcStop"), false);
  AudioContextStub.processors.at(-1).onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(960).fill(0.2) } });
  assert.ok(current.messages.some(message => message instanceof ArrayBuffer && message.byteLength === 1920));
  receiveAudio(current);
  assert.equal(AudioDecoderStub.instances.length, 1);
});

test("a queued track event from a closed peer cannot replace current playback", async () => {
  const first = await connectWebRtc();
  const oldOnTrack = first.peer.ontrack;
  const current = await connectWebRtc();
  current.peer.ontrack({ streams: [microphoneStream()] });
  const output = [...audioElements][0];
  oldOnTrack({ streams: [microphoneStream()] });
  assert.deepEqual([...audioElements], [output]);
});

test("a late playback rejection does not restore notices or retry listeners after disconnect", async () => {
  const { peer } = await connectWebRtc();
  const playback = deferred();
  const output = new TestAudioElement();
  output.play = () => playback.promise;
  document.createElement = () => output;
  peer.ontrack({ streams: [microphoneStream()] });
  voice.disconnect();
  playback.reject(new Error("autoplay blocked"));
  await nextTurn();
  assert.equal(voice.state.audioNoticeCode, "");
  assert.equal(audioElements.size, 0);
});

test("a playback pause failure cannot prevent peer and microphone cleanup", async t => {
  const microphone = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => microphone;
  const { peer } = await connectWebRtc();
  peer.ontrack({ streams: [microphoneStream()] });
  const output = [...audioElements][0];
  t.mock.method(output, "pause", () => { throw new Error("Playback unavailable"); }, { times: 1 });
  assert.doesNotThrow(() => voice.disconnect());
  assert.equal(peer.connectionState, "closed");
  assert.equal(microphone.track.readyState, "ended");
  assert.equal(audioElements.size, 0);
  assert.equal(output.srcObject, null);
});

test("a peer close failure cannot prevent microphone and session cleanup", async t => {
  const microphone = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => microphone;
  const { peer } = await connectWebRtc();
  t.mock.method(peer, "close", () => { throw new Error("Peer unavailable"); }, { times: 1 });
  assert.doesNotThrow(() => voice.disconnect());
  assert.equal(microphone.track.readyState, "ended");
  assert.equal(voice.state.connected, false);
  assert.equal(voice.ws.value, null);
  assert.equal(peer.ontrack, null);
  assert.equal(browserTimers.size, 0);
});

test("a playback setup failure releases its element and restores compatibility audio", async () => {
  const { peer, socket } = await connectWebRtc();
  const output = new TestAudioElement();
  let removed = false;
  output.remove = () => { removed = true; audioElements.delete(output); };
  Object.defineProperty(output, "srcObject", { set(value) { if (value) throw new Error("Playback source unavailable"); } });
  document.createElement = () => output;
  assert.doesNotThrow(() => peer.ontrack({ streams: [microphoneStream()] }));
  await nextTurn();
  assert.equal(removed, true);
  assert.equal(peer.connectionState, "closed");
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assert.match(voice.state.audioNotice, /WEBRTC_PLAYBACK_FAILED/);
  assert.equal(voice.state.microphoneErrorCode, "");
  assert.equal(socket.messages.filter(message => message.type === "webrtcStop").length, 1);
  assertCompatibilityAudio(socket);
});

test("a queued old playback retry cannot play a replacement session", async t => {
  let retry;
  const addListener = window.addEventListener.bind(window);
  t.mock.method(window, "addEventListener", (type, callback, options) => {
    if (type === "pointerdown") retry = callback;
    addListener(type, callback, options);
  });
  const first = await connectWebRtc();
  const blocked = new TestAudioElement();
  blocked.play = async () => { throw new Error("Gesture required"); };
  document.createElement = () => blocked;
  first.peer.ontrack({ streams: [microphoneStream()] });
  await nextTurn();
  const oldRetry = retry;
  assert.equal(typeof oldRetry, "function");
  const next = await connectWebRtc();
  const output = new TestAudioElement();
  let plays = 0;
  output.play = async () => { plays++; };
  document.createElement = () => output;
  next.peer.ontrack({ streams: [microphoneStream()] });
  await nextTurn();
  assert.equal(plays, 1);
  oldRetry();
  await nextTurn();
  assert.equal(plays, 1);
  assert.equal(voice.state.audioNoticeCode, "");
});

test("overlapping playback retry gestures share one in-flight play attempt", async () => {
  const { peer } = await connectWebRtc();
  const output = new TestAudioElement();
  const playback = deferred();
  let plays = 0;
  output.play = () => ++plays === 1 ? Promise.reject(new Error("Gesture required")) : playback.promise;
  document.createElement = () => output;
  peer.ontrack({ streams: [microphoneStream()] });
  await nextTurn();
  window.dispatchEvent(new Event("pointerdown"));
  window.dispatchEvent(new Event("keydown"));
  const attempts = plays;
  playback.resolve();
  await nextTurn();
  assert.equal(attempts, 2);
  assert.equal(voice.state.audioNoticeCode, "");
});

test("failed WebRTC signaling still releases resources and restores compatibility capture", async t => {
  t.mock.method(TestPeer.prototype, "createOffer", async () => { throw new Error("Negotiation unavailable"); });
  const send = TestSocket.prototype.send;
  t.mock.method(TestSocket.prototype, "send", function (raw) {
    if (typeof raw === "string" && JSON.parse(raw).type === "webrtcStop") throw new Error("Signal send failed");
    return send.call(this, raw);
  });
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  await nextTurn();
  assert.equal(TestPeer.instances[0].connectionState, "closed");
  assert.equal(voice.state.microphoneErrorCode, "");
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assert.equal(AudioContextStub.processors.length, 1);
  assertCompatibilityAudio(socket);
});

test("a WebRTC failure does not request fallback microphone permission", async () => {
  const { peer, socket } = await connectWebRtc();
  const getUserMedia = navigator.mediaDevices.getUserMedia;
  let microphoneRequests = 0;
  navigator.mediaDevices.getUserMedia = async (...args) => { microphoneRequests++; return getUserMedia(...args); };
  peer.connectionState = "failed";
  peer.onconnectionstatechange();
  await nextTurn();
  assert.equal(microphoneRequests, 0);
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assertCompatibilityAudio(socket);
});

test("an old answer timeout cannot hide the replacement deadline from cleanup", async t => {
  const timers = [];
  const setTimer = window.setTimeout.bind(window);
  t.mock.method(window, "setTimeout", (callback, ms) => {
    if (ms === 8000) timers.push(callback);
    return setTimer(callback, ms);
  });
  await connectWebRtc();
  await connectWebRtc();
  timers[0]();
  voice.disconnect();
  assert.equal(browserTimers.size, 0);
});

test("disconnect settles an audio probe while browser stats are still pending", async () => {
  const { peer, socket } = await connectWebRtc();
  const stats = deferred();
  peer.getStats = () => stats.promise;
  let settled = false;
  const pending = voice.measureVoiceAudioStatus().then(sample => { settled = true; return sample; });
  const request = socket.messages.find(message => message.type === "audioStatsProbe");
  socket.receive({ type: "audioStats", sequence: request.payload.sequence, stats: { transport: "webrtc" } });
  voice.disconnect();
  await nextTurn();
  const settledAtDisconnect = settled;
  stats.resolve(new Map());
  const result = await pending;
  assert.equal(settledAtDisconnect, true);
  assert.equal(result, null);
});

test("an audio probe keeps its deadline after the gateway replies", async () => {
  const { peer, socket } = await connectWebRtc();
  const stats = deferred();
  peer.getStats = () => stats.promise;
  let settled = false;
  const pending = voice.measureVoiceAudioStatus(10).then(sample => { settled = true; return sample; });
  const request = socket.messages.find(message => message.type === "audioStatsProbe");
  socket.receive({ type: "audioStats", sequence: request.payload.sequence, stats: { transport: "webrtc" } });
  await new Promise(resolve => setTimeout(resolve, 25));
  const settledAtDeadline = settled;
  stats.resolve(new Map());
  const result = await pending;
  assert.equal(settledAtDeadline, true);
  assert.equal(result, null);
});

test("an old peer's browser stats cannot be combined with a replacement peer", async () => {
  const { peer, socket } = await connectWebRtc();
  const stats = deferred();
  peer.getStats = () => stats.promise;
  const pending = voice.measureVoiceAudioStatus();
  const request = socket.messages.find(message => message.type === "audioStatsProbe");
  socket.receive({ type: "audioStats", sequence: request.payload.sequence, stats: { transport: "webrtc" } });
  await voice.setInputDevice("replacement");
  assert.notEqual(TestPeer.instances.at(-1), peer);
  stats.resolve(new Map());
  assert.equal(await pending, null);
});

test("a failed audio probe send completes without an unhandled diagnostic rejection", async t => {
  const { socket } = await connectWebRtc();
  const send = socket.send.bind(socket);
  t.mock.method(socket, "send", raw => {
    if (typeof raw === "string" && JSON.parse(raw).type === "audioStatsProbe") throw new Error("Probe send failed");
    return send(raw);
  });
  assert.equal(await voice.measureVoiceAudioStatus(), null);
});

test("a current audio probe retains browser metrics and accepts missing browser stats", async () => {
  const { peer, socket } = await connectWebRtc();
  peer.getStats = async () => new Map([
    ["out", { type: "outbound-rtp", kind: "audio", bytesSent: 100, packetsSent: 10 }],
    ["remote", { type: "remote-inbound-rtp", kind: "audio", packetsLost: 2, roundTripTime: 0.05 }],
  ]);
  const pending = voice.measureVoiceAudioStatus();
  const request = socket.messages.find(message => message.type === "audioStatsProbe");
  socket.receive({ type: "audioStats", sequence: request.payload.sequence, stats: { transport: "webrtc", tsSendFrames: 12 } });
  const sample = await pending;
  assert.equal(sample.transport, "webrtc");
  assert.equal(sample.bridge.tsSendFrames, 12);
  assert.equal(sample.browser.outboundPackets, 10);
  assert.equal(sample.browser.outboundBytes, 100);
  assert.equal(sample.browser.outboundRttMs, 50);
  assert.equal(sample.browser.outboundLossPercent, 20);
  peer.getStats = async () => { throw new Error("Stats unavailable"); };
  const missing = voice.measureVoiceAudioStatus();
  const nextRequest = socket.messages.filter(message => message.type === "audioStatsProbe").at(-1);
  socket.receive({ type: "audioStats", sequence: nextRequest.payload.sequence, stats: { transport: "webrtc" } });
  assert.equal((await missing).browser, null);
});

async function audioSample(socket, bridge = {}) {
  const pending = voice.measureVoiceAudioStatus();
  const request = socket.messages.filter(message => message.type === "audioStatsProbe").at(-1);
  socket.receive({ type: "audioStats", sequence: request.payload.sequence, stats: { transport: "websocket", ...bridge } });
  return pending;
}

test("diagnostic sample scopes follow peer replacement and WebRTC failure on one socket", async () => {
  const { socket } = await connectWebRtc();
  const first = await audioSample(socket);
  const next = await audioSample(socket);
  assert.equal(typeof first.scopeId, "number");
  assert.equal(next.scopeId, first.scopeId);
  await voice.setInputDevice("replacement");
  const replaced = await audioSample(socket);
  assert.notEqual(replaced.scopeId, first.scopeId);
  socket.receive({ type: "webrtcError", code: "WEBRTC_UNAVAILABLE" });
  await nextTurn();
  const failed = await audioSample(socket);
  assert.notEqual(failed.scopeId, replaced.scopeId);
  assert.equal(failed.transport, "websocket");
  assert.match(voice.state.audioNotice, /WEBRTC_UNAVAILABLE/);
  assertCompatibilityAudio(socket);
});

test("session recovery resets compatibility diagnostics without mutating old snapshots", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await nextTurn();
  receiveAudio(socket);
  receiveAudio(socket);
  socket.onmessage({ data: new Uint8Array([1, 2]).buffer });
  const previous = await audioSample(socket);
  assert.equal(previous.fallbackPlayback.framesReceived, 2);
  assert.equal(previous.fallbackPlayback.framesDropped, 1);
  socket.receive({ type: "disconnected", recoverable: true });
  socket.receive({ type: "connected", tsClientId: 2 });
  await nextTurn();
  const current = await audioSample(socket);
  assert.notEqual(current.scopeId, previous.scopeId);
  assert.deepEqual(current.fallbackPlayback, {
    framesReceived: 0, framesDropped: 0, decodeErrors: 0,
    bufferTargetMs: 0, bufferResets: 0, maxBufferAheadMs: 0,
    skippedFrames: 0, concealedFrames: 0, lateFrames: 0,
  });
  assert.equal(previous.fallbackPlayback.framesReceived, 2);
});

test("a probe started before peer allocation cannot survive a failed transport attempt", async t => {
  t.mock.method(TestPeer.prototype, "createOffer", async () => { throw new Error("Offer unavailable"); });
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  const pending = voice.measureVoiceAudioStatus();
  const request = socket.messages.filter(message => message.type === "audioStatsProbe").at(-1);
  await nextTurn();
  assert.equal(TestPeer.instances.at(-1).connectionState, "closed");
  socket.receive({ type: "audioStats", sequence: request.payload.sequence, stats: { transport: "websocket" } });
  assert.equal(await pending, null);
});

test("disconnect clears the WebRTC answer deadline immediately", async () => {
  await connectWebRtc({ negotiateOnly: true });
  assert.ok(browserTimers.size > 0);
  voice.disconnect();
  assert.equal(browserTimers.size, 0);
});

test("negotiation failure keeps the session and starts PCM compatibility capture", async t => {
  t.mock.method(TestPeer.prototype, "createOffer", async () => { throw new Error("negotiation failed"); });
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  await nextTurn();
  assert.equal(TestPeer.instances[0].connectionState, "closed");
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assert.match(voice.state.audioNotice, /WEBRTC_NEGOTIATION_FAILED/);
  assert.equal(voice.state.microphoneErrorCode, "");
  assert.equal(AudioContextStub.processors.length, 1);
  assertCompatibilityAudio(socket);
  assert.equal(socket.messages.filter(message => message.type === "webrtcStop").length, 1);
});

test("track setup failure releases the peer and starts compatibility capture", async t => {
  t.mock.method(TestPeer.prototype, "addTrack", () => { throw new Error("track rejected"); });
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  await nextTurn();
  assert.equal(TestPeer.instances[0].connectionState, "closed");
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assert.equal(voice.state.microphoneErrorCode, "");
  assert.equal(AudioContextStub.processors.length, 1);
  assertCompatibilityAudio(socket);
});

test("a relay-only WebRTC policy without TURN fails into compatibility capture", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true, voiceIceTransportPolicy: "relay", voiceIceServers: [] });
  await nextTurn();
  assert.equal(TestPeer.instances.length, 0);
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assert.match(voice.state.audioNotice, /WEBRTC_NO_RELAY/);
  assert.equal(AudioContextStub.processors.length, 1);
  assertCompatibilityAudio(socket);
});

test("an answer timeout keeps the session and offers a WebRTC retry", async t => {
  const deadlines = [];
  const setTimer = window.setTimeout.bind(window);
  t.mock.method(window, "setTimeout", (callback, ms) => {
    if (ms === 8_000) deadlines.push(callback);
    return setTimer(callback, ms);
  });
  const { socket, peer } = await connectWebRtc({ negotiateOnly: true });
  assert.equal(deadlines.length, 1);
  deadlines[0]();
  await nextTurn();
  assert.equal(peer.connectionState, "closed");
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assert.match(voice.state.audioNotice, /WEBRTC_ANSWER_TIMEOUT/);
  assert.equal(voice.state.connected, true);
  assertCompatibilityAudio(socket);
  await voice.reconnectWebRtc();
  assert.equal(socket.messages.filter(message => message.type === "webrtcOffer").length, 2);
  assert.equal(TestSocket.instances.length, 1);
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assertCompatibilityAudio(socket);
});

test("a rejected current answer releases WebRTC and restores compatibility capture", async () => {
  const { socket, peer } = await connectWebRtc();
  peer.setRemoteDescription = async () => { throw new Error("Answer rejected"); };
  socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "rejected-answer" } } });
  await nextTurn();
  assert.equal(peer.connectionState, "closed");
  assert.equal(voice.state.audioNoticeCode, "WEBRTC_FAILED");
  assert.match(voice.state.audioNotice, /WEBRTC_ANSWER_REJECTED/);
  assert.equal(socket.messages.filter(message => message.type === "webrtcStop").length, 1);
  assertCompatibilityAudio(socket);
});

test("a current answer completes negotiation and removes its timeout", async () => {
  const { socket, peer } = await connectWebRtc();
  socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "current-answer" } } });
  await nextTurn();
  assert.equal(peer.remoteDescription.sdp, "current-answer");
  // Only the 20 s application heartbeat may still be scheduled; the answer
  // deadline must be gone.
  assert.equal(browserTimers.size, 1);
  assert.equal(socket.messages.some(message => message.type === "webrtcStop"), false);
});

test("disconnect cancels an ICE gathering wait without sending an offer", async t => {
  t.mock.method(TestPeer.prototype, "setLocalDescription", async function(description) {
    this.localDescription = description;
    this.iceGatheringState = "gathering";
  });
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  await nextTurn();
  assert.ok(browserTimers.size > 0);
  voice.disconnect();
  await nextTurn();
  assert.equal(browserTimers.size, 0);
  assert.equal(socket.messages.some(message => message.type === "webrtcOffer"), false);
  assert.equal(voice.state.microphoneErrorCode, "");
});

test("an offer rejected after a new connection opens cannot report a microphone error", async t => {
  const oldOffer = deferred();
  let calls = 0;
  t.mock.method(TestPeer.prototype, "createOffer", () => ++calls === 1 ? oldOffer.promise : Promise.resolve({ type: "offer", sdp: "new-offer" }));
  const old = await connect();
  old.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  await nextTurn();
  const current = await connectWebRtc();
  oldOffer.reject(new Error("old peer closed"));
  await nextTurn();
  assert.notEqual(current.peer.connectionState, "closed");
  assert.equal(voice.state.microphoneErrorCode, "");
  assert.equal(voice.state.audioNoticeCode, "");
});


test("legacy playback overflow rebuilds the decoder instead of retaining an unbounded queue", async () => {
  const socket = await connect();
  receiveAudio(socket);
  const gain = AudioContextStub.gains.at(-1);
  const decoder = AudioDecoderStub.instances.at(-1);
  decoder.decodeQueueSize = 3;
  receiveAudio(socket);
  assert.equal(gain.disconnects, 1);
  assert.equal(AudioDecoderStub.instances.length, 2);
  assert.equal(decoder.closed, 1);
});

test("an old source ending cannot hide replacement playback from session cleanup", async () => {
  const socket = await connect();
  receiveAudio(socket);
  const first = AudioDecoderStub.instances.at(-1);
  first.callbacks.output(decodedChunk());
  const oldSource = AudioContextStub.sources.at(-1);
  first.decodeQueueSize = 3;
  receiveAudio(socket);
  AudioDecoderStub.instances.at(-1).callbacks.output(decodedChunk());
  const replacement = AudioContextStub.sources.at(-1);
  oldSource.dispatchEvent(new Event("ended"));
  voice.disconnect();
  assert.equal(replacement.stopped, 1);
});

test("decoder failure releases the speaker's queued sources and gain immediately", async () => {
  const socket = await connect();
  receiveAudio(socket);
  const decoder = AudioDecoderStub.instances.at(-1);
  decoder.callbacks.output(decodedChunk());
  const source = AudioContextStub.sources.at(-1);
  const gain = AudioContextStub.gains.at(-1);
  decoder.callbacks.error(new Error("Decode failed"));
  assert.equal(source.stopped, 1);
  assert.equal(gain.disconnects, 1);
});

test("codec configuration failure is contained and releases the partially created stream", async () => {
  const socket = await connect();
  AudioDecoderStub.failConfigure = true;
  assert.doesNotThrow(() => receiveAudio(socket));
  assert.equal(AudioDecoderStub.instances.at(-1).closed, 1);
  assert.equal(AudioContextStub.gains.at(-1).disconnects, 1);
  AudioDecoderStub.failConfigure = false;
  receiveAudio(socket);
  assert.equal(AudioDecoderStub.instances.length, 2);
});

test("a failed audio source start does not retain a connected playback node", async () => {
  const socket = await connect();
  receiveAudio(socket);
  AudioSourceStub.failStart = true;
  const chunk = decodedChunk();
  AudioDecoderStub.instances.at(-1).callbacks.output(chunk);
  assert.ok(AudioContextStub.sources.at(-1).disconnects > 0);
  assert.equal(chunk.closed, 1);
});

test("late decoded chunks after disconnect close without creating playback", async () => {
  const socket = await connect();
  receiveAudio(socket);
  const old = AudioDecoderStub.instances.at(-1);
  voice.disconnect();
  const chunk = decodedChunk();
  old.callbacks.output(chunk);
  assert.equal(chunk.closed, 1);
  assert.equal(AudioContextStub.sources.length, 0);
});

test("a departing speaker releases only its own playback", async () => {
  const socket = await connect();
  socket.receive({ type: "memberEnter", id: 7, nickname: "Leaving" });
  socket.receive({ type: "memberEnter", id: 8, nickname: "Staying" });
  receiveAudio(socket, 7);
  receiveAudio(socket, 8);
  const [leaving, staying] = AudioDecoderStub.instances;
  leaving.callbacks.output(decodedChunk());
  staying.callbacks.output(decodedChunk());
  const [oldSource, currentSource] = AudioContextStub.sources;
  socket.receive({ type: "memberLeave", id: 7 });
  assert.deepEqual(voice.members.map(member => member.id), [8]);
  assert.equal(leaving.closed, 1);
  assert.equal(oldSource.stopped, 1);
  assert.equal(staying.closed, 0);
  assert.equal(currentSource.stopped, 0);
});

test("remote playback preserves member volume through output mute and decoder overload", async () => {
  const socket = await connect();
  voice.setVolume(7, 0.4);
  voice.setOutputVolume(0.5);
  receiveAudio(socket, 7);
  receiveAudio(socket, 8);
  assert.deepEqual(AudioContextStub.gains.map(node => node.gain.value), [0.2, 0.5]);
  voice.toggleOutputMute();
  assert.deepEqual(AudioContextStub.gains.map(node => node.gain.value), [0, 0]);
  const decoder = AudioDecoderStub.instances[0];
  decoder.decodeQueueSize = 12;
  receiveAudio(socket, 7);
  assert.equal(decoder.closed, 1);
  assert.equal(AudioContextStub.gains[0].gain.value, 0);
  voice.toggleOutputMute();
  assert.equal(AudioContextStub.gains.at(-1).gain.value, 0.2);
  assert.equal(AudioContextStub.gains[1].gain.value, 0.5);
});

test("adaptive profile from connected switches playback without requiring CFT transport", async t => {
  t.mock.method(performance, "now", () => 1_000);
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, voiceProfile: "adaptive", audioJitterMaxMs: 300, audioUplinkCodecs: ["pcm"] });
  await nextTurn();
  for (let index = 0; index < 5; index++) receiveAudio(socket);
  const decoder = AudioDecoderStub.instances.at(-1);
  const initialGain = AudioContextStub.gains.at(-1);
  const chunks = Array.from({ length: 5 }, (_, index) => ({ ...decodedChunk(), timestamp: index * 20_000 }));
  for (const chunk of chunks) decoder.callbacks.output(chunk);
  assert.deepEqual(AudioContextStub.sources.map(source => Math.round(source.startedAt * 1_000)), [80, 100, 120, 140]);
  assert.equal(decoder.closed, 0);
  assert.equal(initialGain.disconnects, 0);
  assert.ok(chunks.every(chunk => chunk.closed === 1));
});

test("v3 negotiation sends audioCaps and plays one batched tunnel message", async () => {
  const socket = await connect();
  socket.receive({
    type: "connected", tsClientId: 1, voiceProfile: "adaptive",
    audioDownlinkVersions: [2, 3], audioUplinkCodecs: ["pcm"], audioJitterMaxMs: 300,
  });
  const caps = socket.messages.find(message => message?.type === "audioCaps");
  assert.deepEqual(caps?.payload, { downlinkVersion: 3, maxFrameMs: 40, codecs: ["pcm"] });
  socket.receive({ type: "audioConfig", downlinkVersion: 3, frameMs: 20, uplinkCodecs: ["pcm"], jitterMaxMs: 300 });
  const decodersBefore = AudioDecoderStub.instances.length;
  const packet = encodeVoiceBatch(1_000, [
    { codec: 4, clientId: 7, seq: 1, data: new Uint8Array([1, 2, 3]) },
    { codec: 4, clientId: 1, seq: 1, data: new Uint8Array([4, 5, 6]) },
  ]);
  assert.ok(packet);
  socket.onmessage({ data: packet.buffer });
  assert.equal(AudioDecoderStub.instances.length, decodersBefore + 1, "one batch creates one decoder for the remote speaker");
});

test("v4 compat audio socket opens from a ticket, backs off on 4009 and closes when WebRTC becomes ready", async () => {
  const socket = await connect();
  socket.receive({
    type: "connected", tsClientId: 1, voiceProfile: "adaptive",
    audioDownlinkVersions: [2, 3, 4], audioUplinkCodecs: ["pcm"], audioJitterMaxMs: 300, webrtcAvailable: true,
  });
  await nextTurn();
  const caps = socket.messages.find(message => message?.type === "audioCaps");
  assert.equal(caps?.payload?.downlinkVersion, 4);
  socket.receive({ type: "audioConfig", downlinkVersion: 4, frameMs: 20, uplinkCodecs: ["pcm"], jitterMaxMs: 300 });
  assert.equal(socket.messages.filter(message => message?.type === "compatDownlinkTicket").length, 1);
  socket.receive({ type: "compatDownlinkTicket", ticket: "compat-1", expiresAt: Date.now() + 30_000 });
  const first = TestSocket.instances.at(-1);
  assert.equal(first.url, "wss://gateway.example/ws/compat-audio?ticket=compat-1");
  first.onopen?.();
  first.close(4009, "WEBRTC_ACTIVE");
  assert.equal(first.readyState, TestSocket.CLOSED);

  assert.equal(socket.messages.filter(message => message?.type === "compatDownlinkTicket").length, 1);
  socket.receive({ type: "audioConfig", downlinkVersion: 4, frameMs: 20, uplinkCodecs: ["pcm"], jitterMaxMs: 300 });
  socket.receive({ type: "compatDownlinkTicket", ticket: "compat-2", expiresAt: Date.now() + 30_000 });
  const second = TestSocket.instances.at(-1);
  assert.equal(second.url, "wss://gateway.example/ws/compat-audio?ticket=compat-2");
  second.onopen?.();
  socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "compat-ready-answer" } } });
  await nextTurn();
  assert.equal(second.readyState, TestSocket.CLOSED, "WebRTC ready closes the compatibility socket to prevent dual audio");
  assert.equal(socket.messages.filter(message => message?.type === "compatDownlinkTicket").length, 2, "closing on WebRTC ready must not schedule another ticket request");
  socket.receive({ type: "compatDownlinkTicket", ticket: "late", expiresAt: Date.now() + 30_000 });
  assert.equal(TestSocket.instances.at(-1), second);
  voice.voiceTransport.setPreference("websocket");
  assert.equal(socket.messages.filter(message => message?.type === "compatDownlinkTicket").length, 3);
  socket.receive({ type: "compatDownlinkTicket", ticket: "restored", expiresAt: Date.now() + 30_000 });
  assert.equal(TestSocket.instances.at(-1).url, "wss://gateway.example/ws/compat-audio?ticket=restored");
});

test("v5 negotiation plays sequenced audio and restores its dedicated socket after WebRTC", async () => {
  const socket = await connect();
  socket.receive({
    type: "connected", tsClientId: 1, voiceProfile: "adaptive", webrtcAvailable: true,
    audioDownlinkVersions: [2, 3, 4], audioMaxDownlinkVersion: 5,
    audioUplinkCodecs: ["pcm"], audioJitterMaxMs: 300,
  });
  await nextTurn();
  const caps = socket.messages.find(message => message?.type === "audioCaps");
  assert.deepEqual(caps?.payload, { downlinkVersion: 5, maxFrameMs: 20, codecs: ["pcm"] });
  const config = downlinkVersion => ({ type: "audioConfig", downlinkVersion, frameMs: 20, uplinkCodecs: ["pcm"], jitterMaxMs: 300 });
  socket.receive(config(5));
  assert.equal(socket.messages.filter(message => message.type === "compatDownlinkTicket").length, 1);
  socket.receive({ type: "compatDownlinkTicket", ticket: "v5", expiresAt: Date.now() + 30_000 });
  const compat = TestSocket.instances.at(-1);
  assert.match(compat.url, /\/ws\/compat-audio\?ticket=v5$/);
  compat.onopen?.();

  const decodersBefore = AudioDecoderStub.instances.length;
  const opus = new Uint8Array([0x08, 1, 2]);
  compat.onmessage({ data: encodeVoiceV5Frame(4, 7, 254, 1_000, opus) });
  const decoder = AudioDecoderStub.instances.at(-1);
  assert.equal(AudioDecoderStub.instances.length, decodersBefore + 1);
  assert.deepEqual(decoder.lastChunk.data, opus);
  compat.onmessage({ data: encodeVoiceV5Frame(4, 1, 0, 1_000, opus) });
  compat.onmessage({ data: Uint8Array.from([0xf4, 4, 0, 8, 0, 0, 0, 0, 0]) });
  assert.equal(AudioDecoderStub.instances.length, decodersBefore + 1);
  const sample = await audioSample(socket);
  assert.equal(sample.fallbackPlayback.framesReceived, 1);
  assert.equal(sample.fallbackPlayback.framesDropped, 1);

  socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "compat-v5-answer" } } });
  await nextTurn();
  assert.equal(compat.readyState, TestSocket.CLOSED);
  voice.voiceTransport.setPreference("websocket");
  assert.equal(socket.messages.filter(message => message.type === "compatDownlinkTicket").length, 2);
  socket.receive({ type: "compatDownlinkTicket", ticket: "v5-restored", expiresAt: Date.now() + 30_000 });
  const restored = TestSocket.instances.at(-1);
  assert.match(restored.url, /ticket=v5-restored$/);
  socket.receive(config(4));
  assert.equal(restored.readyState, TestSocket.OPEN, "v4 reuses the dedicated v5 socket");
  socket.receive(config(5));
  assert.equal(restored.readyState, TestSocket.OPEN, "v5 reuses the dedicated v4 socket");
  socket.receive(config(3));
  assert.equal(restored.readyState, TestSocket.CLOSED, "v3 returns to the control socket");
});

for (const renegotiate of [false, true]) {
  const mode = renegotiate ? "during a new negotiation" : "after switching to WebSocket";
  test(`a late WEBRTC_ACTIVE close restores the v4 downlink ${mode}`, async t => {
    t.mock.method(Math, "random", () => 0);
    const socket = await connect();
    socket.receive({ type: "connected", tsClientId: 1, voiceProfile: "adaptive", webrtcAvailable: true,
      audioDownlinkVersions: [4], audioUplinkCodecs: ["pcm"] });
    await nextTurn();
    const timers = new Map();
    t.mock.method(window, "setTimeout", (callback, ms) => {
      timers.set(ms, callback);
      return ms;
    });
    t.mock.method(window, "clearTimeout", id => timers.delete(id));
    socket.receive({ type: "audioConfig", downlinkVersion: 4, frameMs: 20, uplinkCodecs: ["pcm"], jitterMaxMs: 300 });
    socket.receive({ type: "compatDownlinkTicket", ticket: "initial", expiresAt: Date.now() + 30_000 });
    const compat = TestSocket.instances.at(-1);
    voice.voiceTransport.setPreference("websocket");
    if (renegotiate) {
      voice.voiceTransport.setPreference("auto");
      await nextTurn();
      assert.equal(voice.state.webrtcReconnecting, true);
    }
    compat.close(4009, "WEBRTC_ACTIVE");
    assert.ok(timers.has(1_000), "keep downlink available while the new peer is not connected");
    timers.get(1_000)();
    assert.equal(socket.messages.filter(message => message.type === "compatDownlinkTicket").length, 2);
    socket.receive({ type: "compatDownlinkTicket", ticket: "recovered", expiresAt: Date.now() + 30_000 });
    assert.match(TestSocket.instances.at(-1).url, /ticket=recovered$/);
    assert.equal(voice.state.connected, true);
  });
}

test("v4 compat audio heartbeat only rebuilds after two consecutive missed pong cycles", async () => {
  const socket = await connect();
  socket.receive({
    type: "connected", tsClientId: 1, voiceProfile: "adaptive",
    audioDownlinkVersions: [2, 3, 4], audioUplinkCodecs: ["pcm"], audioJitterMaxMs: 300, webrtcAvailable: true,
  });
  await nextTurn();
  socket.receive({ type: "audioConfig", downlinkVersion: 4, frameMs: 20, uplinkCodecs: ["pcm"], jitterMaxMs: 300 });
  socket.receive({ type: "compatDownlinkTicket", ticket: "compat-heartbeat", expiresAt: Date.now() + 30_000 });
  const compat = TestSocket.instances.at(-1);
  const realSetTimeout = window.setTimeout;
  const realClearTimeout = window.clearTimeout;
  const timers = new Map();
  let nextTimerId = 1;
  window.setTimeout = (callback, ms) => {
    const id = nextTimerId++;
    timers.set(id, { callback, ms });
    return id;
  };
  window.clearTimeout = id => { timers.delete(id); };
  const runTimer = expectedMs => {
    const entry = [...timers.entries()].find(([, timer]) => timer.ms === expectedMs);
    assert.ok(entry, `expected a ${expectedMs} ms timer, got [${[...timers.values()].map(timer => timer.ms).join(", ")}]`);
    timers.delete(entry[0]);
    entry[1].callback();
  };
  let heartbeatCloseCode = 0;
  const closeCompat = compat.close.bind(compat);
  compat.close = (code = 1000, reason = "") => {
    if (reason === "compat heartbeat timeout") heartbeatCloseCode = code;
    closeCompat(code, reason);
  };
  try {
    compat.onopen?.();
    runTimer(25_000);
    assert.deepEqual(compat.messages, [{ type: "ping" }]);
    runTimer(10_000);
    assert.equal(compat.readyState, TestSocket.OPEN, "one missed pong cycle keeps the connection");

    runTimer(25_000);
    compat.onmessage?.({ data: JSON.stringify({ type: "pong" }) });
    assert.equal([...timers.values()].some(timer => timer.ms === 10_000), false, "pong clears the pending timeout");
    runTimer(25_000);
    runTimer(10_000);
    assert.equal(compat.readyState, TestSocket.OPEN, "pong reset the consecutive missed-cycle count");

    runTimer(25_000);
    runTimer(10_000);
    assert.equal(compat.readyState, TestSocket.CLOSED, "the second consecutive missed cycle rebuilds the socket");
    assert.equal(heartbeatCloseCode, 4000);
    assert.equal(compat.messages.filter(message => message.type === "ping").length, 4);
    voice.disconnect();
  } finally {
    voice.disconnect();
    window.setTimeout = realSetTimeout;
    window.clearTimeout = realClearTimeout;
  }
});

test("v4 compat audio reconnect uses jittered exponential backoff capped at ten seconds", async t => {
  t.mock.method(Math, "random", () => 1);
  const socket = await connect();
  socket.receive({
    type: "connected", tsClientId: 1, voiceProfile: "adaptive",
    audioDownlinkVersions: [2, 3, 4], audioUplinkCodecs: ["pcm"], audioJitterMaxMs: 300,
  });
  await nextTurn();
  const realSetTimeout = window.setTimeout;
  const realClearTimeout = window.clearTimeout;
  const timers = new Map();
  let nextTimerId = 1;
  window.setTimeout = (callback, ms) => {
    const id = nextTimerId++;
    timers.set(id, { callback, ms });
    return id;
  };
  window.clearTimeout = id => { timers.delete(id); };
  const runTimer = expectedMs => {
    const entry = [...timers.entries()].find(([, timer]) => timer.ms === expectedMs);
    assert.ok(entry, `expected a ${expectedMs} ms timer, got [${[...timers.values()].map(timer => timer.ms).join(", ")}]`);
    timers.delete(entry[0]);
    entry[1].callback();
  };
  try {
    socket.receive({ type: "audioConfig", downlinkVersion: 4, frameMs: 20, uplinkCodecs: ["pcm"], jitterMaxMs: 300 });
    socket.receive({ type: "compatDownlinkTicket", ticket: "compat-backoff-0", expiresAt: Date.now() + 30_000 });
    const first = TestSocket.instances.at(-1);
    assert.equal([...timers.values()].some(timer => timer.ms === 2_000), false, "answered tickets release their timeout");
    first.close(1006, "network lost");
    for (const [attempt, expectedMs] of [1200, 2400, 4800, 9600, 10000].entries()) {
      runTimer(expectedMs);
      await nextTurn();
      socket.receive({ type: "compatDownlinkTicket", ticket: `compat-backoff-${attempt + 1}`, expiresAt: Date.now() + 30_000 });
      const next = TestSocket.instances.at(-1);
      assert.notEqual(next, first);
      assert.equal([...timers.values()].some(timer => timer.ms === 2_000), false, "answered tickets release their timeout");
      next.close(1006, "network lost");
    }
    voice.disconnect();
  } finally {
    voice.disconnect();
    window.setTimeout = realSetTimeout;
    window.clearTimeout = realClearTimeout;
  }
});

async function connectAdaptiveVoice({ opus = false, webrtc = false } = {}) {
  if (opus) enableOpusEncoder();
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, voiceProfile: "adaptive", webrtcAvailable: webrtc,
    audioDownlinkVersions: [2, 3, 4], audioMaxDownlinkVersion: 5, audioUplinkCodecs: opus ? ["pcm", "opus"] : ["pcm"] });
  await nextTurn();
  await nextTurn();
  return socket;
}

function feedCapture(sample, count = 1) {
  const processor = AudioContextStub.processors.at(-1);
  assert.ok(processor?.onaudioprocess, "microphone capture is active");
  for (let index = 0; index < count; index++) {
    processor.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(960).fill(sample) } });
  }
}

function sentPcm(socket) {
  return socket.messages.filter(message => message instanceof ArrayBuffer).map(message => new Int16Array(message));
}

test("adaptive VOX filters isolated knocks and preserves the bounded leading audio and final hold frame", async () => {
  const socket = await connectAdaptiveVoice();
  feedCapture(0.25);
  feedCapture(0);
  feedCapture(0.25);
  assert.equal(sentPcm(socket).length, 0);
  feedCapture(0, 12);
  feedCapture(0.25);
  assert.equal(sentPcm(socket).length, 0, "attack confirmation waits for sustained audio");
  feedCapture(0.5);
  const opening = sentPcm(socket);
  assert.equal(opening.length, 13, "240 ms of history followed by the triggering frame");
  assert.deepEqual(opening.map(frame => frame[0]), [...Array(11).fill(0), Math.trunc(0.25 * 32767), Math.trunc(0.5 * 32767)]);
  feedCapture(0, 18);
  assert.equal(sentPcm(socket).length, 31, "350 ms hold includes its final low-energy frame");
  feedCapture(0, 2);
  assert.equal(sentPcm(socket).length, 31);
});

test("adaptive PCM pre-roll preserves current speech within the socket budget", async () => {
  const socket = await connectAdaptiveVoice();
  feedCapture(0.001, 12);
  feedCapture(0.25);
  socket.bufferedAmount = 12 * 1_920;
  const send = socket.send.bind(socket);
  socket.send = raw => {
    send(raw);
    if (raw instanceof ArrayBuffer) socket.bufferedAmount += raw.byteLength;
  };
  feedCapture(0.5);
  assert.deepEqual(sentPcm(socket).map(frame => frame[0]),
    [Math.trunc(0.001 * 32767), Math.trunc(0.25 * 32767), Math.trunc(0.5 * 32767)]);
  assert.equal(socket.bufferedAmount, 15 * 1_920);
});

test("adaptive speech history is retired on mute, self-test and audience changes", async () => {
  const socket = await connectAdaptiveVoice();
  feedCapture(0.1);
  voice.setMicrophoneMuted(true);
  voice.setMicrophoneMuted(false);
  feedCapture(0.2);
  voice.microphoneTestActive.value = true;
  feedCapture(0.6, 3);
  voice.microphoneTestActive.value = false;
  feedCapture(0.3);
  voice.setWhisperTargets([7]);
  voice.setWhisperActive(true);
  feedCapture(0.4);
  feedCapture(0.5);
  assert.deepEqual(sentPcm(socket).map(frame => frame[0]), [Math.trunc(0.4 * 32767), Math.trunc(0.5 * 32767)]);

  // The gateway echo of the unchanged audience must not interrupt speech.
  socket.receive({ type: "whisperTargets", targetIds: [7], active: true });
  feedCapture(0.6);
  assert.equal(sentPcm(socket).at(-1)[0], Math.trunc(0.6 * 32767));
  voice.setWhisperActive(false);
  feedCapture(0.7);
  assert.equal(sentPcm(socket).length, 3, "a different audience begins a new attack window");
  feedCapture(0.8);
  assert.deepEqual(sentPcm(socket).slice(-2).map(frame => frame[0]),
    [Math.trunc(0.7 * 32767), Math.trunc(0.8 * 32767)]);
});

test("adaptive capture resets its untransmitted history when switching channels", async () => {
  const socket = await connectAdaptiveVoice();
  feedCapture(0.1);
  const changing = voice.switchChannel("2");
  const request = socket.messages.find(message => message.type === "switchChannel");
  assert.ok(request);
  feedCapture(0.2);
  socket.receive({ type: "channelSwitched", requestId: request.requestId, channelId: "2" });
  await changing;
  feedCapture(0.3);
  assert.equal(sentPcm(socket).length, 0);
  feedCapture(0.4);
  assert.deepEqual(sentPcm(socket).map(frame => frame[0]), [Math.trunc(0.3 * 32767), Math.trunc(0.4 * 32767)]);
});

test("adaptive Opus keeps the newest speech that fits when the socket fills during encoding", async () => {
  const socket = await connectAdaptiveVoice({ opus: true });
  const encoder = AudioEncoderStub.instances.at(-1);
  encoder.deferOutput = true;
  const sent = [];
  const send = socket.send.bind(socket);
  socket.send = raw => {
    send(raw);
    if (raw instanceof Uint8Array) {
      sent.push(raw[1]);
      socket.bufferedAmount += raw.byteLength;
    }
  };

  feedCapture(0, 12);
  feedCapture(0.25);
  feedCapture(0.5);
  // Only two tagged frames fit by the time the async encoder drains.
  socket.bufferedAmount = 4096 - 8;
  while (encoder.pending.length) encoder.completeOne();
  assert.deepEqual(sent, [50, 100]);
  assert.equal(socket.bufferedAmount, 4096);

  // Reject a packet that exceeds the remaining bytes, then resume live audio
  // without replaying anything that missed its deadline.
  socket.bufferedAmount = 4096 - 3;
  feedCapture(0.6);
  encoder.completeOne();
  assert.equal(socket.bufferedAmount, 4096 - 3);
  socket.bufferedAmount = 0;
  feedCapture(0.7);
  encoder.completeOne();
  assert.deepEqual(sent, [50, 100, 140]);
});

test("adaptive Opus discards a partially encoded opening on mute", async () => {
  const socket = await connectAdaptiveVoice({ opus: true });
  const encoder = AudioEncoderStub.instances.at(-1);
  encoder.deferOutput = true;
  feedCapture(0, 3);
  feedCapture(0.25, 2);
  encoder.completeOne();
  voice.setMicrophoneMuted(true);
  voice.setMicrophoneMuted(false);
  feedCapture(0.5, 2);
  while (encoder.pending.length) encoder.completeOne();
  assert.deepEqual(socket.messages.filter(m => m instanceof Uint8Array).map(m => m[1]), [100, 100]);
});

test("adaptive Opus buffers are retired when the gateway renegotiates PCM", async () => {
  const socket = await connectAdaptiveVoice({ opus: true });
  feedCapture(0.2, 2);
  const encoder = AudioEncoderStub.instances.at(-1);
  assert.ok(socket.messages.some(message => message instanceof Uint8Array && message[0] === 2));
  encoder.deferOutput = true;
  feedCapture(0.4, 2);
  assert.ok(encoder.pending.length > 0);
  socket.receive({ type: "audioConfig", downlinkVersion: 5, frameMs: 20, uplinkCodecs: ["pcm"], jitterMaxMs: 300 });
  assert.equal(encoder.state, "closed");
  assert.equal(encoder.pending.length, 0);
  feedCapture(0.5, 2);
  assert.deepEqual(sentPcm(socket).map(frame => frame[0]), Array(2).fill(Math.trunc(0.5 * 32767)));
});

test("adaptive Opus drains an ordinary utterance tail and retires buffered speech on mute", async () => {
  const socket = await connectAdaptiveVoice({ opus: true });
  const encoder = AudioEncoderStub.instances.at(-1);
  const opusFrames = () => socket.messages.filter(message => message instanceof Uint8Array && message[0] === 2);
  assert.ok(encoder);
  feedCapture(0, 3);
  feedCapture(0.25);
  const resetsBefore = encoder.resets;
  feedCapture(0.5);
  assert.equal(encoder.resets, resetsBefore + 1);
  assert.deepEqual(opusFrames().map(frame => frame[1]), [0, 0, 0, 50, 100]);

  encoder.deferOutput = true;
  feedCapture(0, 18);
  feedCapture(0);
  assert.equal(encoder.resets, resetsBefore + 1, "silent close allows encoded tail output to drain");
  while (encoder.pending.length) encoder.completeOne();
  assert.equal(opusFrames().length, 23);

  feedCapture(0.25, 2);
  assert.ok(encoder.pending.length > 0);
  voice.setMicrophoneMuted(true);
  assert.equal(encoder.pending.length, 0, "muting synchronously invalidates the pending stream");
  feedCapture(0.75, 3);
  assert.equal(opusFrames().length, 23);
});

test("recent WebRTC uplink loss selects the fallback Opus profile until the hint expires", async t => {
  const intervals = new Map();
  let timerId = 1;
  window.setInterval = (callback, ms) => { const id = timerId++; intervals.set(id, { callback, ms }); return id; };
  window.clearInterval = id => intervals.delete(id);

  const socket = await connectAdaptiveVoice({ opus: true, webrtc: true });
  const peer = TestPeer.instances.at(-1);
  peer.getStats = async () => new Map([["remote-in", {
    type: "remote-inbound-rtp", id: "remote-in", kind: "audio", fractionLost: 0.15,
  }]]);
  socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "adaptive-quality" } } });
  await nextTurn();
  const qualityPoll = [...intervals.values()].find(timer => timer.ms === 2_500);
  assert.ok(qualityPoll);
  qualityPoll.callback();
  await nextTurn();
  const encoder = AudioEncoderStub.instances.at(-1);
  assert.equal(encoder.configurations.at(-1).bitrate, 24_000);

  peer.connectionState = "failed";
  peer.onconnectionstatechange();
  await nextTurn();
  feedCapture(0.2, 2);
  assert.equal(encoder.configurations.at(-1).bitrate, 32_000);
  assert.equal(encoder.configurations.at(-1).opus.packetlossperc, 30);
  assert.equal(intervals.size, 0);

  feedCapture(0, 19);
  const later = performance.now() + 31_000;
  t.mock.method(performance, "now", () => later);
  feedCapture(0.2, 2);
  assert.equal(encoder.configurations.at(-1).bitrate, 24_000, "an old WebRTC sample cannot tune WebSocket audio indefinitely");
});

test("WebRTC grace expiry restores both compatibility directions before offering a fresh peer", async t => {
  let grace;
  const setTimer = window.setTimeout.bind(window);
  t.mock.method(window, "setTimeout", (callback, ms) => {
    if (ms === 5_000) grace = callback;
    return setTimer(callback, ms);
  });
  const socket = await connectAdaptiveVoice({ webrtc: true });
  const peer = TestPeer.instances.at(-1);
  socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "initial" } } });
  await nextTurn();
  socket.receive({ type: "audioConfig", downlinkVersion: 5, frameMs: 20, uplinkCodecs: ["pcm"], jitterMaxMs: 300 });
  const before = socket.messages.length;
  peer.connectionState = "disconnected";
  peer.onconnectionstatechange();
  assert.equal(typeof grace, "function");
  assert.equal(socket.messages.length, before, "grace retains the current media route");
  grace();
  await nextTurn();
  await nextTurn();
  assert.equal(voice.state.webrtcReconnecting, true);
  assert.equal(voice.state.connected, true);
  const commands = socket.messages.slice(before).map(message => message.type);
  assert.ok(commands.includes("webrtcStop"));
  assert.ok(commands.indexOf("webrtcStop") < commands.indexOf("webrtcOffer"));
  assert.ok(commands.includes("compatDownlinkTicket"));
  assert.notEqual(TestPeer.instances.at(-1), peer);
  assertCompatibilityAudio(socket);
});

test("a v5 ticket rejected during initial WebRTC negotiation is requested again on real fallback", async t => {
  const socket = await connectAdaptiveVoice({ webrtc: true });
  const peer = TestPeer.instances.at(-1);
  socket.receive({ type: "audioConfig", downlinkVersion: 5, frameMs: 20, uplinkCodecs: ["pcm"], jitterMaxMs: 300 });
  socket.receive({ type: "compatDownlinkTicket", ticket: "initial-rejected", expiresAt: Date.now() + 30_000 });
  const compat = TestSocket.instances.at(-1);
  compat.onopen?.();
  const scheduled = [];
  const setTimer = window.setTimeout.bind(window);
  t.mock.method(window, "setTimeout", (callback, ms) => {
    scheduled.push(ms);
    return setTimer(callback, ms);
  });
  compat.close(4009, "WEBRTC_ACTIVE");
  assert.deepEqual(scheduled, [], "initial takeover does not burn additional compat tickets");
  peer.connectionState = "failed";
  peer.onconnectionstatechange();
  await nextTurn();
  assert.equal(socket.messages.filter(message => message.type === "compatDownlinkTicket").length, 2);
});

test("a 40 ms audioConfig changes the compatibility capture frame size", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, voiceProfile: "adaptive" });
  await nextTurn();
  socket.receive({ type: "audioConfig", downlinkVersion: 3, frameMs: 40, uplinkCodecs: ["pcm"], jitterMaxMs: 300 });
  const sentBefore = socket.messages.length;
  for (const processor of AudioContextStub.processors) {
    processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => new Float32Array(1_920).fill(0.2) } });
  }
  assert.ok(socket.messages.slice(sentBefore).some(message => message instanceof ArrayBuffer && message.byteLength === 3_840));
});

test("legacy playback stays within its 80 ms window and tears down the decoder on overflow", async () => {
  const socket = await connect();
  receiveAudio(socket);
  const decoder = AudioDecoderStub.instances[0];
  const initialGain = AudioContextStub.gains.at(-1);
  const chunks = Array.from({ length: 5 }, decodedChunk);
  for (const chunk of chunks) decoder.callbacks.output(chunk);
  assert.deepEqual(AudioContextStub.sources.map(source => Math.round(source.startedAt * 1_000)), [0, 20, 40, 60]);
  assert.equal(decoder.closed, 1);
  assert.equal(initialGain.disconnects, 1);
  assert.ok(chunks.every(chunk => chunk.closed === 1));
});

test("old socket audio cannot create a decoder in a replacement session", async () => {
  const old = await connect();
  const lateAudio = old.onmessage;
  const current = await connect();
  lateAudio({ data: new Uint8Array([4, 0, 7, 1, 2, 3]).buffer });
  assert.equal(AudioDecoderStub.instances.length, 0);
  receiveAudio(current);
  assert.equal(AudioDecoderStub.instances.length, 1);
});

test("disconnect stops a microphone test and discards its late recording", async () => {
  await voice.startMicrophoneTest();
  const recorder = RecorderStub.instances.at(-1);
  voice.disconnect();
  assert.equal(recorder.stops, 1);
  assert.equal(voice.microphoneTestActive.value, false);
  recorder.finish();
  assert.equal(voice.testAudioUrl.value, "");
});

test("a replacement microphone test stops the old recorder and ignores its late result", async t => {
  const created = [];
  t.mock.method(URL, "createObjectURL", blob => { created.push(blob); return `blob:test-${created.length}`; });
  t.mock.method(URL, "revokeObjectURL", () => {});
  await voice.startMicrophoneTest();
  const old = RecorderStub.instances.at(-1);
  await voice.startMicrophoneTest();
  const current = RecorderStub.instances.at(-1);
  assert.equal(old.stops, 1);
  current.finish();
  const currentUrl = voice.testAudioUrl.value;
  old.finish();
  assert.equal(voice.testAudioUrl.value, currentUrl);
  assert.equal(created.length, 2, "denoised and dry takes each produce one URL");
});

test("an old microphone test permission failure cannot stop a new recording", async () => {
  const oldPermission = deferred();
  let requests = 0;
  navigator.mediaDevices.getUserMedia = () => ++requests === 1 ? oldPermission.promise : Promise.resolve(microphoneStream());
  const old = voice.startMicrophoneTest().catch(() => {});
  voice.stopMicrophoneTest();
  await voice.startMicrophoneTest();
  oldPermission.reject(new Error("Old permission failed"));
  await old;
  assert.equal(voice.microphoneTestActive.value, true);
  assert.equal(RecorderStub.instances.at(-1).state, "recording");
});

test("stopping a microphone test while devices refresh prevents recorder creation", async () => {
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await nextTurn();
  const refresh = deferred();
  navigator.mediaDevices.enumerateDevices = () => refresh.promise;
  const pending = voice.startMicrophoneTest();
  voice.stopMicrophoneTest();
  refresh.resolve([]);
  await pending;
  assert.equal(RecorderStub.instances.length, 0);
  assert.equal(voice.microphoneTestActive.value, false);
});

test("a naturally finished microphone recording clears active state and standalone capture", async t => {
  const revoked = [];
  t.mock.method(URL, "createObjectURL", () => "blob:finished");
  t.mock.method(URL, "revokeObjectURL", url => revoked.push(url));
  await voice.startMicrophoneTest();
  const recorder = RecorderStub.instances.at(-1);
  recorder.finish();
  assert.equal(voice.microphoneTestActive.value, false);
  assert.equal(recorder.stream.track.readyState, "ended");
  assert.equal(voice.testAudioUrl.value, "blob:finished");
  assert.equal(voice.testAudioDryUrl.value, "blob:finished");
  voice.disconnect();
  assert.deepEqual(revoked, ["blob:finished", "blob:finished"]);
  assert.equal(voice.testAudioUrl.value, "");
  assert.equal(voice.testAudioDryUrl.value, "");
});

test("recorder startup failure releases standalone microphone capture", async () => {
  RecorderStub.failStart = true;
  await assert.rejects(voice.startMicrophoneTest(), /Recorder start failed/);
  assert.equal(voice.microphoneTestActive.value, false);
  assert.equal(RecorderStub.instances.at(-1).stream.track.readyState, "ended");
});

test("stopping a connected microphone test publishes its recording without stopping room capture", async t => {
  t.mock.method(URL, "createObjectURL", () => "blob:connected");
  t.mock.method(URL, "revokeObjectURL", () => {});
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await nextTurn();
  await voice.startMicrophoneTest();
  const recorder = RecorderStub.instances.at(-1);
  const liveTracks = AudioContextStub.mediaSources.map(node => node.stream.track);
  assert.ok(liveTracks.length, "expected a live capture graph");
  voice.stopMicrophoneTest();
  recorder.finish();
  assert.equal(voice.testAudioUrl.value, "blob:connected");
  assert.equal(voice.testAudioDryUrl.value, "blob:connected");
  assert.ok(liveTracks.every(track => track.readyState === "live"), "room capture must stay live");
  assert.equal(voice.state.connected, true);
});

test("the microphone test deadline stops recording and is removed on completion", async t => {
  let deadline;
  const cleared = [];
  t.mock.method(window, "setTimeout", (callback, delay) => { assert.equal(delay, 5_000); deadline = callback; return 123; });
  t.mock.method(window, "clearTimeout", timer => cleared.push(timer));
  await voice.startMicrophoneTest();
  const recorder = RecorderStub.instances.at(-1);
  deadline();
  assert.equal(recorder.stops, 1);
  assert.equal(voice.microphoneTestActive.value, false);
  assert.deepEqual(cleared, [123]);
});

test("an asynchronous recorder failure stops capture and reports a microphone error", async () => {
  await voice.startMicrophoneTest();
  const recorder = RecorderStub.instances.at(-1);
  recorder.onerror({ error: new Error("Recorder failed") });
  assert.equal(recorder.stops, 1);
  assert.equal(recorder.stream.track.readyState, "ended");
  assert.equal(voice.microphoneTestActive.value, false);
  assert.notEqual(voice.state.microphoneErrorCode, "");
  recorder.finish();
  assert.equal(voice.testAudioUrl.value, "");
});

const availableDevices = [
  ...["mic-a", "mic-b"].map(deviceId => ({ deviceId, kind: "audioinput", label: deviceId, groupId: "" })),
  ...["speaker-a", "speaker-b"].map(deviceId => ({ deviceId, kind: "audiooutput", label: deviceId, groupId: "" })),
];

test("a switch to WebRTC during microphone replacement keeps a live sender on the new device", async () => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  voice.voiceTransport.setPreference("websocket");
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  await nextTurn();
  const pendingDevice = deferred();
  navigator.mediaDevices.getUserMedia = () => pendingDevice.promise;
  const replacement = voice.setInputDevice("mic-b");
  await nextTurn();
  voice.voiceTransport.setPreference("auto");
  await nextTurn();
  const answer = () => {
    const offer = socket.messages.filter(message => message.type === "webrtcOffer").at(-1);
    socket.receive({ type: "webrtcAnswer", requestId: offer.requestId, payload: { sdp: { type: "answer", sdp: "connected" } } });
  };
  answer();
  await nextTurn();
  const next = microphoneStream();
  pendingDevice.resolve(next);
  await replacement;
  const peer = TestPeer.instances.at(-1);
  if (!peer.remoteDescription) answer();
  await nextTurn();
  assert.equal(peer.connectionState, "connected");
  assert.equal(peer.sender.track.readyState, "live");
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTurn();
  assert.equal(peer.sender.track, next.track);
});

test("an old input switch failure cannot roll back a newer microphone selection", async () => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  await voice.ensureMicrophone();
  const permission = deferred();
  const current = microphoneStream();
  navigator.mediaDevices.getUserMedia = ({ audio }) => audio.deviceId.exact === "mic-a" ? permission.promise : Promise.resolve(current);
  const old = voice.setInputDevice("mic-a").catch(() => {});
  await voice.setInputDevice("mic-b");
  permission.reject(new Error("Old microphone unavailable"));
  await old;
  assert.equal(voice.selectedInputDeviceId.value, "mic-b");
  assert.equal(localStorage.getItem("webspeak:input-device"), "mic-b");
  assert.equal(current.track.readyState, "live");
});

test("a failed microphone switch leaves an existing WebRTC peer and capture alive", async () => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  const stream = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => stream;
  const { peer, socket } = await connectWebRtc();
  navigator.mediaDevices.getUserMedia = async () => { throw new Error("New device unavailable"); };
  await assert.rejects(voice.setInputDevice("mic-a"), /New device unavailable/);
  assert.notEqual(peer.connectionState, "closed");
  receiveAudio(socket);
  assert.equal(AudioDecoderStub.instances.length, 0, "WebRTC still owns playback");
  assert.equal(stream.track.readyState, "live");
  assert.equal(voice.selectedInputDeviceId.value, "");
});

test("an old output switch rejection cannot roll back the latest selection", async t => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  await voice.ensureMicrophone();
  const ctx = AudioContextStub.instances.at(-1);
  const oldSink = deferred();
  t.mock.method(ctx, "setSinkId", id => id === "speaker-a" ? oldSink.promise : Promise.resolve());
  const old = voice.setOutputDevice("speaker-a").catch(() => {});
  await nextTurn();
  const current = voice.setOutputDevice("speaker-b");
  oldSink.reject(new Error("Old output unavailable"));
  await Promise.all([old, current]);
  assert.equal(voice.selectedOutputDeviceId.value, "speaker-b");
  assert.equal(localStorage.getItem("webspeak:output-device"), "speaker-b");
});

test("overlapping output switches leave the actual sink on the latest device", async t => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  await voice.ensureMicrophone();
  const ctx = AudioContextStub.instances.at(-1);
  const oldSink = deferred();
  t.mock.method(ctx, "setSinkId", async id => { if (id === "speaker-a") await oldSink.promise; ctx.sinkId = id; });
  const old = voice.setOutputDevice("speaker-a");
  await nextTurn();
  const current = voice.setOutputDevice("speaker-b");
  oldSink.resolve();
  await Promise.all([old, current]);
  assert.equal(ctx.sinkId, "speaker-b");
  assert.equal(voice.selectedOutputDeviceId.value, "speaker-b");
});

test("an older device enumeration cannot replace a newer device list", async () => {
  const oldDevices = deferred();
  let calls = 0;
  navigator.mediaDevices.enumerateDevices = () => ++calls === 1 ? oldDevices.promise : Promise.resolve(availableDevices);
  const old = voice.refreshAudioDevices();
  await voice.refreshAudioDevices();
  oldDevices.resolve([]);
  await old;
  assert.deepEqual(voice.inputDevices.map(device => device.deviceId), ["mic-a", "mic-b"]);
});

test("device enumeration rejected after disconnect cannot restore an audio notice", async () => {
  const devices = deferred();
  navigator.mediaDevices.enumerateDevices = () => devices.promise;
  const pending = voice.refreshAudioDevices();
  voice.disconnect();
  devices.reject(new Error("Old device query rejected"));
  await pending;
  assert.equal(voice.state.audioNoticeCode, "");
});

test("a successful microphone switch replaces the WebRTC peer and persists the new device", async () => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  const initial = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => initial;
  const { peer: old, socket } = await connectWebRtc();
  const replacement = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => replacement;
  await voice.setInputDevice("mic-b");
  assert.equal(old.connectionState, "closed");
  assert.notEqual(TestPeer.instances.at(-1), old);
  assert.equal(initial.track.readyState, "ended");
  assert.equal(replacement.track.readyState, "live");
  assert.equal(socket.messages.filter(message => message.type === "webrtcOffer").length, 2);
  assert.equal(localStorage.getItem("webspeak:input-device"), "mic-b");
});

test("a failed replacement input restores the last working device instead of another pending choice", async () => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  await voice.ensureMicrophone();
  const permission = deferred();
  navigator.mediaDevices.getUserMedia = ({ audio }) => audio.deviceId.exact === "mic-a"
    ? permission.promise : Promise.reject(new Error("Replacement failed"));
  const old = voice.setInputDevice("mic-a");
  await assert.rejects(voice.setInputDevice("mic-b"), /Replacement failed/);
  const late = microphoneStream();
  permission.resolve(late);
  await old;
  assert.equal(voice.selectedInputDeviceId.value, "");
  assert.equal(localStorage.getItem("webspeak:input-device"), "");
  assert.equal(late.track.readyState, "ended");
});

test("disconnect skips queued output changes and keeps only the last committed device", async t => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  await voice.ensureMicrophone();
  const ctx = AudioContextStub.instances.at(-1);
  const oldSink = deferred();
  const applied = [];
  t.mock.method(ctx, "setSinkId", async id => { applied.push(id); await oldSink.promise; });
  const first = voice.setOutputDevice("speaker-a");
  await nextTurn();
  const second = voice.setOutputDevice("speaker-b");
  voice.disconnect();
  oldSink.resolve();
  await Promise.all([first, second]);
  assert.deepEqual(applied, ["speaker-a"]);
  assert.equal(voice.selectedOutputDeviceId.value, "");
  assert.equal(localStorage.getItem("webspeak:output-device"), null);
});

test("failure on the WebRTC output restores the previously committed context sink", async t => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  const { peer } = await connectWebRtc();
  peer.ontrack({ streams: [microphoneStream()] });
  const output = [...audioElements][0];
  output.setSinkId = async id => { if (id === "speaker-a") throw new Error("Output denied"); output.sinkId = id; };
  const ctx = AudioContextStub.instances.at(-1);
  await assert.rejects(voice.setOutputDevice("speaker-a"), /Output denied/);
  assert.equal(ctx.sinkId, "default");
  assert.equal(output.sinkId, "default");
  assert.equal(voice.selectedOutputDeviceId.value, "");
});

test("a failed noise suppression change restores its setting and preserves WebRTC capture", async () => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  const initial = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => initial;
  const { peer } = await connectWebRtc();
  navigator.mediaDevices.getUserMedia = async () => { throw new Error("Capture reconfiguration failed"); };
  await voice.setNoiseSuppressionEnabled(false);
  assert.notEqual(peer.connectionState, "closed");
  assert.equal(voice.noiseSuppressionEnabled.value, true);
  assert.equal(voice.noiseSuppressionMode.value, "gtcrn", "a failed change restores the committed engine");
  assert.equal(initial.track.readyState, "live");
  assert.notEqual(voice.state.microphoneErrorCode, "");
});

test("the default denoise mode reports a browser fallback when AudioWorklet is unavailable", async () => {
  const getUserMedia = navigator.mediaDevices.getUserMedia;
  let lastConstraints;
  navigator.mediaDevices.getUserMedia = async constraints => { lastConstraints = constraints; return getUserMedia(constraints); };
  await connectWebRtc();
  assert.equal(voice.noiseSuppressionMode.value, "gtcrn");
  assert.equal(voice.microphoneProcessing.requestedEngine, "gtcrn");
  assert.equal(voice.microphoneProcessing.engine, "browser");
  assert.equal(voice.microphoneProcessing.fallback, "no-worklet");
  assert.equal(lastConstraints.audio.noiseSuppression, true, "the fallback must still ask for browser denoising");
});

test("browser and off modes request the matching native constraint without a model", async () => {
  const getUserMedia = navigator.mediaDevices.getUserMedia;
  let lastConstraints;
  navigator.mediaDevices.getUserMedia = async constraints => { lastConstraints = constraints; return getUserMedia(constraints); };
  await connectWebRtc();
  await voice.setNoiseSuppressionMode("browser");
  assert.equal(lastConstraints.audio.noiseSuppression, true);
  assert.equal(voice.microphoneProcessing.engine, "browser");
  assert.equal(voice.microphoneProcessing.fallback, null);
  await voice.setNoiseSuppressionMode("off");
  assert.equal(lastConstraints.audio.noiseSuppression, false);
  assert.equal(voice.microphoneProcessing.engine, "off");
  assert.equal(voice.noiseSuppressionEnabled.value, false);
});

test("changing processing during an input switch commits the device actually acquired", async () => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  await voice.ensureMicrophone();
  const permission = deferred();
  let calls = 0;
  navigator.mediaDevices.getUserMedia = () => ++calls === 1 ? permission.promise : Promise.resolve(microphoneStream());
  const input = voice.setInputDevice("mic-a");
  await voice.setNoiseSuppressionEnabled(false);
  const late = microphoneStream();
  permission.resolve(late);
  await input;
  assert.equal(localStorage.getItem("webspeak:input-device"), "mic-a");
  assert.equal(late.track.readyState, "ended");
  voice.disconnect();
  assert.equal(voice.selectedInputDeviceId.value, "mic-a");
});

test("closing audio settings releases standalone capture even without a recording test", async () => {
  const stream = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => stream;
  await voice.prepareInputDevices();
  voice.stopMicrophoneTest();
  assert.equal(stream.track.readyState, "ended");
});

test("compatibility capture keeps sending while a replacement permission is pending or fails", async () => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await nextTurn();
  const capture = AudioContextStub.processors.at(-1);
  const permission = deferred();
  navigator.mediaDevices.getUserMedia = () => permission.promise;
  const pending = voice.setInputDevice("mic-a");
  const rejected = assert.rejects(pending, /Device denied/);
  const samples = new Float32Array(960).fill(0.25);
  capture.onaudioprocess({ inputBuffer: { getChannelData: () => samples } });
  const beforeFailure = socket.messages.filter(message => message instanceof ArrayBuffer).length;
  permission.reject(new Error("Device denied"));
  await rejected;
  capture.onaudioprocess({ inputBuffer: { getChannelData: () => samples } });
  assert.equal(beforeFailure, 1);
  assert.equal(socket.messages.filter(message => message instanceof ArrayBuffer).length, 2);
});

test("replacing compatibility capture prevents the old graph from sending into the new session", async () => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await nextTurn();
  const old = AudioContextStub.processors.at(-1);
  await voice.setInputDevice("mic-b");
  const current = AudioContextStub.processors.at(-1);
  const event = { inputBuffer: { getChannelData: () => new Float32Array(960).fill(0.25) } };
  old.onaudioprocess(event);
  current.onaudioprocess(event);
  assert.equal(socket.messages.filter(message => message instanceof ArrayBuffer).length, 1);
  voice.disconnect();
  current.onaudioprocess(event);
  assert.equal(socket.messages.filter(message => message instanceof ArrayBuffer).length, 1);
});

test("a failed replacement processing graph preserves the live microphone and PCM path", async t => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  const initial = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => initial;
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await nextTurn();
  const capture = AudioContextStub.processors.at(-1);
  const replacement = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => replacement;
  const ctx = AudioContextStub.instances.at(-1);
  const processing = { ...voice.microphoneProcessing };
  t.mock.method(ctx, "createGain", () => { throw new Error("Gain allocation failed"); });
  await assert.rejects(voice.setInputDevice("mic-b"), /Gain allocation failed/);
  assert.equal(initial.track.readyState, "live");
  assert.equal(replacement.track.readyState, "ended");
  capture.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(960).fill(0.25) } });
  assert.equal(socket.messages.filter(message => message instanceof ArrayBuffer).length, 1);
  assert.deepEqual({ ...voice.microphoneProcessing }, processing);
  assert.equal(voice.selectedInputDeviceId.value, "");
  assert.notEqual(voice.state.microphoneErrorCode, "");
});

test("waiting for a replacement worklet keeps the current graph sending", async t => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await nextTurn();
  const capture = AudioContextStub.processors.at(-1);
  const module = deferred();
  AudioContextStub.instances.at(-1).audioWorklet = { addModule: url => url === "/mic-capture-worklet.js" ? module.promise : Promise.resolve() };
  // A missing worklet constructor must still permit the ScriptProcessor fallback.
  replaceGlobal("AudioWorkletNode", class { constructor() { throw new Error("Worklet unavailable"); } });
  t.after(() => module.resolve());
  const pending = voice.setInputDevice("mic-a");
  await nextTurn();
  capture.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(960).fill(0.25) } });
  const framesWhilePreparing = socket.messages.filter(message => message instanceof ArrayBuffer).length;
  module.resolve();
  await pending;
  assert.equal(framesWhilePreparing, 1);
  AudioContextStub.processors.at(-1).onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(960).fill(0.25) } });
  assert.equal(socket.messages.filter(message => message instanceof ArrayBuffer).length, 2);
});

test("disconnect during worklet preparation releases every candidate node and track", async t => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  await voice.ensureMicrophone();
  const module = deferred();
  const ctx = AudioContextStub.instances.at(-1);
  ctx.audioWorklet = { addModule: url => url === "/mic-capture-worklet.js" ? module.promise : Promise.resolve() };
  const source = new AudioNodeStub();
  const destination = Object.assign(new AudioNodeStub(), { stream: microphoneStream() });
  t.mock.method(ctx, "createMediaStreamSource", () => source);
  t.mock.method(ctx, "createMediaStreamDestination", () => destination);
  const stream = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => stream;
  const pending = voice.setInputDevice("mic-a");
  t.after(() => module.resolve());
  await nextTurn();
  voice.disconnect();
  assert.equal(stream.track.readyState, "ended");
  assert.equal(destination.stream.track.readyState, "ended");
  assert.ok(source.disconnects > 0);
  module.resolve();
  await pending;
  assert.equal(voice.ws.value, null);
});

test("a failed first capture graph reports an error and releases its stream", async t => {
  const stream = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => stream;
  t.mock.method(AudioContextStub.prototype, "createScriptProcessor", () => { throw new Error("Capture node unavailable"); });
  await assert.rejects(voice.ensureMicrophone(), /Capture node unavailable/);
  assert.equal(stream.track.readyState, "ended");
  assert.notEqual(voice.state.microphoneErrorCode, "");
});

test("removing the selected microphone restarts WebRTC with the default input", async () => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  await voice.setInputDevice("mic-a");
  const { peer, socket } = await connectWebRtc();
  navigator.mediaDevices.enumerateDevices = async () => availableDevices.filter(device => device.deviceId !== "mic-a");
  const replacement = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => replacement;
  await voice.refreshAudioDevices();
  await nextTurn();
  assert.equal(peer.connectionState, "closed");
  assert.equal(socket.messages.filter(message => message.type === "webrtcOffer").length, 2);
  assert.equal(voice.selectedInputDeviceId.value, "");
  assert.equal(localStorage.getItem("webspeak:input-device"), "");
  assert.equal(replacement.track.readyState, "live");
});

test("a failed default input fallback does not overwrite the last successful preference", async () => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  await voice.setInputDevice("mic-a");
  await voice.ensureMicrophone();
  navigator.mediaDevices.enumerateDevices = async () => availableDevices.filter(device => device.deviceId !== "mic-a");
  navigator.mediaDevices.getUserMedia = async () => { throw new Error("Default microphone unavailable"); };
  await voice.refreshAudioDevices();
  await nextTurn();
  assert.equal(voice.selectedInputDeviceId.value, "mic-a");
  assert.equal(localStorage.getItem("webspeak:input-device"), "mic-a");
  assert.notEqual(voice.state.microphoneErrorCode, "");
});

test("a rejected default output fallback preserves the last preference and reports the failure", async t => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  await voice.prepareInputDevices();
  await voice.setOutputDevice("speaker-a");
  navigator.mediaDevices.enumerateDevices = async () => availableDevices.filter(device => device.deviceId !== "speaker-a");
  const ctx = AudioContextStub.instances.at(-1);
  t.mock.method(ctx, "setSinkId", async id => { if (id === "default") throw new Error("Default output unavailable"); ctx.sinkId = id; });
  await voice.refreshAudioDevices();
  await nextTurn();
  assert.equal(voice.selectedOutputDeviceId.value, "speaker-a");
  assert.equal(localStorage.getItem("webspeak:output-device"), "speaker-a");
  assert.equal(voice.state.audioNoticeCode, "OUTPUT_DEVICE_UNAVAILABLE");
});

function installCaptureWorklets(ctx, addModule = async () => {}) {
  const nodes = [];
  replaceGlobal("AudioWorkletNode", class extends AudioNodeStub {
    port = { postMessage() {}, closed: false, close() { this.closed = true; } };
    constructor(_, name) { super(); this.name = name; nodes.push(this); }
  });
  ctx.audioWorklet = { addModule };
  return nodes;
}

test("AGC processor failure bypasses only AGC for both microphone outputs", async t => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  await voice.ensureMicrophone();
  const ctx = AudioContextStub.instances.at(-1);
  const nodes = installCaptureWorklets(ctx);
  const source = new AudioNodeStub();
  const outputs = new Set();
  source.connect = node => outputs.add(node);
  source.disconnect = node => node ? outputs.delete(node) : outputs.clear();
  t.mock.method(ctx, "createMediaStreamSource", () => source);
  voice.setInputVolume(0.25);
  await voice.setInputDevice("mic-a");
  const agc = nodes.find(node => node.name === "webspeak-mic-agc");
  const [dry, processed] = AudioContextStub.destinations.slice(-2);
  const gain = AudioContextStub.gains.at(-2);
  assert.equal(voice.microphoneProcessing.agcActive, true);
  assert.ok(outputs.has(dry) && outputs.has(agc));
  const fail = agc.onprocessorerror;
  fail();
  assert.equal(agc.port.closed, true);
  assert.equal(agc.onprocessorerror, null);
  assert.equal(voice.microphoneProcessing.agcActive, false);
  assert.ok(outputs.has(dry) && outputs.has(processed) && outputs.has(gain));
  assert.equal(outputs.has(agc), false);
  assert.equal(gain.gain.value, 0.25);
  assert.equal(processed.stream.track.readyState, "live");
  await voice.setInputDevice("mic-b");
  fail();
  assert.equal(voice.microphoneProcessing.agcActive, true);
  voice.disconnect();
  assert.equal(outputs.size, 0);
});

test("disconnect during AGC loading leaves no worklet port open", async t => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  await voice.ensureMicrophone();
  const module = deferred();
  const nodes = installCaptureWorklets(AudioContextStub.instances.at(-1),
    url => url === "/mic-agc-worklet.js" ? module.promise : Promise.resolve());
  const pending = voice.setInputDevice("mic-a");
  t.after(() => module.resolve());
  await nextTurn();
  voice.disconnect();
  module.resolve();
  await pending;
  assert.ok(nodes.every(node => node.port.closed));
});

test("an AudioWorklet capture sends PCM and ignores late port messages after teardown", async () => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await nextTurn();
  const worklets = [];
  replaceGlobal("AudioWorkletNode", class extends AudioNodeStub {
    port = { onmessage: null, closed: false, close() { this.closed = true; } };
    constructor() { super(); worklets.push(this); }
  });
  AudioContextStub.instances.at(-1).audioWorklet = { addModule: async () => {} };
  await voice.setInputDevice("mic-b");
  const capture = worklets.at(-1);
  const onmessage = capture.port.onmessage;
  onmessage({ data: { samples: new Float32Array(960).fill(0.25) } });
  assert.equal(socket.messages.filter(message => message instanceof ArrayBuffer).length, 1);
  voice.disconnect();
  assert.equal(capture.port.closed, true);
  assert.ok(capture.disconnects > 0);
  onmessage({ data: { samples: new Float32Array(960).fill(0.25) } });
  assert.equal(socket.messages.filter(message => message instanceof ArrayBuffer).length, 1);
});

test("a failed newer switch restores the device whose graph is already live during enumeration", async () => {
  navigator.mediaDevices.enumerateDevices = async () => availableDevices;
  await voice.ensureMicrophone();
  const enumeration = deferred();
  let reads = 0;
  navigator.mediaDevices.enumerateDevices = () => ++reads === 1 ? enumeration.promise : Promise.resolve(availableDevices);
  const replacement = microphoneStream();
  navigator.mediaDevices.getUserMedia = ({ audio }) => audio.deviceId.exact === "mic-a"
    ? Promise.resolve(replacement) : Promise.reject(new Error("Newer input failed"));
  const first = voice.setInputDevice("mic-a");
  await nextTurn();
  await assert.rejects(voice.setInputDevice("mic-b"), /Newer input failed/);
  enumeration.resolve(availableDevices);
  await first;
  assert.equal(replacement.track.readyState, "live");
  assert.equal(voice.selectedInputDeviceId.value, "mic-a");
  assert.equal(localStorage.getItem("webspeak:input-device"), "mic-a");
});

test("disconnect while initial device labels load still cancels microphone readiness", async () => {
  const enumeration = deferred();
  navigator.mediaDevices.enumerateDevices = () => enumeration.promise;
  const readiness = voice.ensureMicrophone();
  await nextTurn();
  voice.disconnect();
  enumeration.resolve(availableDevices);
  await assert.rejects(readiness, error => error.name === "AbortError");
  assert.equal(voice.state.microphoneErrorCode, "");
});


test("voice STUN configuration reaches the browser peer and resets on a legacy connection", async () => {
  let socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true, webRtcStunServer: "stun:stun.example.com:3478" });
  await nextTurn();
  assert.deepEqual(TestPeer.instances.at(-1).config.iceServers, [{ urls: "stun:stun.example.com:3478" }]);
  voice.disconnect();
  socket = await connect();
  socket.receive({ type: "connected", tsClientId: 2, webrtcAvailable: true });
  await nextTurn();
  assert.deepEqual(TestPeer.instances.at(-1).config.iceServers, []);
});

test("connecting restores browser-local chat history before it is displayed", async t => {
  let queriedServerKey = "";
  const records = [
    { id: "channel-current", serverKey: "history.example:9987", conversationKey: "channel:1", messages: [
      { id: "saved-channel", scope: "channel", targetId: "1", invokerName: "Alice", message: "Saved channel message", timestamp: 1 },
    ] },
    { id: "channel-other", serverKey: "history.example:9987", conversationKey: "channel:2", messages: [
      { id: "other-channel", scope: "channel", targetId: "2", invokerName: "Alice", message: "Other channel", timestamp: 2 },
    ] },
    { id: "server", serverKey: "history.example:9987", conversationKey: "server", messages: [
      { id: "saved-server", scope: "server", invokerName: "Alice", message: "Saved server message", timestamp: 3 },
    ] },
    { id: "private", serverKey: "history.example:9987", conversationKey: "private:uid:alice", messages: [
      { id: "saved-private", scope: "private", conversationId: "7", conversationKey: "uid:alice", conversationName: "Alice", invokerName: "Alice", message: "Saved private message", timestamp: 4 },
    ] },
  ];
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  const database = {
    onversionchange: undefined,
    close() {},
    transaction() {
      const transaction = { oncomplete: undefined };
      return Object.assign(transaction, {
        objectStore() {
          return {
            index() {
              return {
                getAll(serverKey) {
                  queriedServerKey = serverKey;
                  const request = {};
                  queueMicrotask(() => {
                    request.result = records.filter(record => record.serverKey === serverKey);
                    request.onsuccess?.();
                    transaction.oncomplete?.();
                  });
                  return request;
                },
              };
            },
          };
        },
      });
    },
  };
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    value: { open: () => {
      const request = { result: database };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    } },
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "indexedDB", descriptor);
    else Reflect.deleteProperty(globalThis, "indexedDB");
  });

  const chat = chatView(t, { serverKey: ref("history.example:9987") });
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, members: [{ id: 7, uid: "alice", nickname: "Alice" }] });
  await nextTurn();
  await nextTick();

  assert.equal(queriedServerKey, "history.example:9987");
  assert.deepEqual(voice.chatMessages.map(message => message.id), ["saved-channel", "other-channel", "saved-server", "saved-private"]);
  assert.ok(voice.chatMessages.every(message => message.isHistory), "restored messages are marked so they are not written back as new traffic");
  assert.deepEqual(chat.visibleMessages.value.map(message => message.id), ["saved-channel"]);
  chat.tab.value = "server";
  assert.deepEqual(chat.visibleMessages.value.map(message => message.id), ["saved-server"]);
  chat.openPrivateChat(7);
  assert.deepEqual(chat.visibleMessages.value.map(message => message.id), ["saved-private"]);
});

function installPermissionStatus(initial) {
  const status = new EventTarget();
  status.state = initial;
  replaceGlobal("navigator", {
    mediaDevices: {
      getDisplayMedia: async () => displayStream(),
      getUserMedia: async () => microphoneStream(),
      enumerateDevices: async () => [],
    },
    permissions: { query: async () => status },
    ...PLATFORM_SIGNALS.mobile,
  });
  voiceScope.stop();
  voiceScope = effectScope();
  voice = voiceScope.run(() => useVoiceWebSocket());
  applyPlatformSignals("mobile");
  return status;
}

async function settle(turns = 5) {
  for (let index = 0; index < turns; index++) await nextTurn();
}

test("a dismissed microphone prompt is classified and leaves the room recoverable", async () => {
  navigator.mediaDevices.getUserMedia = async () => {
    throw new DOMException("Permission dismissed", "NotAllowedError");
  };
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  await settle();

  assert.equal(voice.state.microphoneErrorCode, "MIC_NOTALLOWEDERROR");
  assert.equal(voice.microphonePermissionFailure.value, "dismissed");
  assert.equal(voice.microphonePermissionState.value, "unsupported");
  assert.equal(voice.microphoneUnavailable.value, true);
  assert.equal(voice.microphoneReady.value, false);
  assert.equal(voice.audioPermission.value, "denied");
  assert.equal(TestPeer.instances.length, 0);
});

test("retryMicrophonePermission probes synchronously, restores compatibility capture and sends PCM", async () => {
  const calls = [];
  const acquired = [];
  let granted = false;
  navigator.mediaDevices.getUserMedia = async constraints => {
    calls.push(constraints);
    if (!granted) throw new DOMException("Permission dismissed", "NotAllowedError");
    const stream = microphoneStream();
    acquired.push({ constraints, stream });
    return stream;
  };
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await settle();
  assert.equal(voice.microphonePermissionFailure.value, "dismissed");
  assert.equal(calls.length, 1);

  granted = true;
  const retry = voice.retryMicrophonePermission();
  assert.equal(voice.microphonePermissionRetryPending.value, true);
  assert.equal(calls.length, 2, "the probe must be issued before the first await");
  assert.equal(calls[1].audio, true);
  assert.equal(await retry, true);

  assert.equal(acquired.length, 2);
  assert.equal(acquired[0].constraints.audio, true);
  assert.equal(acquired[0].stream.track.readyState, "ended", "probe tracks are released immediately");
  assert.equal(typeof acquired[1].constraints.audio, "object");
  assert.equal(acquired[1].stream.track.readyState, "live");
  assert.equal(voice.microphoneReady.value, true);
  assert.equal(voice.microphoneUnavailable.value, false);
  assert.equal(voice.microphonePermissionFailure.value, null);
  assert.equal(voice.microphonePermissionRetryPending.value, false);
  assert.equal(voice.audioPermission.value, "granted");
  assert.equal(voice.state.microphoneError, "");
  assert.equal(voice.microphoneGuidanceTarget.value, "chromium");

  const capture = AudioContextStub.processors.at(-1);
  const before = socket.messages.filter(message => message instanceof ArrayBuffer).length;
  capture.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(960).fill(0.25) } });
  assert.equal(socket.messages.filter(message => message instanceof ArrayBuffer).length, before + 1);
});

test("a still-denied retry returns false and concurrent clicks share one probe", async t => {
  const unhandled = [];
  const onUnhandled = reason => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  t.after(() => process.off("unhandledRejection", onUnhandled));
  installPermissionStatus("denied");
  let calls = 0;
  navigator.mediaDevices.getUserMedia = async () => {
    calls++;
    throw new DOMException("Permission denied", "NotAllowedError");
  };
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await settle();
  assert.equal(calls, 1);
  assert.equal(voice.microphonePermissionFailure.value, "blocked");

  const first = voice.retryMicrophonePermission();
  const second = voice.retryMicrophonePermission();
  assert.equal(first, second);
  assert.equal(voice.microphonePermissionRetryPending.value, true);
  const results = await Promise.all([first, second]);
  assert.deepEqual(results, [false, false]);
  assert.equal(calls, 2, "one probe for both clicks");
  assert.equal(voice.microphonePermissionFailure.value, "blocked");
  assert.equal(voice.microphonePermissionRetryPending.value, false);
  assert.equal(voice.microphoneUnavailable.value, true);
  assert.equal(voice.microphoneReady.value, false);
  await settle();
  assert.equal(unhandled.length, 0, "a failed retry never leaks an unhandled rejection");
});

test("a WebRTC session whose initial permission failed rebuilds its peer on retry", async () => {
  let granted = false;
  navigator.mediaDevices.getUserMedia = async () => {
    if (!granted) throw new DOMException("Permission dismissed", "NotAllowedError");
    return microphoneStream();
  };
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  await settle();
  assert.equal(voice.microphonePermissionFailure.value, "dismissed");
  assert.equal(TestPeer.instances.length, 0);
  assert.equal(socket.messages.some(message => message.type === "webrtcOffer"), false);

  granted = true;
  assert.equal(await voice.retryMicrophonePermission(), true);
  assert.equal(TestPeer.instances.length, 1);
  assert.ok(socket.messages.some(message => message.type === "webrtcOffer"));
  assert.equal(voice.microphoneReady.value, true);
  assert.equal(voice.microphoneUnavailable.value, false);

  socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "connected-answer" } } });
  await settle();
  const peer = TestPeer.instances.at(-1);
  assert.equal(peer.connectionState, "connected");
  assert.equal(peer.sender.track.readyState, "live");
});

test("a permission change to granted recovers the microphone without another click", async () => {
  const status = installPermissionStatus("denied");
  let granted = false;
  navigator.mediaDevices.getUserMedia = async () => {
    if (!granted) throw new DOMException("Permission denied", "NotAllowedError");
    return microphoneStream();
  };
  await settle();
  assert.equal(voice.microphonePermissionState.value, "denied");
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await settle();
  assert.equal(voice.microphonePermissionFailure.value, "blocked");
  assert.equal(voice.microphoneReady.value, false);

  granted = true;
  status.state = "granted";
  status.dispatchEvent(new Event("change"));
  await settle();
  assert.equal(voice.microphonePermissionState.value, "granted");
  assert.equal(voice.microphonePermissionFailure.value, null);
  assert.equal(voice.microphoneReady.value, true);
  assert.equal(voice.microphoneUnavailable.value, false);
  assert.equal(voice.audioPermission.value, "granted");
  const capture = AudioContextStub.processors.at(-1);
  const before = socket.messages.filter(message => message instanceof ArrayBuffer).length;
  capture.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(960).fill(0.25) } });
  assert.equal(socket.messages.filter(message => message instanceof ArrayBuffer).length, before + 1);
});

test("a permissions-policy failure is not auto-recovered when the permission state changes", async () => {
  document.permissionsPolicy = { allowsFeature: feature => feature !== "microphone" };
  const status = installPermissionStatus("denied");
  let calls = 0;
  navigator.mediaDevices.getUserMedia = async () => {
    calls++;
    throw new DOMException("Microphone blocked by permissions policy", "NotAllowedError");
  };
  await settle();
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await settle();
  assert.equal(voice.microphonePermissionFailure.value, "policy");
  const observedCalls = calls;

  status.state = "granted";
  status.dispatchEvent(new Event("change"));
  await settle();
  assert.equal(voice.microphonePermissionState.value, "granted");
  assert.equal(voice.microphonePermissionFailure.value, "policy");
  assert.equal(voice.microphoneReady.value, false);
  assert.equal(calls, observedCalls, "policy blocks never trigger an automatic acquisition");
});

test("an in-flight retry cannot mutate the state after switching sessions", async () => {
  const probe = deferred();
  let calls = 0;
  navigator.mediaDevices.getUserMedia = () => {
    calls++;
    if (calls === 1) return Promise.reject(new DOMException("Permission dismissed", "NotAllowedError"));
    if (calls === 2) return probe.promise;
    return Promise.resolve(microphoneStream());
  };
  const firstSocket = await connect();
  firstSocket.receive({ type: "connected", tsClientId: 1 });
  await settle();
  const pendingRetry = voice.retryMicrophonePermission();
  assert.equal(calls, 2);
  voice.disconnect();
  const secondSocket = await connect();
  secondSocket.receive({ type: "connected", tsClientId: 2 });
  await settle();
  assert.equal(voice.microphoneReady.value, true);

  probe.resolve(microphoneStream());
  assert.equal(await pendingRetry, false);
  assert.equal(voice.microphoneReady.value, true);
  assert.equal(voice.microphonePermissionFailure.value, null);
  assert.equal(voice.microphoneUnavailable.value, false);
  assert.equal(voice.microphonePermissionRetryPending.value, false);
  assert.equal(TestPeer.instances.length, 0);
});

test("a dismissed connect-click probe suppresses the automatic prompt until retry", async () => {
  let calls = 0;
  let granted = false;
  navigator.mediaDevices.getUserMedia = async () => {
    calls++;
    if (!granted) throw new DOMException("Permission dismissed", "NotAllowedError");
    return microphoneStream();
  };
  voice.primeMicrophonePermission();
  assert.equal(calls, 1, "the prime probe runs synchronously inside the click gesture");
  await settle();
  assert.equal(voice.microphonePermissionFailure.value, "dismissed");
  assert.equal(voice.state.microphoneError, "", "no room-level error before joining");

  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, webrtcAvailable: true });
  await settle();
  assert.equal(calls, 1, "the automatic request is suppressed after a dismissed probe");
  assert.equal(TestPeer.instances.length, 0);
  assert.equal(voice.state.microphoneErrorCode, "MIC_NOTALLOWEDERROR");
  assert.equal(voice.microphoneUnavailable.value, true);
  assert.equal(voice.microphonePermissionFailure.value, "dismissed");

  granted = true;
  assert.equal(await voice.retryMicrophonePermission(), true);
  assert.equal(voice.microphoneReady.value, true);
  assert.equal(voice.microphoneUnavailable.value, false);
  assert.equal(TestPeer.instances.length, 1);
  assert.ok(socket.messages.some(message => message.type === "webrtcOffer"));
});

test("a pending connect-click probe settles before the session microphone request", async () => {
  const probe = deferred();
  let calls = 0;
  navigator.mediaDevices.getUserMedia = () => {
    calls++;
    return probe.promise;
  };
  voice.primeMicrophonePermission();
  assert.equal(calls, 1);
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await settle();
  assert.equal(calls, 1, "the session waits for the open probe instead of opening a second prompt");

  probe.reject(new DOMException("Permission dismissed", "NotAllowedError"));
  await settle();
  assert.equal(calls, 1, "the dismissed probe suppresses the automatic request");
  assert.equal(voice.microphonePermissionFailure.value, "dismissed");
  assert.equal(voice.microphoneUnavailable.value, true);
  assert.equal(voice.state.microphoneErrorCode, "MIC_NOTALLOWEDERROR");
});

test("a dismissed connect-click probe auto-recovers when site permission becomes granted", async () => {
  const status = installPermissionStatus("prompt");
  let granted = false;
  let calls = 0;
  navigator.mediaDevices.getUserMedia = async () => {
    calls++;
    if (!granted) throw new DOMException("Permission dismissed", "NotAllowedError");
    return microphoneStream();
  };
  voice.primeMicrophonePermission();
  assert.equal(calls, 1);
  await settle();
  assert.equal(voice.microphonePermissionFailure.value, "dismissed");
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await settle();
  assert.equal(calls, 1, "the dismissed probe still suppresses the automatic request");
  assert.equal(voice.microphoneUnavailable.value, true);

  granted = true;
  status.state = "granted";
  status.dispatchEvent(new Event("change"));
  await settle();
  assert.equal(calls, 2, "auto recovery reuses the granted permission without another probe");
  assert.equal(voice.microphonePermissionFailure.value, null);
  assert.equal(voice.microphoneReady.value, true);
  assert.equal(voice.microphoneUnavailable.value, false);
  assert.equal(voice.audioPermission.value, "granted");
  const capture = AudioContextStub.processors.at(-1);
  const before = socket.messages.filter(message => message instanceof ArrayBuffer).length;
  capture.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(960).fill(0.25) } });
  assert.equal(socket.messages.filter(message => message instanceof ArrayBuffer).length, before + 1);
});

test("retryMicrophonePermission shares an in-flight microphone start under the pending guard", async () => {
  const started = deferred();
  let calls = 0;
  navigator.mediaDevices.getUserMedia = () => {
    calls++;
    return started.promise;
  };
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await nextTurn();
  assert.equal(calls, 1);
  const first = voice.retryMicrophonePermission();
  const second = voice.retryMicrophonePermission();
  assert.equal(first, second);
  assert.equal(voice.microphonePermissionRetryPending.value, true);
  assert.equal(calls, 1, "no second request while the initial acquisition is pending");
  started.resolve(microphoneStream());
  assert.equal(await first, true);
  assert.equal(voice.microphonePermissionRetryPending.value, false);
  assert.equal(voice.microphoneReady.value, true);
  assert.equal(voice.microphoneUnavailable.value, false);
});

test("retryMicrophonePermission preserves the user's mute preference", async () => {
  let granted = false;
  navigator.mediaDevices.getUserMedia = async () => {
    if (!granted) throw new DOMException("Permission dismissed", "NotAllowedError");
    return microphoneStream();
  };
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await settle();
  voice.setMicrophoneMuted(true);
  assert.equal(voice.microphoneMuted.value, true);
  granted = true;
  assert.equal(await voice.retryMicrophonePermission(), true);
  assert.equal(voice.microphoneReady.value, true);
  assert.equal(voice.microphoneMuted.value, true, "a permission retry never unmutes the user");
});

test("a missing microphone is classified as a device error, not a permission failure", async () => {
  navigator.mediaDevices.getUserMedia = async () => {
    throw new DOMException("Requested device not found", "NotFoundError");
  };
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1 });
  await settle();
  assert.equal(voice.microphonePermissionFailure.value, null);
  assert.equal(voice.microphoneReady.value, false);
  assert.equal(voice.microphoneUnavailable.value, true);
  assert.equal(voice.state.microphoneErrorCode, "MIC_NOTFOUNDERROR");
});

test("microphone loss preserves the audio context used by remote speakers", async () => {
  const stream = microphoneStream();
  navigator.mediaDevices.getUserMedia = async () => stream;
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 1, voiceProfile: "adaptive" });
  await settle();
  const context = AudioContextStub.instances.at(-1);
  assert.equal(voice.microphoneReady.value, true);
  stream.track.readyState = "ended";
  stream.track.dispatchEvent(new Event("ended"));
  await settle();
  assert.equal(voice.microphoneUnavailable.value, true);
  assert.equal(context.state, "running");
  voice.disconnect();
  assert.equal(context.state, "closed");
});

test("a late connect probe from a departed room cannot block the next microphone", async () => {
  const probe = deferred();
  let calls = 0;
  navigator.mediaDevices.getUserMedia = async () => ++calls === 1 ? probe.promise : microphoneStream();
  voice.primeMicrophonePermission();
  await connect();
  voice.disconnect();
  const socket = await connect();
  socket.receive({ type: "connected", tsClientId: 2 });
  await settle();
  probe.reject(new DOMException("Permission dismissed", "NotAllowedError"));
  await settle();
  assert.equal(voice.microphonePermissionFailure.value, null);
  assert.equal(voice.microphoneReady.value, true);
});

test("site permission granted during connection cancels the dismissed prompt guard", async () => {
  const status = installPermissionStatus("prompt");
  let calls = 0;
  navigator.mediaDevices.getUserMedia = async () => {
    if (++calls === 1) throw new DOMException("Permission dismissed", "NotAllowedError");
    return microphoneStream();
  };
  voice.primeMicrophonePermission();
  await settle();
  const socket = await connect();
  status.state = "granted";
  status.dispatchEvent(new Event("change"));
  socket.receive({ type: "connected", tsClientId: 1 });
  await settle();
  assert.equal(calls, 2);
  assert.equal(voice.microphoneReady.value, true);
});

test("WebRTC taking over rejects a late dedicated audio ticket and config", async () => {
  const socket = await connect();
  socket.receive({
    type: "connected", tsClientId: 1, voiceProfile: "adaptive", webrtcAvailable: true,
    audioDownlinkVersions: [2, 3, 4], audioUplinkCodecs: ["pcm"], audioJitterMaxMs: 300,
  });
  await nextTurn();
  const config = { type: "audioConfig", downlinkVersion: 4, frameMs: 20, uplinkCodecs: ["pcm"], jitterMaxMs: 300 };
  socket.receive(config);
  socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "compat-ready-answer" } } });
  await nextTurn();
  const count = TestSocket.instances.length;
  socket.receive({ type: "compatDownlinkTicket", ticket: "late", expiresAt: Date.now() + 30_000 });
  assert.equal(TestSocket.instances.length, count, "late ticket must not reopen the compatibility socket");
  socket.receive(config);
  assert.equal(socket.messages.filter(m => m.type === "compatDownlinkTicket").length, 1);
});

test("a v4 ticket response cancels the timeout, rejects duplicates and respects a v3 downgrade", async () => {
  const socket = await connect();
  socket.receive({
    type: "connected", tsClientId: 1, voiceProfile: "adaptive",
    audioDownlinkVersions: [2, 3, 4], audioUplinkCodecs: ["pcm"], audioJitterMaxMs: 300,
  });
  await nextTurn();
  const count = browserTimers.size;
  const config = { type: "audioConfig", downlinkVersion: 4, frameMs: 20, uplinkCodecs: ["pcm"], jitterMaxMs: 300 };
  socket.receive(config);
  socket.receive({ type: "compatDownlinkTicket", ticket: "valid", expiresAt: Date.now() + 30_000 });
  const compat = TestSocket.instances.at(-1);
  assert.notEqual(compat, socket);
  assert.equal(browserTimers.size, count, "ticket timeout must stop when the response arrives");
  socket.receive({ type: "compatDownlinkTicket", ticket: "duplicate", expiresAt: Date.now() + 30_000 });
  assert.equal(TestSocket.instances.at(-1), compat);
  socket.receive({ ...config, downlinkVersion: 3 });
  assert.equal(compat.readyState, TestSocket.CLOSED);
  assert.equal(browserTimers.size, count);
});

async function splitGateway(t) {
  const gateway = "https://api.example.com:9443";
  const split = await createServer({
    configFile: false, root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom",
  });
  t.after(() => split.close());
  split.config.env.VITE_WEBSPEAK_GATEWAY_ORIGIN = gateway;
  return { gateway, split };
}

test("a split web build routes tickets and sockets to the gateway and leaves bundled assets local", async t => {
  const { split, gateway } = await splitGateway(t);
  const { gatewayUrl, gatewayCredentials } = await split.ssrLoadModule("/src/services/gateway.ts");
  assert.equal(gatewayCredentials, "include");
  assert.equal(gatewayUrl("/api/skins/a/package"), gateway + "/api/skins/a/package");
  assert.equal(gatewayUrl("/sounds/default.wav"), "/sounds/default.wav");
  const { createVoiceConnection } = await split.ssrLoadModule("/src/voice/connection.ts");
  const connection = createVoiceConnection({ onSocket() {}, onFailure: assert.fail });
  t.after(() => connection.stop());
  for (const voiceEndpoint of [undefined, "https://relay.example.com"]) {
    let requested;
    globalThis.fetch = async url => {
      requested = url;
      return { ok: true, json: async () => ({ ticket: "test-ticket", voiceEndpoint }) };
    };
    connection.start("{}", Promise.resolve());
    await nextTurn();
    assert.equal(requested, gateway + "/api/join-ticket");
    const host = new URL(voiceEndpoint ?? gateway).host;
    assert.equal(TestSocket.instances.at(-1)?.url, `wss://${host}/ws/voice?ticket=test-ticket`);
  }
});

test("split frontend reuses its visitor number, including when no third-party cookies are available", async t => {
  const { split, gateway } = await splitGateway(t);
  const { fetchPublicConfig } = await split.ssrLoadModule("/src/services/public-config.ts");
  let count = 0;
  let sameSite = false;
  globalThis.fetch = async (url, options) => {
    assert.equal(options.credentials, "include");
    assert.equal(new URL(url).origin, gateway);
    const fresh = new URL(url).search === "?visitor=new";
    const config = sameSite ? { visitorNumber: 13 } : {
      visitorStorage: "frontend", visitorNumber: fresh ? ++count : undefined, visitorTotal: count,
    };
    return { ok: true, json: async () => config };
  };
  assert.equal((await fetchPublicConfig()).visitorNumber, 1);
  assert.equal((await fetchPublicConfig()).visitorNumber, 1);
  sameSite = true;
  assert.equal((await fetchPublicConfig()).visitorNumber, 13);
  sameSite = false;
  replaceGlobal("localStorage", { getItem: () => null, setItem() { throw Error("denied"); } });
  assert.equal((await fetchPublicConfig()).visitorNumber, undefined);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new DOMException("denied", "SecurityError"); } });
  const { preferenceStorage } = await split.ssrLoadModule("/src/services/preference-storage.ts");
  assert.equal(preferenceStorage.getItem("webspeak:language"), null);
  preferenceStorage.setItem("webspeak:language", "en");
  assert.equal((await fetchPublicConfig()).visitorNumber, undefined);
  assert.equal(count, 1);
});

test("Android bundles ignore split deployment settings while Pages still requires an HTTPS gateway", async t => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const manifest = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
  assert.match(manifest.scripts["android:prepare"], /--mode android/);
  const original = { ...process.env };
  t.after(() => {
    for (const key of ["CF_PAGES", "VITE_WEBSPEAK_GATEWAY_ORIGIN"]) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  });
  process.env.CF_PAGES = "1";
  process.env.VITE_WEBSPEAK_GATEWAY_ORIGIN = "https://api.example.com";
  const android = await resolveConfig({ root, mode: "android" }, "build");
  assert.equal(android.env.VITE_WEBSPEAK_GATEWAY_ORIGIN, undefined);
  const pages = await resolveConfig({ root, mode: "production" }, "build");
  assert.equal(pages.env.VITE_WEBSPEAK_GATEWAY_ORIGIN, "https://api.example.com");
  process.env.VITE_WEBSPEAK_GATEWAY_ORIGIN = "";
  await assert.rejects(resolveConfig({ root, mode: "production" }, "build"), /HTTPS gateway/);
});

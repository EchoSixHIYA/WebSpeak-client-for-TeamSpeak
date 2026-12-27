import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { EventEmitter, once } from "node:events";
import { createServer } from "node:http";
import { setImmediate as nextTurn } from "node:timers/promises";
import { WebSocket, type WebSocketServer } from "ws";
import pino from "pino";
import { VoiceBridge, MAX_HEARTBEAT_GRACE_MS, HEARTBEAT_UPLINK_GRACE_MS } from "./voice-bridge.js";
import { JoinTicketStore } from "./join-ticket.js";
import { OpusEncoder } from "./opus-codec.js";
import { normalizeTeamSpeakKickedReason } from "../errors.js";
import type { TSClient, TSClientAvatar, TSDirectorySnapshot } from "./ts-client.js";
import type { AudioFlowStats } from "./audio-stats.js";
import type { WebRtcAudioSession, WebRtcAudioOptions } from "./webrtc-audio.js";
import type { VoiceBridgeOptions } from "./voice-bridge.js";

// Real loopback HTTP/WebSocket and native codec, with only the external SDK
// replaced. This validates gateway wiring, not a connection to TeamSpeak.
class TeamSpeakStub extends EventEmitter {
  disconnected = false;
  sent: Buffer[] = [];
  directory: TSDirectorySnapshot = { channels: [], clients: [] };
  avatarRequest: (id: number, uid: string) => Promise<TSClientAvatar | null> = async () => null;
  emitDirectorySnapshotOnConnect = true;
  connectCalls = 0;
  serverInfoCalls = 0;
  serverPresentationCalls = 0;
  async connect() { this.connectCalls++; this.disconnected = false; if (this.emitDirectorySnapshotOnConnect) this.emit("directorySnapshot", this.directory); }
  async disconnect() { this.disconnected = true; }
  getClientId() { return 1; }
  channelId = 1n;
  lastChannelPassword = "";
  async switchChannel(id: bigint, password?: string) { this.channelId = id; this.lastChannelPassword = password ?? ""; }
  getChannelId() { return this.channelId; }
  isConnected() { return !this.disconnected; }
  async getServerInfo() { this.serverInfoCalls++; return { name: "兄弟们的teamspeak", iconId: null }; }
  async getServerPresentation() {
    this.serverPresentationCalls++;
    return { bannerUrl: "https://assets.example.invalid/teamspeak/banner.png", welcomeMessage: "欢迎来到服务器！\n请遵守频道规则。" };
  }
  async getServerIcon() { return null; }
  async sendProtocolCommand() {}
  async setAccompanimentActive() {}
  sendVoice(data: Buffer) { this.sent.push(data); this.emit("sent", data); }
  sendWhisper(data: Buffer) { this.sent.push(data); }
  getClientAvatar(id: number, uid: string) { return this.avatarRequest(id, uid); }
}

async function fixture(t: TestContext, overrides: {
  createTeamSpeakClient?: (options: import("./ts-client.js").TSClientOptions) => TSClient;
  createEncoder?: () => Pick<OpusEncoder, "encode" | "dispose">;
  configureSdk?: (sdk: TeamSpeakStub) => void;
  waitForFirstMessage?: boolean;
  createWorkspaceInvite?: import("./voice-bridge.js").VoiceBridgeOptions["createWorkspaceInvite"];
  connection?: Partial<import("./join-ticket.js").JoinTicketPayload>;
  webRtc?: WebRtcAudioOptions;
  voiceIce?: VoiceBridgeOptions["voiceIce"];
  headers?: Record<string, string>;
} = {}) {
  const sdk = new TeamSpeakStub();
  overrides.configureSdk?.(sdk);
  const tickets = new JoinTicketStore();
  const bridge = new VoiceBridge({
    joinTickets: tickets,
    createWorkspaceInvite: overrides.createWorkspaceInvite,
    ...(overrides.webRtc ? { webRtc: overrides.webRtc } : {}),
    ...(overrides.voiceIce ? { voiceIce: overrides.voiceIce } : {}),
  }, pino({ enabled: false }), undefined, {
    createTeamSpeakClient: overrides.createTeamSpeakClient ?? (() => sdk as unknown as TSClient),
    ...(overrides.createEncoder ? { createEncoder: overrides.createEncoder } : {}),
  });
  const server = createServer();
  bridge.attach(server);
  const wss = (bridge as unknown as { wss: WebSocketServer }).wss;
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const ticket = tickets.create({ target: { host: "voice.example.invalid", port: 9987 }, nickname: "Test", serverPassword: "", ...overrides.connection });
  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws/voice?ticket=${ticket}`, overrides.headers ? { headers: overrides.headers } : undefined);
  const messages: Array<{ data: Buffer; binary: boolean }> = [];
  socket.on("message", (data, binary) => messages.push({ data: data as Buffer, binary }));
  const first = once(socket, "message");
  t.after(async () => {
    socket.terminate();
    // Clean fixtures even when a regression removes the WebSocketServer's own
    // close listener. The membership assertion below tests that behavior first.
    for (const peer of wss.clients) peer.terminate();
    wss.clients.clear();
    await bridge.shutdown();
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  if (overrides.waitForFirstMessage !== false) await first;
  const entries = (bridge as unknown as { entries: Map<string, {
    id: string; ws: WebSocket; audio: AudioFlowStats; webrtc: WebRtcAudioSession | null;
    isAlive: boolean; lastPongAt: number; missedHeartbeats: number; avatarCache: Map<string, string | null>;
    lastClientActivityAt: number | null; clientVisibility: string | null; heartbeatGraceStartedAt: number | null;
    channelTree: import("../shared/voice-models.js").ChannelInfo[];
    members: Map<number, { id: number; uid: string }>; eventLog: unknown[];
  }> }).entries;
  return { bridge, sdk, socket, messages, entries, wss };
}

function messageTypes(messages: Array<{ data: Buffer; binary: boolean }>): string[] {
  return messages
    .filter(message => !message.binary)
    .map(message => (JSON.parse(message.data.toString()) as { type: string }).type);
}

function waitForMessage<T extends Record<string, unknown>>(socket: WebSocket, type: string): Promise<T> {
  return new Promise(resolve => {
    socket.on("message", (data, binary) => {
      if (binary) return;
      const message = JSON.parse(data.toString()) as { type?: string };
      if (message.type === type) resolve(message as unknown as T);
    });
  });
}

async function waitForBufferedMessage<T extends Record<string, unknown>>(
  messages: Array<{ data: Buffer; binary: boolean }>,
  type: string,
): Promise<T> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const found = messages.find(message => !message.binary && (JSON.parse(message.data.toString()) as { type?: string }).type === type);
    if (found) return JSON.parse(found.data.toString()) as T;
    await nextTurn();
  }
  throw new Error(`message ${type} was not published`);
}

// The native Opus codec is unavailable in some environments. These tests only
// exercise gateway wiring, so the encoder is stubbed out.
const stubEncoder = () => ({ encode: () => Buffer.alloc(0), dispose: () => {} });

test("a TeamSpeak constructor failure releases the admitted gateway slot", { timeout: 5_000 }, async t => {
  const f = await fixture(t, { createTeamSpeakClient() { throw new Error("Identity initialization failed"); } });
  if (f.socket.readyState !== WebSocket.CLOSED) await once(f.socket, "close");
  await nextTurn();
  assert.equal(JSON.parse(f.messages[0]!.data.toString()).code, "TEAM_SPEAK_CLIENT_UNAVAILABLE");
  assert.equal(f.bridge.getActiveCount(), 0);
});

test("server identity lookup waits until the directory sync publishes the connected state", { timeout: 5_000 }, async t => {
  const f = await fixture(t, { waitForFirstMessage: false, configureSdk(sdk) { sdk.emitDirectorySnapshotOnConnect = false; } });
  while (!f.sdk.connectCalls) await nextTurn();
  await nextTurn();
  assert.equal(f.sdk.serverInfoCalls, 0);

  const serverInfo = new Promise<Record<string, unknown>>(resolve => {
    f.socket.on("message", (data, binary) => {
      if (binary) return;
      const message = JSON.parse(data.toString()) as Record<string, unknown>;
      if (message.type === "serverInfo" && message.bannerUrl === null) resolve(message);
    });
  });
  const serverPresentation = new Promise<Record<string, unknown>>(resolve => {
    f.socket.on("message", (data, binary) => {
      if (binary) return;
      const message = JSON.parse(data.toString()) as Record<string, unknown>;
      if (message.type === "serverInfo" && message.bannerUrl === "https://assets.example.invalid/teamspeak/banner.png") resolve(message);
    });
  });
  f.sdk.emit("directorySnapshot", f.sdk.directory);
  assert.deepEqual(await serverInfo, { type: "serverInfo", name: "兄弟们的teamspeak", icon: null, bannerUrl: null, welcomeMessage: "" });
  assert.deepEqual(await serverPresentation, {
    type: "serverInfo", name: "兄弟们的teamspeak", icon: null,
    bannerUrl: "https://assets.example.invalid/teamspeak/banner.png", welcomeMessage: "欢迎来到服务器！\n请遵守频道规则。",
  });
  const publishedTypes = f.messages.filter(message => !message.binary).map(message => (JSON.parse(message.data.toString()) as { type: string }).type);
  assert.ok(publishedTypes.indexOf("connected") >= 0);
  assert.ok(publishedTypes.indexOf("serverInfo") > publishedTypes.indexOf("connected"));
  assert.equal(f.sdk.serverInfoCalls, 1);
  assert.equal(f.sdk.serverPresentationCalls, 1);
  assert.ok(f.bridge.getActiveCount() > 0);
});

test("a direct connection defaults to the adaptive audio profile without inventing a media host", { timeout: 5_000 }, async t => {
  const f = await fixture(t, {
    webRtc: { enabled: true, stunServer: "stun:stun.example.invalid:3478" },
    voiceIce: {
      servers: [],
      transportPolicy: "all",
      gatewayTransportPolicy: "all",
      profile: "auto",
      opusWebSocket: false,
      jitterMaxMs: 300,
      downlinkFrameMs: 20,
      ingressMode: "auto",
      assumeCloudflare: false,
      autoRelayRetry: true,
    },
  });
  const connected = await waitForBufferedMessage<Record<string, unknown>>(f.messages, "connected");
  assert.equal(connected.voiceProfile, "adaptive");
  assert.equal(connected.voiceRelayAutoRetry, true);
  assert.equal(connected.webrtcAvailable, true);
  assert.equal(connected.webrtcUnavailableReason, undefined);
  assert.equal(connected.audioFrameVersion, 2);
  assert.deepEqual(connected.audioDownlinkVersions, [2, 3, 4]);
  assert.deepEqual(connected.audioUplinkCodecs, ["pcm"]);
  assert.equal(connected.audioJitterMaxMs, 300);
  assert.equal(connected.voiceIceTransportPolicy, "all");
  assert.deepEqual(connected.voiceIceServers, [{ urls: "stun:stun.example.invalid:3478" }]);
});

test("screen relay is available by default on a configured gateway and honors the deployment opt-out", { timeout: 10_000 }, async t => {
  const previous = process.env.WEBSPEAK_SCREEN_SFU;
  t.after(() => {
    if (previous === undefined) delete process.env.WEBSPEAK_SCREEN_SFU;
    else process.env.WEBSPEAK_SCREEN_SFU = previous;
  });
  for (const enabled of [true, false]) {
    if (enabled) delete process.env.WEBSPEAK_SCREEN_SFU;
    else process.env.WEBSPEAK_SCREEN_SFU = "0";
    const f = await fixture(t, { webRtc: { enabled: true, publicHost: "192.0.2.10" } });
    const connected = await waitForBufferedMessage<Record<string, unknown>>(f.messages, "connected");
    assert.equal(connected.screenShareGateway, enabled);
  }
});

test("the console can force a Cloudflare ingress and disable automatic relay retry", { timeout: 5_000 }, async t => {
  const f = await fixture(t, {
    webRtc: { enabled: true },
    voiceIce: {
      servers: [],
      transportPolicy: "all",
      gatewayTransportPolicy: "all",
      profile: "auto",
      opusWebSocket: false,
      jitterMaxMs: 300,
      downlinkFrameMs: 20,
      ingressMode: "cloudflare-tunnel",
      assumeCloudflare: true,
      autoRelayRetry: false,
    },
  });
  const connected = await waitForBufferedMessage<Record<string, unknown>>(f.messages, "connected");
  assert.equal(connected.voiceProfile, "adaptive");
  assert.equal(connected.webrtcAvailable, false);
  assert.equal(connected.webrtcUnavailableReason, "NO_MEDIA_PATH");
  assert.equal(connected.screenShareGateway, false);
  assert.equal(connected.voiceRelayAutoRetry, false);
});

test("an explicit adaptive profile enables the new audio path on a direct connection", { timeout: 5_000 }, async t => {
  const f = await fixture(t, {
    webRtc: { enabled: true },
    voiceIce: {
      servers: [],
      transportPolicy: "all",
      gatewayTransportPolicy: "all",
      profile: "adaptive",
      opusWebSocket: true,
      jitterMaxMs: 300,
      downlinkFrameMs: 20,
      ingressMode: "auto",
      assumeCloudflare: false,
      autoRelayRetry: true,
    },
  });
  const connected = await waitForBufferedMessage<Record<string, unknown>>(f.messages, "connected");
  assert.equal(connected.voiceProfile, "adaptive");
  assert.equal(connected.webrtcAvailable, true);
  assert.equal(connected.audioFrameVersion, 2);
  assert.deepEqual(connected.audioDownlinkVersions, [2, 3, 4]);
  assert.deepEqual(connected.audioFrameMsOptions, [20]);
  assert.deepEqual(connected.audioUplinkCodecs, ["pcm", "opus"]);
  assert.equal(connected.audioJitterMaxMs, 300);
});

test("a Cloudflare request opts into adaptive audio without inventing an ICE host", { timeout: 5_000 }, async t => {
  const f = await fixture(t, {
    webRtc: { enabled: true },
    voiceIce: {
      servers: [],
      transportPolicy: "all",
      gatewayTransportPolicy: "all",
      profile: "auto",
      opusWebSocket: false,
      jitterMaxMs: 300,
      downlinkFrameMs: 20,
      ingressMode: "auto",
      assumeCloudflare: false,
      autoRelayRetry: true,
    },
    headers: { "cf-ray": "test-ray" },
  });
  const connected = await waitForBufferedMessage<Record<string, unknown>>(f.messages, "connected");
  assert.equal(connected.voiceProfile, "adaptive");
  assert.equal(connected.webrtcAvailable, false);
  assert.equal(connected.webrtcUnavailableReason, "NO_MEDIA_PATH");
  assert.equal(connected.audioFrameVersion, 2);
  assert.deepEqual(connected.audioDownlinkVersions, [2, 3, 4]);
  assert.deepEqual(connected.audioFrameMsOptions, [20]);
  assert.deepEqual(connected.audioUplinkCodecs, ["pcm"]);
  assert.equal(connected.audioJitterMaxMs, 300);
  assert.deepEqual(connected.voiceIceServers, []);
});

test("direct-dns ingress ignores Cloudflare headers and keeps the request host as media path", { timeout: 5_000 }, async t => {
  const f = await fixture(t, {
    webRtc: { enabled: true },
    voiceIce: {
      servers: [],
      transportPolicy: "all",
      gatewayTransportPolicy: "all",
      profile: "auto",
      opusWebSocket: false,
      jitterMaxMs: 300,
      downlinkFrameMs: 20,
      ingressMode: "direct-dns",
      assumeCloudflare: false,
      autoRelayRetry: true,
    },
    headers: { "cf-ray": "test-ray", "cf-connecting-ip": "203.0.113.9" },
  });
  const connected = await waitForBufferedMessage<Record<string, unknown>>(f.messages, "connected");
  assert.equal(connected.voiceProfile, "adaptive");
  assert.equal(connected.webrtcAvailable, true);
  assert.equal(connected.webrtcUnavailableReason, undefined);
});

test("cloudflare-tunnel ingress disables host fallback even without Cloudflare headers", { timeout: 5_000 }, async t => {
  const f = await fixture(t, {
    webRtc: { enabled: true },
    voiceIce: {
      servers: [],
      transportPolicy: "all",
      gatewayTransportPolicy: "all",
      profile: "auto",
      opusWebSocket: false,
      jitterMaxMs: 300,
      downlinkFrameMs: 20,
      ingressMode: "cloudflare-tunnel",
      assumeCloudflare: true,
      autoRelayRetry: true,
    },
  });
  const connected = await waitForBufferedMessage<Record<string, unknown>>(f.messages, "connected");
  assert.equal(connected.webrtcAvailable, false);
  assert.equal(connected.webrtcUnavailableReason, "NO_MEDIA_PATH");
});

test("compat audio socket requires a one-time ticket, answers pings and rejects active WebRTC", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const config = waitForMessage<{ downlinkVersion: number }>(f.socket, "audioConfig");
  f.socket.send(JSON.stringify({
    type: "audioCaps",
    requestId: "caps-compat",
    payload: { downlinkVersion: 4, maxFrameMs: 20, codecs: ["pcm"] },
  }));
  assert.equal((await config).downlinkVersion, 4);
  // The loopback address is exposed on the control socket via its upgrade URL host.
  const controlUrl = f.socket.url ? new URL(f.socket.url) : null;
  const port = controlUrl?.port;
  assert.ok(port, "control socket must expose the loopback gateway port");

  const compatSockets: WebSocket[] = [];
  t.after(() => { for (const socket of compatSockets) socket.terminate(); });
  const openCompat = (ticket: string) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws/compat-audio?ticket=${encodeURIComponent(ticket)}`);
    compatSockets.push(socket);
    return socket;
  };

  const noTicket = openCompat("");
  const [noTicketCode] = await once(noTicket, "close") as [number, Buffer];
  assert.equal(noTicketCode, 4001);

  const requestTicket = async () => {
    const pending = waitForMessage<{ ticket: string }>(f.socket, "compatDownlinkTicket");
    f.socket.send(JSON.stringify({ type: "compatDownlinkTicket", requestId: "compat-1", payload: {} }));
    return pending;
  };
  const { ticket } = await requestTicket();
  assert.ok(ticket);
  const compat = openCompat(ticket);
  await once(compat, "open");
  const pong = new Promise<string>(resolve => {
    compat.on("message", (data, binary) => { if (!binary) resolve(data.toString()); });
  });
  compat.send(JSON.stringify({ type: "ping" }));
  assert.deepEqual(JSON.parse(await pong), { type: "pong" });

  const replay = openCompat(ticket);
  const [replayCode] = await once(replay, "close") as [number, Buffer];
  assert.equal(replayCode, 4001, "a ticket cannot be replayed");

  const entry = [...f.entries.values()][0]!;
  const originalPeer = (entry as unknown as { webrtc: unknown }).webrtc;
  try {
    (entry as unknown as { webrtc: unknown }).webrtc = { isConnected: true };
    const active = openCompat((await requestTicket()).ticket);
    const [activeCode] = await once(active, "close") as [number, Buffer];
    assert.equal(activeCode, 4009);
  } finally {
    (entry as unknown as { webrtc: unknown }).webrtc = originalPeer;
  }

  for (let index = 0; index < 4; index += 1) await requestTicket();
  const limited = waitForMessage<{ error: { code: string } }>(f.socket, "error");
  f.socket.send(JSON.stringify({ type: "compatDownlinkTicket", requestId: "compat-limit", payload: {} }));
  assert.equal((await limited).error.code, "RATE_LIMITED");

  if (compat.readyState !== WebSocket.CLOSED) {
    const closed = once(compat, "close");
    compat.close();
    await closed;
  }
});

test("an adaptive client upgrades to one v3 batch per tick", { timeout: 5_000 }, async t => {
  const f = await fixture(t, {
    webRtc: { enabled: true },
    voiceIce: {
      servers: [], transportPolicy: "all", gatewayTransportPolicy: "all",
      profile: "adaptive", opusWebSocket: false, jitterMaxMs: 300,
      downlinkFrameMs: 40, ingressMode: "auto",
      assumeCloudflare: false, autoRelayRetry: true,
    },
  });
  await waitForBufferedMessage(f.messages, "connected");
  const config = waitForMessage<Record<string, unknown>>(f.socket, "audioConfig");
  f.socket.send(JSON.stringify({
    type: "audioCaps",
    requestId: "caps-1",
    payload: { downlinkVersion: 3, maxFrameMs: 40, codecs: ["pcm"] },
  }));
  const message = await config;
  assert.equal(message.downlinkVersion, 3);
  assert.equal(message.frameMs, 40, "the console can opt into 40 ms batching");
  assert.deepEqual(message.uplinkCodecs, ["pcm"]);
  assert.equal(message.jitterMaxMs, 300);
});


test("a voice ICE getter is resolved when a new connection is accepted", { timeout: 5_000 }, async t => {
  let calls = 0;
  const f = await fixture(t, {
    webRtc: { enabled: true },
    voiceIce: () => {
      calls++;
      return {
        servers: [],
        transportPolicy: "all",
        gatewayTransportPolicy: "all",
        profile: "auto",
        opusWebSocket: false,
        jitterMaxMs: 300,
        downlinkFrameMs: 20,
        ingressMode: "auto",
      assumeCloudflare: false,
        autoRelayRetry: true,
      };
    },
    headers: { "cf-ray": "console-refresh-ray" },
  });
  const connected = await waitForBufferedMessage<Record<string, unknown>>(f.messages, "connected");
  assert.equal(calls, 1);
  assert.equal(connected.voiceProfile, "adaptive");
});


test("a TeamSpeak drop before the directory sync fails the connection instead of stalling", { timeout: 5_000 }, async t => {
  const f = await fixture(t, {
    waitForFirstMessage: false,
    createEncoder: stubEncoder,
    configureSdk(sdk) { sdk.emitDirectorySnapshotOnConnect = false; },
  });
  while (!f.sdk.connectCalls) await nextTurn();
  await nextTurn();

  // The session is past authentication, but `connected` was never published.
  assert.deepEqual(messageTypes(f.messages), []);

  const failure = waitForMessage<{ code: string }>(f.socket, "connectionFailed");
  f.sdk.emit("disconnected");
  assert.ok((await failure).code.length > 0);
  await nextTurn();
  assert.equal(f.bridge.getActiveCount(), 0);
});

test("a kick before the directory sync is reported instead of leaving the session alive", { timeout: 5_000 }, async t => {
  const f = await fixture(t, {
    waitForFirstMessage: false,
    createEncoder: stubEncoder,
    configureSdk(sdk) { sdk.emitDirectorySnapshotOnConnect = false; },
  });
  while (!f.sdk.connectCalls) await nextTurn();
  await nextTurn();
  assert.deepEqual(messageTypes(f.messages), []);

  const failure = waitForMessage<{ code: string; detail?: string }>(f.socket, "connectionFailed");
  f.sdk.emit("kicked", normalizeTeamSpeakKickedReason("Removed by operator", 4));
  const message = await failure;
  assert.equal(message.code, "KICKED");
  assert.match(message.detail ?? "", /Removed by operator/);
  await nextTurn();
  assert.equal(f.bridge.getActiveCount(), 0);
});

test("a drop during a reconnect handshake resumes recovery instead of stalling in syncing", { timeout: 15_000 }, async t => {
  const f = await fixture(t, {
    createEncoder: stubEncoder,
    configureSdk(sdk) {
      let connects = 0;
      sdk.connect = async () => {
        sdk.connectCalls += 1;
        sdk.disconnected = false;
        connects += 1;
        // Only the first handshake publishes the directory, so the reconnect
        // attempt parks in `syncing` the way a slow server would.
        if (connects === 1) sdk.emit("directorySnapshot", sdk.directory);
      };
    },
  });
  assert.ok(messageTypes(f.messages).includes("connected"));

  const firstReconnect = waitForMessage<{ attempt: number }>(f.socket, "reconnecting");
  f.sdk.emit("disconnected");
  assert.equal((await firstReconnect).attempt, 1);

  // Wait for the retry handshake to reach `syncing` without republishing `connected`.
  while (f.sdk.connectCalls < 2) await nextTurn();
  await nextTurn();
  await nextTurn();
  assert.ok(!messageTypes(f.messages).includes("reconnected"));

  const secondReconnect = waitForMessage<{ attempt: number }>(f.socket, "reconnecting");
  f.sdk.emit("disconnected");
  assert.equal((await secondReconnect).attempt, 2);
  assert.ok(f.bridge.getActiveCount() > 0);
});

test("a codec disposal failure cannot abandon TeamSpeak or the browser socket", { timeout: 5_000 }, async t => {
  const encoder = new OpusEncoder(48000, 1);
  t.mock.method(encoder, "dispose", () => { throw new Error("Codec already disposed"); });
  const f = await fixture(t, { createEncoder: () => encoder });
  const entry = [...f.entries.values()][0]!;
  await f.bridge.terminateSession(entry.id);
  assert.equal(f.sdk.disconnected, true);
  assert.notEqual(entry.ws.readyState, WebSocket.OPEN);
  assert.equal(f.bridge.getActiveCount(), 0);
});

test("late SDK audio during peer closure cannot write after the session is removed", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const entry = [...f.entries.values()][0]!;
  const onVoice = f.sdk.listeners("voiceData")[0]!;
  let release!: () => void;
  const closing = new Promise<void>(resolve => { release = resolve; });
  entry.webrtc = { close: () => closing, getStats: () => ({}) } as unknown as WebRtcAudioSession;
  const writes: unknown[] = [];
  t.mock.method(entry.ws, "send", (data: unknown) => { writes.push(data); });
  const stopped = f.bridge.terminateSession(entry.id);
  try {
    onVoice({ clientId: 2, codec: 4, data: Buffer.from([1, 2, 3]) });
    assert.equal(writes.length, 0);
    assert.equal(entry.audio.tsReceiveFrames, 0);
  } finally {
    release();
    await stopped;
  }
});

test("normal session teardown retains the WebSocketServer close bookkeeping", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const entry = [...f.entries.values()][0]!;
  const closed = once(entry.ws, "close");
  await f.bridge.terminateSession(entry.id);
  // Do not await our close listener: a broken removeAllListeners erases it too.
  await once(f.socket, "close");
  await nextTurn();
  assert.equal(f.wss.clients.size, 0);
  await closed;
});

test("loopback PCM reaches the SDK as native Opus and malformed PCM is rejected", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const sent = once(f.sdk, "sent");
  f.socket.send(Buffer.alloc(1_920));
  await sent;
  const encoded = f.sdk.sent[0]!;
  assert.ok(encoded.length > 0 && encoded.length < 1_920, "must encode Opus, not pass through PCM");
  const decoder = new OpusEncoder(48_000, 1);
  try { assert.equal(decoder.decode(encoded).length, 1_920); }
  finally { decoder.dispose(); }
  const error = once(f.socket, "message");
  f.socket.send(Buffer.alloc(1_919));
  const [raw] = await error;
  assert.equal(JSON.parse(raw.toString()).error.code, "INVALID_AUDIO_FRAME");
  assert.equal(f.sdk.sent.length, 1);
});

test("failed final peer statistics do not interrupt session cleanup", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const entry = [...f.entries.values()][0]!;
  entry.webrtc = { close: async () => {}, getStats() { throw new Error("Closed peer"); } } as unknown as WebRtcAudioSession;
  await f.bridge.terminateSession(entry.id);
  assert.equal(f.sdk.disconnected, true);
  assert.notEqual(entry.ws.readyState, WebSocket.OPEN);
  assert.equal(f.bridge.getActiveCount(), 0);
});

async function avatarFixture(t: TestContext) {
  const calls: number[] = [];
  const avatar = { cacheKey: "sample", data: Buffer.from("GIF89a") };
  let release!: (value: TSClientAvatar) => void;
  let started!: () => void;
  const pending = new Promise<TSClientAvatar>(resolve => { release = resolve; });
  const firstStarted = new Promise<void>(resolve => { started = resolve; });
  t.after(() => release(avatar));
  const f = await fixture(t, { configureSdk(sdk) {
    sdk.directory.clients = [2, 3].map(id => ({ id, uid: `user-${id}`, nickname: `User ${id}`, channelID: 1n, type: 1, serverGroups: [] }));
    sdk.avatarRequest = async id => { calls.push(id); if (calls.length === 1) { started(); return pending; } return avatar; };
  } });
  await firstStarted;
  return { ...f, calls, release: () => release(avatar), entry: [...f.entries.values()][0]! };
}

test("a single missed WebSocket heartbeat is retried and a pong resets the miss count", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const entry = [...f.entries.values()][0]!;
  const bridge = f.bridge as unknown as { checkHeartbeats(): void };
  // Suppress the network ping so this test can advance heartbeat ticks directly.
  entry.ws.ping = (() => {}) as typeof entry.ws.ping;

  bridge.checkHeartbeats();
  assert.equal(entry.isAlive, false);
  bridge.checkHeartbeats();
  assert.equal(entry.missedHeartbeats, 1);
  assert.equal(entry.ws.readyState, WebSocket.OPEN);

  const previousPongAt = entry.lastPongAt;
  entry.ws.emit("pong", Buffer.alloc(0));
  assert.equal(entry.isAlive, true);
  assert.equal(entry.missedHeartbeats, 0);
  assert.ok(entry.lastPongAt >= previousPongAt);
});

test("two consecutive missed WebSocket heartbeats terminate the stale session", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const entry = [...f.entries.values()][0]!;
  const bridge = f.bridge as unknown as { checkHeartbeats(): void };
  entry.ws.ping = (() => {}) as typeof entry.ws.ping;

  const closed = once(f.socket, "close");
  bridge.checkHeartbeats();
  bridge.checkHeartbeats();
  assert.equal(entry.ws.readyState, WebSocket.OPEN);
  assert.equal(entry.missedHeartbeats, 1);

  bridge.checkHeartbeats();
  await closed;
  await nextTurn();
  assert.equal(f.bridge.getActiveCount(), 0);
});

test("recent media uplink keeps a stale control plane in grace", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const entry = [...f.entries.values()][0]!;
  const bridge = f.bridge as unknown as { checkHeartbeats(): void };
  entry.ws.ping = (() => {}) as typeof entry.ws.ping;
  entry.audio.ingressLastAt = Date.now();

  bridge.checkHeartbeats(); // consume the initial isAlive flag
  bridge.checkHeartbeats();
  assert.equal(entry.missedHeartbeats, 1);

  bridge.checkHeartbeats();
  assert.equal(entry.missedHeartbeats, 2);
  assert.equal(entry.ws.readyState, WebSocket.OPEN);
  assert.ok(entry.heartbeatGraceStartedAt !== null);
  assert.equal(f.bridge.getActiveCount(), 1);

  bridge.checkHeartbeats();
  assert.equal(entry.ws.readyState, WebSocket.OPEN);
  assert.equal(f.bridge.getActiveCount(), 1);
});

test("a stalled media uplink inside the grace reaps the session", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const entry = [...f.entries.values()][0]!;
  const bridge = f.bridge as unknown as { checkHeartbeats(): void };
  entry.ws.ping = (() => {}) as typeof entry.ws.ping;
  entry.audio.ingressLastAt = Date.now();

  bridge.checkHeartbeats(); // consume the initial isAlive flag
  bridge.checkHeartbeats();
  assert.equal(entry.missedHeartbeats, 1);
  bridge.checkHeartbeats();
  assert.equal(entry.missedHeartbeats, 2);
  assert.ok(entry.heartbeatGraceStartedAt !== null);

  // The microphone stops: the uplink age now exceeds the grace gate.
  entry.audio.ingressLastAt = Date.now() - HEARTBEAT_UPLINK_GRACE_MS - 1_000;
  const closed = once(f.socket, "close");
  bridge.checkHeartbeats();
  await closed;
  await nextTurn();
  assert.equal(f.bridge.getActiveCount(), 0);
});

test("a pong that returns inside the grace clears the grace marker", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const entry = [...f.entries.values()][0]!;
  const bridge = f.bridge as unknown as { checkHeartbeats(): void };
  entry.ws.ping = (() => {}) as typeof entry.ws.ping;
  entry.audio.ingressLastAt = Date.now();

  bridge.checkHeartbeats(); // consume the initial isAlive flag
  bridge.checkHeartbeats();
  bridge.checkHeartbeats();
  assert.ok(entry.heartbeatGraceStartedAt !== null);

  entry.ws.emit("pong", Buffer.alloc(0));
  assert.equal(entry.isAlive, true);
  assert.equal(entry.missedHeartbeats, 0);
  assert.equal(entry.heartbeatGraceStartedAt, null);
  assert.equal(entry.ws.readyState, WebSocket.OPEN);
});

test("a fresh uplink keeps the session open past the former 180 s cap", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const entry = [...f.entries.values()][0]!;
  const bridge = f.bridge as unknown as { checkHeartbeats(): void };
  entry.ws.ping = (() => {}) as typeof entry.ws.ping;
  entry.audio.ingressLastAt = Date.now();

  bridge.checkHeartbeats(); // consume the initial isAlive flag
  bridge.checkHeartbeats();
  assert.equal(entry.missedHeartbeats, 1);
  entry.heartbeatGraceStartedAt = Date.now() - MAX_HEARTBEAT_GRACE_MS - 1_000;

  bridge.checkHeartbeats();
  assert.equal(entry.ws.readyState, WebSocket.OPEN);
  assert.equal(f.bridge.getActiveCount(), 1);
});

test("a stale uplink still reaps a session whose control plane never returns", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const entry = [...f.entries.values()][0]!;
  const bridge = f.bridge as unknown as { checkHeartbeats(): void };
  entry.ws.ping = (() => {}) as typeof entry.ws.ping;
  entry.audio.ingressLastAt = Date.now();

  bridge.checkHeartbeats(); // consume the initial isAlive flag
  bridge.checkHeartbeats();
  assert.equal(entry.missedHeartbeats, 1);
  entry.heartbeatGraceStartedAt = Date.now() - MAX_HEARTBEAT_GRACE_MS - 1_000;
  entry.audio.ingressLastAt = Date.now() - HEARTBEAT_UPLINK_GRACE_MS - 1_000;

  const closed = once(f.socket, "close");
  bridge.checkHeartbeats();
  await closed;
  await nextTurn();
  assert.equal(f.bridge.getActiveCount(), 0);
});

test("an application ping clears missed heartbeats and reports visibility", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const entry = [...f.entries.values()][0]!;
  const bridge = f.bridge as unknown as { checkHeartbeats(): void };
  entry.ws.ping = (() => {}) as typeof entry.ws.ping;

  bridge.checkHeartbeats(); // consume the initial isAlive flag
  bridge.checkHeartbeats();
  assert.equal(entry.missedHeartbeats, 1);
  // Pretend the session already entered the grace; any inbound frame must end it.
  entry.heartbeatGraceStartedAt = Date.now() - 1_000;

  const completed = waitForMessage(f.socket, "commandCompleted");
  f.socket.send(JSON.stringify({ type: "clientPing", payload: { visibility: "hidden" }, requestId: "ping-1" }));
  const message = await completed;
  assert.equal(message.requestId, "ping-1");
  assert.equal(entry.missedHeartbeats, 0);
  assert.equal(entry.isAlive, true);
  assert.equal(entry.heartbeatGraceStartedAt, null);
  assert.ok(entry.lastClientActivityAt !== null);
  assert.equal(entry.clientVisibility, "hidden");
});

test("an application ping is answered before the TeamSpeak session is ready", { timeout: 5_000 }, async t => {
  let releaseConnect!: () => void;
  const connectGate = new Promise<void>(resolve => { releaseConnect = resolve; });
  const f = await fixture(t, {
    waitForFirstMessage: false,
    configureSdk: sdk => { sdk.connect = async () => { await connectGate; }; },
  });
  if (f.socket.readyState !== WebSocket.OPEN) await once(f.socket, "open");
  // The gateway entry exists as soon as the socket is accepted, while TeamSpeak
  // is still authenticating and `tsReady` is therefore false.
  for (let turn = 0; turn < 50 && f.entries.size === 0; turn++) await nextTurn();
  assert.equal(f.entries.size, 1);
  const entry = [...f.entries.values()][0]!;

  const completed = waitForMessage(f.socket, "commandCompleted");
  f.socket.send(JSON.stringify({ type: "clientPing", payload: { visibility: "visible" }, requestId: "early-1" }));
  const message = await completed;
  assert.equal(message.requestId, "early-1");
  assert.equal(entry.clientVisibility, "visible");
  assert.equal(entry.missedHeartbeats, 0);
  releaseConnect();
  await nextTurn();
});

test("avatar completion after teardown cannot refill the cache or start another SDK request", { timeout: 5_000 }, async t => {
  const f = await avatarFixture(t);
  await f.bridge.terminateSession(f.entry.id);
  f.release();
  await nextTurn();
  assert.equal(f.entry.avatarCache.size, 0);
  assert.deepEqual(f.calls, [2]);
});

test("pending heartbeat acknowledgement does not cancel a live avatar refresh", { timeout: 5_000 }, async t => {
  const f = await avatarFixture(t);
  f.entry.isAlive = false;
  f.release();
  await nextTurn();
  assert.deepEqual(f.calls, [2, 3]);
  assert.equal(f.entry.avatarCache.size, 2);
});

test("an interrupted SDK connection invalidates its pending avatar results", { timeout: 5_000 }, async t => {
  const f = await avatarFixture(t);
  f.sdk.emit("disconnected");
  f.release();
  await nextTurn();
  assert.equal(f.entry.avatarCache.size, 0);
  assert.deepEqual(f.calls, [2]);
});

test("late directory callbacks cannot refill a session while its peer is closing", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const entry = [...f.entries.values()][0]!;
  const onEnter = f.sdk.listeners("clientEnter")[0]!;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  entry.webrtc = { close: () => pending, getStats: () => ({}) } as unknown as WebRtcAudioSession;
  const closing = f.bridge.terminateSession(entry.id);
  try {
    onEnter({ id: 9, uid: "", nickname: "Late", channelID: 1n, type: 1, serverGroups: [] });
    assert.equal(entry.members.has(9), false);
  } finally {
    release();
    await closing;
  }
});

test("directory snapshots during reconnect backoff cannot leak members into the next connection", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const entry = [...f.entries.values()][0]!;
  const reconnected = new Promise<void>(resolve => {
    f.socket.on("message", (data, binary) => { if (!binary && JSON.parse(data.toString()).type === "reconnected") resolve(); });
  });
  f.sdk.emit("disconnected");
  f.sdk.emit("directorySnapshot", { channels: [], clients: [{ id: 9, uid: "", nickname: "Stale", channelID: 1n, type: 1, serverGroups: [] }] });
  await reconnected;
  assert.equal(entry.members.has(9), false);
});

test("commands arriving during recovery receive a correlated rejection", { timeout: 5_000 }, async t => {
  const f = await fixture(t);
  const rejected = new Promise<{ requestId?: string }>(resolve => {
    f.socket.on("message", (data, binary) => {
      if (binary) return;
      const message = JSON.parse(data.toString());
      if (message.type === "error" && message.error?.code === "SESSION_NOT_READY") resolve(message);
    });
  });
  f.sdk.emit("disconnected");
  f.socket.send(JSON.stringify({ type: "sendServerMessage", requestId: "chat-in-flight", payload: { message: "Hello" } }));
  assert.equal((await rejected).requestId, "chat-in-flight");
});

for (const order of ["kick-first", "disconnect-first"] as const) {
  test(`a kick remains terminal when notifications arrive ${order}`, { timeout: 5_000 }, async t => {
    const f = await fixture(t);
    const kick = normalizeTeamSpeakKickedReason("Removed by operator", 4);
    if (order === "disconnect-first") f.sdk.emit("disconnected");
    f.sdk.emit("kicked", kick);
    if (order === "kick-first") f.sdk.emit("disconnected");
    await nextTurn();
    assert.equal(f.bridge.getActiveCount(), 0);
    if (f.socket.readyState !== WebSocket.CLOSED) await once(f.socket, "close");
    const failures = f.messages.filter(message => !message.binary).map(message => JSON.parse(message.data.toString())).filter(message => message.type === "connectionFailed");
    assert.equal(failures.length, 1);
    assert.equal(failures[0].code, "KICKED");
    assert.match(failures[0].detail, /Removed by operator/);
  });
}


test("a successful channel switch publishes the confirmed roster before the delayed SDK move event", { timeout: 5_000 }, async t => {
  const f = await fixture(t, { configureSdk(sdk) {
    sdk.directory = {
      channels: [1n, 2n].map(id => ({ id, parentID: 0n, order: 0n, name: `Room ${id}`, description: "" })),
      clients: [1, 2].map(id => ({ id, uid: `user-${id}`, nickname: `User ${id}`, channelID: BigInt(id), type: 1, serverGroups: [] })),
    };
  } });
  while (!messageTypes(f.messages).includes("channelList")) await nextTurn();
  const switched = waitForMessage(f.socket, "channelSwitched");
  const directory = waitForMessage<{ channels: import("../shared/voice-models.js").ChannelInfo[] }>(f.socket, "channelList");
  f.socket.send(JSON.stringify({ type: "switchChannel", requestId: "switch", payload: { channelId: "2" } }));
  assert.equal((await switched).channelId, "2");
  const updated = await directory;
  assert.deepEqual(updated.channels.find(item => item.id === "1")?.members?.map(member => member.id), []);
  assert.deepEqual(updated.channels.find(item => item.id === "2")?.members?.map(member => member.id), [1, 2]);
});

test("workspace invitations use authenticated session credentials and remember only successful channel passwords", async t => {
  let credentials: unknown;
  const f = await fixture(t, { connection: { serverPassword: "server-secret", invitationTarget: { host: "original.example.com", port: 9987 } },
    createWorkspaceInvite: (value, minutes) => { credentials = value; assert.equal(minutes, 60); return { token: "wi_" + "x".repeat(43), expiresAt: Date.now()+3600000 }; },
  });
  while (!messageTypes(f.messages).includes("connected")) await nextTurn();
  const entry = [...f.entries.values()][0]!;
  entry.channelTree.push({ id: "1", parentID: "0", name: "Locked", passwordProtected: true });
  let reply = waitForMessage(f.socket, "error");
  f.socket.send(JSON.stringify({ type: "createInvite", requestId: "missing-password", payload: { expiresInMinutes: 60 } }));
  assert.equal(((await reply).error as { code: string }).code, "CHANNEL_PASSWORD_REQUIRED");
  const switched = waitForMessage(f.socket, "channelSwitched");
  f.socket.send(JSON.stringify({ type: "switchChannel", requestId: "switch", payload: { channelId: "1", password: "channel-secret" } }));
  await switched;
  reply = waitForMessage(f.socket, "inviteCreated");
  f.socket.send(JSON.stringify({ type: "createInvite", requestId: "invite", payload: { expiresInMinutes: 60, target: "127.0.0.1", channelId: "999" } }));
  const result = await reply;
  assert.equal(result.requestId, "invite");
  assert.deepEqual(credentials, { target: { host: "original.example.com", port: 9987 }, serverPassword: "server-secret", channelId: "1", channelPassword: "channel-secret" });
  assert.ok(!JSON.stringify(f.messages).includes("server-secret"));
  assert.ok(!JSON.stringify(f.messages).includes("channel-secret"));
});

test("an invited connection joins its bound channel using server-only credentials before reporting connected", async t => {
  let sdk: TeamSpeakStub;
  const f = await fixture(t, { connection: { serverPassword: "private-server", channelId: "9", channelPassword: "private-channel" },
    configureSdk: value => { sdk = value; },
    createTeamSpeakClient: options => { assert.equal(options.serverPassword, "private-server"); return sdk as unknown as TSClient; },
  });
  while (!messageTypes(f.messages).includes("connected")) await nextTurn();
  assert.equal(f.sdk.channelId, 9n);
  assert.equal(f.sdk.lastChannelPassword, "private-channel");
  assert.ok(!JSON.stringify(f.messages).includes("private-channel"));
  assert.ok(!JSON.stringify(f.messages).includes("private-server"));
});


test("an authenticated creator may supply a missing server password without disclosing it to the recipient", async t => {
 const f=await fixture(t,{createWorkspaceInvite: credentials=>{
  assert.equal(credentials.serverPassword,"creator-provided");
  return {token:"wi_"+"a".repeat(43),expiresAt:Date.now()+60000};
 }});
 while(!messageTypes(f.messages).includes("connected"))await nextTurn();
 const reply=waitForMessage(f.socket,"inviteCreated");
 f.socket.send(JSON.stringify({type:"createInvite",requestId:"provided",payload:{expiresInMinutes:1,serverPassword:"creator-provided"}}));
 assert.equal((await reply).requestId,"provided");
 assert.ok(!JSON.stringify(f.messages).includes("creator-provided"));
});

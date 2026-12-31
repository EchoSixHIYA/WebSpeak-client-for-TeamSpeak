import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { effectScope, type EffectScope } from "vue";

// Pre-offer WebRTC start failures (microphone preparation rejected, or a track
// that died before peer setup) happen after the transport's local stop() and
// never reach failAttempt. The composable must then release any gateway-side
// peer and bring compatibility audio back, while keeping the original error
// contract for its callers. Only browser boundaries are simulated here; the
// real composable and transport run unmodified.

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

describe("composable integration: pre-offer WebRTC start recovery", () => {
  class TestSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    static instances: TestSocket[] = [];
    readyState = TestSocket.OPEN;
    bufferedAmount = 0;
    url: string;
    messages: any[] = [];
    onopen: (() => void) | null = null;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onclose: ((event: { code: number; reason: string }) => void) | null = null;
    constructor(url: string) { this.url = url; TestSocket.instances.push(this); }
    send(raw: any) { this.messages.push(typeof raw === "string" ? JSON.parse(raw) : raw); }
    close(code = 1000, reason = "") { this.readyState = TestSocket.CLOSED; this.onclose?.({ code, reason }); }
    receive(message: unknown) { this.onmessage?.({ data: JSON.stringify(message) }); }
  }

  class TestTrack extends EventTarget {
    kind = "audio";
    readyState = "live";
    stopped = 0;
    stop() { this.stopped++; this.readyState = "ended"; }
    clone() { const copy = new TestTrack(); copy.kind = this.kind; copy.readyState = this.readyState; return copy; }
    getSettings() { return { width: 1920, height: 1080, frameRate: 60 }; }
    async applyConstraints() {}
  }

  class AudioNodeStub {
    gain = { value: 1 };
    channelCount = 1;
    channelCountMode = "max";
    disconnects = 0;
    connect() {}
    disconnect() { this.disconnects++; }
  }

  class AudioSourceStub extends EventTarget {
    stopped = 0;
    disconnects = 0;
    connect() {}
    disconnect() { this.disconnects++; }
    start() {}
    stop() { this.stopped++; }
  }

  class AudioDecoderStub {
    static instances: AudioDecoderStub[] = [];
    decodeQueueSize = 0;
    closed = 0;
    constructor(public callbacks: { output?: (chunk: unknown) => void; error?: (error: unknown) => void }) {
      AudioDecoderStub.instances.push(this);
    }
    configure() {}
    decode() {}
    close() { this.closed++; }
  }

  class AudioEncoderStub {
    static isConfigSupported = async () => ({ supported: true });
    static instances: AudioEncoderStub[] = [];
    state = "unconfigured";
    encodeQueueSize = 0;
    constructor(public init: { output: (chunk: unknown) => void; error: (error: unknown) => void }) {
      AudioEncoderStub.instances.push(this);
    }
    configure() { this.state = "configured"; }
    reset() { this.state = "unconfigured"; }
    encode() { this.init.output({ byteLength: 1, copyTo(target: Uint8Array) { target[0] = 0; } }); }
    close() { this.state = "closed"; }
  }

  class AudioDataStub {
    data: Float32Array;
    constructor(init: { data: ArrayBuffer }) { this.data = new Float32Array(init.data.slice(0)); }
    close() {}
  }

  class AudioContextStub extends EventTarget {
    static instances: AudioContextStub[] = [];
    static processors: any[] = [];
    static sources: AudioSourceStub[] = [];
    state = "running";
    currentTime = 0;
    sampleRate = 48_000;
    destination = new AudioNodeStub();
    constructor() { super(); AudioContextStub.instances.push(this); }
    async setSinkId(id: string) { (this as any).sinkId = id; }
    close() { this.state = "closed"; return Promise.resolve(); }
    createMediaStreamSource(stream: unknown) { if (this.state === "closed") throw new Error("Audio context closed"); return Object.assign(new AudioNodeStub(), { stream }); }
    createMediaStreamDestination() { return Object.assign(new AudioNodeStub(), { stream: microphoneStream() }); }
    createGain() { return new AudioNodeStub(); }
    createAnalyser() { throw new Error("Analyser unavailable"); }
    async decodeAudioData() { return { duration: 1 }; }
    createBuffer(channels: number, frames: number, sampleRate: number) { return { duration: frames / sampleRate, copyToChannel() {} }; }
    createBufferSource() { const node = new AudioSourceStub(); AudioContextStub.sources.push(node); return node; }
    createScriptProcessor() { const node = new AudioNodeStub(); AudioContextStub.processors.push(node); return node; }
  }

  function microphoneStream() {
    const track = new TestTrack();
    return {
      track,
      getTracks: () => [track],
      getVideoTracks: () => [],
      getAudioTracks: () => [track],
      clone() { return microphoneStream(); },
    };
  }

  class TestPeer extends EventTarget {
    static instances: TestPeer[] = [];
    static connectOnAnswer = true;
    iceGatheringState = "complete";
    connectionState = "new";
    localDescription: unknown = null;
    remoteDescription: any = null;
    sender = { track: null as unknown, replaceTrack: async (track: unknown) => { this.sender.track = track; } };
    constructor(public config: unknown) { super(); TestPeer.instances.push(this); }
    addTrack(track: unknown) { this.sender.track = track; return this.sender; }
    getSenders() { return [this.sender]; }
    async createOffer() { return { type: "offer", sdp: "test-offer" }; }
    async setLocalDescription(description: unknown) { this.localDescription = description; }
    async setRemoteDescription(description: unknown) {
      this.remoteDescription = description;
      if (TestPeer.connectOnAnswer) {
        this.connectionState = "connected";
        this.onconnectionstatechange?.();
      }
    }
    close() { this.connectionState = "closed"; }
  }

  class TestAudioElement extends EventTarget {
    style = {};
    async play() {}
    pause() {}
    setAttribute() {}
    remove() {}
  }

  const browserTimers = new Set<any>();
  const browserIntervals = new Set<any>();
  const savedGlobals = new Map<string, PropertyDescriptor | undefined>();
  function replaceGlobal(name: string, value: unknown) {
    if (!savedGlobals.has(name)) savedGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }

  let vite: any;
  let useVoiceWebSocket: any;
  let voice: any;
  let voiceScope: EffectScope | undefined;

  before(async () => {
    replaceGlobal("AudioWorkletNode", class {});
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(new URL("../", import.meta.url)),
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      optimizeDeps: { noDiscovery: true, include: [] },
      appType: "custom",
    });
    const loaded = await vite.ssrLoadModule("/src/composables/useVoiceWebSocket.ts");
    useVoiceWebSocket = loaded.useVoiceWebSocket;
  });

  beforeEach(() => {
    TestSocket.instances.length = 0;
    TestPeer.instances.length = 0;
    TestPeer.connectOnAnswer = true;
    AudioContextStub.processors.length = 0;
    AudioContextStub.instances.length = 0;
    AudioContextStub.sources.length = 0;
    AudioDecoderStub.instances.length = 0;
    AudioEncoderStub.instances.length = 0;
    browserTimers.clear();
    browserIntervals.clear();
    replaceGlobal("RTCPeerConnection", TestPeer);
    replaceGlobal("window", Object.assign(new EventTarget(), {
      setTimeout(callback: () => void, ms?: number) {
        const timer = setTimeout(() => { browserTimers.delete(timer); callback(); }, ms);
        browserTimers.add(timer);
        return timer;
      },
      clearTimeout(timer: any) { clearTimeout(timer); browserTimers.delete(timer); },
      setInterval(callback: () => void, ms?: number) {
        const timer = setInterval(callback, ms);
        browserIntervals.add(timer);
        return timer;
      },
      clearInterval(timer: any) { clearInterval(timer); browserIntervals.delete(timer); },
    }));
    replaceGlobal("document", Object.assign(new EventTarget(), {
      visibilityState: "visible",
      createElement: () => new TestAudioElement(),
      body: { append() {} },
    }));
    replaceGlobal("WebSocket", TestSocket);
    replaceGlobal("location", { protocol: "https:", host: "gateway.example" });
    replaceGlobal("fetch", async () => ({ ok: true, json: async () => ({ ticket: "test-ticket" }) }));
    replaceGlobal("AudioContext", AudioContextStub);
    replaceGlobal("AudioDecoder", AudioDecoderStub);
    replaceGlobal("AudioEncoder", AudioEncoderStub);
    replaceGlobal("AudioData", AudioDataStub);
    replaceGlobal("MediaRecorder", class {});
    const storage = new Map<string, string>();
    replaceGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, String(value)),
      removeItem: (key: string) => storage.delete(key),
    });
    replaceGlobal("EncodedAudioChunk", class { constructor(init: Record<string, unknown>) { Object.assign(this, init); } });
    replaceGlobal("HTMLMediaElement", class {});
    replaceGlobal("navigator", {
      mediaDevices: {
        getUserMedia: async () => microphoneStream(),
        enumerateDevices: async () => [],
      },
      userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36",
      platform: "Android",
      maxTouchPoints: 5,
    });
    freshVoice();
  });

  afterEach(() => {
    voice?.stopMicrophoneTest();
    voice?.disconnect();
    voiceScope?.stop();
    voiceScope = undefined;
    voice = undefined;
    for (const timer of browserTimers) clearTimeout(timer);
    browserTimers.clear();
    for (const interval of browserIntervals) clearInterval(interval);
    browserIntervals.clear();
  });

  after(async () => {
    await vite?.close();
    for (const [name, descriptor] of savedGlobals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete (globalThis as any)[name];
    }
  });

  function freshVoice() {
    voice?.stopMicrophoneTest();
    voice?.disconnect();
    voiceScope?.stop();
    voiceScope = effectScope();
    voice = voiceScope.run(() => useVoiceWebSocket({ platform: "mobile" }));
  }

  async function connectVoice() {
    voice.connect("voice.example:9987", "", "Visitor");
    await nextTurn();
    const socket = TestSocket.instances.at(-1);
    assert.ok(socket, "join ticket should open a voice socket");
    return socket;
  }

  async function settle(turns = 12) {
    for (let i = 0; i < turns; i++) await nextTurn();
  }

  function messagesOf(socket: TestSocket, type: string): any[] {
    return socket.messages.filter((message: any) => message?.type === type);
  }

  test("a pre-offer microphone failure stops the stale gateway peer and resumes compatibility audio", { timeout: 20000 }, async () => {
    const initialStream = microphoneStream();
    let nextStream: ReturnType<typeof microphoneStream> | null = initialStream;
    let mediaError: unknown = null;
    navigator.mediaDevices.getUserMedia = async () => {
      if (mediaError) throw mediaError;
      return nextStream ?? microphoneStream();
    };
    const socket = await connectVoice();
    socket.receive({
      type: "connected", tsClientId: 1, voiceProfile: "adaptive", webrtcAvailable: true,
      audioDownlinkVersions: [2, 3, 4], audioUplinkCodecs: ["pcm"], audioJitterMaxMs: 300,
    });
    await settle();
    const initialPeer = TestPeer.instances.at(-1);
    assert.ok(initialPeer, "the initial WebRTC attempt created a peer");
    assert.equal(messagesOf(socket, "webrtcOffer").length, 1, "the initial offer was sent");
    socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "initial-answer" } } });
    await settle();
    assert.equal(initialPeer.connectionState, "connected");
    assert.equal(voice.state.audioNoticeCode, "");

    // v4 compatibility downlink is negotiated while WebRTC carries audio, so
    // no compatibility ticket may be requested yet.
    socket.receive({ type: "audioConfig", downlinkVersion: 4, frameMs: 20, uplinkCodecs: ["pcm"], jitterMaxMs: 300 });
    await settle();
    assert.equal(messagesOf(socket, "compatDownlinkTicket").length, 0, "an active WebRTC route must not request compatibility audio");
    assert.equal(messagesOf(socket, "webrtcStop").length, 0);

    // The capture track ends: the composable releases the microphone, and the
    // next manual WebRTC retry has to acquire a fresh one.
    initialStream.track.readyState = "ended";
    initialStream.track.dispatchEvent(new Event("ended"));
    await settle();
    assert.equal(voice.microphoneReady.value, false);
    assert.equal(voice.state.connected, true);

    // Manual retry fails during microphone acquisition, before any offer.
    mediaError = new DOMException("Permission denied", "NotAllowedError");
    await voice.reconnectWebRtc();
    await settle();
    assert.equal(voice.state.webrtcReconnecting, false, "the retry state settles instead of sticking");
    assert.equal(voice.state.microphoneErrorCode, "MIC_NOTALLOWEDERROR", "the caller still receives the microphone failure");
    assert.equal(TestPeer.instances.length, 1, "the failed start does not create a peer");
    assert.equal(messagesOf(socket, "webrtcStop").length, 1, "the pre-offer failure releases the gateway-side peer");
    assert.equal(messagesOf(socket, "compatDownlinkTicket").length, 1, "the negotiated v4 compatibility downlink is requested again");
    assert.equal(voice.state.connected, true, "the voice session stays connected");

    // Recovery: a live microphone makes the next manual retry succeed.
    mediaError = null;
    nextStream = microphoneStream();
    await voice.reconnectWebRtc();
    await settle();
    assert.equal(TestPeer.instances.length, 2, "the retry creates a fresh peer");
    const offers = messagesOf(socket, "webrtcOffer");
    assert.equal(offers.length, 2, "the retry sends a new offer");
    const recoveredOffer = offers[1]!;
    assert.notEqual(recoveredOffer.requestId, offers[0]!.requestId, "the retry uses a new requestId");
    assert.equal(messagesOf(socket, "webrtcStop").length, 1, "a successful retry never sends another webrtcStop");
    socket.receive({
      type: "webrtcAnswer", requestId: recoveredOffer.requestId,
      payload: { sdp: { type: "answer", sdp: "recovered-answer" } },
    });
    await settle();
    const recoveredPeer = TestPeer.instances.at(-1)!;
    assert.equal(recoveredPeer.connectionState, "connected");
    assert.equal(voice.state.webrtcReconnecting, false);
    assert.equal(voice.state.audioNoticeCode, "");
    assert.equal(voice.state.microphoneErrorCode, "");
    assert.equal(messagesOf(socket, "webrtcStop").length, 1, "recovery keeps the gateway release to the failed attempt only");
  });

  test("a microphone track that dies before peer setup also releases the gateway peer", { timeout: 20000 }, async () => {
    const stream = microphoneStream();
    let endTrackOnEnumerate = false;
    navigator.mediaDevices.getUserMedia = async () => stream;
    navigator.mediaDevices.enumerateDevices = async () => {
      if (endTrackOnEnumerate) {
        endTrackOnEnumerate = false;
        // The hardware track dies while the capture is being committed: the
        // track state changes without delivering the async "ended" event.
        stream.track.readyState = "ended";
      }
      return [];
    };
    endTrackOnEnumerate = true;
    const socket = await connectVoice();
    socket.receive({
      type: "connected", tsClientId: 1, voiceProfile: "adaptive", webrtcAvailable: true,
      audioDownlinkVersions: [2, 3, 4], audioUplinkCodecs: ["pcm"], audioJitterMaxMs: 300,
    });
    await settle();
    assert.equal(TestPeer.instances.length, 0, "no peer is created from a dead track");
    assert.equal(messagesOf(socket, "webrtcStop").length, 1, "the pre-offer rejection releases the gateway-side peer");
    assert.equal(voice.state.microphoneErrorCode, "MIC_ERROR", "the original error still reaches the microphone error slot");
    assert.equal(voice.state.connected, true, "the voice session stays connected");
  });

  test("a stale pre-offer failure cannot stop or resume a replacement session", { timeout: 20000 }, async () => {
    const pendingMicrophone = deferred<ReturnType<typeof microphoneStream>>();
    let calls = 0;
    navigator.mediaDevices.getUserMedia = () => {
      calls++;
      return calls === 1 ? pendingMicrophone.promise : Promise.resolve(microphoneStream());
    };
    const first = await connectVoice();
    first.receive({
      type: "connected", tsClientId: 1, voiceProfile: "adaptive", webrtcAvailable: true,
      audioDownlinkVersions: [2, 3, 4], audioUplinkCodecs: ["pcm"], audioJitterMaxMs: 300,
    });
    await settle(4);
    assert.equal(TestPeer.instances.length, 0, "the first session is still waiting for microphone permission");

    // A new session replaces the socket while the first acquisition is pending.
    voice.connect("voice.example:9987", "", "Visitor");
    await settle(4);
    const second = TestSocket.instances.at(-1)!;
    assert.notEqual(second, first, "a second session socket is opened");
    assert.equal(first.readyState, TestSocket.CLOSED, "the retired socket is closed");
    second.receive({
      type: "connected", tsClientId: 2, voiceProfile: "adaptive", webrtcAvailable: true,
      audioDownlinkVersions: [2, 3, 4], audioUplinkCodecs: ["pcm"], audioJitterMaxMs: 300,
    });
    await settle();
    const secondPeer = TestPeer.instances.at(-1);
    assert.ok(secondPeer, "the replacement session created its own peer");
    const secondOffers = messagesOf(second, "webrtcOffer");
    assert.equal(secondOffers.length, 1);
    second.receive({
      type: "webrtcAnswer", requestId: secondOffers[0]!.requestId,
      payload: { sdp: { type: "answer", sdp: "second-answer" } },
    });
    await settle();
    assert.equal(secondPeer.connectionState, "connected");
    second.receive({ type: "audioConfig", downlinkVersion: 4, frameMs: 20, uplinkCodecs: ["pcm"], jitterMaxMs: 300 });
    await settle();

    // The stale acquisition rejects only after the session was replaced.
    pendingMicrophone.reject(new DOMException("Permission denied", "NotAllowedError"));
    await settle();
    assert.equal(messagesOf(second, "webrtcStop").length, 0, "the stale failure must not send webrtcStop to the replacement socket");
    assert.equal(messagesOf(first, "webrtcStop").length, 0, "the retired socket receives no late webrtcStop");
    assert.equal(messagesOf(second, "compatDownlinkTicket").length, 0, "the stale failure must not request compatibility audio on the replacement session");
    assert.equal(secondPeer.connectionState, "connected", "the replacement peer stays live");
    assert.equal(voice.state.connected, true);
    assert.equal(voice.state.tsClientId, 2);
    assert.equal(voice.state.webrtcReconnecting, false);
    assert.equal(voice.state.microphoneErrorCode, "", "the stale failure cannot set a microphone error on the new session");
    assert.equal(TestSocket.instances.length, 2, "no extra signalling socket is opened");
  });

  test("a successful WebRTC start and manual reconnect never send webrtcStop", { timeout: 20000 }, async () => {
    const socket = await connectVoice();
    socket.receive({
      type: "connected", tsClientId: 1, voiceProfile: "adaptive", webrtcAvailable: true,
      audioDownlinkVersions: [2, 3, 4], audioUplinkCodecs: ["pcm"], audioJitterMaxMs: 300,
    });
    await settle();
    assert.equal(messagesOf(socket, "webrtcOffer").length, 1);
    socket.receive({ type: "webrtcAnswer", payload: { sdp: { type: "answer", sdp: "first-answer" } } });
    await settle();
    assert.equal(TestPeer.instances.at(-1)!.connectionState, "connected");
    assert.equal(messagesOf(socket, "webrtcStop").length, 0);

    await voice.reconnectWebRtc();
    await settle();
    const offers = messagesOf(socket, "webrtcOffer");
    assert.equal(offers.length, 2, "a manual reconnect sends a new offer");
    assert.equal(messagesOf(socket, "webrtcStop").length, 0, "a healthy reconnect never sends webrtcStop");
    const secondPeer = TestPeer.instances.at(-1)!;
    assert.notEqual(secondPeer, TestPeer.instances[0], "the reconnect uses a fresh peer");
    socket.receive({
      type: "webrtcAnswer", requestId: offers[1]!.requestId,
      payload: { sdp: { type: "answer", sdp: "second-answer" } },
    });
    await settle();
    assert.equal(secondPeer.connectionState, "connected");
    assert.equal(voice.state.webrtcReconnecting, false);
    assert.equal(voice.state.audioNoticeCode, "");
    assert.equal(messagesOf(socket, "webrtcStop").length, 0, "a completed reconnect never sends webrtcStop");
  });
});
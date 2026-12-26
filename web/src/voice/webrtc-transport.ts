import { isSessionDescription, type WebRtcClientMessage } from "../../../src/shared/webrtc.js";
import { createNativeWebRtcInput, createWebRtcInput, type WebRtcInput } from "./webrtc-input.js";
import { hasVoiceTurnServer, type VoiceIceServer } from "../../../src/shared/voice-ice.js";
import { createMicrophoneMeter, type MicrophoneMeter } from "./microphone-meter.js";
import { createWebRtcPlayback, type WebRtcPlaybackOptions } from "./webrtc-playback.js";
import { addOpusFmtpParameters } from "../../../src/shared/opus-sdp.js";
import { createWebRtcInputRoute } from "./webrtc-input-route.js";

interface Microphone {
  context: AudioContext | null;
  stream: MediaStream;
  processedStream: MediaStream;
}

interface Connection {
  isCurrent(): boolean;
  send(message: WebRtcClientMessage): void;
}

interface TransportOptions {
  prepareMicrophone(): Promise<Microphone | null>;
  stunServer?(): string;
  iceServers?(): VoiceIceServer[];
  iceTransportPolicy?(): RTCIceTransportPolicy;
  muted(): boolean;
  inputVolume(): number;
  accompanimentActive(): boolean;
  backgrounded?(): boolean;
  onInputRoute?(native: boolean): void;
  onInputRouteError?(): void;
  releaseAccompaniment(): void;
  onLevel(rms: number | null, track: MediaStreamTrack): void;
  onReady(): void;
  onConnectionState?(state: RTCPeerConnectionState): void;
  onIceCandidateError?(errorCode: number, url?: string): void;
  onFailure(reason: string, isCurrent: () => boolean): Promise<void>;
  playback: WebRtcPlaybackOptions;
}

interface Attempt {
  connection: Connection;
  requestId: string;
  peer: RTCPeerConnection | null;
  input: WebRtcInput | null;
  meter: MicrophoneMeter | null;
  active: boolean;
  closed: boolean;
  relay: boolean;
  answerTimer: number | null;
  connectionTimer: number | null;
  cancelIce: (() => void) | null;
  inputRoute: ReturnType<typeof createWebRtcInputRoute> | null;
}

// One attempt owns peer negotiation, input, metering and remote playback. The
// caller continues to own microphone acquisition, PCM and the control socket.
export function createWebRtcTransport(options: TransportOptions) {
  let current: Attempt | null = null;
  let generation = 0;
  const playback = createWebRtcPlayback(options.playback);
  const isCurrent = (record: Attempt): boolean => current === record && !record.closed && record.connection.isCurrent();
  // Older gateways do not echo request IDs. A tagged reply can only belong
  // to the offer that sent it, even when the control socket stays open.
  function responseAttempt(requestId?: string): Attempt | null {
    return requestId === undefined || requestId === current?.requestId ? current : null;
  }
  const clean = (operation: () => void): void => { try { operation(); } catch { /* release remaining resources */ } };

  function releaseInput(record = current): void {
    clean(options.releaseAccompaniment);
    if (!record) return;
    const input = record.input;
    const meter = record.meter;
    record.inputRoute?.dispose();
    record.inputRoute = null;
    record.input = null;
    record.meter = null;
    if (input) clean(() => input.dispose());
    if (meter) clean(() => meter.dispose());
  }

  function stop(notifyGateway = false): void {
    generation++;
    const previous = current;
    current = null;
    if (previous) {
      previous.closed = true;
      if (notifyGateway && previous.connection.isCurrent()) clean(() => previous.connection.send({ type: "webrtcStop" }));
      previous.active = false;
      if (previous.answerTimer !== null) window.clearTimeout(previous.answerTimer);
      previous.answerTimer = null;
      if (previous.connectionTimer !== null) window.clearTimeout(previous.connectionTimer);
      previous.connectionTimer = null;
      const cancelIce = previous.cancelIce;
      previous.cancelIce = null;
      if (cancelIce) clean(cancelIce);
      releaseInput(previous);
    }
    clean(() => playback.stop());
    const peer = previous?.peer;
    if (previous) previous.peer = null;
    if (peer) {
      clean(() => { peer.ontrack = null; });
      clean(() => { peer.onconnectionstatechange = null; });
      clean(() => { peer.onicecandidateerror = null; });
      clean(() => peer.close());
    }
  }

  async function failAttempt(record: Attempt, reason: string): Promise<void> {
    if (!isCurrent(record)) return;
    stop(true);
    const failureGeneration = generation;
    const isFailureCurrent = (): boolean => generation === failureGeneration && record.connection.isCurrent();
    if (isFailureCurrent()) await options.onFailure(reason, isFailureCurrent);
  }

  function ready(record: Attempt): void {
    if (!isCurrent(record) || record.active || record.peer?.connectionState !== "connected"
      || record.peer.remoteDescription?.type !== "answer") return;
    if (record.connectionTimer !== null) window.clearTimeout(record.connectionTimer);
    record.connectionTimer = null;
    record.active = true;
    options.onReady();
  }

  async function waitForIce(record: Attempt, peer: RTCPeerConnection, relay: boolean): Promise<void> {
    if (peer.iceGatheringState === "complete") return;
    await new Promise<void>(resolve => {
      let settled = false;
      let directTimer: number | null = null;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (directTimer !== null) window.clearTimeout(directTimer);
        clean(() => peer.removeEventListener("icegatheringstatechange", onStateChange));
        clean(() => peer.removeEventListener("icecandidate", onCandidate));
        record.cancelIce = null;
        resolve();
      };
      const onStateChange = (): void => { if (peer.iceGatheringState === "complete") finish(); };
      // A direct host/srflx candidate is enough to offer; waiting for the full
      // gathering timeout only delays signaling and leaves the tunnel fallback
      // running longer than necessary.
      const onCandidate = (event: RTCPeerConnectionIceEvent): void => {
        if (relay || directTimer !== null) return;
        const type = event.candidate?.type;
        if (type === "host" || type === "srflx" || type === "prflx") {
          directTimer = window.setTimeout(finish, 300);
        }
      };
      const timer = window.setTimeout(finish, relay ? 4_000 : 6_000);
      record.cancelIce = finish;
      peer.addEventListener("icegatheringstatechange", onStateChange);
      peer.addEventListener("icecandidate", onCandidate);
    });
  }

  async function start(connection: Connection): Promise<void> {
    stop();
    const record: Attempt = { connection, requestId: `rtc-${generation}`, peer: null, input: null, meter: null,
      active: false, closed: false, relay: false, answerTimer: null, connectionTimer: null, cancelIce: null, inputRoute: null };
    current = record;
    let microphone: Microphone | null;
    try { microphone = await options.prepareMicrophone(); }
    catch (error) { if (isCurrent(record)) throw error; return; }
    if (!isCurrent(record) || !microphone) return;
    const { context, stream, processedStream } = microphone;
    const track = stream.getAudioTracks()[0];
    if (!track || track.readyState !== "live") throw new Error("没有可用的麦克风音轨");

    try {
      const stunServer = options.stunServer?.();
      const configuredIceServers = options.iceServers?.() ?? [];
      const iceServers = configuredIceServers.length ? configuredIceServers : (stunServer ? [{ urls: stunServer }] : []);
      const iceTransportPolicy = options.iceTransportPolicy?.() ?? "all";
      record.relay = iceTransportPolicy === "relay";
      if (iceTransportPolicy === "relay" && !hasVoiceTurnServer(iceServers)) {
        await failAttempt(record, "WEBRTC_NO_RELAY");
        return;
      }
      const peer = new RTCPeerConnection({
        iceServers,
        iceTransportPolicy,
        bundlePolicy: "max-bundle",
      });
      record.peer = peer;
      peer.onicecandidateerror = event => {
        options.onIceCandidateError?.(event.errorCode, event.url);
      };
      track.enabled = !options.muted();
      const volume = options.muted() ? 0 : options.inputVolume();
      const input = context ? createWebRtcInput(context, processedStream, volume) : createNativeWebRtcInput(stream, volume);
      const raw = createNativeWebRtcInput(stream, volume);
      record.input = {
        stream: input.stream,
        setVolume(value) { input.setVolume(value); raw.setVolume(value); },
        setAccompaniment: source => input.setAccompaniment(source),
        dispose() { input.dispose(); raw.dispose(); },
      };
      const native = !context || options.backgrounded?.() === true;
      const sendingStream = native ? stream : input.stream;
      const sender = peer.addTrack(sendingStream.getAudioTracks()[0]!, sendingStream);
      record.inputRoute = createWebRtcInputRoute({ sender,
        foreground: input.stream.getAudioTracks()[0]!, background: track, native,
        isCurrent: () => isCurrent(record),
        onChange: value => options.onInputRoute?.(value), onError: () => options.onInputRouteError?.(),
      });
      options.onInputRoute?.(native);
      peer.ontrack = event => {
        if (!isCurrent(record)) return;
        try { playback.attach(event.streams[0] ?? new MediaStream([event.track])); }
        catch { void failAttempt(record, "WEBRTC_PLAYBACK_FAILED"); }
      };
      if (context) record.meter = createMicrophoneMeter(context, processedStream, rms => options.onLevel(rms, track));
      peer.onconnectionstatechange = () => {
        options.onConnectionState?.(peer.connectionState);
        if (isCurrent(record) && peer.connectionState === "failed") void failAttempt(record, "WEBRTC_CONNECTION_FAILED");
        else ready(record);
      };
      options.onConnectionState?.(peer.connectionState);

      const offer = await peer.createOffer();
      if (!isCurrent(record)) return;
      await peer.setLocalDescription({ ...offer, sdp: addOpusFmtpParameters(offer.sdp ?? "", ["stereo=1"]) });
      if (!isCurrent(record)) return;
      await waitForIce(record, peer, record.relay);
      if (!isCurrent(record)) return;
      const description = peer.localDescription;
      if (!description || description.type !== "offer") throw new Error("WebRTC offer was not created");
      connection.send({ type: "webrtcOffer", requestId: record.requestId, payload: {
        sdp: { type: "offer", sdp: addOpusFmtpParameters(description.sdp, ["stereo=1"]) },
        muted: options.muted(), accompanimentActive: options.accompanimentActive(),
      } });
      record.answerTimer = window.setTimeout(() => {
        if (!isCurrent(record)) return;
        record.answerTimer = null;
        if (!peer.remoteDescription) void failAttempt(record, "WEBRTC_ANSWER_TIMEOUT");
      }, record.relay ? 6_000 : 8_000);
    } catch {
      await failAttempt(record, "WEBRTC_NEGOTIATION_FAILED");
    }
  }

  async function applyAnswer(description: unknown, requestId?: string): Promise<void> {
    const record = responseAttempt(requestId);
    const peer = record?.peer;
    if (!record || !peer || !isCurrent(record) || !isSessionDescription(description, "answer")) return;
    try {
      await peer.setRemoteDescription(description);
      if (!isCurrent(record)) return;
      if (record.answerTimer !== null) window.clearTimeout(record.answerTimer);
      record.answerTimer = null;
      // An SDP answer acknowledges signaling, not a working ICE/DTLS path.
      // Keep compatibility audio until the peer really connects, and bound
      // attempts that remain stuck in "connecting" without a failed event.
      ready(record);
      if (!record.active && record.connectionTimer === null) {
        record.connectionTimer = window.setTimeout(() => {
          record.connectionTimer = null;
          if (isCurrent(record) && !record.active) void failAttempt(record, "WEBRTC_CONNECTION_TIMEOUT");
        }, record.relay ? 10_000 : 15_000);
      }
    } catch { await failAttempt(record, "WEBRTC_ANSWER_REJECTED"); }
  }

  return {
    start, stop, applyAnswer,
    get generation(): number { return generation; },
    releaseInput(): void { releaseInput(); },
    async fail(reason: string, requestId?: string): Promise<void> {
      const record = responseAttempt(requestId);
      if (record) await failAttempt(record, reason);
    },
    get peer(): RTCPeerConnection | null { return current?.peer ?? null; },
    get input(): WebRtcInput | null { return current?.input ?? null; },
    get active(): boolean { return current?.active ?? false; },
    get output() { return playback.output; },
    setOutputVolume: playback.setVolume,
    resumePlayback: playback.resume,
    setBackgrounded(value: boolean): Promise<boolean> { return current?.inputRoute?.setNative(value) ?? Promise.resolve(false); },
  };
}

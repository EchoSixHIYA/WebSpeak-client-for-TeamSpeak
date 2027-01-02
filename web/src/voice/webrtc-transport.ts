import { isSessionDescription, type WebRtcClientMessage } from "../../../src/shared/webrtc.js";
import { createNativeWebRtcInput, createWebRtcInput, type WebRtcInput } from "./webrtc-input.js";
import { hasVoiceTurnServer, type VoiceIceServer } from "../../../src/shared/voice-ice.js";
import { createMicrophoneMeter, type MicrophoneMeter } from "./microphone-meter.js";
import { createWebRtcPlayback, type WebRtcPlaybackOptions } from "./webrtc-playback.js";
import { addOpusFmtpParameters } from "../../../src/shared/opus-sdp.js";
import { createWebRtcInputRoute } from "./webrtc-input-route.js";
import { parseWebRtcStats, type WebRtcMediaStatsSnapshot } from "./webrtc-stats.js";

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
  onReconnecting?(): void;
  onConnectionState?(state: RTCPeerConnectionState): void;
  onIceCandidateError?(errorCode: number, url?: string): void;
  onFailure(reason: string, isCurrent: () => boolean): Promise<void>;
  /** Latest parsed aggregate snapshot; never contains IPs, candidates or raw ids. */
  onQualityStats?(snapshot: WebRtcMediaStatsSnapshot): void;
  qualityStatsEnabled?(): boolean;
  /** Grace period before a `disconnected` peer is failed; defaults to 5000 ms. */
  disconnectedGraceMs?: number;
  /** Interval between getStats() polls while connected; defaults to 2500 ms. */
  qualityPollIntervalMs?: number;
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
  disconnectedTimer: number | null;
  qualityTimer: TimerHandle | null;
  lastQualitySnapshot: WebRtcMediaStatsSnapshot | null;
  qualityPending: boolean;
}

type TimerHandle = number | ReturnType<typeof setInterval>;

function startInterval(callback: () => void, ms: number): TimerHandle {
  const host = window as unknown as { setInterval?: (handler: () => void, timeout: number) => TimerHandle };
  if (typeof host.setInterval === "function") return host.setInterval(callback, ms);
  return setInterval(callback, ms);
}

function stopInterval(handle: TimerHandle): void {
  const host = window as unknown as { clearInterval?: (id: TimerHandle) => void };
  if (typeof host.clearInterval === "function") host.clearInterval(handle);
  else clearInterval(handle as ReturnType<typeof setInterval>);
}

const DEFAULT_DISCONNECTED_GRACE_MS = 5_000;
const DEFAULT_QUALITY_POLL_INTERVAL_MS = 2_500;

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
  function clean(operation: () => void): void { try { operation(); } catch { /* release remaining resources */ } }

  function clearDisconnectedTimer(record: Attempt): void {
    if (record.disconnectedTimer !== null) window.clearTimeout(record.disconnectedTimer);
    record.disconnectedTimer = null;
  }

  function clearQualityTimer(record: Attempt): void {
    if (record.qualityTimer !== null) stopInterval(record.qualityTimer);
    record.qualityTimer = null;
  }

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
      clearDisconnectedTimer(previous);
      clearQualityTimer(previous);
      previous.lastQualitySnapshot = null;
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
    clearDisconnectedTimer(record);
    clearQualityTimer(record);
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
    if (record.peer) startQualityMonitoring(record, record.peer);
  }

  async function pollQuality(record: Attempt, peer: RTCPeerConnection): Promise<void> {
    if (record.qualityPending || !isCurrent(record) || record.peer !== peer
      || !record.active || peer.connectionState !== "connected") return;
    record.qualityPending = true;
    try {
      const report = await peer.getStats();
      if (!isCurrent(record) || record.peer !== peer || peer.connectionState !== "connected") return;
      const snapshot = parseWebRtcStats(report, record.lastQualitySnapshot);
      record.lastQualitySnapshot = snapshot;
      clean(() => options.onQualityStats?.(snapshot));
    } catch {
      // A rejected stats sample must never break the call.
    } finally {
      record.qualityPending = false;
    }
  }

  function startQualityMonitoring(record: Attempt, peer: RTCPeerConnection): void {
    if (record.qualityTimer !== null || !options.onQualityStats || options.qualityStatsEnabled?.() === false) return;
    const interval = Math.max(1, options.qualityPollIntervalMs ?? DEFAULT_QUALITY_POLL_INTERVAL_MS);
    record.qualityTimer = startInterval(() => { void pollQuality(record, peer); }, interval);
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

  async function start(connection: Connection, reconnecting = false): Promise<void> {
    // A disconnected active peer no longer owns either direction. Notify the
    // gateway before asking for compatibility audio and preparing a fresh peer.
    stop(reconnecting);
    const record: Attempt = { connection, requestId: `rtc-${generation}`, peer: null, input: null, meter: null,
      active: false, closed: false, relay: false, answerTimer: null, connectionTimer: null, cancelIce: null, inputRoute: null,
      disconnectedTimer: null, qualityTimer: null, lastQualitySnapshot: null, qualityPending: false };
    current = record;
    if (reconnecting) clean(() => options.onReconnecting?.());
    let microphone: Microphone | null;
    let track: MediaStreamTrack;
    try {
      if (!isCurrent(record)) return;
      microphone = await options.prepareMicrophone();
      if (!isCurrent(record)) return;
      const candidate = microphone?.stream.getAudioTracks()[0];
      if (!microphone || !candidate || candidate.readyState !== "live") throw new Error("没有可用的麦克风音轨");
      track = candidate;
    } catch (error) {
      if (!isCurrent(record)) return;
      if (!reconnecting) throw error;
      await failAttempt(record, "WEBRTC_DISCONNECTED");
      return;
    }
    const { context, stream, processedStream } = microphone;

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
        if (record.peer !== peer || !isCurrent(record)) return;
        options.onIceCandidateError?.(event.errorCode, event.url);
      };
      const volume = options.muted() ? 0 : options.inputVolume();
      const native = !context || options.backgrounded?.() === true;
      const raw = createNativeWebRtcInput(stream, volume);
      record.input = raw;
      if (!context) {
        // Direct capture has one track in both foreground and background.
        peer.addTrack(track, stream);
      } else {
        const input = createWebRtcInput(context, processedStream, volume);
        record.input = {
          stream: input.stream,
          setVolume(value) { input.setVolume(value); raw.setVolume(value); },
          setAccompaniment: source => input.setAccompaniment(source),
          dispose() { input.dispose(); raw.dispose(); },
        };
        const foreground = input.stream.getAudioTracks()[0]!;
        const sender = native ? peer.addTrack(track, stream) : peer.addTrack(foreground, input.stream);
        record.inputRoute = createWebRtcInputRoute({ sender, foreground, background: track, native,
          isCurrent: () => isCurrent(record),
          onChange: value => options.onInputRoute?.(value), onError: () => options.onInputRouteError?.(),
        });
      }
      options.onInputRoute?.(native);
      peer.ontrack = event => {
        if (!isCurrent(record)) return;
        try { playback.attach(event.streams[0] ?? new MediaStream([event.track])); }
        catch { void failAttempt(record, "WEBRTC_PLAYBACK_FAILED"); }
      };
      if (context) record.meter = createMicrophoneMeter(context, processedStream, rms => {
        if (isCurrent(record)) options.onLevel(rms, track);
      });
      peer.onconnectionstatechange = () => {
        // A late callback from a replaced/closed peer must never mutate or
        // fail the attempt that replaced it.
        if (record.peer !== peer || !isCurrent(record)) return;
        options.onConnectionState?.(peer.connectionState);
        const state = peer.connectionState;
        if (state === "failed" || state === "closed") {
          clearDisconnectedTimer(record);
          void failAttempt(record, "WEBRTC_CONNECTION_FAILED");
          return;
        }
        if (state === "disconnected") {
          // Keep the current audio route active during the grace window so
          // the compatibility downlink does not start in parallel (echo).
          if (record.disconnectedTimer === null) {
            const graceMs = Math.max(0, options.disconnectedGraceMs ?? DEFAULT_DISCONNECTED_GRACE_MS);
            record.disconnectedTimer = window.setTimeout(() => {
              record.disconnectedTimer = null;
              if (!isCurrent(record) || record.peer !== peer) return;
              if (peer.connectionState === "connected") return;
              if (!record.active) {
                // An attempt that never connected uses the existing failure
                // and retry policy, keeping unsuccessful handshakes bounded.
                void failAttempt(record, "WEBRTC_DISCONNECTED");
                return;
              }
              // The gateway replaces its peer on an offer. Re-establish a
              // whole peer with new request ownership while compatibility audio runs.
              void start(record.connection, true);
            }, graceMs);
          }
          return;
        }
        if (state === "connected") {
          clearDisconnectedTimer(record);
        }
        ready(record);
      };
      options.onConnectionState?.(peer.connectionState);

      if (!isCurrent(record)) return;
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
    setBackgrounded(value: boolean): Promise<boolean> {
      if (current?.inputRoute) return current.inputRoute.setNative(value);
      return Promise.resolve(!!current?.input && isCurrent(current));
    },
  };
}

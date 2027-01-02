import { captureOptions, configureSender, EncoderHealth, lowerProfile, preferCodecs, preferredCodec, setVideoHint, type ScreenShareOutputSettings } from "./screen-share-quality.js";
export type { ScreenShareOutputSettings } from "./screen-share-quality.js";
import { parseScreenShareStream, parseScreenShareViewers, type ServerMessage } from "../../../src/shared/server-messages.js";
import { normalizeScreenShareIceServers, type ScreenShareIceServer, type ScreenShareClientMessage, type ScreenShareStreamDescription as ScreenShareStream, type ScreenSharePeerSignal as ScreenShareSignal } from "../../../src/shared/screen-share.js";

const SCREEN_SHARE_NEGOTIATION_TIMEOUT_MS = 15_000;
const SCREEN_SHARE_DIAGNOSTICS_ENABLED = typeof window !== "undefined"
  && new URLSearchParams(window.location.search).get("debugScreenShare") === "1";

function traceScreenShare(event: string, details: Record<string, string | number | boolean | null> = {}): void {
  if (!SCREEN_SHARE_DIAGNOSTICS_ENABLED) return;
  console.info("[WebSpeak screen-share]", { event, ...details });
}


export interface ScreenShareCaptureStats {
  width: number | null;
  height: number | null;
  frameRate: number | null;
}

export interface ScreenSharePeerStats {
  peerId: string;
  role: "owner" | "viewer" | "helper";
  direction: "outbound" | "inbound";
  connectionState: string;
  iceConnectionState: string;
  codec: string | null;
  candidateType: string | null;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  bitrateKbps: number | null;
  packetsLost: number | null;
  packetsTotal: number | null;
  lossPercent: number | null;
  framesDropped: number | null;
  jitterMs: number | null;
  roundTripTimeMs: number | null;
  availableOutgoingBitrateKbps: number | null;
  qualityLimitationReason: string | null;
  captureFps?: number | null;
}

export interface ScreenShareWebRtcStats {
  updatedAt: number | null;
  capture: ScreenShareCaptureStats | null;
  peers: ScreenSharePeerStats[];
}

export interface ScreenShareTransport {
  isOpen(): boolean;
  send(message: ScreenShareClientMessage): void;
}

export function screenShareState() {
  return {
    screenShareStreams: [] as ScreenShareStream[],
    screenShareWebRtcStats: { updatedAt: null, capture: null, peers: [] } as ScreenShareWebRtcStats,
    screenShareActive: false,
    screenShareStarting: false,
    screenShareActiveStreamId: "",
    screenShareViewingStreamId: "",
    screenShareRemoteStream: null as MediaStream | null,
    screenShareError: "",
    screenShareErrorCode: "",
    screenShareRemoteVolume: 1,
    screenShareGateway: false,
    screenShareReduced: false,
    screenShareMissingAudio: false,
    screenShareRoute: "" as "direct" | "helper" | "gateway" | "teamspeak" | "",
    screenShareCanAssist: false,
    screenShareAssisting: false,
  };
}

/** Owns one session's capture tracks, peers, signaling and diagnostics. */
export function createScreenShareEngine(transport: ScreenShareTransport, state: ReturnType<typeof screenShareState>) {
  let screenShareIceServers: RTCIceServer[] = normalizeScreenShareIceServers();
  const { screenShareStreams, screenShareWebRtcStats } = state;
  let screenShareLocalStream: MediaStream | null = null;
  const health = new Map<PeerKey, EncoderHealth>();
  const verifiedVideo = new WeakSet<RTCPeerConnection>();
  const assistPreferenceKey = "webspeak:screen-share-assist";
  let preferAssist = true;
  try { preferAssist = localStorage.getItem(assistPreferenceKey) !== "false"; }
  catch { /* Storage is optional. Keep explicit choices in memory for this session. */ }
  const downstream = new Set<string>();
  let upstream = "";
  let pendingView: { id: string; requestId: string } | undefined;
  let routed = false;
  let reducing = false;
  let screenShareCodec: "h264" | "av1" | "vp8" = "h264";
  let screenShareOutputSettings: ScreenShareOutputSettings | null = null;
  let requestedOutput: ScreenShareOutputSettings = {};
  const senderUpdates = new WeakMap<RTCRtpSender, Promise<boolean>>();

  // getParameters/setParameters is one transaction. A manual update must win
  // even when negotiation or the overload monitor is still writing parameters.
  function queueSender(sender: RTCRtpSender, settings: ScreenShareOutputSettings) {
    const pending = senderUpdates.get(sender);
    const apply = () => configureSender(sender, settings);
    const next = pending ? pending.then(apply) : apply();
    senderUpdates.set(sender, next);
    return next;
  }
  // The same remote client can watch us while we watch them. Keep the wire
  // peer ID unchanged and isolate all local negotiation state by direction.
  type PeerRole = ScreenSharePeerStats["role"];
  type PeerKey = `${PeerRole}:${string}`;
  const peerKey = (role: PeerRole, id: string): PeerKey => `${role}:${id}`;
  const peerIdOf = (key: PeerKey) => key.slice(key.indexOf(":") + 1);
  const roleOf = (key: PeerKey): PeerRole => key.startsWith("owner:") ? "owner" : key.startsWith("helper:") ? "helper" : "viewer";
  const screenSharePeers = new Map<PeerKey, RTCPeerConnection>();
  const screenShareStatsPrevious = new Map<PeerKey, { sampledAt: number; bytes: number | null; frames: number | null; captured: number | null }>();
  let screenShareStatsTimer: ReturnType<typeof setInterval> | null = null;
  let screenShareStatsCollecting = false;
  let screenShareStatsGeneration = 0;
  const screenSharePendingIce = new Map<PeerKey, RTCIceCandidateInit[]>();
  const received = new Map<PeerKey, {
    stream: MediaStream;
    tracks: Set<MediaStreamTrack>;
    onEnded: () => void;
  }>();
  const screenSharePeerTimers = new Map<PeerKey, ReturnType<typeof setTimeout>>();
  const screenShareLoggedIcePeers = new Set<PeerKey>();
  let screenShareRequestSequence = 0;
  let screenSharePendingStartId = "";
  let screenShareStartCancelled = false;
  let screenShareStartGeneration = 0;

  function sendScreenShareMessage(message: ScreenShareClientMessage): void {
    if (transport.isOpen()) {
      transport.send(message);
      if (message.type === "screenShareSignal" && message.signal.kind !== "iceCandidate") {
        traceScreenShare("signal-sent", { streamId: message.streamId, peerId: message.targetPeerId, signalKind: message.signal.kind });
      }
    } else if (message.type === "screenShareSignal") {
      traceScreenShare("signal-dropped-transport-closed", { streamId: message.streamId, peerId: message.targetPeerId, signalKind: message.signal.kind });
    }
  }

  type ScreenShareStatsRecord = Record<string, unknown>;

  function screenShareStatsRecord(value: unknown): ScreenShareStatsRecord {
    return value && typeof value === "object" ? value as ScreenShareStatsRecord : {};
  }

  function screenShareStatsNumber(stats: ScreenShareStatsRecord | undefined, key: string): number | null {
    const value = stats?.[key];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }

  function screenShareStatsString(stats: ScreenShareStatsRecord | undefined, key: string): string | null {
    const value = stats?.[key];
    return typeof value === "string" && value ? value : null;
  }

  function screenShareVideoStatsKind(stats: ScreenShareStatsRecord): string {
    return screenShareStatsString(stats, "kind") ?? screenShareStatsString(stats, "mediaType") ?? "";
  }

  function screenShareStatsCapture(): ScreenShareCaptureStats | null {
    const track = screenShareLocalStream?.getVideoTracks()[0];
    if (!track) return null;
    const settings = track.getSettings();
    return {
      width: typeof settings.width === "number" ? settings.width : null,
      height: typeof settings.height === "number" ? settings.height : null,
      frameRate: typeof settings.frameRate === "number" ? settings.frameRate : null,
    };
  }

  async function collectScreenSharePeerStats(key: PeerKey, peer: RTCPeerConnection, role: PeerRole): Promise<ScreenSharePeerStats | null> {
    try {
      const report = await peer.getStats();
      if (!isCurrentPeer(key, peer)) return null;
      const records = new Map<string, ScreenShareStatsRecord>();
      let mediaStats: ScreenShareStatsRecord | undefined;
      let remoteInboundStats: ScreenShareStatsRecord | undefined;
      let trackStats: ScreenShareStatsRecord | undefined;
      let sourceStats: ScreenShareStatsRecord | undefined;
      let selectedPair: string | null = null;
      let candidatePairStats: ScreenShareStatsRecord | undefined;
      report.forEach((raw) => {
        const stats = screenShareStatsRecord(raw);
        const id = screenShareStatsString(stats, "id");
        if (id) records.set(id, stats);
        const type = screenShareStatsString(stats, "type");
        const kind = screenShareVideoStatsKind(stats);
        if (type === "outbound-rtp" && kind === "video" && role !== "viewer") mediaStats = stats;
        if (type === "inbound-rtp" && kind === "video" && role === "viewer") mediaStats = stats;
        if (type === "remote-inbound-rtp" && kind === "video" && role !== "viewer") remoteInboundStats = stats;
        if (type === "track" && kind === "video") trackStats = stats;
        if (type === "media-source" && kind === "video") sourceStats = stats;
        if (type === "transport" && stats.selectedCandidatePairId) selectedPair = screenShareStatsString(stats, "selectedCandidatePairId");
        if (type === "candidate-pair" && (stats.selected === true || stats.nominated === true || screenShareStatsString(stats, "state") === "succeeded")) candidatePairStats = stats;
      });

      candidatePairStats = records.get(selectedPair ?? "") ?? candidatePairStats;
      sourceStats = records.get(screenShareStatsString(mediaStats, "mediaSourceId") ?? "") ?? sourceStats;
      const codecId = screenShareStatsString(mediaStats, "codecId");
      const codecStats = codecId ? records.get(codecId) : undefined;
      const localCandidateId = screenShareStatsString(candidatePairStats, "localCandidateId");
      const localCandidate = localCandidateId ? records.get(localCandidateId) : undefined;
      const remoteCandidateId = screenShareStatsString(candidatePairStats, "remoteCandidateId");
      const remoteCandidate = remoteCandidateId ? records.get(remoteCandidateId) : undefined;
      const remoteStats = role !== "viewer" ? remoteInboundStats : undefined;
      const frames = screenShareStatsNumber(mediaStats, role !== "viewer" ? "framesEncoded" : "framesDecoded")
        ?? screenShareStatsNumber(mediaStats, role !== "viewer" ? "framesSent" : "framesReceived");
      const bytes = screenShareStatsNumber(mediaStats, role !== "viewer" ? "bytesSent" : "bytesReceived");
      const now = performance.now();
      const previous = screenShareStatsPrevious.get(key);
      const elapsedMs = previous ? now - previous.sampledAt : 0;
      const derivedFrameRate = previous && elapsedMs >= 250 && frames !== null && previous.frames !== null
        ? Math.max(0, ((frames - previous.frames) * 1_000) / elapsedMs)
        : null;
      const derivedBitrateKbps = previous && elapsedMs >= 250 && bytes !== null && previous.bytes !== null
        ? Math.max(0, ((bytes - previous.bytes) * 8) / elapsedMs)
        : null;
      const captured = screenShareStatsNumber(sourceStats, "frames");
      const captureFps = previous && elapsedMs >= 250 && captured !== null && previous.captured !== null && captured >= previous.captured
        ? ((captured - previous.captured) * 1_000) / elapsedMs : screenShareStatsNumber(sourceStats, "framesPerSecond");
      screenShareStatsPrevious.set(key, { sampledAt: now, bytes, frames, captured });

      if (role === "owner" && screenShareOutputSettings?.autoDowngrade !== false && !state.screenShareReduced && !reducing) {
        const capture = screenShareLocalStream?.getVideoTracks()[0]?.getSettings();
        if (capture && peer.connectionState === "connected" && mediaStats) {
          const monitor = health.get(key) ?? new EncoderHealth();
          health.set(key, monitor);
          const fps = Math.min(screenShareOutputSettings?.maxFrameRate ?? 60, capture.frameRate || Infinity);
          if (monitor.observe({
            time: now, source: screenShareStatsString(sourceStats, "id"), outbound: screenShareStatsString(mediaStats, "id"),
            captured, encoded: screenShareStatsNumber(mediaStats, "framesEncoded"),
            limitation: screenShareStatsString(mediaStats, "qualityLimitationReason"),
          }, fps)) void reduceOutput(capture);
        } else health.delete(key);
      }
      if (role === "viewer" && routed && peer.connectionState === "connected" && !verifiedVideo.has(peer)
        && ((frames ?? 0) > 0 || (screenShareStatsNumber(mediaStats, "frameWidth") ?? 0) > 0)) {
        verifiedVideo.add(peer);
        clearScreenSharePeerTimer(key);
        state.screenShareCanAssist = state.screenShareRoute === "direct";
        if (state.screenShareCanAssist && preferAssist) announceScreenShareAssist(true);
      }
      const packetsLost = screenShareStatsNumber(remoteStats ?? mediaStats, "packetsLost");
      const packetsTransferred = screenShareStatsNumber(mediaStats, role !== "viewer" ? "packetsSent" : "packetsReceived");
      const packetsTotal = packetsTransferred === null || packetsLost === null ? null : packetsTransferred + packetsLost;
      const lossPercent = packetsTotal && packetsTotal > 0 && packetsLost !== null ? (packetsLost / packetsTotal) * 100 : null;
      const currentRoundTripTime = screenShareStatsNumber(remoteStats, "roundTripTime") ?? screenShareStatsNumber(candidatePairStats, "currentRoundTripTime");
      const jitter = screenShareStatsNumber(remoteStats ?? mediaStats, "jitter");
      const directFrameRate = screenShareStatsNumber(mediaStats, "framesPerSecond") ?? screenShareStatsNumber(trackStats, "framesPerSecond");
      const directBitrateKbps = screenShareStatsNumber(mediaStats, "bitrate") !== null ? (screenShareStatsNumber(mediaStats, "bitrate") as number) / 1_000 : null;
      return {
        peerId: peerIdOf(key),
        role,
        direction: role !== "viewer" ? "outbound" : "inbound",
        connectionState: peer.connectionState,
        iceConnectionState: peer.iceConnectionState,
        codec: screenShareStatsString(codecStats, "mimeType"),
        candidateType: remoteCandidate?.candidateType === "relay" ? "relay"
          : screenShareStatsString(localCandidate, "candidateType") ?? screenShareStatsString(remoteCandidate, "candidateType"),
        width: screenShareStatsNumber(mediaStats, "frameWidth") ?? screenShareStatsNumber(trackStats, "frameWidth"),
        height: screenShareStatsNumber(mediaStats, "frameHeight") ?? screenShareStatsNumber(trackStats, "frameHeight"),
        frameRate: directFrameRate !== null && directFrameRate > 0 ? directFrameRate : derivedFrameRate,
        bitrateKbps: directBitrateKbps ?? derivedBitrateKbps,
        packetsLost,
        packetsTotal,
        lossPercent,
        framesDropped: screenShareStatsNumber(mediaStats, "framesDropped") ?? screenShareStatsNumber(trackStats, "framesDropped"),
        jitterMs: jitter === null ? null : jitter * 1_000,
        roundTripTimeMs: currentRoundTripTime === null ? null : currentRoundTripTime * 1_000,
        availableOutgoingBitrateKbps: screenShareStatsNumber(candidatePairStats, "availableOutgoingBitrate") === null
          ? null
          : (screenShareStatsNumber(candidatePairStats, "availableOutgoingBitrate") as number) / 1_000,
        qualityLimitationReason: screenShareStatsString(mediaStats, "qualityLimitationReason"),
        captureFps,
      };
    } catch {
      return null;
    }
  }

  async function collectScreenShareWebRtcStats(): Promise<void> {
    if (screenShareStatsCollecting || !screenSharePeers.size) return;
    screenShareStatsCollecting = true;
    const generation = screenShareStatsGeneration;
    try {
      const peers = await Promise.all([...screenSharePeers.entries()].map(async ([key, peer]) => {
        const role = roleOf(key);
        return collectScreenSharePeerStats(key, peer, role);
      }));
      if (generation !== screenShareStatsGeneration) return;
      const capture = screenShareStatsCapture();
      const measured = peers.find(peer => peer?.role === "owner" && peer.captureFps != null)?.captureFps;
      if (capture && measured != null) capture.frameRate = measured;
      screenShareWebRtcStats.capture = capture;
      screenShareWebRtcStats.peers = peers.filter((stats): stats is ScreenSharePeerStats => stats !== null);
      screenShareWebRtcStats.updatedAt = Date.now();
    } finally {
      if (generation === screenShareStatsGeneration) screenShareStatsCollecting = false;
    }
  }

  function startScreenShareStatsPolling(): void {
    if (screenShareStatsTimer) return;
    void collectScreenShareWebRtcStats();
    screenShareStatsTimer = setInterval(() => { void collectScreenShareWebRtcStats(); }, 1_000);
  }

  function stopScreenShareStatsPolling(): void {
    screenShareStatsGeneration++;
    screenShareStatsCollecting = false;
    if (screenShareStatsTimer) {
      clearInterval(screenShareStatsTimer);
      screenShareStatsTimer = null;
    }
    screenShareStatsPrevious.clear();
    screenShareWebRtcStats.updatedAt = null;
    screenShareWebRtcStats.capture = null;
    screenShareWebRtcStats.peers = [];
  }

  function clearScreenSharePeerTimer(key: PeerKey): void {
    const timer = screenSharePeerTimers.get(key);
    if (!timer) return;
    clearTimeout(timer);
    screenSharePeerTimers.delete(key);
  }

  function armScreenSharePeerTimer(key: PeerKey): void {
    if (!screenSharePeers.has(key)) return;
    clearScreenSharePeerTimer(key);
    screenSharePeerTimers.set(key, setTimeout(() => {
      screenSharePeerTimers.delete(key);
      if (!screenSharePeers.has(key)) return;
      traceScreenShare("negotiation-timeout", { peerId: peerIdOf(key) });
      failScreenSharePeer(key, "屏幕共享直连协商超时，请确认双方网络允许浏览器直连");
    }, SCREEN_SHARE_NEGOTIATION_TIMEOUT_MS));
  }

  function closeScreenSharePeer(key: PeerKey): void {
    clearScreenSharePeerTimer(key);
    const peer = screenSharePeers.get(key);
    screenSharePeers.delete(key);
    health.delete(key);
    screenShareStatsPrevious.delete(key);
    screenSharePendingIce.delete(key);
    screenShareLoggedIcePeers.delete(key);
    const media = received.get(key);
    received.delete(key);
    if (peer) {
      peer.onicecandidate = null;
      peer.ontrack = null;
      peer.oniceconnectionstatechange = null;
      peer.onconnectionstatechange = null;
      // A removed track need no longer be part of event.streams[0]. Dispose
      // every received track, never the sender tracks shared by other peers.
      if (media) {
        for (const track of media.stream.getTracks()) media.tracks.add(track);
        for (const track of media.tracks) {
          if (track.kind === "video") track.removeEventListener("ended", media.onEnded);
          track.stop();
        }
      }
      if (screenSharePeers.size) {
        // A concurrent getStats batch may already have sampled the closed peer.
        screenShareStatsGeneration++;
        screenShareStatsCollecting = false;
        screenShareWebRtcStats.peers = screenShareWebRtcStats.peers.filter(p => peerKey(p.role, p.peerId) !== key);
        if (roleOf(key) === "owner" && !screenShareWebRtcStats.peers.some(p => p.role === "owner")) {
          screenShareWebRtcStats.capture = null;
        }
      }
    }
    try { peer?.close(); } catch { /* closing an already closed peer is harmless */ }
    if (!screenSharePeers.size) stopScreenShareStatsPolling();
  }

  function closeShareDirection(role: PeerRole): void {
    for (const key of screenSharePeers.keys()) {
      if (roleOf(key) === role) closeScreenSharePeer(key);
    }
    // ICE can arrive before the corresponding peer has been created.
    for (const key of screenSharePendingIce.keys()) {
      if (roleOf(key) === role) screenSharePendingIce.delete(key);
    }
  }

  function closeAllScreenSharePeers(): void {
    for (const key of [...screenSharePeers.keys()]) closeScreenSharePeer(key);
    for (const timer of screenSharePeerTimers.values()) clearTimeout(timer);
    screenSharePeerTimers.clear();
    screenSharePendingIce.clear();
    stopScreenShareStatsPolling();
  }

  function isCurrentPeer(key: PeerKey, peer: RTCPeerConnection): boolean {
    return transport.isOpen() && screenSharePeers.get(key) === peer;
  }

  function setScreenShareP2PError(message = "直连 P2P 失败，当前网络无法建立浏览器之间的直接连接") {
    state.screenShareErrorCode = "";
    state.screenShareError = message;
  }

  function setScreenShareAssist(enabled: boolean): void {
    if (!state.screenShareCanAssist) return;
    preferAssist = enabled;
    try { localStorage.setItem(assistPreferenceKey, String(enabled)); }
    catch { /* The in-memory setting still applies to subsequent shares. */ }
    announceScreenShareAssist(enabled);
  }

  function announceScreenShareAssist(enabled: boolean): void {
    if (!state.screenShareViewingStreamId || state.screenShareAssisting === enabled) return;
    state.screenShareAssisting = enabled;
    if (!enabled) {
      downstream.clear();
      closeShareDirection("helper");
    }
    sendScreenShareMessage({ type: "screenShareAssist", streamId: state.screenShareViewingStreamId, enabled });
  }

  function resetRoute(): void {
    upstream = "";
    routed = false;
    state.screenShareRoute = "";
    state.screenShareCanAssist = false;
    state.screenShareAssisting = false;
    downstream.clear();
    closeShareDirection("helper");
  }

  function failScreenSharePeer(key: PeerKey, message?: string): void {
    const peerId = peerIdOf(key);
    const viewingId = roleOf(key) === "viewer" ? state.screenShareViewingStreamId : "";
    if (viewingId && routed && upstream === peerId) {
      closeShareDirection("viewer");
      resetRoute();
      state.screenShareRemoteStream = null;
      sendScreenShareMessage({ type: "screenShareRouteFailed", streamId: viewingId, targetPeerId: peerId });
      return;
    }
    if (roleOf(key) === "helper" || (roleOf(key) === "owner" && !peerId.startsWith("ts-viewer-"))) {
      const streamId = roleOf(key) === "helper" ? state.screenShareViewingStreamId : state.screenShareActiveStreamId;
      closeScreenSharePeer(key);
      sendScreenShareMessage({ type: "screenShareSignal", streamId, targetPeerId: peerId, signal: { kind: "close" } });
      return;
    }
    if (viewingId) sendScreenShareMessage({ type: "screenShareLeave", streamId: viewingId });
    traceScreenShare("peer-failed", {
      peerId,
      streamId: viewingId || state.screenShareActiveStreamId || null,
      message: message ?? null,
    });
    closeScreenSharePeer(key);
    if (viewingId) {
      resetRoute();
      state.screenShareViewingStreamId = "";
      state.screenShareRemoteStream = null;
    }
    setScreenShareP2PError(message);
  }

  function createScreenSharePeer(streamId: string, peerId: string, role: PeerRole): RTCPeerConnection {
    const key = peerKey(role, peerId);
    const existing = screenSharePeers.get(key);
    if (existing) return existing;
    // STUN discovers server-reflexive candidates; it does not carry media.
    // TURN is accepted only when explicitly configured by the deployment, and
    // would use that external TURN service rather than the WebSpeak gateway.
    let peer: RTCPeerConnection;
    try {
      peer = new RTCPeerConnection({ iceServers: screenShareIceServers });
    } catch (error: unknown) {
      traceScreenShare("peer-create-failed", { streamId, peerId, role, errorName: error instanceof Error ? error.name : "unknown" });
      throw error;
    }
    screenSharePeers.set(key, peer);
    startScreenShareStatsPolling();
    traceScreenShare("peer-created", { streamId, peerId, role });
    if (role !== "viewer") {
      // Match TeamSpeak's screen-share offer shape: video is MID 0,
      // audio follows it, and a publisher only sends media.
      const outgoing = role === "helper" ? state.screenShareRemoteStream : screenShareLocalStream;
      const localTracks = [...(outgoing?.getTracks() ?? [])];
      localTracks.sort((left, right) => left.kind === right.kind ? 0 : left.kind === "video" ? -1 : 1);
      for (const track of localTracks) {
        const sender = peer.addTrack(track, outgoing!);
        const transceiver = peer.getTransceivers().find((candidate) => candidate.sender === sender);
        if (transceiver) transceiver.direction = "sendonly";
        void queueSender(sender, role === "owner" ? screenShareOutputSettings ?? {} : {});
      }
      // The native receiver does not answer video-only offers. Window/monitor
      // capture (or audio disabled by the user) often returns no audio track.
      // Negotiate the required audio section without capturing a microphone,
      // fabricating a track or claiming that shared audio is available.
      if (peerId.startsWith("ts-viewer-") && !localTracks.some(track => track.kind === "audio")) {
        peer.addTransceiver("audio", { direction: "sendonly" });
      }
    } else {
      peer.addTransceiver("video", { direction: "recvonly" });
      const stream = screenShareStreams.find((candidate) => candidate.streamId === streamId);
      if (stream?.audio) peer.addTransceiver("audio", { direction: "recvonly" });
    }
    // TeamSpeak's native receiver logs show that its decoder rejects the
    // H.264 constrained-baseline profile advertised by browsers. Prefer the
    // universally supported VP8 profile for browser-to-native peers, while
    // keeping the higher-quality codec order for browser-to-browser sharing.
    const requestedCodec = role === "owner" ? screenShareCodec : screenShareStreams.find(s => s.streamId === streamId)?.codec;
    preferCodecs(peer, role !== "viewer", peerId.startsWith("ts-viewer-") || peerId.startsWith("sfu-") ? "vp8" : requestedCodec ?? "h264");
    peer.onicecandidate = (event) => {
      if (!isCurrentPeer(key, peer) || !event.candidate) return;
      const candidate = event.candidate;
      if (!screenShareLoggedIcePeers.has(key)) {
        screenShareLoggedIcePeers.add(key);
        traceScreenShare("first-ice-candidate-sent", { streamId, peerId, role });
      }
      sendScreenShareMessage({
        type: "screenShareSignal",
        streamId,
        targetPeerId: peerId,
        signal: {
          kind: "iceCandidate",
          candidate: candidate.candidate,
          sdpMid: candidate.sdpMid,
          sdpMLineIndex: candidate.sdpMLineIndex,
        },
      });
    };
    peer.ontrack = (event) => {
      if (!isCurrentPeer(key, peer) || role !== "viewer") return;
      traceScreenShare("remote-track-received", { streamId, peerId, role, kind: event.track.kind, readyState: event.track.readyState });
      let media = received.get(key);
      if (!media) {
        media = {
          stream: event.streams[0] ?? new MediaStream(),
          tracks: new Set(),
          onEnded() { if (isCurrentPeer(key, peer)) failScreenSharePeer(key); },
        };
        received.set(key, media);
      }
      media.tracks.add(event.track);
      if (!media.stream.getTracks().includes(event.track)) media.stream.addTrack(event.track);
      state.screenShareRemoteStream = media.stream;
      if (event.track.kind !== "video") return;
      // ontrack can run during SDP before ICE or the first media packet.
      // Coupling volunteer eligibility to decoded frames avoids a dead upstream.
      if (!routed && peer.connectionState === "connected") clearScreenSharePeerTimer(key);
      event.track.addEventListener("ended", media.onEnded, { once: true });
    };
    peer.onconnectionstatechange = () => {
      if (!isCurrentPeer(key, peer)) return;
      traceScreenShare("connection-state", { streamId, peerId, role, state: peer.connectionState });
      // `completed` belongs to RTCIceConnectionState, not the aggregate
      // RTCPeerConnection.connectionState. Treating it as a connection state
      // both trips the type checker and can hide the actual failed/closed
      // transitions we need to handle here.
      if (peer.connectionState === "connected") {
        if (role !== "viewer" || !routed || verifiedVideo.has(peer)) clearScreenSharePeerTimer(key);
        else armScreenSharePeerTimer(key);
      } else if (peer.connectionState === "disconnected") {
        armScreenSharePeerTimer(key);
      } else if (peer.connectionState === "failed" || (role === "viewer" && peer.connectionState === "closed")) {
        failScreenSharePeer(key);
      }
      if (peer.connectionState === "closed" && screenSharePeers.get(key) === peer) closeScreenSharePeer(key);
    };
    peer.oniceconnectionstatechange = () => {
      if (!isCurrentPeer(key, peer)) return;
      traceScreenShare("ice-connection-state", { streamId, peerId, role, state: peer.iceConnectionState });
    };
    return peer;
  }

  function refreshSenders(peer: RTCPeerConnection, role: PeerRole): void {
    for (const { sender } of peer.getTransceivers()) {
      if (sender.track) void queueSender(sender, role === "helper" ? {} : screenShareOutputSettings ?? {});
    }
  }

  function updateOwnerSenders(settings: ScreenShareOutputSettings) {
    return Promise.all([...screenSharePeers].flatMap(([key, peer]) =>
      roleOf(key) !== "owner" ? [] : peer.getTransceivers().filter(t => t.sender.track?.kind === "video").map(async t => {
        const applied = await queueSender(t.sender, settings);
        return isCurrentPeer(key, peer) ? applied : null;
      })));
  }

  async function updateScreenShareQuality(settings: ScreenShareOutputSettings): Promise<boolean> {
    const track = screenShareLocalStream?.getVideoTracks()[0];
    if (!state.screenShareActive || !track || !screenShareOutputSettings) return false;
    // Keep capture, codec, and audio unchanged. Reapplying the policy restores
    // the originally requested output even after an automatic reduction.
    const { preference, maxBitrate, autoDowngrade, onlyReduceFrameRate } = settings;
    const next = { ...requestedOutput, preference, maxBitrate, autoDowngrade, onlyReduceFrameRate };
    const previous = screenShareOutputSettings;
    const wasReduced = state.screenShareReduced || reducing;
    screenShareOutputSettings = next;
    health.clear();
    reducing = false;
    state.screenShareReduced = false;
    setVideoHint(track, preference);
    const applied = await updateOwnerSenders(next);
    if (screenShareOutputSettings !== next) return false;
    if (!applied.includes(false)) return true;
    // Keep the active session in sync with the last saved settings if one
    // connection rejected the change. A viewer leaving mid-update is ignored.
    screenShareOutputSettings = previous;
    state.screenShareReduced = wasReduced;
    setVideoHint(track, previous.preference);
    await updateOwnerSenders(previous);
    return false;
  }

  async function reduceOutput(source: MediaTrackSettings): Promise<void> {
    const current = screenShareOutputSettings;
    if (!current || reducing || state.screenShareReduced) return;
    const lower = lowerProfile(current, source);
    if (!lower) return;
    reducing = true;
    screenShareOutputSettings = lower;
    const applied = await updateOwnerSenders(lower);
    if (screenShareOutputSettings !== lower || !screenShareLocalStream) return;
    reducing = false;
    if (!applied.some(Boolean)) {
      screenShareOutputSettings = current;
      return;
    }
    state.screenShareReduced = true;
    health.clear();
  }

  async function flushScreenShareCandidates(key: PeerKey, peer: RTCPeerConnection): Promise<void> {
    const pending = screenSharePendingIce.get(key) ?? [];
    screenSharePendingIce.delete(key);
    for (const candidate of pending) {
      if (!isCurrentPeer(key, peer)) return;
      try { await peer.addIceCandidate(candidate); } catch { /* an obsolete candidate can be ignored */ }
    }
  }

  async function startScreenShareViewer(stream: ScreenShareStream, parent?: string): Promise<void> {
    closeShareDirection("viewer");
    resetRoute();
    routed = !!parent && stream.source === "browser";
    upstream = parent || stream.ownerPeerId;
    state.screenShareRoute = stream.source === "teamspeak" ? "teamspeak" : upstream === stream.ownerPeerId ? "direct"
      : upstream.startsWith("sfu-") ? "gateway" : "helper";
    const key = peerKey("viewer", upstream);
    state.screenShareRemoteStream = null;
    state.screenShareViewingStreamId = stream.streamId;
    state.screenShareErrorCode = "";
    state.screenShareError = "";
    const peer = createScreenSharePeer(stream.streamId, upstream, "viewer");
    if (stream.source === "teamspeak") {
      armScreenSharePeerTimer(key);
      return;
    }
    try {
      const offer = await peer.createOffer();
      if (!isCurrentPeer(key, peer)) return;
      await peer.setLocalDescription(offer);
      if (!isCurrentPeer(key, peer)) return;
      armScreenSharePeerTimer(key);
      sendScreenShareMessage({
        type: "screenShareSignal",
        streamId: stream.streamId,
        targetPeerId: upstream,
        signal: { kind: "offer", sdp: peer.localDescription?.sdp ?? offer.sdp ?? "" },
      });
    } catch {
      if (isCurrentPeer(key, peer)) failScreenSharePeer(key, "无法创建屏幕共享直连请求，请重试");
    }
  }

  async function startPublisherOffer(streamId: string, peerId: string): Promise<void> {
    const stream = screenShareStreams.find((candidate) => candidate.streamId === streamId);
    if (!stream || stream.source !== "browser" || state.screenShareActiveStreamId !== streamId || stream.ownerPeerId !== screenShareLocalPeerId()) {
      traceScreenShare("publisher-offer-request-ignored", {
        streamId,
        peerId,
        streamFound: Boolean(stream),
        streamSource: stream?.source ?? null,
        activeStreamMatches: state.screenShareActiveStreamId === streamId,
        ownerMatchesLocalPeer: stream?.ownerPeerId === screenShareLocalPeerId(),
      });
      return;
    }
    traceScreenShare("publisher-offer-request-accepted", { streamId, peerId });
    const key = peerKey("owner", peerId);
    closeScreenSharePeer(key);
    const peer = createScreenSharePeer(streamId, peerId, "owner");
    try {
      const offer = await peer.createOffer();
      if (!isCurrentPeer(key, peer)) return;
      await peer.setLocalDescription(offer);
      if (!isCurrentPeer(key, peer)) return;
      armScreenSharePeerTimer(key);
      const sdp = peer.localDescription?.sdp ?? offer.sdp ?? "";
      traceScreenShare("publisher-offer-ready", {
        streamId, peerId,
        hasAudioSection: /^m=audio\s/m.test(sdp),
        hasVideoSection: /^m=video\s/m.test(sdp),
        capturedAudio: (screenShareLocalStream?.getAudioTracks().length ?? 0) > 0,
        displaySurface: screenShareLocalStream?.getVideoTracks()[0]?.getSettings().displaySurface ?? null,
      });
      sendScreenShareMessage({
        type: "screenShareSignal",
        streamId,
        targetPeerId: peerId,
        signal: { kind: "offer", sdp },
      });
    } catch (error: unknown) {
      traceScreenShare("publisher-offer-failed", { streamId, peerId, errorName: error instanceof Error ? error.name : "unknown" });
      if (isCurrentPeer(key, peer)) failScreenSharePeer(key, "无法创建屏幕共享连接");
    }
  }

  async function handleScreenShareSignal(streamId: string, fromPeerId: string, signal: ScreenShareSignal): Promise<void> {
    traceScreenShare("signal-received", { streamId, peerId: fromPeerId, signalKind: signal.kind });
    const stream = screenShareStreams.find((candidate) => candidate.streamId === streamId);
    if (!stream) {
      traceScreenShare("signal-ignored-stream-not-found", { streamId, peerId: fromPeerId, signalKind: signal.kind });
      return;
    }
    const receiving = state.screenShareViewingStreamId === streamId && upstream === fromPeerId;
    const forwarding = state.screenShareViewingStreamId === streamId && state.screenShareAssisting && downstream.has(fromPeerId);
    if (!receiving && !forwarding && state.screenShareActiveStreamId !== streamId) return;
    const key = peerKey(receiving ? "viewer" : forwarding ? "helper" : "owner", fromPeerId);
    if (signal.kind === "close") {
      if (receiving) failScreenSharePeer(key);
      else closeScreenSharePeer(key);
      return;
    }
    if (signal.kind === "iceCandidate") {
      if (!signal.candidate) return;
      const peer = screenSharePeers.get(key);
      const candidate: RTCIceCandidateInit = {
        candidate: signal.candidate,
        ...(signal.sdpMid !== undefined ? { sdpMid: signal.sdpMid } : {}),
        ...(signal.sdpMLineIndex !== undefined ? { sdpMLineIndex: signal.sdpMLineIndex } : {}),
      };
      if (!peer?.remoteDescription) {
        const queue = screenSharePendingIce.get(key) ?? [];
        if (queue.length < 128) screenSharePendingIce.set(key, [...queue, candidate]);
        return;
      }
      try { await peer.addIceCandidate(candidate); } catch { /* stale ICE is not fatal */ }
      return;
    }

    if (stream.source === "teamspeak" && state.screenShareViewingStreamId === streamId && fromPeerId === stream.ownerPeerId && signal.kind === "offer") {
      const peer = screenSharePeers.get(key) ?? createScreenSharePeer(streamId, fromPeerId, "viewer");
      if (!signal.sdp) return;
      armScreenSharePeerTimer(key);
      try {
        await peer.setRemoteDescription({ type: "offer", sdp: signal.sdp });
        if (!isCurrentPeer(key, peer)) return;
        await flushScreenShareCandidates(key, peer);
        if (!isCurrentPeer(key, peer)) return;
        const answer = await peer.createAnswer();
        if (!isCurrentPeer(key, peer)) return;
        await peer.setLocalDescription(answer);
        if (!isCurrentPeer(key, peer)) return;
        sendScreenShareMessage({ type: "screenShareSignal", streamId, targetPeerId: fromPeerId, signal: { kind: "answer", sdp: answer.sdp ?? "" } });
      } catch {
        if (isCurrentPeer(key, peer)) failScreenSharePeer(key, "无法回复 TeamSpeak 屏幕共享的直连请求");
      }
      return;
    }

    if (stream.source === "browser" && state.screenShareActiveStreamId === streamId
      && (fromPeerId.startsWith("ts-viewer-") || fromPeerId.startsWith("sfu-")) && signal.kind === "answer") {
      const peer = screenSharePeers.get(key);
      if (!peer || !signal.sdp) return;
      try {
        await peer.setRemoteDescription({ type: "answer", sdp: signal.sdp });
        if (!isCurrentPeer(key, peer)) return;
        refreshSenders(peer, "owner");
        await flushScreenShareCandidates(key, peer);
        if (!isCurrentPeer(key, peer)) return;
      } catch {
        if (isCurrentPeer(key, peer)) failScreenSharePeer(key, "观看端无法完成屏幕共享协商");
      }
      return;
    }

    if (stream.source === "browser" && receiving && signal.kind === "answer") {
      const peer = screenSharePeers.get(key);
      if (!peer || !signal.sdp) return;
      try {
        await peer.setRemoteDescription({ type: "answer", sdp: signal.sdp });
        if (!isCurrentPeer(key, peer)) return;
        await flushScreenShareCandidates(key, peer);
        if (!isCurrentPeer(key, peer)) return;
      } catch {
        if (isCurrentPeer(key, peer)) failScreenSharePeer(key, "观看端无法完成屏幕共享直连协商");
      }
      return;
    }

    if (forwarding || (state.screenShareActiveStreamId === streamId && stream.ownerPeerId === screenShareLocalPeerId())) {
      if (signal.kind !== "offer" || !signal.sdp) return;
      const peer = screenSharePeers.get(key) ?? createScreenSharePeer(streamId, fromPeerId, forwarding ? "helper" : "owner");
      armScreenSharePeerTimer(key);
      try {
        await peer.setRemoteDescription({ type: "offer", sdp: signal.sdp });
        if (!isCurrentPeer(key, peer)) return;
        await flushScreenShareCandidates(key, peer);
        if (!isCurrentPeer(key, peer)) return;
        const answer = await peer.createAnswer();
        if (!isCurrentPeer(key, peer)) return;
        await peer.setLocalDescription(answer);
        if (!isCurrentPeer(key, peer)) return;
        refreshSenders(peer, roleOf(key));
        sendScreenShareMessage({ type: "screenShareSignal", streamId, targetPeerId: fromPeerId, signal: { kind: "answer", sdp: answer.sdp ?? "" } });
      } catch {
        if (isCurrentPeer(key, peer)) failScreenSharePeer(key, "共享端无法完成观看者的直连协商");
      }
    }
  }

  // The owner peer id is generated by the gateway and is returned in the
  // screenShareStarted event; the active stream's owner id is therefore the
  // only stable local-owner marker available to the browser.
  function screenShareLocalPeerId(): string {
    const active = screenShareStreams.find((stream) => stream.streamId === state.screenShareActiveStreamId);
    return active?.ownerPeerId ?? "";
  }

  function onCaptureEnded(event: Event) {
    if (screenShareLocalStream?.getTracks().some(track => track === event.target)) stopScreenShare();
  }

  function releaseCapture() {
    const stream = screenShareLocalStream;
    screenShareLocalStream = null;
    for (const track of stream?.getTracks() ?? []) {
      track.removeEventListener("ended", onCaptureEnded);
      track.stop();
    }
    screenShareOutputSettings = null;
    requestedOutput = {};
    state.screenShareReduced = false;
    state.screenShareMissingAudio = false;
  }

  async function startScreenShare(audio = true, settings?: ScreenShareOutputSettings): Promise<void> {
    if (!transport.isOpen() || state.screenShareActive || state.screenShareStarting) return;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      state.screenShareError = "当前浏览器不支持屏幕共享";
      return;
    }
    state.screenShareErrorCode = "";
    state.screenShareError = "";
    const startGeneration = ++screenShareStartGeneration;
    state.screenShareStarting = true;
    screenShareStartCancelled = false;
    const requested = settings ?? { maxWidth: 1920, maxHeight: 1080, maxFrameRate: 60 };
    requestedOutput = requested;
    screenShareOutputSettings = requested;
    health.clear();
    reducing = false;
    state.screenShareReduced = false;
    state.screenShareMissingAudio = false;
    let acquiredStream: MediaStream | null = null;
    try {
      const stream = acquiredStream = await navigator.mediaDevices.getDisplayMedia(captureOptions(audio, requested));
      if (startGeneration !== screenShareStartGeneration || !state.screenShareStarting || screenShareStartCancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack) throw new Error("NO_VIDEO_TRACK");
      const audioTrack = stream.getAudioTracks()[0];
      setVideoHint(videoTrack, requested.preference);
      try {
        if (audioTrack && "contentHint" in audioTrack) audioTrack.contentHint = "music";
      } catch { /* A hint is optional even when the property exists. */ }
      screenShareLocalStream = stream;
      screenShareRequestSequence = (screenShareRequestSequence + 1) % 1_000_000;
      screenSharePendingStartId = `screen-start-${screenShareRequestSequence}`;
      for (const track of stream.getTracks()) track.addEventListener("ended", onCaptureEnded, { once: true });
      const codec = await preferredCodec(requested, videoTrack.getSettings());
      if (screenShareLocalStream !== stream || startGeneration !== screenShareStartGeneration) return;
      screenShareCodec = codec;
      state.screenShareMissingAudio = audio && !audioTrack;
      sendScreenShareMessage({ type: "screenShareStart", requestId: screenSharePendingStartId, audio: !!audioTrack,
        codec, allowGateway: state.screenShareGateway, name: "我的屏幕" });
    } catch (error: unknown) {
      if (acquiredStream !== screenShareLocalStream) acquiredStream?.getTracks().forEach(track => track.stop());
      if (startGeneration !== screenShareStartGeneration) return;
      releaseCapture();
      state.screenShareStarting = false;
      screenSharePendingStartId = "";
      screenShareStartCancelled = false;
      if (error instanceof DOMException && error.name === "NotAllowedError") state.screenShareError = "你取消了屏幕共享或浏览器未授予权限";
      else state.screenShareError = "无法开始屏幕共享，请检查浏览器权限";
    }
  }

  function stopScreenShare(): void {
    screenShareStartGeneration += 1;
    if (state.screenShareStarting) screenShareStartCancelled = true;
    const id = state.screenShareActive && state.screenShareActiveStreamId;
    closeShareDirection("owner");
    releaseCapture();
    state.screenShareStarting = false;
    screenSharePendingStartId = "";
    screenShareStartCancelled = false;
    state.screenShareActive = false;
    state.screenShareActiveStreamId = "";
    if (id) sendScreenShareMessage({ type: "screenShareStop", streamId: id });
  }

  function joinScreenShare(streamId: string): void {
    state.screenShareErrorCode = "";
    state.screenShareError = "";
    if (state.screenShareViewingStreamId === streamId || pendingView?.id === streamId) return;
    if (state.screenShareViewingStreamId || pendingView) leaveScreenShare();
    screenShareRequestSequence = (screenShareRequestSequence + 1) % 1_000_000;
    pendingView = { id: streamId, requestId: "screen-join-" + screenShareRequestSequence };
    sendScreenShareMessage({ type: "screenShareJoin", routed: true, streamId, requestId: pendingView.requestId });
  }

  function leaveScreenShare(notify = true): void {
    const streamId = state.screenShareViewingStreamId || pendingView?.id;
    pendingView = undefined;
    resetRoute();
    closeShareDirection("viewer");
    state.screenShareViewingStreamId = "";
    state.screenShareRemoteStream = null;
    if (notify && streamId) sendScreenShareMessage({ type: "screenShareLeave", streamId });
  }

  function stopScreenShareTransport(sendStop: boolean): void {
    screenShareStartGeneration += 1;
    const id = sendStop && state.screenShareActive && state.screenShareActiveStreamId;
    if (state.screenShareStarting) screenShareStartCancelled = true;
    pendingView = undefined;
    closeAllScreenSharePeers();
    releaseCapture();
    state.screenShareStarting = false;
    screenSharePendingStartId = "";
    screenShareStartCancelled = false;
    state.screenShareActive = false;
    state.screenShareActiveStreamId = "";
    resetRoute();
    state.screenShareViewingStreamId = "";
    state.screenShareRemoteStream = null;
    screenShareStreams.length = 0;
    if (id) sendScreenShareMessage({ type: "screenShareStop", streamId: id });
  }

  function upsertScreenShareStream(raw: unknown): ScreenShareStream | null {
    const stream = parseScreenShareStream(raw);
    if (!stream) return null;
    const index = screenShareStreams.findIndex((candidate) => candidate.streamId === stream.streamId);
    if (index >= 0) screenShareStreams.splice(index, 1, stream);
    else screenShareStreams.push(stream);
    return stream;
  }

  function handleMessage(msg: ServerMessage): boolean {
    switch (msg.type) {
      case "screenShareList":
        screenShareStreams.length = 0;
        if (Array.isArray(msg.streams)) for (const raw of msg.streams) upsertScreenShareStream(raw);
        break;
      case "screenShareStarted": {
        const stream = upsertScreenShareStream(msg.stream);
        if (!stream) break;
        if (msg.owner === true) {
          const requestId = typeof msg.requestId === "string" ? msg.requestId : "";
          const isCurrentStart = Boolean(screenSharePendingStartId) && requestId === screenSharePendingStartId && !screenShareStartCancelled;
          if (!isCurrentStart) {
            sendScreenShareMessage({ type: "screenShareStop", streamId: stream.streamId });
            const staleIndex = screenShareStreams.findIndex((candidate) => candidate.streamId === stream.streamId);
            if (staleIndex >= 0) screenShareStreams.splice(staleIndex, 1);
            break;
          }
          screenSharePendingStartId = "";
          state.screenShareStarting = false;
          state.screenShareActive = true;
          state.screenShareActiveStreamId = stream.streamId;
        }
        break;
      }
      case "screenShareViewerCount": {
        const stream = screenShareStreams.find((candidate) => candidate.streamId === String(msg.streamId || ""));
        if (stream) {
          if (typeof msg.viewerCount === "number") stream.viewerCount = Math.max(0, Math.floor(msg.viewerCount));
          if (Array.isArray(msg.viewers)) stream.viewers = parseScreenShareViewers(msg.viewers);
        }
        break;
      }
      case "screenShareStopped": {
        if (pendingView?.id === msg.streamId) pendingView = undefined;
        const streamId = String(msg.streamId || "");
        const index = screenShareStreams.findIndex((candidate) => candidate.streamId === streamId);
        if (index >= 0) screenShareStreams.splice(index, 1);
        if (state.screenShareActiveStreamId === streamId) {
          closeShareDirection("owner");
          state.screenShareStarting = false;
          screenSharePendingStartId = "";
          screenShareStartCancelled = false;
          state.screenShareActive = false;
          state.screenShareActiveStreamId = "";
          releaseCapture();
        }
        if (state.screenShareViewingStreamId === streamId) leaveScreenShare(false);
        break;
      }
      case "screenShareJoined": {
        if (msg.requestId?.startsWith("screen-join-") && pendingView?.requestId !== msg.requestId) break;
        if (msg.rerouted && state.screenShareViewingStreamId !== msg.stream.streamId) break;
        pendingView = undefined;
        const stream = upsertScreenShareStream(msg.stream);
        if (!stream) break;
        void startScreenShareViewer(stream, msg.upstreamPeerId);
        break;
      }
      case "screenShareViewerJoined":
        if (msg.gateway && msg.viewerPeerId.startsWith("sfu-") && state.screenShareGateway) {
          void startPublisherOffer(msg.streamId, msg.viewerPeerId);
        } else if (msg.streamId === state.screenShareViewingStreamId && state.screenShareAssisting) {
          downstream.add(msg.viewerPeerId);
        }
        break;
      case "screenShareNativeViewerJoined":
        if (typeof msg.streamId === "string" && typeof msg.viewerPeerId === "string") {
          traceScreenShare("native-viewer-joined-event", { streamId: msg.streamId, peerId: msg.viewerPeerId });
          void startPublisherOffer(msg.streamId, msg.viewerPeerId);
        } else {
          traceScreenShare("native-viewer-joined-event-invalid", {
            hasStreamId: typeof msg.streamId === "string",
            hasPeerId: typeof msg.viewerPeerId === "string",
          });
        }
        break;
      case "screenShareSignal":
        if (typeof msg.streamId === "string" && typeof msg.fromPeerId === "string" && msg.signal) {
          void handleScreenShareSignal(msg.streamId, msg.fromPeerId, msg.signal as ScreenShareSignal);
        } else {
          traceScreenShare("signal-event-invalid", {
            hasStreamId: typeof msg.streamId === "string",
            hasPeerId: typeof msg.fromPeerId === "string",
            hasSignal: Boolean(msg.signal),
          });
        }
        break;
      case "screenShareViewerLeft":
        if (msg.streamId === state.screenShareViewingStreamId && downstream.delete(msg.viewerPeerId)) closeScreenSharePeer(peerKey("helper", msg.viewerPeerId));
        if (typeof msg.viewerPeerId === "string" && msg.streamId === state.screenShareActiveStreamId) closeScreenSharePeer(peerKey("owner", msg.viewerPeerId));
        break;
      case "screenShareLeft":
        if (state.screenShareViewingStreamId === msg.streamId || pendingView?.id === msg.streamId) leaveScreenShare(false);
        break;
      case "screenShareError":
        if (msg.requestId?.startsWith("screen-join-")) {
          if (msg.requestId !== pendingView?.requestId) break;
          pendingView = undefined;
        }
        if (msg.code === "SCREEN_SHARE_ROUTE_FAILED" && state.screenShareViewingStreamId
          && msg.requestId !== "screen-route-" + state.screenShareViewingStreamId) break;
        state.screenShareErrorCode = typeof msg.code === "string" ? msg.code : "";
        state.screenShareError = String(msg.message || "屏幕共享操作失败");
        if (state.screenShareStarting && (!msg.requestId || msg.requestId === screenSharePendingStartId)) {
          state.screenShareStarting = false;
          screenSharePendingStartId = "";
          screenShareStartCancelled = false;
          releaseCapture();
          break;
        }
        if (state.screenShareViewingStreamId && !msg.requestId?.startsWith("screen-start-") && msg.code !== "SCREEN_SHARE_PEER_NOT_FOUND") {
          leaveScreenShare();
        }
        break;
      default: return false;
    }
    return true;
  }

  return {
    api: {
      get preview() { return state.screenShareActive ? screenShareLocalStream : null; },
      setScreenShareAssist,
      startScreenShare,
      updateScreenShareQuality,
      stopScreenShare,
      joinScreenShare,
      leaveScreenShare: () => leaveScreenShare(),
    },
    handleMessage,
    setIceServers(servers?: ScreenShareIceServer[], gateway = false): void {
      state.screenShareGateway = gateway;
      screenShareIceServers = normalizeScreenShareIceServers(servers);
    },
    refreshStreams(): void { sendScreenShareMessage({ type: "screenShareList" }); },
    stopTransport: stopScreenShareTransport,
  };
}

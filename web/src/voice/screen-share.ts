import { computed, reactive, ref } from "vue";
import { parseScreenShareStream, parseScreenShareViewers, type ServerMessage } from "../../../src/shared/server-messages.js";
import { normalizeScreenShareIceServers, type ScreenShareIceServer, type ScreenShareClientMessage, type ScreenShareStreamDescription as ScreenShareStream, type ScreenSharePeerSignal as ScreenShareSignal } from "../../../src/shared/screen-share.js";

const SCREEN_SHARE_NEGOTIATION_TIMEOUT_MS = 15_000;
const SCREEN_SHARE_DIAGNOSTICS_ENABLED = typeof window !== "undefined"
  && new URLSearchParams(window.location.search).get("debugScreenShare") === "1";

function traceScreenShare(event: string, details: Record<string, string | number | boolean | null> = {}): void {
  if (!SCREEN_SHARE_DIAGNOSTICS_ENABLED) return;
  console.info("[WebSpeak screen-share]", { event, ...details });
}

export interface ScreenShareOutputSettings {
  maxWidth?: number;
  maxHeight?: number;
  maxFrameRate?: number;
  maxBitrate?: number;
}

export interface ScreenShareCaptureStats {
  width: number | null;
  height: number | null;
  frameRate: number | null;
}

export interface ScreenSharePeerStats {
  peerId: string;
  role: "owner" | "viewer";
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
}

export interface ScreenShareWebRtcStats {
  updatedAt: number | null;
  capture: ScreenShareCaptureStats | null;
  peers: ScreenSharePeerStats[];
}

interface ScreenShareTransport {
  isOpen(): boolean;
  send(message: ScreenShareClientMessage): void;
}

/** Owns one session's capture tracks, peers, signaling and diagnostics. */
export function createScreenShareController(transport: ScreenShareTransport) {
  let screenShareIceServers: RTCIceServer[] = normalizeScreenShareIceServers();
  const screenShareStreams = reactive<ScreenShareStream[]>([]);
  const screenShareActive = ref(false);
  const screenShareStarting = ref(false);
  const screenShareActiveStreamId = ref("");
  const screenShareViewingStreamId = ref("");
  const screenShareViewing = computed(() => Boolean(screenShareViewingStreamId.value));
  const screenShareRemoteStream = ref<MediaStream | null>(null);
  const screenShareError = ref("");
  const screenShareErrorCode = ref("");
  const screenShareRemoteVolume = ref(1);
  let screenShareLocalStream: MediaStream | null = null;
  // These are encoder/output limits. The display track itself must keep the
  // source resolution so selecting a high-resolution desktop or game window
  // never changes that source before capture.
  let screenShareOutputSettings: ScreenShareOutputSettings | null = null;
  // The same remote client can watch us while we watch them. Keep the wire
  // peer ID unchanged and isolate all local negotiation state by direction.
  type PeerRole = "owner" | "viewer";
  type PeerKey = `${PeerRole}:${string}`;
  const peerKey = (role: PeerRole, id: string): PeerKey => `${role}:${id}`;
  const peerIdOf = (key: PeerKey) => key.slice(key.indexOf(":") + 1);
  const roleOf = (key: PeerKey): PeerRole => key.startsWith("owner:") ? "owner" : "viewer";
  const screenSharePeers = new Map<PeerKey, RTCPeerConnection>();
  const screenShareWebRtcStats = reactive<ScreenShareWebRtcStats>({ updatedAt: null, capture: null, peers: [] });
  const screenShareStatsPrevious = new Map<PeerKey, { sampledAt: number; bytes: number | null; frames: number | null }>();
  let screenShareStatsTimer: ReturnType<typeof setInterval> | null = null;
  let screenShareStatsCollecting = false;
  let screenShareStatsGeneration = 0;
  const screenSharePendingIce = new Map<PeerKey, RTCIceCandidateInit[]>();
  const screenSharePeerStreams = new Map<PeerKey, MediaStream>();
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

  async function collectScreenSharePeerStats(key: PeerKey, peer: RTCPeerConnection, role: "owner" | "viewer"): Promise<ScreenSharePeerStats | null> {
    try {
      const report = await peer.getStats();
      if (!isCurrentPeer(key, peer)) return null;
      const records = new Map<string, ScreenShareStatsRecord>();
      let mediaStats: ScreenShareStatsRecord | undefined;
      let remoteInboundStats: ScreenShareStatsRecord | undefined;
      let trackStats: ScreenShareStatsRecord | undefined;
      let candidatePairStats: ScreenShareStatsRecord | undefined;
      report.forEach((raw) => {
        const stats = screenShareStatsRecord(raw);
        const id = screenShareStatsString(stats, "id");
        if (id) records.set(id, stats);
        const type = screenShareStatsString(stats, "type");
        const kind = screenShareVideoStatsKind(stats);
        if (type === "outbound-rtp" && kind === "video" && role === "owner") mediaStats = stats;
        if (type === "inbound-rtp" && kind === "video" && role === "viewer") mediaStats = stats;
        if (type === "remote-inbound-rtp" && kind === "video" && role === "owner") remoteInboundStats = stats;
        if (type === "track" && kind === "video") trackStats = stats;
        if (type === "candidate-pair" && (stats.selected === true || stats.nominated === true || screenShareStatsString(stats, "state") === "succeeded")) candidatePairStats = stats;
      });

      const codecId = screenShareStatsString(mediaStats, "codecId");
      const codecStats = codecId ? records.get(codecId) : undefined;
      const localCandidateId = screenShareStatsString(candidatePairStats, "localCandidateId");
      const localCandidate = localCandidateId ? records.get(localCandidateId) : undefined;
      const remoteCandidateId = screenShareStatsString(candidatePairStats, "remoteCandidateId");
      const remoteCandidate = remoteCandidateId ? records.get(remoteCandidateId) : undefined;
      const remoteStats = role === "owner" ? remoteInboundStats : undefined;
      const frames = screenShareStatsNumber(mediaStats, role === "owner" ? "framesEncoded" : "framesDecoded")
        ?? screenShareStatsNumber(mediaStats, role === "owner" ? "framesSent" : "framesReceived");
      const bytes = screenShareStatsNumber(mediaStats, role === "owner" ? "bytesSent" : "bytesReceived");
      const now = performance.now();
      const previous = screenShareStatsPrevious.get(key);
      const elapsedMs = previous ? now - previous.sampledAt : 0;
      const derivedFrameRate = previous && elapsedMs >= 250 && frames !== null && previous.frames !== null
        ? Math.max(0, ((frames - previous.frames) * 1_000) / elapsedMs)
        : null;
      const derivedBitrateKbps = previous && elapsedMs >= 250 && bytes !== null && previous.bytes !== null
        ? Math.max(0, ((bytes - previous.bytes) * 8) / elapsedMs)
        : null;
      screenShareStatsPrevious.set(key, { sampledAt: now, bytes, frames });

      const packetsLost = screenShareStatsNumber(remoteStats ?? mediaStats, "packetsLost");
      const packetsTransferred = screenShareStatsNumber(mediaStats, role === "owner" ? "packetsSent" : "packetsReceived");
      const packetsTotal = packetsTransferred === null || packetsLost === null ? null : packetsTransferred + packetsLost;
      const lossPercent = packetsTotal && packetsTotal > 0 && packetsLost !== null ? (packetsLost / packetsTotal) * 100 : null;
      const currentRoundTripTime = screenShareStatsNumber(remoteStats, "roundTripTime") ?? screenShareStatsNumber(candidatePairStats, "currentRoundTripTime");
      const jitter = screenShareStatsNumber(remoteStats ?? mediaStats, "jitter");
      const directFrameRate = screenShareStatsNumber(mediaStats, "framesPerSecond") ?? screenShareStatsNumber(trackStats, "framesPerSecond");
      const directBitrateKbps = screenShareStatsNumber(mediaStats, "bitrate") !== null ? (screenShareStatsNumber(mediaStats, "bitrate") as number) / 1_000 : null;
      return {
        peerId: peerIdOf(key),
        role,
        direction: role === "owner" ? "outbound" : "inbound",
        connectionState: peer.connectionState,
        iceConnectionState: peer.iceConnectionState,
        codec: screenShareStatsString(codecStats, "mimeType"),
        candidateType: screenShareStatsString(localCandidate, "candidateType") ?? screenShareStatsString(remoteCandidate, "candidateType"),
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
      screenShareWebRtcStats.capture = screenShareStatsCapture();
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
    screenShareStatsPrevious.delete(key);
    screenSharePendingIce.delete(key);
    screenShareLoggedIcePeers.delete(key);
    screenSharePeerStreams.get(key)?.getTracks().forEach(track => track.stop());
    screenSharePeerStreams.delete(key);
    if (peer) {
      peer.onicecandidate = null;
      peer.ontrack = null;
      peer.onconnectionstatechange = null;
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
    screenShareErrorCode.value = "";
    screenShareError.value = message;
  }

  function failScreenSharePeer(key: PeerKey, message?: string): void {
    const peerId = peerIdOf(key);
    const viewingId = roleOf(key) === "viewer" ? screenShareViewingStreamId.value : "";
    if (viewingId) sendScreenShareMessage({ type: "screenShareLeave", streamId: viewingId });
    traceScreenShare("peer-failed", {
      peerId,
      streamId: viewingId || screenShareActiveStreamId.value || null,
      message: message ?? null,
    });
    closeScreenSharePeer(key);
    if (viewingId) {
      screenShareViewingStreamId.value = "";
      screenShareRemoteStream.value = null;
    }
    setScreenShareP2PError(message);
  }

  function createScreenSharePeer(streamId: string, peerId: string, role: "owner" | "viewer"): RTCPeerConnection {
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
    if (role === "owner") {
      // Match TeamSpeak's screen-share offer shape: video is MID 0,
      // audio follows it, and a publisher only sends media.
      const localTracks = [...(screenShareLocalStream?.getTracks() ?? [])];
      localTracks.sort((left, right) => left.kind === right.kind ? 0 : left.kind === "video" ? -1 : 1);
      for (const track of localTracks) {
        const sender = peer.addTrack(track, screenShareLocalStream!);
        const transceiver = peer.getTransceivers().find((candidate) => candidate.sender === sender);
        if (transceiver) transceiver.direction = "sendonly";
        if (track.kind === "video") void configureScreenShareVideoSender(sender, track);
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
    preferScreenShareCodecs(peer, role === "owner" && peerId.startsWith("ts-viewer-"));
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
      clearScreenSharePeerTimer(key);
      const remote = event.streams[0] ?? screenSharePeerStreams.get(key) ?? new MediaStream();
      if (!event.streams[0]) remote.addTrack(event.track);
      screenSharePeerStreams.set(key, remote);
      screenShareRemoteStream.value = remote;
    };
    peer.onconnectionstatechange = () => {
      if (!isCurrentPeer(key, peer)) return;
      traceScreenShare("connection-state", { streamId, peerId, role, state: peer.connectionState });
      // `completed` belongs to RTCIceConnectionState, not the aggregate
      // RTCPeerConnection.connectionState. Treating it as a connection state
      // both trips the type checker and can hide the actual failed/closed
      // transitions we need to handle here.
      if (peer.connectionState === "connected") {
        clearScreenSharePeerTimer(key);
      } else if (peer.connectionState === "failed") {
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

  async function configureScreenShareVideoSender(sender: RTCRtpSender, track: MediaStreamTrack): Promise<void> {
    if (!sender.setParameters || track.kind !== "video") return;
    try {
      const settings = track.getSettings();
      const requested = screenShareOutputSettings;
      const sourceWidth = typeof settings.width === "number" && settings.width > 0 ? settings.width : null;
      const sourceHeight = typeof settings.height === "number" && settings.height > 0 ? settings.height : null;
      const targetWidth = requested?.maxWidth ?? sourceWidth;
      const targetHeight = requested?.maxHeight ?? sourceHeight;
      const scaleResolutionDownBy = sourceWidth && sourceHeight && targetWidth && targetHeight
        ? Math.max(1, sourceWidth / targetWidth, sourceHeight / targetHeight)
        : 1;
      const sourceFrameRate = typeof settings.frameRate === "number" && settings.frameRate > 0 ? settings.frameRate : null;
      const targetFrameRate = requested?.maxFrameRate
        ? Math.max(1, Math.min(requested.maxFrameRate, sourceFrameRate ?? requested.maxFrameRate))
        : sourceFrameRate;
      const parameters = sender.getParameters();
      const encodings = parameters.encodings?.length ? parameters.encodings : [{}];
      const firstEncoding = { ...encodings[0] };
      if (scaleResolutionDownBy > 1.01) firstEncoding.scaleResolutionDownBy = scaleResolutionDownBy;
      if (targetFrameRate) firstEncoding.maxFramerate = targetFrameRate;
      // Give the encoder a generous bitrate budget for screen content so the
      // congestion controller does not squeeze it down to a blurry trickle on
      // relayed (TURN) links. By default the budget scales with the target
      // output height (1080p -> 8 Mbps, 720p -> 5 Mbps, 480p -> 3 Mbps,
      // 360p -> 1.5 Mbps); a user-provided maxBitrate always wins so viewers
      // can trade quality against network headroom manually.
      const outputHeight = targetHeight ?? sourceHeight;
      const userBitrate = typeof requested?.maxBitrate === "number" && requested.maxBitrate > 0 ? requested.maxBitrate : null;
      const maxBitrate = userBitrate ?? (
        outputHeight && outputHeight > 0
          ? outputHeight >= 1080
            ? 8_000_000
            : outputHeight >= 720
              ? 5_000_000
              : outputHeight >= 480
                ? 3_000_000
                : 1_500_000
          : 8_000_000
      );
      firstEncoding.maxBitrate = maxBitrate;
      parameters.encodings = [firstEncoding, ...encodings.slice(1)];
      // Prefer keeping resolution/detail crisp under pressure and let the
      // encoder drop frame rate instead; screen share quality is judged by
      // readability of the shared content.
      parameters.degradationPreference = "maintain-resolution";
      await sender.setParameters(parameters);
    } catch {
      // Older browsers may reject one of the optional sender parameters. The
      // track remains usable and the diagnostics panel still exposes the real
      // negotiated frame rate and dimensions.
    }
  }

  function preferScreenShareCodecs(peer: RTCPeerConnection, preferNativeCompatibility = false): void {
    const transceiver = peer.getTransceivers().find((candidate) => candidate.sender.track?.kind === "video" || candidate.receiver.track?.kind === "video");
    const capabilities = typeof RTCRtpSender !== "undefined" ? RTCRtpSender.getCapabilities?.("video") : null;
    if (!transceiver?.setCodecPreferences || !capabilities?.codecs?.length) return;
    // Prefer H.264/AV1 for browser peers. TeamSpeak's native receiver logs
    // show that its decoder rejects the browser H.264 profile, so put VP8
    // first when the viewer is a native TeamSpeak client.
    const codecOrder = preferNativeCompatibility
      ? ["video/vp8", "video/h264", "video/av1"]
      : ["video/h264", "video/av1", "video/vp8"];
    const preferred = codecOrder.flatMap((mimeType) =>
      capabilities.codecs.filter((codec) => codec.mimeType.toLowerCase() === mimeType),
    );
    if (!preferred.length) return;
    const remaining = capabilities.codecs.filter((codec) => !preferred.includes(codec));
    try { transceiver.setCodecPreferences([...preferred, ...remaining]); } catch { /* older browsers may reject codec preference changes */ }
  }

  async function flushScreenShareCandidates(key: PeerKey, peer: RTCPeerConnection): Promise<void> {
    const pending = screenSharePendingIce.get(key) ?? [];
    screenSharePendingIce.delete(key);
    for (const candidate of pending) {
      if (!isCurrentPeer(key, peer)) return;
      try { await peer.addIceCandidate(candidate); } catch { /* an obsolete candidate can be ignored */ }
    }
  }

  async function startScreenShareViewer(stream: ScreenShareStream): Promise<void> {
    closeShareDirection("viewer");
    const key = peerKey("viewer", stream.ownerPeerId);
    screenShareRemoteStream.value = null;
    screenShareViewingStreamId.value = stream.streamId;
    screenShareErrorCode.value = "";
    screenShareError.value = "";
    const peer = createScreenSharePeer(stream.streamId, stream.ownerPeerId, "viewer");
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
        targetPeerId: stream.ownerPeerId,
        signal: { kind: "offer", sdp: peer.localDescription?.sdp ?? offer.sdp ?? "" },
      });
    } catch {
      if (isCurrentPeer(key, peer)) failScreenSharePeer(key, "无法创建屏幕共享直连请求，请重试");
    }
  }

  async function startNativeScreenShareViewer(streamId: string, peerId: string): Promise<void> {
    const stream = screenShareStreams.find((candidate) => candidate.streamId === streamId);
    if (!stream || stream.source !== "browser" || screenShareActiveStreamId.value !== streamId || stream.ownerPeerId !== screenShareLocalPeerId()) {
      traceScreenShare("native-viewer-request-ignored", {
        streamId,
        peerId,
        streamFound: Boolean(stream),
        streamSource: stream?.source ?? null,
        activeStreamMatches: screenShareActiveStreamId.value === streamId,
        ownerMatchesLocalPeer: stream?.ownerPeerId === screenShareLocalPeerId(),
      });
      return;
    }
    traceScreenShare("native-viewer-request-accepted", { streamId, peerId });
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
      traceScreenShare("native-viewer-offer-ready", {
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
      traceScreenShare("native-viewer-offer-failed", { streamId, peerId, errorName: error instanceof Error ? error.name : "unknown" });
      if (isCurrentPeer(key, peer)) failScreenSharePeer(key, "无法为 TeamSpeak 观看端创建屏幕共享直连");
    }
  }

  async function handleScreenShareSignal(streamId: string, fromPeerId: string, signal: ScreenShareSignal): Promise<void> {
    traceScreenShare("signal-received", { streamId, peerId: fromPeerId, signalKind: signal.kind });
    const stream = screenShareStreams.find((candidate) => candidate.streamId === streamId);
    if (!stream) {
      traceScreenShare("signal-ignored-stream-not-found", { streamId, peerId: fromPeerId, signalKind: signal.kind });
      return;
    }
    const receiving = screenShareViewingStreamId.value === streamId && stream.ownerPeerId === fromPeerId;
    if (!receiving && screenShareActiveStreamId.value !== streamId) return;
    const key = peerKey(receiving ? "viewer" : "owner", fromPeerId);
    if (signal.kind === "close") {
      closeScreenSharePeer(key);
      if (screenShareViewingStreamId.value === streamId) {
        screenShareViewingStreamId.value = "";
        screenShareRemoteStream.value = null;
      }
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
        screenSharePendingIce.set(key, [...(screenSharePendingIce.get(key) ?? []), candidate]);
        return;
      }
      try { await peer.addIceCandidate(candidate); } catch { /* stale ICE is not fatal */ }
      return;
    }

    if (stream.source === "teamspeak" && screenShareViewingStreamId.value === streamId && fromPeerId === stream.ownerPeerId && signal.kind === "offer") {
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

    if (stream.source === "browser" && screenShareActiveStreamId.value === streamId && stream.ownerPeerId === screenShareLocalPeerId() && fromPeerId.startsWith("ts-viewer-") && signal.kind === "answer") {
      const peer = screenSharePeers.get(key);
      if (!peer || !signal.sdp) return;
      try {
        await peer.setRemoteDescription({ type: "answer", sdp: signal.sdp });
        if (!isCurrentPeer(key, peer)) return;
        await flushScreenShareCandidates(key, peer);
        if (!isCurrentPeer(key, peer)) return;
      } catch {
        if (isCurrentPeer(key, peer)) failScreenSharePeer(key, "TeamSpeak 观看端无法完成屏幕共享直连协商");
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

    if (screenShareActiveStreamId.value === streamId && stream.ownerPeerId === screenShareLocalPeerId()) {
      const peer = screenSharePeers.get(key) ?? createScreenSharePeer(streamId, fromPeerId, "owner");
      if (signal.kind !== "offer" || !signal.sdp) return;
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
        if (isCurrentPeer(key, peer)) failScreenSharePeer(key, "共享端无法完成观看者的直连协商");
      }
    }
  }

  // The owner peer id is generated by the gateway and is returned in the
  // screenShareStarted event; the active stream's owner id is therefore the
  // only stable local-owner marker available to the browser.
  function screenShareLocalPeerId(): string {
    const active = screenShareStreams.find((stream) => stream.streamId === screenShareActiveStreamId.value);
    return active?.ownerPeerId ?? "";
  }

  async function startScreenShare(audio = true, settings?: ScreenShareOutputSettings): Promise<void> {
    if (!transport.isOpen() || screenShareActive.value || screenShareStarting.value) return;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      screenShareError.value = "当前浏览器不支持屏幕共享";
      return;
    }
    screenShareErrorCode.value = "";
    screenShareError.value = "";
    const startGeneration = ++screenShareStartGeneration;
    screenShareStarting.value = true;
    screenShareStartCancelled = false;
    screenShareOutputSettings = settings ?? null;
    let acquiredStream: MediaStream | null = null;
    try {
      const stream = acquiredStream = await navigator.mediaDevices.getDisplayMedia({
        // Capture the selected surface at its native browser-provided size.
        // Output resolution/FPS are applied later on each RTCRtpSender so the
        // user's desktop or application window is never resized or sampled at
        // the output limit.
        video: true,
        audio,
        // These are preferences: when the selected surface is a window, ask
        // for that window's audio; when it is a monitor, allow system audio.
        // The browser/OS may still return no audio or ignore the preference.
        systemAudio: "include",
        windowAudio: "window",
        selfBrowserSurface: "exclude",
      } as unknown as DisplayMediaStreamOptions);
      if (startGeneration !== screenShareStartGeneration || !screenShareStarting.value || screenShareStartCancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack) throw new Error("NO_VIDEO_TRACK");
      const displaySurface = videoTrack.getSettings().displaySurface;
      if ("contentHint" in videoTrack) videoTrack.contentHint = displaySurface === "browser" ? "detail" : "motion";
      screenShareLocalStream = stream;
      screenShareRequestSequence = (screenShareRequestSequence + 1) % 1_000_000;
      screenSharePendingStartId = `screen-start-${screenShareRequestSequence}`;
      for (const track of stream.getTracks()) track.addEventListener("ended", () => {
        if (screenShareLocalStream === stream) stopScreenShare();
      }, { once: true });
      sendScreenShareMessage({ type: "screenShareStart", requestId: screenSharePendingStartId, audio: stream.getAudioTracks().length > 0, name: "我的屏幕" });
    } catch (error: unknown) {
      acquiredStream?.getTracks().forEach(track => track.stop());
      if (startGeneration !== screenShareStartGeneration) return;
      screenShareLocalStream = null;
      screenShareOutputSettings = null;
      screenShareStarting.value = false;
      screenSharePendingStartId = "";
      screenShareStartCancelled = false;
      if (error instanceof DOMException && error.name === "NotAllowedError") screenShareError.value = "你取消了屏幕共享或浏览器未授予权限";
      else screenShareError.value = "无法开始屏幕共享，请检查浏览器权限";
    }
  }

  function stopScreenShare(): void {
    screenShareStartGeneration += 1;
    if (screenShareStarting.value) screenShareStartCancelled = true;
    if (screenShareActive.value && screenShareActiveStreamId.value) sendScreenShareMessage({ type: "screenShareStop", streamId: screenShareActiveStreamId.value });
    closeShareDirection("owner");
    screenShareLocalStream?.getTracks().forEach((track) => track.stop());
    screenShareLocalStream = null;
    screenShareOutputSettings = null;
    screenShareStarting.value = false;
    screenSharePendingStartId = "";
    screenShareStartCancelled = false;
    screenShareActive.value = false;
    screenShareActiveStreamId.value = "";
  }

  function joinScreenShare(streamId: string): void {
    screenShareErrorCode.value = "";
    screenShareError.value = "";
    if (screenShareViewingStreamId.value && screenShareViewingStreamId.value !== streamId) leaveScreenShare();
    screenShareRequestSequence = (screenShareRequestSequence + 1) % 1_000_000;
    sendScreenShareMessage({ type: "screenShareJoin", streamId, requestId: `screen-join-${screenShareRequestSequence}` });
  }

  function leaveScreenShare(): void {
    if (screenShareViewingStreamId.value) sendScreenShareMessage({ type: "screenShareLeave", streamId: screenShareViewingStreamId.value });
    closeShareDirection("viewer");
    screenShareViewingStreamId.value = "";
    screenShareRemoteStream.value = null;
  }

  function stopScreenShareTransport(sendStop: boolean): void {
    screenShareStartGeneration += 1;
    if (sendStop && screenShareActive.value && screenShareActiveStreamId.value) sendScreenShareMessage({ type: "screenShareStop", streamId: screenShareActiveStreamId.value });
    if (screenShareStarting.value) screenShareStartCancelled = true;
    closeAllScreenSharePeers();
    screenShareLocalStream?.getTracks().forEach((track) => track.stop());
    screenShareLocalStream = null;
    screenShareOutputSettings = null;
    screenShareStarting.value = false;
    screenSharePendingStartId = "";
    screenShareStartCancelled = false;
    screenShareActive.value = false;
    screenShareActiveStreamId.value = "";
    screenShareViewingStreamId.value = "";
    screenShareRemoteStream.value = null;
    screenShareStreams.length = 0;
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
          screenShareStarting.value = false;
          screenShareActive.value = true;
          screenShareActiveStreamId.value = stream.streamId;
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
        const streamId = String(msg.streamId || "");
        const index = screenShareStreams.findIndex((candidate) => candidate.streamId === streamId);
        if (index >= 0) screenShareStreams.splice(index, 1);
        if (screenShareActiveStreamId.value === streamId) {
          closeShareDirection("owner");
          screenShareStarting.value = false;
          screenSharePendingStartId = "";
          screenShareStartCancelled = false;
          screenShareActive.value = false;
          screenShareActiveStreamId.value = "";
          screenShareLocalStream?.getTracks().forEach((track) => track.stop());
          screenShareLocalStream = null;
          screenShareOutputSettings = null;
        }
        if (screenShareViewingStreamId.value === streamId) {
          closeShareDirection("viewer");
          screenShareViewingStreamId.value = "";
          screenShareRemoteStream.value = null;
        }
        break;
      }
      case "screenShareJoined": {
        const stream = upsertScreenShareStream(msg.stream);
        if (!stream) break;
        void startScreenShareViewer(stream);
        break;
      }
      case "screenShareNativeViewerJoined":
        if (typeof msg.streamId === "string" && typeof msg.viewerPeerId === "string") {
          traceScreenShare("native-viewer-joined-event", { streamId: msg.streamId, peerId: msg.viewerPeerId });
          void startNativeScreenShareViewer(msg.streamId, msg.viewerPeerId);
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
        if (typeof msg.viewerPeerId === "string" && msg.streamId === screenShareActiveStreamId.value) closeScreenSharePeer(peerKey("owner", msg.viewerPeerId));
        break;
      case "screenShareLeft":
        if (screenShareViewingStreamId.value === String(msg.streamId || "")) leaveScreenShare();
        break;
      case "screenShareError":
        screenShareErrorCode.value = typeof msg.code === "string" ? msg.code : "";
        screenShareError.value = String(msg.message || "屏幕共享操作失败");
        if (screenShareStarting.value && (!msg.requestId || msg.requestId === screenSharePendingStartId)) {
          screenShareStarting.value = false;
          screenSharePendingStartId = "";
          screenShareStartCancelled = false;
          screenShareLocalStream?.getTracks().forEach((track) => track.stop());
          screenShareLocalStream = null;
          screenShareOutputSettings = null;
          break;
        }
        if (screenShareViewing.value && !msg.requestId?.startsWith("screen-start-") && msg.code !== "SCREEN_SHARE_PEER_NOT_FOUND") {
          if (screenShareViewingStreamId.value) sendScreenShareMessage({ type: "screenShareLeave", streamId: screenShareViewingStreamId.value });
          closeShareDirection("viewer");
          screenShareViewingStreamId.value = "";
          screenShareRemoteStream.value = null;
        }
        break;
      default: return false;
    }
    return true;
  }

  return {
    api: {
      screenShareStreams,
      screenShareActive,
      screenSharePreview: computed(() => screenShareActive.value ? screenShareLocalStream : null),
      screenShareStarting,
      screenShareActiveStreamId,
      screenShareViewing,
      screenShareViewingStreamId,
      screenShareRemoteStream,
      screenShareError,
      screenShareErrorCode,
      screenShareRemoteVolume,
      screenShareWebRtcStats,
      startScreenShare,
      stopScreenShare,
      joinScreenShare,
      leaveScreenShare,
    },
    handleMessage,
    setIceServers(servers?: ScreenShareIceServer[]): void {
      screenShareIceServers = normalizeScreenShareIceServers(servers);
    },
    refreshStreams(): void { sendScreenShareMessage({ type: "screenShareList" }); },
    stopTransport: stopScreenShareTransport,
  };
}

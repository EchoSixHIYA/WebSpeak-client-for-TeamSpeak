import { SessionAudioTransport } from "./session-audio.js";
import { CompatDownlinkTicketStore, CompatDownlinkTicketRateLimitError } from "./compat-downlink.js";
import { SessionEventCoordinator, type SessionDirectoryState } from "./session-events.js";
import { ScreenShareCoordinator } from "./screen-share-coordinator.js";
import { handleCommand } from "./voice-commands.js";
import { createAudioFlowStats, snapshotAudioStats, type AudioFlowStats } from "./audio-stats.js";
export type { AudioFlowStats } from "./audio-stats.js";
import type { ServerMessage } from "../shared/server-messages.js";
import { parseWebRtcClientMessage } from "../shared/webrtc.js";
import { ScreenShareSfu } from "./screen-share-sfu.js";
import { WEBRTC_UDP_PORT_RANGE, resolveVoiceMediaAddresses } from "./webrtc-config.js";
import type { ServerEvent as SharedServerEvent } from "../shared/voice-models.js";
import { WebSocketServer, WebSocket } from "ws";
import type { IncomingMessage, Server } from "node:http";
import { randomUUID, randomBytes } from "node:crypto";
import { BlockList, isIP, SocketAddress } from "node:net";
import { parseIdentity } from "@honeybbq/teamspeak/client";
import { TSClient, type TSClientOptions } from "./ts-client.js";
import type { Logger as LoggerType } from "../logger.js";
import { clientConnectionFailureCode, describeTeamSpeakError, normalizeTeamSpeakError } from "../errors.js";
import { formatTeamSpeakTarget, teamSpeakTargetKey, type TeamSpeakTarget } from "../domain/teamspeak-target.js";
import { JoinTicketStore, type JoinTicketPayload } from "./join-ticket.js";
import { IdentityLeaseStore } from "./identity-lease.js";
import { SessionManager, type ManagedSession, type SessionTeardownReason } from "./session-manager.js";
import { parseClientCommand } from "./voice-protocol.js";
import { isRecoverable, reconnectDelayMs, reconnectWindowOpen } from "./reconnect-policy.js";
import { WebRtcAudioSession, type WebRtcAudioOptions, type WebRtcAudioSessionOptions, type WebRtcSessionDescription } from "./webrtc-audio.js";
import type { AccelerationRelayOptions, ConfiguredAccelerationRelay } from "./acceleration-relay.js";
import { parseScreenShareMessage, type ScreenShareIceServer } from "./screen-share.js";
import { OpusEncoder } from "./opus-codec.js";
import { avatarDataUrl } from "./directory-view.js";
import type { PluginParticipant } from "../shared/plugins.js";
import {
  hasVoiceTurnServer,
  normalizeVoiceIceServers,
  normalizeVoiceIceTransportPolicy,
  type VoiceIceServer,
  type VoiceIceTransportPolicy,
} from "../shared/voice-ice.js";
import { resolveScreenShareIceServers, resolveVoiceIceServers, type VoiceIceConfig } from "./voice-ice-config.js";
import { resolveVoiceProfile, type VoiceProfile } from "../shared/voice-profile.js";
import { resolveVoiceIngressPolicy } from "../shared/voice-ingress.js";

const HEARTBEAT_INTERVAL_MS = 30_000;
const MAX_MISSED_HEARTBEATS = 2;
/**
 * Recent media or application traffic proves the transport is alive even when
 * a protocol-level pong is not observed. A stale uplink still reaps a genuinely
 * dead session. 15 s leaves room for one ICE rebind, an encoder stall or a
 * sparse-RTP silence stretch without reaping a call that can still be heard.
 */
export const HEARTBEAT_UPLINK_GRACE_MS = 15_000;
/**
 * A positive value no longer caps how long the grace can last: a session with
 * recent uplink stays in grace indefinitely. Setting it to 0 disables the
 * grace entirely and restores the old two-missed-pings teardown.
 */
export const MAX_HEARTBEAT_GRACE_MS = 180_000;
const MAX_LOGGED_WEBSOCKET_CLOSE_REASON_LENGTH = 160;

export type HeartbeatOutcome =
  | { timedOut: false; action: "retry" }
  | {
    timedOut: true;
    action: "grace" | "reap";
    graceStartedAt: number;
    graceMs: number;
    graceExpired: boolean;
    uplinkActive: boolean;
  };

/**
 * Pure heartbeat decision, so the grace policy can be exercised with explicit
 * limits instead of the module constants. `missedHeartbeats` is the count
 * including the tick being evaluated.
 *
 * - `retry`: the miss budget is not exhausted yet.
 * - `grace`: a protocol timeout, but media uplink is recent, so the session
 *   keeps the benefit of the doubt for as long as the uplink stays recent.
 * - `reap`: tear the session down; either the uplink stopped or the grace is
 *   disabled entirely with maxGraceMs <= 0.
 */
export function decideHeartbeatOutcome(
  input: { now: number; missedHeartbeats: number; graceStartedAt: number | null; uplinkAgeMs: number | null },
  limits: { uplinkGraceMs?: number; maxGraceMs?: number } = {},
): HeartbeatOutcome {
  if (input.missedHeartbeats < MAX_MISSED_HEARTBEATS) return { timedOut: false, action: "retry" };
  const graceStartedAt = input.graceStartedAt ?? input.now;
  const maxGraceMs = limits.maxGraceMs ?? MAX_HEARTBEAT_GRACE_MS;
  const uplinkGraceMs = limits.uplinkGraceMs ?? HEARTBEAT_UPLINK_GRACE_MS;
  const graceMs = Math.max(0, input.now - graceStartedAt);
  const graceExpired = maxGraceMs <= 0;
  const uplinkActive = input.uplinkAgeMs !== null && input.uplinkAgeMs <= uplinkGraceMs;
  return {
    timedOut: true,
    action: uplinkActive && !graceExpired ? "grace" : "reap",
    graceStartedAt,
    graceMs,
    graceExpired,
    uplinkActive,
  };
}

/**
 * Which transport carried the most recent uplink frame. A session can keep
 * WebRTC negotiated while falling back to compatibility PCM, so the presence
 * of a peer is not enough to name the transport.
 */
export function describeUplinkTransport(
  hasWebRtc: boolean,
  ingressLastAt: number | null,
  webrtcIngressRtpLastAt: number | null,
): "webrtc" | "websocket" {
  if (ingressLastAt === null && webrtcIngressRtpLastAt === null) return hasWebRtc ? "webrtc" : "websocket";
  if (webrtcIngressRtpLastAt === null) return "websocket";
  if (ingressLastAt === null) return "webrtc";
  return webrtcIngressRtpLastAt >= ingressLastAt ? "webrtc" : "websocket";
}
/** Set when a reverse proxy strips Cloudflare headers but CFT is still the ingress. */
const ASSUME_CLOUDFLARE = process.env.WEBSPEAK_ASSUME_CLOUDFLARE === "1";

function sanitizeWebSocketCloseReason(reason: Buffer): string {
  return reason.toString("utf8")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_LOGGED_WEBSOCKET_CLOSE_REASON_LENGTH);
}

function publicFailureDetail(error: ReturnType<typeof normalizeTeamSpeakError>): string | undefined {
  const serverMessage = error.diagnostics.serverMessage?.trim();
  const serverId = error.diagnostics.id?.trim();
  const detail = [serverMessage, serverId ? `server error id=${serverId}` : ""].filter(Boolean).join("; ");
  const safe = detail.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
  return safe || undefined;
}

export interface VoiceBridgeOptions {
  createWorkspaceInvite?: (credentials: import("./workspace-invites.js").WorkspaceInviteCredentials, minutes: number) => { token: string; expiresAt: number };
  pluginRuntimeEnabled?: boolean;
  joinTickets: JoinTicketStore;
  webRtc?: WebRtcAudioOptions | (() => WebRtcAudioOptions);
  /** TURN / ICE deployment configuration; resolved for each new connection. */
  voiceIce?: VoiceIceConfig | (() => VoiceIceConfig);
  screenShareIceServers?: ScreenShareIceServer[] | (() => ScreenShareIceServer[] | undefined);
  acceleration?: ConfiguredAccelerationRelay[] | (() => ConfiguredAccelerationRelay[]);
  accelerationName?: string | (() => string | undefined);
  // Addresses whose forwarding headers may be believed. Unset means loopback
  // only, which covers a reverse proxy on the same host (including the
  // published host-network container).
  trustedProxies?: readonly string[];
}

interface VoiceBridgeDependencies {
  createTeamSpeakClient?(options: TSClientOptions, logger: LoggerType): TSClient;
  createEncoder?(): Pick<OpusEncoder, "encode" | "dispose">;
}

export interface AdminSessionSummary {
  id: string;
  nickname: string;
  target: string;
  state: string;
  createdAt: string;
  ageSeconds: number;
  tsClientId: number | null;
  channelId: string | null;
  memberCount: number;
  audio: AudioFlowStats;
}

type ServerEvent = SharedServerEvent & { kind: "joined" | "left" | "moved" | "poke" | "connection" | "channelEnter" | "channelExit" };

interface WebClientEntry extends SessionDirectoryState {
  rememberChannelPassword?: (id: string, password: string) => void;
  id: string;
  session: ManagedSession;
  tsClient: TSClient;
  ws: WebSocket;
  nickname: string;
  rememberIdentity: boolean;
  clientIp: string;
  target: TeamSpeakTarget;
  accelerationRelay?: { name: string; target: string };
  acceleration?: AccelerationRelayOptions;
  identityLeaseKey?: string;
  webrtcPublicHost?: string;
  voiceProfile: VoiceProfile;
  voiceIceServers: VoiceIceServer[];
  voiceIceTransportPolicy: VoiceIceTransportPolicy;
  voiceIceGatewayTransportPolicy: VoiceIceTransportPolicy;
  events: SessionEventCoordinator | null;
  eventLog: ServerEvent[];
  audioTransport: SessionAudioTransport | null;
  audioDownlinkVersion: 2 | 3 | 4 | 5;
  isAlive: boolean;
  lastPongAt: number;
  missedHeartbeats: number;
  lastClientActivityAt: number | null;
  clientVisibility: string | null;
  heartbeatGraceStartedAt: number | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  audio: AudioFlowStats;
  webrtc: WebRtcAudioSession | null;
  webrtcGeneration: number;
  lastLatencyProbeAt: number;
  lastAudioStatsProbeAt: number;
  connectionFailureCode?: string;
  screenPeerId: string;
  pluginSession?: string;
}

export class VoiceBridge {
  private readonly sessionManager = new SessionManager();
  private readonly entries = new Map<string, WebClientEntry>();
  private readonly screenShares: ScreenShareCoordinator;
  private readonly identityLeases = new IdentityLeaseStore();
  private wss: WebSocketServer | null = null;
  private compatWss: WebSocketServer | null = null;
  private upgradeServer: Server | null = null;
  private upgradeHandler: ((request: IncomingMessage, socket: import("node:stream").Duplex, head: Buffer) => void) | null = null;
  private readonly compatDownlinkTickets = new CompatDownlinkTicketStore();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private logger: LoggerType;
  private readonly trustedProxies: BlockList;

  constructor(
    private options: VoiceBridgeOptions,
    logger: LoggerType,
    private readonly createWebRtcSession: (options: WebRtcAudioSessionOptions) => WebRtcAudioSession = options => new WebRtcAudioSession(options),
    private readonly dependencies: VoiceBridgeDependencies = {},
  ) {
    this.logger = logger.child({ component: "voice-bridge" });
    this.trustedProxies = createTrustedProxies(options.trustedProxies);
    this.screenShares = new ScreenShareCoordinator(this.entries, (entryId, message) => {
      const entry = this.entries.get(entryId);
      if (entry?.ws.readyState === WebSocket.OPEN) {
        try {
          entry.ws.send(JSON.stringify(message));
          return true;
        } catch (error: unknown) {
          this.logger.warn({
            entryId,
            messageType: message.type,
            errorName: error instanceof Error ? error.name : "unknown",
          }, "Could not send screen-share message to browser");
          return false;
        }
      }
      if (message.type === "screenShareNativeViewerJoined" || (message.type === "screenShareSignal" && message.signal.kind !== "iceCandidate")) {
        this.logger.info({ entryId, messageType: message.type, readyState: entry?.ws.readyState ?? null }, "Dropped screen-share message because browser WebSocket is unavailable");
      }
      return false;
    }, this.logger, (owner, audio, send, failed) => {
      const config = this.getWebRtcOptions();
      const publisher = this.entries.get(owner);
      if (!publisher || !config?.enabled || !this.screenGatewayAvailable(publisher, config)) return;
      return new ScreenShareSfu(owner, audio, async id => {
        const entry = this.entries.get(id);
        if (!entry) throw new Error("Screen participant disconnected");
        const iceServers = config.iceServers?.length ? config.iceServers : entry.voiceIceServers;
        const addresses = await resolveVoiceMediaAddresses(config.publicHost || entry.webrtcPublicHost, config.ipv6Enabled === true);
        return {
          iceServers, iceTransportPolicy: config.iceTransportPolicy ?? entry.voiceIceGatewayTransportPolicy,
          icePortRange: [...(config.udpPortRange ?? WEBRTC_UDP_PORT_RANGE)] as [number, number],
          iceAdditionalHostAddresses: addresses, iceUseIpv6: config.ipv6Enabled === true, iceUseTcp: false,
        };
      }, send, failed);
    });
  }

  attach(server: Server): void {
    // Avatar data is delivered as a data URL in a memberAvatar message. Keep
    // the frame limit above the encoded avatar ceiling with room for JSON.
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
    // Dedicated compatibility-mode voice downlink. It is opened only after a
    // browser negotiating downlink v4 receives a one-time ticket over the
    // control socket; WebRTC sessions never use it.
    this.compatWss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 });
    const upgradeHandler = (request: IncomingMessage, socket: import("node:stream").Duplex, head: Buffer) => {
      let pathname = "";
      try {
        pathname = new URL(request.url ?? "/", "http://localhost").pathname;
      } catch {
        socket.destroy();
        return;
      }
      if (pathname === "/ws/voice") {
        this.wss?.handleUpgrade(request, socket, head, ws => this.wss?.emit("connection", ws, request));
      } else if (pathname === "/ws/compat-audio") {
        this.compatWss?.handleUpgrade(request, socket, head, ws => this.compatWss?.emit("connection", ws, request));
      } else {
        socket.destroy();
      }
    };
    this.upgradeServer = server;
    this.upgradeHandler = upgradeHandler;
    server.on("upgrade", upgradeHandler);
    this.compatWss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const issued = this.compatDownlinkTickets.consume(url.searchParams.get("ticket") ?? "");
      const entry = issued ? this.entries.get(issued.entryId) : undefined;
      if (!issued || !entry) {
        ws.close(4001, "Compat downlink ticket required");
        return;
      }
      if (entry.voiceProfile !== "adaptive" || (entry.audioDownlinkVersion !== 4 && entry.audioDownlinkVersion !== 5) || !entry.audioTransport) {
        ws.close(4003, "Compat downlink unavailable");
        return;
      }
      if (entry.ws.readyState !== WebSocket.OPEN
        || entry.session.state === "disconnecting" || entry.session.state === "idle" || entry.session.state === "failed") {
        ws.close(4004, "Compat downlink unavailable");
        return;
      }
      if (entry.webrtc?.isConnected) {
        ws.close(4009, "WEBRTC_ACTIVE");
        return;
      }
      if (!entry.audioTransport.attachCompatDownlink(ws)) {
        ws.close(4004, "Compat downlink unavailable");
        return;
      }
      const detach = () => { entry.audioTransport?.detachCompatDownlink(ws); };
      ws.on("close", detach);
      ws.on("error", detach);
      // Uplink still uses the control socket; text pings only keep proxies from
      // reaping an otherwise idle downlink socket.
      ws.on("message", (data, isBinary) => {
        if (isBinary || ws.readyState !== WebSocket.OPEN) return;
        if (data.toString().length > 64) return;
        try {
          const message = JSON.parse(data.toString()) as { type?: unknown };
          if (message?.type === "ping") ws.send(JSON.stringify({ type: "pong" }));
        } catch { /* ignore non-control payloads */ }
      });
    });
    this.startHeartbeat();

    this.wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const connection = this.resolveConnection(url);
      if (!connection) {
        ws.close(4001, "Join ticket required");
        return;
      }

      const { target, serverPassword, nickname } = connection;
      const channelName = connection.channel;
      const channelPasswords = new Map<string, string>();
      let lastInviteAt = 0;
      const acceleration = connection.accelerated ? this.getAccelerationOptions(connection.accelerationRelayId) : undefined;
      if (connection.accelerated && !acceleration) {
        ws.close(4006, "ACCELERATION_UNAVAILABLE");
        return;
      }
      const voiceIce = this.getVoiceIceConfig();
      // Cloudflare Tunnel forwards the public hostname in `Host`, but that
      // hostname points at Cloudflare's edge, not at this origin's UDP ports.
      // Explicit ingress configuration decides whether Cloudflare headers count
      // and whether Host/Origin may supply the media address.
      const configuredIngressMode = voiceIce?.ingressMode
        ?? ((voiceIce?.assumeCloudflare ?? ASSUME_CLOUDFLARE) ? "cloudflare-tunnel" : "auto");
      const ingressPolicy = resolveVoiceIngressPolicy(
        configuredIngressMode,
        isCloudflareRequest(req, this.trustedProxies),
      );
      const cloudflareRequest = ingressPolicy.cloudflareRequest;
      const clientIp = resolveClientIp(req, this.trustedProxies, cloudflareRequest);
      const webrtcPublicHost = resolveWebRtcPublicHost(req, { allowHostFallback: ingressPolicy.allowHostFallback });
      const voiceProfile = resolveVoiceProfile(voiceIce?.profile ?? "auto", cloudflareRequest);
      let identity;
      try {
        identity = connection.identity ? parseIdentity(connection.identity) : undefined;
      } catch {
        // Send a structured failure before the close so the browser can tell
        // an invalid remembered identity apart from a real connection failure.
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "connectionFailed", code: "IDENTITY_INVALID", detail: "Invalid identity" }));
        ws.close(4003, "IDENTITY_INVALID");
        return;
      }
      const entryId = `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const voiceIceServers = this.buildVoiceIceServers(entryId, voiceIce);
      const voiceIceTransportPolicy = normalizeVoiceIceTransportPolicy(voiceIce?.transportPolicy);
      const voiceIceGatewayTransportPolicy = normalizeVoiceIceTransportPolicy(voiceIce?.gatewayTransportPolicy);
      let entry: WebClientEntry | null = null;
      const session = this.sessionManager.admit(entryId, async (reason) => {
        if (entry) await this.cleanupEntry(entry, reason);
      });
      if (!session) {
        this.logger.warn({ max: this.sessionManager.maxSessions }, "Max clients reached");
        ws.close(4004, "GATEWAY_FULL");
        return;
      }

      const identityLeaseKey = identity
        ? `${teamSpeakTargetKey(target)}:${identity.toString()}`
        : "";
      if (identityLeaseKey && !this.identityLeases.acquire(identityLeaseKey, entryId)) {
        this.logger.warn({ entryId, nickname, target: formatTeamSpeakTarget(target) }, "TeamSpeak identity already in use");
        void this.sessionManager.teardown(entryId, "teamSpeak-connect-failed");
        ws.close(4005, "IDENTITY_IN_USE");
        return;
      }

      this.logger.info({
        entryId,
        nickname,
        clientIp,
        channel: channelName,
        target: formatTeamSpeakTarget(target),
        ...(acceleration ? { relayName: acceleration.name, relayTarget: formatTeamSpeakTarget({ host: acceleration.relayHost, port: acceleration.relayPort }) } : {}),
      }, "WebClient connecting");
      let tsClient: TSClient;
      try {
        const createClient = this.dependencies.createTeamSpeakClient ?? ((options, logger) => new TSClient(options, logger));
        tsClient = createClient({ target, nickname, serverPassword, defaultChannel: channelName, identity, ...(acceleration ? { acceleration } : {}) }, this.logger);
      } catch (error: unknown) {
        if (identityLeaseKey) this.identityLeases.release(identityLeaseKey, entryId);
        this.logger.error({ err: error, entryId }, "Could not create TeamSpeak client");
        void this.sessionManager.teardown(entryId, "teamSpeak-connect-failed");
        // A 4003 with a bare close used to be reported as "identity rejected".
        // Send a structured failure so the browser says the TeamSpeak client
        // could not be created (server down / unreachable) instead.
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "connectionFailed", code: "TEAM_SPEAK_CLIENT_UNAVAILABLE", detail: "TeamSpeak client unavailable" }));
        ws.close(4003, "TEAM_SPEAK_CLIENT_UNAVAILABLE");
        return;
      }
      entry = {
        id: entryId,
        rememberChannelPassword: (id, password) => channelPasswords.set(id, password),
        session,
        tsClient,
        ws,
        nickname,
        rememberIdentity: connection.rememberIdentity === true,
        clientIp,
        target,
        ...(acceleration ? { accelerationRelay: { name: acceleration.name, target: formatTeamSpeakTarget({ host: acceleration.relayHost, port: acceleration.relayPort }) } } : {}),
        ...(acceleration ? { acceleration } : {}),
        ...(identityLeaseKey ? { identityLeaseKey } : {}),
        ...(webrtcPublicHost ? { webrtcPublicHost } : {}),
        voiceProfile,
        voiceIceServers,
        voiceIceTransportPolicy,
        voiceIceGatewayTransportPolicy,
        channelTree: [],
        members: new Map(),
        avatarCache: new Map(),
        events: null,
        eventLog: [],
        audioTransport: null,
        audioDownlinkVersion: 2,
        whisperTargetIds: new Set(),
        whisperActive: false,
        isAlive: true,
        lastPongAt: Date.now(),
        missedHeartbeats: 0,
        lastClientActivityAt: null,
        clientVisibility: null,
        heartbeatGraceStartedAt: null,
        reconnectTimer: null,
        audio: createAudioFlowStats(),
        webrtc: null,
        webrtcGeneration: 0,
        lastLatencyProbeAt: 0,
        lastAudioStatsProbeAt: 0,
        screenPeerId: entryId,
      };
      this.entries.set(entryId, entry!);
      let tsReady = false;
      const sendJson = (message: ServerMessage) => {
        if (this.entries.get(entryId) === entry && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
      };
      try {
        entry.audioTransport = new SessionAudioTransport({
          audio: entry.audio, socket: ws, client: tsClient,
          logger: this.logger.child({ component: "session-audio", entryId }),
          isCurrent: () => this.entries.get(entryId) === entry,
          isReady: () => tsReady && session.state === "connected",
          selfId: () => entry!.events?.selfId ?? 0,
          peer: () => entry!.webrtc,
          whisperTargets: () => entry!.whisperActive ? [...entry!.whisperTargetIds] : null,
          compatProtocolVersion: () => entry!.audioDownlinkVersion,
          sendJson: message => sendJson(message),
          pacing: entry!.voiceProfile === "adaptive",
        }, this.dependencies.createEncoder?.() ?? new OpusEncoder(48000, 1));
      } catch (error: unknown) {
        this.logger.error({ err: error, entryId }, "Could not create Opus encoder");
        void this.teardown(entryId, "teamSpeak-connect-failed");
        return;
      }

      let initialStateSent = false;
      let serverInfoGeneration = 0;
      let hasConnectedOnce = false;
      // `connected` is only published once the directory sync has landed (see
      // `sendInitialState`), so the session can already be past authentication
      // while `hasConnectedOnce` is still false. A transport drop inside that
      // gap must be handled rather than swallowed.
      const isSettling = () => session.state === "authenticating" || session.state === "syncing";
      let reconnectStartedAt = 0;
      let reconnectAttempt = 0;
      const addServerEvent = (kind: ServerEvent["kind"], message: string, cause?: ServerEvent["cause"]) => {
        const event: ServerEvent = {
          id: `event-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          kind,
          message,
          timestamp: Date.now(),
          ...(cause ? { cause } : {}),
        };
        entry!.eventLog.push(event);
        if (entry!.eventLog.length > 200) entry!.eventLog.splice(0, entry!.eventLog.length - 200);
        if (initialStateSent) sendJson({ type: "serverEvent", event });
      };
      const sendInitialState = () => {
        if (initialStateSent || !tsReady || !events.ready || session.state !== "syncing") return;
        initialStateSent = true;
        const wasReconnecting = hasConnectedOnce;
        hasConnectedOnce = true;
        reconnectAttempt = 0;
        reconnectStartedAt = 0;
        if (!wasReconnecting) {
          entry!.eventLog.push({ id: `event-${Date.now().toString(36)}-connected`, kind: "connection", message: "已连接到服务器", timestamp: Date.now() });
          this.logger.info({
            entryId: entry!.id,
            nickname: entry!.nickname,
            clientIp: entry!.clientIp,
            target: formatTeamSpeakTarget(entry!.target),
            ...(entry!.accelerationRelay ? { relayName: entry!.accelerationRelay.name, relayTarget: entry!.accelerationRelay.target } : {}),
          }, "Web client connected to TeamSpeak");
        }
        session.transition("connected");
        if (this.options.pluginRuntimeEnabled) entry!.pluginSession = randomBytes(32).toString("base64url");
        const webRtc = this.getWebRtcOptions();
        const hasDirectMediaPath = Boolean(webRtc?.publicHost || entry!.webrtcPublicHost);
        const hasRelayMediaPath = hasVoiceTurnServer(entry!.voiceIceServers);
        const webRtcAvailable = webRtc?.enabled === true && (hasDirectMediaPath || hasRelayMediaPath);
        const webRtcUnavailableReason = webRtc?.enabled !== true
          ? "DISABLED" as const
          : webRtcAvailable ? undefined : "NO_MEDIA_PATH" as const;
        sendJson({
          type: "connected",
          tsClientId: events.selfId,
          members: Array.from(entry!.members.values()),
          serverEventLog: entry!.eventLog,
          whisperTargetIds: [...entry!.whisperTargetIds],
          whisperActive: entry!.whisperActive,
          webrtcAvailable: webRtcAvailable,
          ...(webRtcUnavailableReason ? { webrtcUnavailableReason: webRtcUnavailableReason } : {}),
          webRtcStunServer: webRtc?.stunServer ?? "",
          voiceProfile: entry!.voiceProfile,
          voiceIceServers: entry!.voiceIceServers,
          voiceIceTransportPolicy: entry!.voiceIceTransportPolicy,
          voiceRelayAutoRetry: voiceIce?.autoRelayRetry !== false,
          ...(entry!.voiceProfile === "adaptive" ? {
            audioFrameVersion: 2 as const,
            audioDownlinkVersions: [...new Set([2, 3, 4])] as (2 | 3 | 4)[],
            // Advertised as an extra optional field so pre-v5 clients, whose
            // `connected` validator whitelists only 2/3/4 per array entry, keep
            // accepting this message and simply ignore the unknown key.
            audioMaxDownlinkVersion: 5 as const,
            audioFrameMsOptions: [...new Set([20, voiceIce?.downlinkFrameMs ?? 20])] as (20 | 40)[],
            audioUplinkCodecs: voiceIce?.opusWebSocket === true
              ? ["pcm", "opus"] as ("pcm" | "opus")[]
              : ["pcm"] as ("pcm" | "opus")[],
            audioJitterMaxMs: voiceIce?.jitterMaxMs ?? 300,
          } : {}),
          screenShareIceServers: this.getScreenShareIceServers(entry!.id, voiceIce),
          screenShareGateway: this.screenGatewayAvailable(entry!, webRtc),
          accelerated: Boolean(entry!.acceleration),
          ...(entry!.pluginSession ? { pluginSession: entry!.pluginSession } : {}),
          ...(entry!.rememberIdentity ? { identity: tsClient.getIdentityString() } : {}),
        });
        sendJson({ type: "channelList", channels: entry!.channelTree });
        if (wasReconnecting) sendJson({ type: "reconnected" });
        events.scheduleAvatars();
        void publishServerInfo();
      };

      const resetDirectoryForReconnect = () => {
        tsReady = false;
        events.reset();
        void this.stopWebRtc(entry!);
        initialStateSent = false;
      };

      const publishServerInfo = async (): Promise<void> => {
        const generation = ++serverInfoGeneration;
        const isCurrent = () => generation === serverInfoGeneration
          && this.entries.get(entryId) === entry && session.state === "connected";
        try {
          const info = await tsClient.getServerInfo();
          if (!isCurrent()) return;
          const name = info.name.trim().slice(0, 256);
          const publicInfo = { name, icon: null as string | null, bannerUrl: null as string | null, welcomeMessage: "" };
          sendJson({ type: "serverInfo", ...publicInfo });
          const [presentation, icon] = await Promise.all([
            tsClient.getServerPresentation().catch((error: unknown) => {
              if (isCurrent()) this.logger.debug({ entryId, err: error instanceof Error ? error.message : String(error) }, "TeamSpeak server presentation unavailable");
              return { bannerUrl: null, welcomeMessage: "" };
            }),
            info.iconId ? tsClient.getServerIcon(info.iconId).catch(() => null) : Promise.resolve(null),
          ]);
          if (!isCurrent()) return;
          publicInfo.bannerUrl = presentation.bannerUrl;
          publicInfo.welcomeMessage = presentation.welcomeMessage;
          publicInfo.icon = icon ? avatarDataUrl(icon) : null;
          sendJson({ type: "serverInfo", ...publicInfo });
        } catch (error: unknown) {
          if (isCurrent()) this.logger.debug({ entryId, err: error instanceof Error ? error.message : String(error) }, "TeamSpeak server icon unavailable");
        }
      };

      const failReconnect = (normalized: ReturnType<typeof normalizeTeamSpeakError>) => {
        if (entry!.reconnectTimer) {
          clearTimeout(entry!.reconnectTimer);
          entry!.reconnectTimer = null;
        }
        try {
          if (session.state !== "disconnecting" && session.state !== "idle") session.transition("failed");
        } catch { /* teardown below remains authoritative */ }
        const failureCode = clientConnectionFailureCode(normalized, serverPassword);
        const failureDetail = publicFailureDetail(normalized);
        entry!.connectionFailureCode = failureCode;
        sendJson({ type: "reconnectFailed", code: failureCode, ...(failureDetail ? { detail: failureDetail } : {}) });
        void this.teardown(entryId, "teamSpeak-connect-failed");
      };

      const failConnect = (normalized: ReturnType<typeof normalizeTeamSpeakError>) => {
        // A dead transport can report itself twice -- once as a `disconnected`
        // event and once as a rejected `connect()`. Report and tear down once.
        if (session.state === "failed" || session.state === "disconnecting" || session.state === "idle") return;
        if (entry!.reconnectTimer) {
          clearTimeout(entry!.reconnectTimer);
          entry!.reconnectTimer = null;
        }
        try {
          session.transition("failed");
        } catch { /* teardown below remains authoritative */ }
        const failureCode = clientConnectionFailureCode(normalized, serverPassword);
        const failureDetail = publicFailureDetail(normalized);
        entry!.connectionFailureCode = failureCode;
        // Send the structured failure before closing. Some browsers and reverse
        // proxies do not preserve a WebSocket close reason, which would
        // otherwise collapse every failure into a generic message.
        sendJson({ type: "connectionFailed", code: failureCode, ...(failureDetail ? { detail: failureDetail } : {}) });
        if (ws.readyState === WebSocket.OPEN) ws.close(4003, failureCode);
        void this.teardown(entryId, "teamSpeak-connect-failed");
      };

      const scheduleReconnect = (normalized: ReturnType<typeof normalizeTeamSpeakError> | null) => {
        if (session.state === "disconnecting" || session.state === "idle" || session.state === "failed") return;
        if (!isRecoverable(normalized)) {
          failReconnect(normalized ?? normalizeTeamSpeakError(new Error("TeamSpeak connection failed")));
          return;
        }
        const now = Date.now();
        if (!reconnectStartedAt) reconnectStartedAt = now;
        reconnectAttempt += 1;
        if (!reconnectWindowOpen(reconnectStartedAt, now)) {
          failReconnect(normalized ?? normalizeTeamSpeakError(new Error("Reconnect window expired")));
          return;
        }
        if (session.state === "connected") session.transition("interrupted");
        if (session.state === "interrupted") session.transition("reconnecting");
        if (entry!.reconnectTimer) return;
        const delayMs = reconnectDelayMs(reconnectAttempt);
        sendJson({ type: "reconnecting", attempt: reconnectAttempt, delayMs });
        entry!.reconnectTimer = setTimeout(() => {
          entry!.reconnectTimer = null;
          if (session.state !== "reconnecting") return;
          try {
            session.transition("connecting");
            session.transition("authenticating");
          } catch {
            failReconnect(normalizeTeamSpeakError(new Error("Reconnect state initialization failed")));
            return;
          }
          void connectTeamSpeak(true);
        }, delayMs);
        entry!.reconnectTimer.unref?.();
      };

      const connectTeamSpeak = async (isReconnect: boolean): Promise<void> => {
        try {
          await tsClient.connect();
          if (connection.channelId && !isReconnect) {
            if (tsClient.getChannelId().toString() !== connection.channelId) await tsClient.switchChannel(BigInt(connection.channelId), connection.channelPassword || undefined);
            if (tsClient.getChannelId().toString() !== connection.channelId) throw new Error("Invited channel could not be joined");
            if (connection.channelPassword) channelPasswords.set(connection.channelId, connection.channelPassword);
          }
          if (session.state !== "authenticating") return;
          session.transition("syncing");
          tsReady = true;
          events.syncSelf();
          sendInitialState();
          void this.screenShares.discoverExistingStreams(entry!).catch((error: unknown) => {
            this.logger.debug({ entryId, err: error instanceof Error ? error.message : String(error) }, "Could not discover existing TeamSpeak screen streams");
          });
        } catch (error: unknown) {
          const normalized = normalizeTeamSpeakError(error);
          const failureCode = clientConnectionFailureCode(normalized, serverPassword);
          entry!.connectionFailureCode = failureCode;
          this.logger.warn({
            code: failureCode,
            normalizedCode: normalized.code,
            failureDetail: describeTeamSpeakError(normalized),
            ...(Object.keys(normalized.diagnostics).length ? { failureDiagnostics: normalized.diagnostics } : {}),
            entryId,
            reconnect: isReconnect,
            attempt: reconnectAttempt,
          }, "TS connect failed");
          if (!isReconnect) {
            failConnect(normalized);
            return;
          }
          if (isReconnect && isRecoverable(normalized)) {
            try {
              if (session.state !== "disconnecting" && session.state !== "idle") session.transition("reconnecting");
            } catch { /* teardown below remains authoritative */ }
            scheduleReconnect(normalized);
            return;
          }
          failReconnect(normalized);
        }
      };

      const events = new SessionEventCoordinator({
        state: entry, client: tsClient, nickname, requestedChannel: channelName,
        isCurrent: () => this.entries.get(entryId) === entry && session.state !== "disconnecting" && session.state !== "idle" && session.state !== "failed",
        acceptsDirectory: () => session.state === "authenticating" || session.state === "syncing" || session.state === "connected",
        isPublished: () => tsReady && initialStateSent,
        isConnected: () => tsReady && session.state === "connected",
        sendJson, addEvent: addServerEvent, onDirectoryReady: sendInitialState,
        onClientLeave: id => {
          this.screenShares.onClientLeave(entry!, id);
          entry!.webrtc?.removeClient(id);
        },
        onClientMove: (id, channelId) => {
          this.screenShares.onClientMove(entry!, id, channelId);
        },
        onNotification: notification => this.screenShares.handleNotification(entry!, notification),
        onVoice: data => entry!.audioTransport?.receiveTeamSpeak(data),
        onAvatarError: (clientId, uid, error) => this.logger.debug({
          entryId, clientId, uid, err: error instanceof Error ? error.message : String(error),
        }, "TeamSpeak client avatar unavailable"),
        onKick: kick => {
          // A transport drop may arrive first and already start recovery. A
          // subsequent kick is still terminal and must cancel that recovery.
          // A kick that lands before the session ever settled in (during the
          // first connect or a reconnect handshake) is terminal too: without
          // this the client would sit on the connecting screen while the
          // gateway kept the dead session alive.
          if (!hasConnectedOnce && !isSettling()) return;
          resetDirectoryForReconnect();
          const failureCode = clientConnectionFailureCode(kick, serverPassword);
          const failureDetail = publicFailureDetail(kick);
          entry!.connectionFailureCode = failureCode;
          this.logger.warn({ entryId, code: failureCode, normalizedCode: kick.code, failureDetail: describeTeamSpeakError(kick) }, "TeamSpeak session ended by kick/ban");
          sendJson({ type: "connectionFailed", code: failureCode, ...(failureDetail ? { detail: failureDetail } : {}) });
          void this.teardown(entryId, "teamSpeak-kicked");
        },
        onDisconnect: error => {
          const normalized = error ? normalizeTeamSpeakError(error) : null;
          if (isSettling()) {
            // `connected` was never published, so there is no live session to
            // interrupt -- but staying in `syncing` would leave the client on
            // the connecting screen with no recovery scheduled.
            if (!hasConnectedOnce) {
              this.logger.warn({
                entryId,
                normalizedCode: normalized?.code,
                ...(normalized ? { failureDetail: describeTeamSpeakError(normalized) } : {}),
              }, "TeamSpeak connection lost before the session became usable");
              failConnect(normalized ?? normalizeTeamSpeakError(new Error("TeamSpeak connection lost during startup")));
              return;
            }
            // A reconnect attempt dropped mid-handshake. Detach the dead
            // transport and fall back into the recovery loop rather than
            // stalling in `syncing`.
            resetDirectoryForReconnect();
            try {
              session.transition("reconnecting");
            } catch {
              failReconnect(normalized ?? normalizeTeamSpeakError(new Error("TeamSpeak connection lost during reconnect")));
              return;
            }
            scheduleReconnect(normalized);
            return;
          }
          if (session.state !== "connected") return;
          this.screenShares.removePeer(entryId);
          resetDirectoryForReconnect();
          sendJson({ type: "disconnected", recoverable: isRecoverable(normalized) });
          scheduleReconnect(normalized);
        },
      });
      entry.events = events;

      ws.on("pong", () => {
        // A late pong from an already replaced socket must not revive the
        // successor entry that owns this id now.
        if (!entry || this.entries.get(entryId) !== entry) return;
        entry.isAlive = true;
        entry.lastPongAt = Date.now();
        entry.missedHeartbeats = 0;
        entry.heartbeatGraceStartedAt = null;
      });
      ws.on("message", (data: Buffer | string, isBinary: boolean) => {
        if (this.entries.get(entryId) !== entry) return;
        // Any inbound frame is transport-level proof of life. Application pings,
        // commands and compatibility PCM frames all count; the protocol heartbeat
        // remains the primary signal.
        entry.lastClientActivityAt = Date.now();
        entry.isAlive = true;
        entry.missedHeartbeats = 0;
        entry.heartbeatGraceStartedAt = null;
        if (isBinary) {
          entry!.audioTransport?.receivePcm(typeof data === "string" ? Buffer.from(data) : data);
          return;
        }

        const rawMessage = typeof data === "string" ? data : data.toString("utf-8");
        const webRtcMessage = parseWebRtcClientMessage(rawMessage);
        if (webRtcMessage?.type === "webrtcOffer") {
          const { requestId } = webRtcMessage;
          const rejectOffer = (code: string, message: string) => {
            if (requestId === undefined) sendProtocolError(sendJson, code, message);
            else sendJson({ type: "webrtcError", requestId, code });
          };
          if (this.getWebRtcOptions()?.enabled !== true) {
            rejectOffer("WEBRTC_DISABLED", "WebRTC 音频传输未启用");
            return;
          }
          if (!tsReady || session.state !== "connected") {
            rejectOffer("SESSION_NOT_READY", "TeamSpeak 会话尚未就绪");
            return;
          }
          const { sdp, muted, accompanimentActive } = webRtcMessage.payload;
          void this.handleWebRtcOffer(entry!, { ...sdp, muted, accompanimentActive }, sendJson, requestId);
          return;
        }
        if (webRtcMessage?.type === "webrtcStop") {
          void this.stopWebRtc(entry!);
          return;
        }
        const screenShareMessage = parseScreenShareMessage(rawMessage);
        if (screenShareMessage) {
          if ("error" in screenShareMessage) {
            sendProtocolError(sendJson, screenShareMessage.error.code, screenShareMessage.error.message);
            return;
          }
          if (!tsReady || session.state !== "connected") {
            sendProtocolError(sendJson, "SESSION_NOT_READY", "TeamSpeak 会话尚未就绪");
            return;
          }
          this.screenShares.handleMessage(entry!, screenShareMessage, sendJson);
          return;
        }
        const command = parseClientCommand(rawMessage);
        if ("error" in command) {
          sendProtocolError(sendJson, command.error.code, command.error.message);
          return;
        }
        if (command.type === "clientPing") {
          // Liveness was already recorded by the message path above. Answer
          // before the TeamSpeak readiness gate: an application heartbeat must
          // still work while the transport recovers.
          if (command.payload.visibility !== undefined) entry!.clientVisibility = command.payload.visibility;
          if (command.requestId) sendJson({ type: "commandCompleted", requestId: command.requestId });
          return;
        }
        if (!tsReady || session.state !== "connected") {
          sendProtocolError(sendJson, "SESSION_NOT_READY", "TeamSpeak 会话尚未就绪", command.requestId);
          return;
        }
        if (command.type === "audioCaps") {
          const uplinkCodecs: ("pcm" | "opus")[] = entry!.voiceProfile === "adaptive" && voiceIce?.opusWebSocket === true
            ? ["pcm", "opus"]
            : ["pcm"];
          if (entry!.voiceProfile !== "adaptive") {
            entry!.audioDownlinkVersion = 2;
            sendJson({ type: "audioConfig", downlinkVersion: 2, frameMs: 20, uplinkCodecs, jitterMaxMs: 80 });
            return;
          }
          const jitterMaxMs = voiceIce?.jitterMaxMs ?? 300;
          if (command.payload.downlinkVersion === 4 || command.payload.downlinkVersion === 5) {
            // Raw per-packet downlink: frames are sent as they arrive from
            // TeamSpeak and buffered in the browser AudioWorklet, so jitter
            // absorption no longer depends on a Node batch timer. v5 adds a
            // per-speaker seq and audio clock (0xF4 frames); the transport
            // reads the negotiated version through `compatProtocolVersion`.
            entry!.audioDownlinkVersion = command.payload.downlinkVersion;
            // A v3 client can jump straight to v4/v5: stop the batch timer so
            // queued frames do not keep flushing as 0xF3 batches. This leaves
            // an attached compat socket alone (v4 <-> v5 switches keep it).
            entry!.audioTransport?.stopDownlinkBatch();
            sendJson({ type: "audioConfig", downlinkVersion: command.payload.downlinkVersion, frameMs: 20, uplinkCodecs, jitterMaxMs });
            return;
          }
          const frameMs = Math.min(command.payload.maxFrameMs, voiceIce?.downlinkFrameMs ?? 20) as 20 | 40;
          entry!.audioDownlinkVersion = 3;
          // Also closes a v5 compat socket (4003) so 0xF4 frames stop before
          // the v3 batch timer takes over on the control socket.
          entry!.audioTransport?.setDownlinkBatch(frameMs);
          sendJson({
            type: "audioConfig",
            downlinkVersion: 3,
            frameMs,
            uplinkCodecs,
            jitterMaxMs,
          });
          return;
        }
        if (command.type === "compatDownlinkTicket") {
          if (entry!.voiceProfile !== "adaptive" || (entry!.audioDownlinkVersion !== 4 && entry!.audioDownlinkVersion !== 5)) {
            sendProtocolError(sendJson, "COMPAT_DOWNLINK_UNAVAILABLE", "兼容模式独立下行不可用", command.requestId);
            return;
          }
          let issued;
          try {
            issued = this.compatDownlinkTickets.issue(entry!.id);
          } catch (error) {
            if (error instanceof CompatDownlinkTicketRateLimitError) {
              sendProtocolError(sendJson, "RATE_LIMITED", "Too many compatibility downlink ticket requests", command.requestId);
              return;
            }
            throw error;
          }
          sendJson({ type: "compatDownlinkTicket", ticket: issued.ticket, expiresAt: issued.expiresAt });
          return;
        }
        if (command.type === "createInvite") {
          if (!this.options.createWorkspaceInvite) { sendProtocolError(sendJson, "INVITE_UNAVAILABLE", "Invitations are unavailable on this gateway", command.requestId); return; }
          if (Date.now() - lastInviteAt < 1000) { sendProtocolError(sendJson, "RATE_LIMITED", "Please wait before creating another invitation", command.requestId); return; }
          const channelId = tsClient.getChannelId().toString();
          const password = command.payload.channelPassword || channelPasswords.get(channelId) || "";
          if (entry!.channelTree.find(c => c.id === channelId)?.passwordProtected && !password) { sendProtocolError(sendJson, "CHANNEL_PASSWORD_REQUIRED", "Enter the current channel password to share access", command.requestId); return; }
          try {
            const result = this.options.createWorkspaceInvite({ target: connection.invitationTarget ?? target, serverPassword: command.payload.serverPassword ?? serverPassword, channelId, channelPassword: password }, command.payload.expiresInMinutes);
            lastInviteAt = Date.now();
            sendJson({ type: "inviteCreated", requestId: command.requestId, ...result });
          } catch { sendProtocolError(sendJson, "INVITE_CREATE_FAILED", "Could not create invitation", command.requestId); }
          return;
        }
        void handleCommand(entry!, command, sendJson);
      });

      ws.on("close", (code, reason) => {
        const closedAt = Date.now();
        this.logger.info({
          entryId,
          closeCode: code,
          closeReason: sanitizeWebSocketCloseReason(reason),
          abnormalClose: code === 1006,
          ...(entry ? {
            lastPongAt: new Date(entry.lastPongAt).toISOString(),
            lastPongAgeMs: Math.max(0, closedAt - entry.lastPongAt),
            missedHeartbeats: entry.missedHeartbeats,
            uplinkAgeMs: this.mediaUplinkAgeMs(entry, closedAt),
            transport: describeUplinkTransport(entry.webrtc !== null, entry.audio.ingressLastAt, this.webrtcUplinkLastAt(entry)),
            clientVisibility: entry.clientVisibility,
            lastClientActivityAt: entry.lastClientActivityAt === null ? null : new Date(entry.lastClientActivityAt).toISOString(),
          } : {}),
        }, "WebSocket closed");
        void this.teardown(entryId, "websocket-close");
      });

      ws.on("error", (error) => {
        this.logger.error({ err: error, entryId }, "WebSocket error");
        void this.teardown(entryId, "websocket-error");
      });

      try {
        session.transition("connecting");
        session.transition("authenticating");
      } catch (error: unknown) {
        this.logger.error({ err: error instanceof Error ? error.message : String(error), entryId }, "Session state initialization failed");
        void this.teardown(entryId, "protocol-error");
        return;
      }

      void connectTeamSpeak(false);
    });

    this.wss.on("error", (error) => {
      this.logger.error({ err: error }, "Voice WebSocket server error");
    });
    this.logger.info("Voice WebSocket endpoint ready at /ws/voice");
  }

  async shutdown(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    await this.sessionManager.shutdown("gateway-shutdown");
    const wss = this.wss;
    this.wss = null;
    const compatWss = this.compatWss;
    this.compatWss = null;
    if (this.upgradeServer && this.upgradeHandler) this.upgradeServer.off("upgrade", this.upgradeHandler);
    this.upgradeServer = null;
    this.upgradeHandler = null;
    this.compatDownlinkTickets.revokeAll();
    if (compatWss) {
      await new Promise<void>((resolve) => {
        try { compatWss.close(() => resolve()); } catch { resolve(); }
      });
    }
    if (!wss) return;
    await new Promise<void>((resolve) => {
      try { wss.close(() => resolve()); } catch { resolve(); }
    });
  }

  getActiveCount(): number {
    return this.sessionManager.activeCount;
  }

  getPeakCount(): number {
    return this.sessionManager.peakCount;
  }

  getCreatedCount(): number {
    return this.sessionManager.createdCount;
  }

  getSessionSummaries(): AdminSessionSummary[] {
    const now = Date.now();
    return [...this.entries.values()]
      .sort((left, right) => left.session.createdAt - right.session.createdAt)
      .map((entry) => {
        let tsClientId: number | null = null;
        let channelId: string | null = null;
        try { tsClientId = entry.tsClient.getClientId() || null; } catch { /* still connecting */ }
        try {
          const id = entry.tsClient.getChannelId();
          channelId = id === 0n ? null : id.toString();
        } catch { /* still connecting */ }
        return {
          id: entry.id,
          nickname: entry.nickname,
          target: formatTeamSpeakTarget(entry.target),
          state: entry.session.state,
          createdAt: new Date(entry.session.createdAt).toISOString(),
          ageSeconds: Math.max(0, Math.floor((now - entry.session.createdAt) / 1000)),
          tsClientId,
          channelId,
          memberCount: entry.members.size,
          audio: snapshotAudioStats(entry),
        };
      });
  }

  resolvePluginParticipant(token: string): PluginParticipant | null {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    for (const entry of this.entries.values()) {
      if (entry.pluginSession !== token || entry.session.state !== "connected" || entry.ws.readyState !== WebSocket.OPEN) continue;
      try {
        const selfId = entry.tsClient.getClientId(), channelId = entry.tsClient.getChannelId().toString();
        const uid = entry.members.get(selfId)?.uid;
        const members = entry.channelTree.find(channel => channel.id === channelId)?.members ?? [];
        return { id: entry.id, nickname: entry.nickname, ...(uid ? { uid } : {}), target: teamSpeakTargetKey(entry.target), channelId,
          members: members.map(member => ({ id: member.id, nickname: member.nickname, ...(member.uid ? { uid: member.uid } : {}) })) };
      } catch { return null; }
    }
    return null;
  }

  async terminateSession(entryId: string): Promise<boolean> {
    if (!this.entries.has(entryId)) return false;
    await this.sessionManager.teardown(entryId, "admin-terminated");
    return true;
  }

  private async teardown(entryId: string, reason: SessionTeardownReason): Promise<void> {
    await this.sessionManager.teardown(entryId, reason);
  }

  private async cleanupEntry(entry: WebClientEntry, reason: SessionTeardownReason): Promise<void> {
    const teardownAt = Date.now();
    // Capture the audio snapshot before stopWebRtc clears the peer: the
    // teardown log needs to show how recently audio still arrived.
    let statsAtTeardown: AudioFlowStats | null = null;
    try { statsAtTeardown = snapshotAudioStats(entry); } catch { statsAtTeardown = null; }
    const ingressLastAt = statsAtTeardown ? statsAtTeardown.ingressLastAt : null;
    const webrtcIngressRtpLastAt = statsAtTeardown ? statsAtTeardown.webrtcIngressRtpLastAt : null;
    const uplinkTimestamps = [ingressLastAt, webrtcIngressRtpLastAt]
      .filter((value): value is number => typeof value === "number");
    const lastUplinkAt = uplinkTimestamps.length ? Math.max(...uplinkTimestamps) : null;
    // stopWebRtc below clears entry.webrtc, so capture both the peer presence and
    // the transport that actually carried the last frame before that.
    const hadWebRtc = entry.webrtc !== null;
    const transport = describeUplinkTransport(hadWebRtc, ingressLastAt, webrtcIngressRtpLastAt);
    this.screenShares.removePeer(entry.id);
    this.compatDownlinkTickets.revokeEntry(entry.id);
    if (this.entries.get(entry.id) === entry) this.entries.delete(entry.id);
    entry.events?.close();
    entry.events = null;
    if (entry.reconnectTimer) {
      clearTimeout(entry.reconnectTimer);
      entry.reconnectTimer = null;
    }
    entry.audioTransport?.close();
    entry.audioTransport = null;
    await this.stopWebRtc(entry);
    entry.whisperTargetIds.clear();
    entry.whisperActive = false;
    entry.channelTree = [];
    entry.members.clear();
    try { await entry.tsClient.disconnect(); } catch { /* disconnect is intentionally idempotent */ }
    // Preserve WebSocketServer's close listener, which removes this socket
    // from its clients set and allows server shutdown to finish.
    entry.ws.removeAllListeners("message");
    entry.ws.removeAllListeners("pong");
    if (entry.ws.readyState === WebSocket.OPEN || entry.ws.readyState === WebSocket.CONNECTING) {
      if (reason === "heartbeat-timeout" || reason === "gateway-shutdown") entry.ws.terminate();
      else entry.ws.close(reason === "protocol-error" ? 1008 : 1000, reason);
    }
    if (entry.identityLeaseKey) this.identityLeases.release(entry.identityLeaseKey, entry.id);
    this.logger.info({
      entryId: entry.id,
      nickname: entry.nickname,
      clientIp: entry.clientIp,
      target: formatTeamSpeakTarget(entry.target),
      ...(entry.accelerationRelay ? { relayName: entry.accelerationRelay.name, relayTarget: entry.accelerationRelay.target } : {}),
      reason,
      lastPongAt: new Date(entry.lastPongAt).toISOString(),
      lastPongAgeMs: Math.max(0, teardownAt - entry.lastPongAt),
      missedHeartbeats: entry.missedHeartbeats,
      uplinkAgeMs: lastUplinkAt === null ? null : Math.max(0, teardownAt - lastUplinkAt),
      ingressLastAt: ingressLastAt === null ? null : new Date(ingressLastAt).toISOString(),
      webrtcIngressRtpLastAt: webrtcIngressRtpLastAt === null ? null : new Date(webrtcIngressRtpLastAt).toISOString(),
      webrtcIngressRtpMaxGapMs: statsAtTeardown?.webrtcIngressRtpMaxGapMs ?? null,
      transport,
      clientVisibility: entry.clientVisibility,
      lastClientActivityAt: entry.lastClientActivityAt === null ? null : new Date(entry.lastClientActivityAt).toISOString(),
      ...(entry.connectionFailureCode ? { failureCode: entry.connectionFailureCode } : {}),
      durationSeconds: Math.max(0, Math.floor((teardownAt - entry.session.createdAt) / 1000)),
      // Same snapshot the age fields above were computed from: spreading
      // entry.audio here would mix post-stopWebRtc values into one log line.
      audio: statsAtTeardown ?? { ...entry.audio },
    }, "Client session torn down");
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => this.checkHeartbeats(), HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref?.();
  }

  /**
   * Age of the most recent media frame, whichever transport carried it. RTP
   * counters live on the WebRTC session; compatibility PCM lives on the entry's
   * audio stats. null means this session has never sent audio.
   */
  private mediaUplinkAgeMs(entry: WebClientEntry, now: number): number | null {
    const ages: number[] = [];
    if (entry.audio.ingressLastAt !== null) ages.push(now - entry.audio.ingressLastAt);
    const webrtcLastAt = this.webrtcUplinkLastAt(entry);
    if (webrtcLastAt !== null) ages.push(now - webrtcLastAt);
    if (!ages.length) return null;
    return Math.max(0, Math.min(...ages));
  }

  /** Timestamp of the last RTP frame the browser sent, or null without media. */
  private webrtcUplinkLastAt(entry: WebClientEntry): number | null {
    try {
      const stats = entry.webrtc?.getStats();
      const lastAt = stats?.webrtcIngressRtpLastAt;
      return typeof lastAt === "number" ? lastAt : null;
    } catch {
      // A peer that is already closing must not break the heartbeat loop.
      return null;
    }
  }

  private checkHeartbeats(): void {
    const now = Date.now();
    for (const entry of this.entries.values()) {
      if (entry.ws.readyState !== WebSocket.OPEN) continue;
      const uplinkAgeMs = this.mediaUplinkAgeMs(entry, now);
      const transport = describeUplinkTransport(entry.webrtc !== null, entry.audio.ingressLastAt, this.webrtcUplinkLastAt(entry));
      if (!entry.isAlive) {
        entry.missedHeartbeats += 1;
        const lastPongAgeMs = Math.max(0, now - entry.lastPongAt);
        const decision = decideHeartbeatOutcome({
          now,
          missedHeartbeats: entry.missedHeartbeats,
          graceStartedAt: entry.heartbeatGraceStartedAt,
          uplinkAgeMs,
        });
        const diagnostics = {
          entryId: entry.id,
          missedHeartbeats: entry.missedHeartbeats,
          maxMissedHeartbeats: MAX_MISSED_HEARTBEATS,
          lastPongAt: new Date(entry.lastPongAt).toISOString(),
          lastPongAgeMs,
          uplinkAgeMs,
          transport,
          clientVisibility: entry.clientVisibility,
          lastClientActivityAt: entry.lastClientActivityAt === null ? null : new Date(entry.lastClientActivityAt).toISOString(),
        };
        if (!decision.timedOut) {
          this.logger.warn(diagnostics, "WebSocket heartbeat missed; retrying");
        } else if (decision.action === "grace") {
          // The control plane is not answering, but audio is still flowing.
          // Keep the session while the media uplink stays recent instead of
          // tearing down a call that the user can still hear.
          entry.heartbeatGraceStartedAt = decision.graceStartedAt;
          this.logger.warn({
            ...diagnostics,
            graceStartedAt: new Date(decision.graceStartedAt).toISOString(),
            graceMs: decision.graceMs,
            maxGraceMs: MAX_HEARTBEAT_GRACE_MS,
          }, "WebSocket heartbeat grace: media uplink active");
        } else {
          this.logger.warn({
            ...diagnostics,
            graceStartedAt: new Date(decision.graceStartedAt).toISOString(),
            graceMs: decision.graceMs,
            maxGraceMs: MAX_HEARTBEAT_GRACE_MS,
            graceExpired: decision.graceExpired,
            uplinkActive: decision.uplinkActive,
          }, "WebSocket heartbeat timed out");
          entry.ws.terminate();
          void this.teardown(entry.id, "heartbeat-timeout");
          continue;
        }
      }
      entry.isAlive = false;
      entry.ws.ping();
    }
  }

  private resolveConnection(url: URL): JoinTicketPayload | null {
    const token = url.searchParams.get("ticket");
    return token ? this.options.joinTickets.consume(token) : null;
  }

  private screenGatewayAvailable(entry: WebClientEntry, config?: WebRtcAudioOptions): boolean {
    const flag = process.env.WEBSPEAK_SCREEN_SFU?.trim().toLowerCase();
    return config?.enabled === true && (!flag || flag === "1" || flag === "true")
      && Boolean(config.publicHost || entry.webrtcPublicHost || hasVoiceTurnServer(entry.voiceIceServers));
  }

  private getWebRtcOptions(): WebRtcAudioOptions | undefined {
    const configured = this.options.webRtc;
    return typeof configured === "function" ? configured() : configured;
  }

  private getVoiceIceConfig(): VoiceIceConfig | undefined {
    const configured = this.options.voiceIce;
    return typeof configured === "function" ? configured() : configured;
  }

  private buildVoiceIceServers(entryId: string, config = this.getVoiceIceConfig()): VoiceIceServer[] {
    const servers = resolveVoiceIceServers(config, entryId);
    const stunServer = this.getWebRtcOptions()?.stunServer;
    if (stunServer) servers.push({ urls: stunServer });
    return normalizeVoiceIceServers(servers);
  }

  private getScreenShareIceServers(entryId: string, config = this.getVoiceIceConfig()): ScreenShareIceServer[] {
    const configured = this.options.screenShareIceServers;
    const servers = typeof configured === "function" ? configured() : configured;
    return resolveScreenShareIceServers(config, entryId, servers);
  }

  private getAccelerationOptions(relayId = ""): ConfiguredAccelerationRelay | undefined {
    const configured = this.options.acceleration;
    const relays = typeof configured === "function" ? configured() : configured;
    if (!relays?.length) return undefined;
    const selected = relayId ? relays.find((relay) => relay.id === relayId) : relays[0];
    if (!selected) return undefined;
    return selected;
  }

  private async stopWebRtc(entry: WebClientEntry): Promise<void> {
    const generation = ++entry.webrtcGeneration;
    const peer = entry.webrtc;
    entry.webrtc = null;
    // Drop WebRTC uplink frames still queued in the transport pacer so they
    // cannot interleave with WebSocket audio after the fallback.
    entry.audioTransport?.onMediaRouteChange(false);
    // Enqueue the reset even while an offer is still preparing its first peer.
    // A later offer's input changes are then ordered after this restoration.
    const restoreInput = this.entries.get(entry.id) === entry && entry.tsClient.isConnected()
      ? entry.tsClient.setAccompanimentActive(false).catch(() => undefined)
      : Promise.resolve();
    if (!peer) { await restoreInput; return; }
    try { await peer.close(); } catch { /* peer teardown is idempotent */ }
    await restoreInput;
    if (entry.webrtcGeneration === generation) {
      try { Object.assign(entry.audio, peer.getStats()); } catch { /* diagnostics must not abort cleanup */ }
    }
  }

  private async handleWebRtcOffer(
    entry: WebClientEntry,
    offer: WebRtcSessionDescription,
    sendJson: (message: ServerMessage) => void,
    requestId?: string,
  ): Promise<void> {
    const closing = this.stopWebRtc(entry);
    const generation = entry.webrtcGeneration;
    const isCurrent = (): boolean => entry.webrtcGeneration === generation
      && this.entries.get(entry.id) === entry && entry.session.state === "connected"
      && entry.ws.readyState === WebSocket.OPEN;
    await closing;
    if (!isCurrent()) return;
    const request = requestId === undefined ? {} : { requestId };
    const config = this.getWebRtcOptions();
    if (!config?.enabled) {
      sendJson({ type: "webrtcError", ...request, code: "WEBRTC_DISABLED" });
      return;
    }
    const muted = offer.muted === true;
    try {
      // The offer carries the browser's initial mute state. WebRTC can silence
      // the browser track locally, but TeamSpeak clients only see the state
      // after the gateway updates its own TS client as well.
      await entry.tsClient.setInputMuted(muted);
      if (isCurrent()) await entry.tsClient.setAccompanimentActive(offer.accompanimentActive === true);
    } catch (error: unknown) {
      if (isCurrent()) this.logger.warn({ entryId: entry.id, muted, err: error instanceof Error ? error.message : String(error) }, "Could not synchronize initial microphone mute state");
    }
    if (!isCurrent()) return;
    let peer: WebRtcAudioSession | null = null;
    const isCurrentPeer = (): boolean => isCurrent() && peer !== null && entry.webrtc === peer;
    try {
      const publicAddresses = await resolveVoiceMediaAddresses(config.publicHost || entry.webrtcPublicHost, config.ipv6Enabled === true);
      if (!isCurrent()) return;
      const iceServers = config.iceServers?.length ? config.iceServers : entry.voiceIceServers;
      const configuredGatewayPolicy = config.iceTransportPolicy ?? entry.voiceIceGatewayTransportPolicy;
      // Relay-only gathering without a TURN server would leave the gateway
      // with no candidates at all. Fall back to direct gathering instead.
      const gatewayPolicy = configuredGatewayPolicy === "relay" && !hasVoiceTurnServer(iceServers)
        ? "all"
        : configuredGatewayPolicy;
      if (configuredGatewayPolicy === "relay" && gatewayPolicy === "all") {
        this.logger.warn({ entryId: entry.id }, "Relay-only WebRTC gateway policy has no TURN server; using direct candidates");
      }
      peer = this.createWebRtcSession({
        connectionId: entry.id,
        publicAddresses,
        ...(config.publicHost || entry.webrtcPublicHost ? { publicHost: config.publicHost || entry.webrtcPublicHost } : {}),
        ipv6Enabled: config.ipv6Enabled,
        stunServer: config.stunServer,
        iceServers,
        iceTransportPolicy: gatewayPolicy,
        profile: entry.voiceProfile,
        udpPortRange: config.udpPortRange,
        logger: this.logger,
        microphoneMuted: muted,
        accompanimentActive: offer.accompanimentActive === true,
        onVoiceFrame: (data, codec) => {
          if (isCurrentPeer()) entry.audioTransport?.receiveWebRtc(data, codec);
        },
        onMediaRouteChange: connected => {
          if (isCurrentPeer()) entry.audioTransport?.onMediaRouteChange(connected);
        },
        onVoiceActivity: (clientIds) => {
          if (isCurrentPeer()) sendJson({ type: "voiceActivity", clientIds });
        },
      });
      entry.webrtc = peer;
      const answer = await peer.createAnswer({ type: offer.type, sdp: offer.sdp });
      if (!isCurrentPeer()) {
        try { await peer.close(); } catch { /* a replaced peer may already be closed */ }
        return;
      }
      sendJson({ type: "webrtcAnswer", ...request, payload: { sdp: answer } });
      this.logger.info({ entryId: entry.id }, "WebRTC audio negotiation completed");
    } catch (error: unknown) {
      if (entry.webrtc === peer) {
        entry.webrtc = null;
        entry.audioTransport?.onMediaRouteChange(false);
      }
      try { await peer?.close(); } catch { /* best effort */ }
      if (isCurrent()) {
        try { await entry.tsClient.setAccompanimentActive(false); } catch { /* best effort */ }
        if (!isCurrent()) return;
        this.logger.warn({ entryId: entry.id, err: error instanceof Error ? error.message : String(error) }, "WebRTC audio negotiation failed");
        sendJson({ type: "webrtcError", ...request, code: "WEBRTC_NEGOTIATION_FAILED" });
      }
    }
  }
}

/**
 * Headers Cloudflare adds to proxied requests (including Tunnel origins).
 * Only a configured trusted proxy may assert that a request came through
 * Cloudflare; otherwise a direct client could spoof the adaptive audio path
 * and suppress the legacy Host-based ICE fallback.
 */
export function isCloudflareRequest(request: IncomingMessage, trustedProxies: BlockList): boolean {
  const direct = normalizeClientIp(request.socket.remoteAddress);
  if (!direct || !isTrustedProxy(direct, trustedProxies)) return false;
  const cdnLoop = firstHeader(request.headers["cdn-loop"]);
  return Boolean(
    firstHeader(request.headers["cf-ray"])
    || firstHeader(request.headers["cf-connecting-ip"])
    || (cdnLoop && /\bcloudflare\b/i.test(cdnLoop))
  );
}

export function resolveWebRtcPublicHost(
  request: IncomingMessage,
  options: { allowHostFallback?: boolean } = {},
): string | undefined {
  if (options.allowHostFallback === false) return undefined;
  const origin = firstHeader(request.headers.origin);
  const forwardedHost = firstHeader(request.headers["x-forwarded-host"]);
  const directHost = firstHeader(request.headers.host);
  // The page can be hosted on the ingress gateway while its voice socket is
  // connected to a different relay node. ICE candidates must name the socket's
  // gateway, not the page's Origin.
  for (const candidate of [forwardedHost, directHost, origin]) {
    const host = normalizeWebRtcHost(candidate);
    if (host) return host;
  }
  return undefined;
}

// A reverse proxy on the same host reaches us over loopback, which is also what
// the published host-network container sees. Anything else has to be declared,
// because whoever we believe can choose the address we record.
const DEFAULT_TRUSTED_PROXIES = ["127.0.0.1", "::1"];

/** Build the matcher that decides whether forwarding headers may be believed. */
export function createTrustedProxies(entries: readonly string[] | undefined): BlockList {
  const list = new BlockList();
  const effective = entries?.length ? entries : DEFAULT_TRUSTED_PROXIES;
  for (const entry of effective) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const separator = trimmed.indexOf("/");
    const address = normalizeClientIp(separator === -1 ? trimmed : trimmed.slice(0, separator));
    const family = address ? isIP(address) : 0;
    if (!address || (family !== 4 && family !== 6)) {
      throw new Error(`Invalid WEBSPEAK_TRUSTED_PROXIES entry: ${entry}`);
    }
    if (separator === -1) {
      list.addAddress(address, family === 4 ? "ipv4" : "ipv6");
      continue;
    }
    const prefixText = trimmed.slice(separator + 1);
    const prefix = Number(prefixText);
    if (!/^\d+$/.test(prefixText) || prefix > (family === 4 ? 32 : 128)) {
      throw new Error(`Invalid WEBSPEAK_TRUSTED_PROXIES prefix: ${entry}`);
    }
    list.addSubnet(address, prefix, family === 4 ? "ipv4" : "ipv6");
  }
  return list;
}

function isTrustedProxy(address: string, trustedProxies: BlockList): boolean {
  const family = isIP(address);
  if (family !== 4 && family !== 6) return false;
  return trustedProxies.check(address, family === 4 ? "ipv4" : "ipv6");
}

/**
 * Address to record for a connection. Each proxy appends the peer it accepted,
 * so the chain is read from the hop nearest to us towards the client, and the
 * first address we do not trust is the client. Forwarding headers received
 * directly from an untrusted peer are ignored entirely: that peer can write
 * anything, and whatever we return is shown as the source in the admin
 * connection log.
 */
export function resolveClientIp(
  request: IncomingMessage,
  trustedProxies: BlockList,
  allowCloudflareHeader = true,
): string {
  const direct = normalizeClientIp(request.socket.remoteAddress);
  if (!direct || !isTrustedProxy(direct, trustedProxies)) return direct ?? "unknown";

  const forwarded = firstHeader(request.headers["x-forwarded-for"]);
  const hops: string[] = [];
  if (forwarded) {
    for (const candidate of forwarded.split(",")) {
      const hop = normalizeClientIp(candidate);
      if (hop) hops.push(hop);
    }
    hops.reverse();
  }
  for (const hop of hops) {
    if (!isTrustedProxy(hop, trustedProxies)) return hop;
  }
  if (!hops.length) {
    // A single-hop proxy may be configured to send only X-Real-IP, and
    // cloudflared can expose the client only through CF-Connecting-IP.
    const headers = allowCloudflareHeader ? ["x-real-ip", "cf-connecting-ip"] as const : ["x-real-ip"] as const;
    for (const header of headers) {
      const realIp = normalizeClientIp(firstHeader(request.headers[header]));
      if (realIp && !isTrustedProxy(realIp, trustedProxies)) return realIp;
    }
  }
  // Every address we can see belongs to a proxy we trust. Report the furthest
  // one instead of inventing a client address that was never forwarded.
  return hops.length ? hops[hops.length - 1]! : direct;
}

function normalizeClientIp(value: string | undefined): string | undefined {
  if (!value) return undefined;
  let trimmed = value.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) trimmed = trimmed.slice(1, -1);
  const family = isIP(trimmed);
  if (!family) return undefined;
  if (family === 6) trimmed = new SocketAddress({ address: trimmed, family: "ipv6" }).address;
  if (trimmed.toLowerCase().startsWith("::ffff:")) {
    const mapped = trimmed.slice("::ffff:".length);
    if (isIP(mapped) === 4) trimmed = mapped;
  }
  return isIP(trimmed) ? trimmed : undefined;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function normalizeWebRtcHost(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.split(",", 1)[0]?.trim();
  if (!trimmed || trimmed.toLowerCase() === "null") return undefined;
  try {
    const parsed = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
    return parsed.hostname || undefined;
  } catch {
    return undefined;
  }
}

function sendProtocolError(sendJson: (message: ServerMessage) => void, code: string, message: string, requestId?: string): void {
  sendJson({ type: "error", ...(requestId ? { requestId } : {}), error: { code, message, recoverable: false } });
}

import {
  hasVoiceTurnServer,
  normalizeVoiceIceServers,
  normalizeVoiceIceTransportPolicy,
  VOICE_JITTER_DEFAULT_MS,
  VOICE_JITTER_MAX_MS,
  VOICE_JITTER_MIN_MS,
  VOICE_TURN_MIN_SECRET_LENGTH,
  VOICE_TURN_TTL_DEFAULT_SECONDS,
  VOICE_TURN_TTL_MAX_SECONDS,
  VOICE_TURN_TTL_MIN_SECONDS,
  type VoiceIceServer,
  type VoiceIceTransportPolicy,
} from "../shared/voice-ice.js";
import { createTurnRestCredential, type TurnRestConfig } from "./turn-credentials.js";
import { normalizeVoiceProfileSetting, type VoiceProfileSetting } from "../shared/voice-profile.js";
import {
  ingressModeToAssumeCloudflare,
  normalizeVoiceIngressMode,
  type VoiceIngressMode,
} from "../shared/voice-ingress.js";
import {
  DEFAULT_SCREEN_SHARE_ICE_SERVERS,
  normalizeScreenShareIceServers,
  type ScreenShareIceServer,
} from "../shared/screen-share.js";

export interface VoiceIceConfig {
  servers: VoiceIceServer[];
  turnRest?: TurnRestConfig;
  /** Browser policy; keep `all` for direct UDP-first deployments. */
  transportPolicy: VoiceIceTransportPolicy;
  /** werift policy; use `relay` only when the gateway itself is behind NAT. */
  gatewayTransportPolicy: VoiceIceTransportPolicy;
  /** Per-connection audio profile: `auto` always resolves to adaptive. */
  profile: VoiceProfileSetting;
  opusWebSocket: boolean;
  jitterMaxMs: number;
  /** Compatibility downlink batch tick. 40 ms halves messages and adds up to 20 ms. */
  downlinkFrameMs: 20 | 40;
  /** Explicit browser ingress mode: auto, direct DNS or Cloudflare Tunnel. */
  ingressMode: VoiceIngressMode;
  /** Legacy boolean derived from `ingressMode`; kept for older callers. */
  assumeCloudflare: boolean;
  /** Allow one automatic relay-only WebRTC retry after a direct-path failure. */
  autoRelayRetry: boolean;
}

export interface VoiceIceSettings {
  servers: VoiceIceServer[];
  transportPolicy: VoiceIceTransportPolicy;
  gatewayTransportPolicy: VoiceIceTransportPolicy;
  profile: VoiceProfileSetting;
  opusWebSocket: boolean;
  jitterMaxMs: number;
  downlinkFrameMs: 20 | 40;
  ingressMode: VoiceIngressMode;
  assumeCloudflare: boolean;
  autoRelayRetry: boolean;
}

/** Baseline used when neither the console nor the environment configures a value. */
export const DEFAULT_VOICE_ICE_CONFIG: VoiceIceConfig = {
  servers: [],
  transportPolicy: "all",
  gatewayTransportPolicy: "all",
  profile: "auto",
  // Adaptive clients use Opus when WebCodecs can encode it and silently fall
  // back to PCM otherwise; legacy clients never see this flag.
  opusWebSocket: true,
  jitterMaxMs: VOICE_JITTER_DEFAULT_MS,
  downlinkFrameMs: 20,
  ingressMode: "auto",
  assumeCloudflare: false,
  autoRelayRetry: true,
};

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return fallback;
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

function parseInteger(value: string | undefined, fallback: number, min: number, max: number): number {
  if (!value?.trim()) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function parseStaticServers(raw: string | undefined): VoiceIceServer[] {
  const value = raw?.trim();
  if (!value) return [];
  if (value.startsWith("[") || value.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) return normalizeVoiceIceServers(parsed);
      if (parsed && typeof parsed === "object") return normalizeVoiceIceServers([parsed]);
      return [];
    } catch {
      // Fall through to the convenient comma/space-separated STUN form.
    }
  }
  return normalizeVoiceIceServers(value.split(/[\s,]+/).filter(Boolean).map((urls) => ({ urls })));
}

function parseTurnRestUrls(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  // Environment parsing stays lenient: one bad entry must not disable a
  // previously working TURN deployment during an upgrade.
  const urls = raw.split(/[\s,]+/).filter(Boolean).flatMap((token) => {
    const [server] = normalizeVoiceIceServers([{ urls: token }]);
    if (!server) return [];
    const candidates = Array.isArray(server.urls) ? server.urls : [server.urls];
    return candidates.filter((url) => /^turns?:/i.test(url));
  });
  return [...new Set(urls)].slice(0, 8);
}

export function readVoiceIceConfig(env: NodeJS.ProcessEnv = process.env): VoiceIceConfig {
  const servers = parseStaticServers(env.WEBSPEAK_VOICE_ICE_SERVERS);
  const turnUrls = parseTurnRestUrls(env.WEBSPEAK_TURN_REST_URLS);
  const secret = env.WEBSPEAK_TURN_REST_SECRET?.trim() ?? "";
  const ttlSeconds = parseInteger(env.WEBSPEAK_TURN_REST_TTL_SECONDS, VOICE_TURN_TTL_DEFAULT_SECONDS, VOICE_TURN_TTL_MIN_SECONDS, VOICE_TURN_TTL_MAX_SECONDS);
  const turnRest = turnUrls.length && secret.length >= VOICE_TURN_MIN_SECRET_LENGTH
    ? { urls: turnUrls, secret, ttlSeconds }
    : undefined;
  const legacyAssumeCloudflare = parseBoolean(env.WEBSPEAK_ASSUME_CLOUDFLARE, false);
  const legacyIngressMode: VoiceIngressMode = legacyAssumeCloudflare ? "cloudflare-tunnel" : "auto";
  const ingressMode = env.WEBSPEAK_VOICE_INGRESS_MODE?.trim()
    ? normalizeVoiceIngressMode(env.WEBSPEAK_VOICE_INGRESS_MODE, legacyIngressMode)
    : legacyIngressMode;
  return {
    ...DEFAULT_VOICE_ICE_CONFIG,
    servers,
    ...(turnRest ? { turnRest } : {}),
    transportPolicy: normalizeVoiceIceTransportPolicy(env.WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY),
    gatewayTransportPolicy: normalizeVoiceIceTransportPolicy(env.WEBSPEAK_VOICE_GATEWAY_ICE_TRANSPORT_POLICY),
    profile: normalizeVoiceProfileSetting(env.WEBSPEAK_VOICE_PROFILE),
    // Opus over WebSocket is negotiated only for adaptive clients; browsers
    // without WebCodecs fall back to PCM at runtime.
    opusWebSocket: parseBoolean(env.WEBSPEAK_VOICE_OPUS_WS, true),
    jitterMaxMs: parseInteger(env.WEBSPEAK_VOICE_JITTER_MAX_MS, VOICE_JITTER_DEFAULT_MS, VOICE_JITTER_MIN_MS, VOICE_JITTER_MAX_MS),
    downlinkFrameMs: env.WEBSPEAK_VOICE_FRAME_MS?.trim() === "40" ? 40 : 20,
    ingressMode,
    assumeCloudflare: ingressModeToAssumeCloudflare(ingressMode),
    autoRelayRetry: parseBoolean(env.WEBSPEAK_VOICE_AUTO_RELAY_RETRY, true),
  };
}

/** Build the per-connection list, minting one short-lived TURN credential. */
export function resolveVoiceIceServers(
  config: VoiceIceConfig | undefined,
  sessionId: string,
  nowMs = Date.now(),
): VoiceIceServer[] {
  if (!config) return [];
  const servers = [...config.servers];
  if (config.turnRest) {
    servers.push(createTurnRestCredential(config.turnRest, sessionId, nowMs));
  }
  return normalizeVoiceIceServers(servers);
}

/** Expand configured TURN REST URLs so browsers receive UDP and TCP relay options. */
function screenShareTurnUrls(urls: readonly string[]): string[] {
  const expanded: string[] = [];
  for (const url of urls) {
    const match = /^(turns?):([^?\s]+)/i.exec(url.trim());
    if (!match) continue;
    const scheme = match[1]!.toLowerCase();
    const host = match[2]!;
    const candidates = scheme === "turns"
      ? [`turns:${host}?transport=tcp`]
      : [`turn:${host}?transport=udp`, `turn:${host}?transport=tcp`];
    for (const candidate of candidates) {
      if (!expanded.includes(candidate)) expanded.push(candidate);
    }
  }
  return expanded;
}

/**
 * Screen-share peer connections keep the default public STUN servers and,
 * unless the operator configured an explicit screen-share ICE list, append a
 * per-connection TURN REST credential minted from the voice TURN REST settings.
 * Direct candidates are still gathered first; TURN is only a relay fallback.
 */
export function resolveScreenShareIceServers(
  config: VoiceIceConfig | undefined,
  sessionId: string,
  configured?: readonly ScreenShareIceServer[],
  nowMs = Date.now(),
): ScreenShareIceServer[] {
  if (configured?.length) return normalizeScreenShareIceServers(configured);
  const servers: ScreenShareIceServer[] = DEFAULT_SCREEN_SHARE_ICE_SERVERS.map((server) => ({ ...server }));
  if (config?.turnRest) {
    const urls = screenShareTurnUrls(config.turnRest.urls);
    if (urls.length) servers.push(createTurnRestCredential({ ...config.turnRest, urls }, sessionId, nowMs));
  }
  return normalizeScreenShareIceServers(servers);
}

export function voiceConfigSettings(config: VoiceIceConfig): VoiceIceSettings {
  return {
    servers: normalizeVoiceIceServers(config.servers),
    transportPolicy: config.transportPolicy,
    gatewayTransportPolicy: config.gatewayTransportPolicy,
    profile: config.profile,
    opusWebSocket: config.opusWebSocket,
    jitterMaxMs: config.jitterMaxMs,
    downlinkFrameMs: config.downlinkFrameMs,
    ingressMode: config.ingressMode,
    assumeCloudflare: ingressModeToAssumeCloudflare(config.ingressMode),
    autoRelayRetry: config.autoRelayRetry,
  };
}

export { hasVoiceTurnServer };

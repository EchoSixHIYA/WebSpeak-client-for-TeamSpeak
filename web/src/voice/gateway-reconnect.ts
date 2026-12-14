/**
 * Gateway WebSocket reconnect policy.
 *
 * The voice socket is the control plane, not the media plane. A transport-level
 * close (1006/1011 and friends) must restore the same session automatically,
 * while a server-side terminal decision (kick, admin removal, identity conflict)
 * must stay terminal so the user keeps seeing the real reason. Media recovery
 * itself lives in the composable; this module only answers "reconnect or not"
 * and "how long to wait".
 */

export type GatewayCloseAction = "reconnect" | "identity-in-use" | "terminal";

/** Total reconnect attempts before the UI falls back to its manual retry. */
export const GATEWAY_RECONNECT_MAX_ATTEMPTS = 10;
/** An acknowledged foreground probe must answer within this deadline. */
export const GATEWAY_PROBE_TIMEOUT_MS = 4_000;
/** Application-level liveness ping period while the session is connected. */
export const GATEWAY_HEARTBEAT_INTERVAL_MS = 20_000;
export const GATEWAY_RECONNECT_BASE_DELAY_MS = 1_000;
export const GATEWAY_RECONNECT_MAX_DELAY_MS = 15_000;
/** Identity conflicts usually clear once the previous lease is released. */
export const GATEWAY_IDENTITY_RETRY_DELAY_MS = 2_500;
export const GATEWAY_IDENTITY_MAX_RETRIES = 3;
/** Foreground checks are debounced so tab focus flapping cannot start a storm. */
export const GATEWAY_FOREGROUND_DEBOUNCE_MS = 3_000;

// Ticket-request failures that a retry can actually fix. Everything else the
// join endpoint returns (origin, rate limit, invite, policy or configuration)
// is a static decision: replaying it only delays the reason the user needs.
const RETRYABLE_JOIN_FAILURE_CODES = new Set([
  "REQUEST_FAILED",
  "REQUEST_TIMEOUT",
  "VOICE_GATEWAY_UNAVAILABLE",
  "CONNECTION_FAILED",
]);

// Server teardown reasons that arrive as a clean 1000 close. They are decisions,
// not transport failures: reconnecting would either be rejected again or hide
// the reason the user needs to see.
const TERMINAL_CLOSE_REASONS = new Set([
  "teamSpeak-kicked",
  "teamSpeak-connect-failed",
  "admin-terminated",
  "session-replaced",
]);

// Gateway close codes that describe a rejected session rather than a lost one.
// 4005 (IDENTITY_IN_USE) is handled separately because the previous lease may
// still be releasing for a moment after an abnormal close.
const TERMINAL_CLOSE_CODES = new Set([
  1008, // protocol-error: the gateway rejected the frames we sent
  4001, // join ticket missing/expired
  4002, // invalid target
  4003, // identity rejected
  4004, // TeamSpeak server rejected or full
  4006, // acceleration relay unavailable
]);

/**
 * Decide what an abnormal socket close means for the current session.
 * Codes that are not in the terminal table are retryable, including unmapped
 * 4xxx codes: the bounded budget converges on a terminal state instead of
 * leaving the user on a permanent error.
 */
export function classifyGatewayClose(code: number, reason: string): GatewayCloseAction {
  const normalizedReason = typeof reason === "string" ? reason.trim() : "";
  if (TERMINAL_CLOSE_REASONS.has(normalizedReason)) return "terminal";
  if (code === 4005) return "identity-in-use";
  if (TERMINAL_CLOSE_CODES.has(code)) return "terminal";
  return "reconnect";
}

/**
 * Decide whether a failed /api/join-ticket request deserves another attempt.
 * Transport failures are worth retrying; policy and configuration rejections
 * are reproduced identically by every retry, so they end the automatic flow and
 * keep the manual entry.
 */
export function classifyJoinFailure(code: string): "retry" | "terminal" {
  const normalized = typeof code === "string" ? code.trim().toUpperCase() : "";
  return RETRYABLE_JOIN_FAILURE_CODES.has(normalized) ? "retry" : "terminal";
}

/**
 * Exponential backoff with bounded jitter: 1s, 2s, 4s, 8s, then 15s.
 * Jitter keeps many sessions from reconnecting on the same tick after a
 * gateway restart. Identity conflicts use one short fixed delay instead.
 * The jittered result is clamped as well, so "15s" is a real ceiling including
 * the +/-20% spread.
 */
export function gatewayReconnectDelayMs(
  attempt: number,
  action: GatewayCloseAction,
  random: () => number = Math.random,
): number {
  if (action === "identity-in-use") return GATEWAY_IDENTITY_RETRY_DELAY_MS;
  const safeAttempt = Number.isFinite(attempt) ? Math.max(1, Math.floor(attempt)) : 1;
  const base = Math.min(
    GATEWAY_RECONNECT_BASE_DELAY_MS * 2 ** (safeAttempt - 1),
    GATEWAY_RECONNECT_MAX_DELAY_MS,
  );
  const jitter = base * 0.2 * (random() * 2 - 1);
  return Math.min(GATEWAY_RECONNECT_MAX_DELAY_MS, Math.max(0, Math.round(base + jitter)));
}

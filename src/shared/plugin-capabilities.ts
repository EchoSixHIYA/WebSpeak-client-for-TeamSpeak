/**
 * Explicit host capabilities for independently hosted plugin applications.
 *
 * apiVersion 2 packages without `capabilities` keep the legacy trusted context.
 * New packages must opt into individual host bridges; undeclared RPC calls are
 * rejected by the parent window even if a buggy plugin tries to invoke them.
 */
export const PLUGIN_RPC_PROTOCOL = 1 as const;
export const PLUGIN_RPC_REQUEST_TYPE = "webspeak-app-rpc-request";
export const PLUGIN_RPC_RESPONSE_TYPE = "webspeak-app-rpc-response";

export const PLUGIN_HOST_CAPABILITIES = Object.freeze([
  "host.theme.read",
  "host.window.control",
  "host.session.read",
  "host.audio.read",
  "host.audio.control",
  "host.chat.send",
  "host.directory.read",
] as const);

export type PluginHostCapability = typeof PLUGIN_HOST_CAPABILITIES[number];

export const PLUGIN_WINDOW_ACTIONS = Object.freeze(["minimize", "maximize", "close"] as const);
export type PluginWindowAction = typeof PLUGIN_WINDOW_ACTIONS[number];
export const PLUGIN_AUDIO_ACTIONS = Object.freeze([
  "toggleMicrophone",
  "toggleOutputMute",
  "openSettings",
] as const);
export type PluginAudioAction = typeof PLUGIN_AUDIO_ACTIONS[number];

export interface PluginRpcRequest {
  type: typeof PLUGIN_RPC_REQUEST_TYPE;
  protocol: typeof PLUGIN_RPC_PROTOCOL;
  appId: string;
  requestId: string;
  capability: PluginHostCapability;
  args: Record<string, string | number | boolean>;
}

export type PluginRpcResponse =
  | {
      type: typeof PLUGIN_RPC_RESPONSE_TYPE;
      protocol: typeof PLUGIN_RPC_PROTOCOL;
      appId: string;
      requestId: string;
      ok: true;
      value: unknown;
    }
  | {
      type: typeof PLUGIN_RPC_RESPONSE_TYPE;
      protocol: typeof PLUGIN_RPC_PROTOCOL;
      appId: string;
      requestId: string;
      ok: false;
      code: string;
    };

const CAPABILITY_SET = new Set<string>(PLUGIN_HOST_CAPABILITIES);
const REQUEST_ID = /^[A-Za-z0-9_-]{8,100}$/;
const APP_ID = /^[A-Za-z0-9_-]{8,100}$/;

export function parsePluginCapabilities(value: unknown, apiVersion: 2 | 3): PluginHostCapability[] | undefined {
  if (apiVersion === 2) {
    // v2 is the legacy trusted-context API. Declaring host RPC capabilities on
    // a v2 package must not silently grant (or pretend to grant) v3 bridges.
    if (value !== undefined) throw new Error("PLUGIN_CAPABILITIES_UNSUPPORTED");
    return undefined;
  }
  if (value === undefined) throw new Error("PLUGIN_CAPABILITIES_REQUIRED");
  if (!Array.isArray(value) || value.length > 32 || new Set(value).size !== value.length) {
    throw new Error("PLUGIN_CAPABILITIES_INVALID");
  }
  for (const capability of value) {
    if (typeof capability !== "string" || !CAPABILITY_SET.has(capability)) {
      throw new Error("PLUGIN_CAPABILITY_UNKNOWN");
    }
  }
  return Object.freeze([...value]) as PluginHostCapability[];
}

/** The parent window answers RPC requests only for v3 manifests that declared the capability. */
export function pluginHostCapabilityGranted(
  manifest: { apiVersion: number; capabilities?: readonly string[] },
  capability: string,
): boolean {
  return manifest.apiVersion === 3
    && Array.isArray(manifest.capabilities)
    && manifest.capabilities.includes(capability);
}

export function isPluginRpcRequest(value: unknown, expectedAppId?: string): value is PluginRpcRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const message = value as Record<string, unknown>;
  if (message.type !== PLUGIN_RPC_REQUEST_TYPE || message.protocol !== PLUGIN_RPC_PROTOCOL) return false;
  if (typeof message.appId !== "string" || !APP_ID.test(message.appId)) return false;
  if (expectedAppId && message.appId !== expectedAppId) return false;
  if (typeof message.requestId !== "string" || !REQUEST_ID.test(message.requestId)) return false;
  if (typeof message.capability !== "string" || !CAPABILITY_SET.has(message.capability)) return false;
  if (!message.args || typeof message.args !== "object" || Array.isArray(message.args)) return false;
  if (Object.keys(message.args as Record<string, unknown>).length > 8) return false;
  return Object.values(message.args as Record<string, unknown>).every((arg) =>
    typeof arg === "string" || typeof arg === "number" || typeof arg === "boolean");
}

export function validatePluginRpcArgs(
  capability: PluginHostCapability,
  args: Record<string, string | number | boolean>,
): string | null {
  if (capability === "host.window.control") {
    return typeof args.action === "string"
      && (PLUGIN_WINDOW_ACTIONS as readonly string[]).includes(args.action)
      && Object.keys(args).length === 1
      ? null
      : "PLUGIN_RPC_ARGS_INVALID";
  }
  if (capability === "host.audio.control") {
    return typeof args.action === "string"
      && (PLUGIN_AUDIO_ACTIONS as readonly string[]).includes(args.action)
      && Object.keys(args).length === 1
      ? null
      : "PLUGIN_RPC_ARGS_INVALID";
  }
  if (capability === "host.chat.send") {
    return typeof args.text === "string"
      && args.text.trim().length > 0
      && args.text.length <= 1000
      && !args.text.includes("\u0000")
      && Object.keys(args).length === 1
      ? null
      : "PLUGIN_RPC_ARGS_INVALID";
  }
  if (Object.keys(args).length !== 0) return "PLUGIN_RPC_ARGS_INVALID";
  return null;
}

/** Fixed-window per-app rate guard. Timestamps are injected for tests. */
export class PluginRpcRateLimiter {
  private readonly calls: number[] = [];
  constructor(
    private readonly limit = 30,
    private readonly windowMs = 5_000,
    private readonly now: () => number = Date.now,
  ) {}

  allow(): boolean {
    const current = this.now();
    while (this.calls.length && current - this.calls[0] >= this.windowMs) this.calls.shift();
    if (this.calls.length >= this.limit) return false;
    this.calls.push(current);
    return true;
  }

  reset(): void {
    this.calls.length = 0;
  }
}

export function pluginRpcResponse(
  appId: string,
  requestId: string,
  result: { ok: true; value: unknown } | { ok: false; code: string },
): PluginRpcResponse {
  return {
    type: PLUGIN_RPC_RESPONSE_TYPE,
    protocol: PLUGIN_RPC_PROTOCOL,
    appId,
    requestId,
    ...result,
  } as PluginRpcResponse;
}

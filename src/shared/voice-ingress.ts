/**
 * How browser voice traffic enters the gateway.
 *
 * - `auto`: legacy detection through trusted proxy headers (or the legacy
 *   WEBSPEAK_ASSUME_CLOUDFLARE switch folded into the mode at config load).
 * - `direct-dns`: the public hostname resolves directly to the gateway; the
 *   request Host/Origin may be used to infer the media host.
 * - `cloudflare-tunnel`: web and signalling arrive through Cloudflare Tunnel;
 *   Cloudflare edge hostnames must never become ICE media candidates.
 */
export type VoiceIngressMode = "auto" | "direct-dns" | "cloudflare-tunnel";

export const VOICE_INGRESS_MODES: readonly VoiceIngressMode[] = ["auto", "direct-dns", "cloudflare-tunnel"];

export function isVoiceIngressMode(value: unknown): value is VoiceIngressMode {
  return typeof value === "string" && (VOICE_INGRESS_MODES as readonly string[]).includes(value);
}

/** Lenient parser for environment/platform inputs; unknown values fall back. */
export function normalizeVoiceIngressMode(value: unknown, fallback: VoiceIngressMode = "auto"): VoiceIngressMode {
  if (typeof value !== "string") return fallback;
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized === "auto") return "auto";
  if (normalized === "direct-dns" || normalized === "direct" || normalized === "dns") return "direct-dns";
  if (normalized === "cloudflare-tunnel" || normalized === "tunnel" || normalized === "cloudflare") return "cloudflare-tunnel";
  return fallback;
}

export function legacyAssumeCloudflareToIngressMode(value: boolean): VoiceIngressMode {
  return value ? "cloudflare-tunnel" : "auto";
}

export function ingressModeToAssumeCloudflare(mode: VoiceIngressMode): boolean {
  return mode === "cloudflare-tunnel";
}

export interface VoiceIngressPolicy {
  cloudflareRequest: boolean;
  allowHostFallback: boolean;
}

export function resolveVoiceIngressPolicy(mode: VoiceIngressMode, detectedCloudflare: boolean): VoiceIngressPolicy {
  if (mode === "cloudflare-tunnel") return { cloudflareRequest: true, allowHostFallback: false };
  if (mode === "direct-dns") return { cloudflareRequest: false, allowHostFallback: true };
  return { cloudflareRequest: detectedCloudflare, allowHostFallback: !detectedCloudflare };
}

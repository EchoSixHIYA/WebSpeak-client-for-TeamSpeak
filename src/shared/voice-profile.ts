export type VoiceProfile = "legacy" | "adaptive";
export type VoiceProfileSetting = VoiceProfile | "auto";

/**
 * `auto` is the compatibility-mode default: the AudioWorklet player and raw
 * downlink are used regardless of whether the connection arrived directly or
 * through Cloudflare Tunnel. Explicit `legacy` remains an operator rollback.
 * This only affects the WebSocket compatibility transport; WebRTC sessions do
 * not consult the voice profile.
 */
export function normalizeVoiceProfileSetting(value: unknown): VoiceProfileSetting {
  if (typeof value !== "string") return "auto";
  const normalized = value.trim().toLowerCase();
  return normalized === "legacy" || normalized === "adaptive" ? normalized : "auto";
}

export function resolveVoiceProfile(setting: VoiceProfileSetting, _cloudflareRequest: boolean): VoiceProfile {
  if (setting === "legacy" || setting === "adaptive") return setting;
  return "adaptive";
}

export function isVoiceProfile(value: unknown): value is VoiceProfile {
  return value === "legacy" || value === "adaptive";
}

export function isVoiceProfileSetting(value: unknown): value is VoiceProfileSetting {
  return value === "auto" || isVoiceProfile(value);
}

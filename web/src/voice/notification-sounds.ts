import type { ChannelEventCause } from "../../../src/shared/voice-models.js";
import {
  CHANNEL_SOUND_DEFAULT_URLS,
  CHANNEL_SOUND_SLOTS,
  channelSoundSlotFor,
  channelSoundUrlFromManifest,
  type ChannelSoundEventKind,
  type ChannelSoundSlot,
} from "../../../src/shared/channel-sounds.js";

export { channelSoundSlotFor, CHANNEL_SOUND_SLOTS };
export type { ChannelSoundEventKind, ChannelSoundSlot };

/** Custom prompts keyed by slot; missing slots keep their bundled default. */
export type ChannelSoundManifest = Partial<Record<ChannelSoundSlot, string>>;

/**
 * Load the instance manifest. Every URL must match the exact same-origin shape
 * produced by the gateway; unexpected slots or hosts are ignored, never fetched.
 */
export async function loadChannelSoundManifest(fetcher: typeof fetch = fetch): Promise<ChannelSoundManifest> {
  try {
    const response = await fetcher("/api/channel-sounds", {
      headers: { accept: "application/json" },
      cache: "no-store",
      credentials: "same-origin",
    });
    if (!response.ok) return {};
    const value: unknown = await response.json().catch(() => null);
    if (!value || typeof value !== "object" || !("sounds" in value)) return {};
    const sounds = (value as { sounds?: unknown }).sounds;
    if (!sounds || typeof sounds !== "object" || Array.isArray(sounds)) return {};
    const manifest: ChannelSoundManifest = {};
    for (const slot of CHANNEL_SOUND_SLOTS) {
      const entry = (sounds as Record<string, unknown>)[slot];
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const url = (entry as { url?: unknown }).url;
      if (typeof url === "string" && url === channelSoundUrlFromManifest(slot, url)) manifest[slot] = url;
    }
    return manifest;
  } catch {
    return {};
  }
}

export function channelSoundUrlFor(slot: ChannelSoundSlot, manifest: ChannelSoundManifest = {}): string {
  return manifest[slot] ?? CHANNEL_SOUND_DEFAULT_URLS[slot];
}

/** Bundled prompt for an event; useful for tests and non-manifest callers. */
export function channelSoundUrl(kind: ChannelSoundEventKind, cause?: ChannelEventCause): string {
  return CHANNEL_SOUND_DEFAULT_URLS[channelSoundSlotFor(kind, cause)];
}

/** Every bundled prompt, in slot order. */
export const CHANNEL_SOUND_URLS: readonly string[] = CHANNEL_SOUND_SLOTS.map(slot => CHANNEL_SOUND_DEFAULT_URLS[slot]);

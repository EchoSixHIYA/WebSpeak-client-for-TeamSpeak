import { gatewayUrl } from "../services/gateway.js";
import type { ChannelEventCause } from "../../../src/shared/voice-models.js";
import {
  CHANNEL_SOUND_DEFAULT_URLS,
  CHANNEL_SOUND_SLOTS,
  channelSoundDefaultUrl,
  isChannelSoundLanguage,
  type ChannelSoundLanguage,
  channelSoundSlotFor,
  channelSoundUrlFromManifest,
  type ChannelSoundEventKind,
  type ChannelSoundSlot,
} from "../../../src/shared/channel-sounds.js";

export { channelSoundSlotFor, CHANNEL_SOUND_SLOTS };
export type { ChannelSoundEventKind, ChannelSoundSlot };

export interface ChannelSoundManifest {
  defaultLanguage: ChannelSoundLanguage;
  sounds: Partial<Record<ChannelSoundSlot, string>>;
}

export const DEFAULT_CHANNEL_SOUND_MANIFEST: ChannelSoundManifest = { defaultLanguage: "zh", sounds: {} };

/**
 * Load the instance manifest. Every URL must match the exact relative path
 * produced by the gateway; unexpected slots or hosts are ignored, never fetched.
 */
export async function loadChannelSoundManifest(fetcher: typeof fetch = fetch): Promise<ChannelSoundManifest> {
  try {
    const response = await fetcher(gatewayUrl("/api/channel-sounds"), {
      headers: { accept: "application/json" },
      cache: "no-store",
      credentials: "same-origin",
    });
    if (!response.ok) return DEFAULT_CHANNEL_SOUND_MANIFEST;
    const value: unknown = await response.json().catch(() => null);
    if (!value || typeof value !== "object" || !("sounds" in value)) return DEFAULT_CHANNEL_SOUND_MANIFEST;
    const sounds = (value as { sounds?: unknown }).sounds;
    if (!sounds || typeof sounds !== "object" || Array.isArray(sounds)) return DEFAULT_CHANNEL_SOUND_MANIFEST;
    const manifest: ChannelSoundManifest = {
      defaultLanguage: "defaultLanguage" in value && isChannelSoundLanguage(value.defaultLanguage) ? value.defaultLanguage : "zh",
      sounds: {},
    };
    for (const slot of CHANNEL_SOUND_SLOTS) {
      const entry = (sounds as Record<string, unknown>)[slot];
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const url = (entry as { url?: unknown }).url;
      if (typeof url === "string" && url === channelSoundUrlFromManifest(slot, url)) manifest.sounds[slot] = gatewayUrl(url);
    }
    return manifest;
  } catch {
    return DEFAULT_CHANNEL_SOUND_MANIFEST;
  }
}

export function channelSoundUrlFor(slot: ChannelSoundSlot, manifest: ChannelSoundManifest = DEFAULT_CHANNEL_SOUND_MANIFEST): string {
  return manifest.sounds[slot] ?? channelSoundDefaultUrl(manifest.defaultLanguage, slot);
}

/** Bundled prompt for an event; useful for tests and non-manifest callers. */
export function channelSoundUrl(kind: ChannelSoundEventKind, cause?: ChannelEventCause): string {
  return CHANNEL_SOUND_DEFAULT_URLS[channelSoundSlotFor(kind, cause)];
}

/** Every bundled prompt, in slot order. */
export const CHANNEL_SOUND_URLS: readonly string[] = CHANNEL_SOUND_SLOTS.map(slot => CHANNEL_SOUND_DEFAULT_URLS[slot]);

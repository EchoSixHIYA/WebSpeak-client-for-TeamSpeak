import type { ChannelEventCause } from "./voice-models.js";

/** Instance-wide prompts played when members enter or leave the current channel. */
export const CHANNEL_SOUND_SLOTS = ["channel-enter", "channel-exit", "channel-disconnect"] as const;
export type ChannelSoundSlot = (typeof CHANNEL_SOUND_SLOTS)[number];

export type ChannelSoundEventKind = "channelEnter" | "channelExit";

export const CHANNEL_SOUND_LANGUAGES = ["zh", "en"] as const;
export type ChannelSoundLanguage = (typeof CHANNEL_SOUND_LANGUAGES)[number];

/** Bundled TeamSpeak prompts; administrators can switch the instance default. */
export const CHANNEL_SOUND_URLS_BY_LANGUAGE: Record<ChannelSoundLanguage, Record<ChannelSoundSlot, string>> = {
  zh: {
    "channel-enter": "/sounds/ts3-zh/channel-enter.wav",
    "channel-exit": "/sounds/ts3-zh/channel-exit.wav",
    "channel-disconnect": "/sounds/ts3-zh/channel-disconnect.wav",
  },
  en: {
    "channel-enter": "/sounds/ts3-en/channel-enter.wav",
    "channel-exit": "/sounds/ts3-en/channel-exit.wav",
    "channel-disconnect": "/sounds/ts3-en/channel-disconnect.wav",
  },
};

/** Chinese remains the fallback when no manifest or language setting is available. */
export const CHANNEL_SOUND_DEFAULT_URLS: Record<ChannelSoundSlot, string> = CHANNEL_SOUND_URLS_BY_LANGUAGE.zh;

export function isChannelSoundLanguage(value: unknown): value is ChannelSoundLanguage {
  return typeof value === "string" && (CHANNEL_SOUND_LANGUAGES as readonly string[]).includes(value);
}

export function channelSoundDefaultUrl(language: ChannelSoundLanguage, slot: ChannelSoundSlot): string {
  return CHANNEL_SOUND_URLS_BY_LANGUAGE[language][slot];
}

export const CHANNEL_SOUND_MAX_BYTES = 2 * 1024 * 1024;
export const CHANNEL_SOUND_MAX_SECONDS = 10;

export interface ChannelSoundInfo {
  slot: ChannelSoundSlot;
  custom: boolean;
  name?: string;
  mime?: string;
  size?: number;
  updatedAt?: string;
  version?: string;
}

export interface ChannelSoundSummary extends ChannelSoundInfo {
  /** Uploaded versioned URL, or the bundled default for the selected language. */
  url: string;
}

export function isChannelSoundSlot(value: unknown): value is ChannelSoundSlot {
  return typeof value === "string" && (CHANNEL_SOUND_SLOTS as readonly string[]).includes(value);
}

/**
 * Connection leaves must not be mistaken for ordinary channel switches: they
 * use the dedicated disconnect prompt instead of the generic exit prompt.
 */
export function channelSoundSlotFor(kind: ChannelSoundEventKind, cause?: ChannelEventCause): ChannelSoundSlot {
  if (kind === "channelEnter") return "channel-enter";
  return cause === "connection" ? "channel-disconnect" : "channel-exit";
}

/** Versioned URL used by both the public manifest and the admin preview. */
export function channelSoundPublicUrl(slot: ChannelSoundSlot, version: string): string {
  return `/api/channel-sounds/${slot}?v=${encodeURIComponent(version)}`;
}

export function channelSoundSummary(info: ChannelSoundInfo, language: ChannelSoundLanguage): ChannelSoundSummary {
  const url = info.custom && info.version
    ? channelSoundPublicUrl(info.slot, info.version)
    : channelSoundDefaultUrl(language, info.slot);
  return { ...info, url };
}

/**
 * Accept only the exact same-origin URL shape produced by this server, or one
 * of the two bundled default paths. A manifest entry can never redirect a
 * visitor's browser to a third-party host.
 */
export function channelSoundUrlFromManifest(slot: ChannelSoundSlot, value: unknown): string {
  if (typeof value === "string") {
    if (new RegExp(`^/api/channel-sounds/${slot}\\?v=[a-f0-9]{64}$`).test(value)) return value;
    if (value === CHANNEL_SOUND_URLS_BY_LANGUAGE.zh[slot] || value === CHANNEL_SOUND_URLS_BY_LANGUAGE.en[slot]) return value;
  }
  return CHANNEL_SOUND_DEFAULT_URLS[slot];
}

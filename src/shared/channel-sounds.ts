import type { ChannelEventCause } from "./voice-models.js";

/** Instance-wide prompts played when members enter or leave the current channel. */
export const CHANNEL_SOUND_SLOTS = ["channel-enter", "channel-exit", "channel-disconnect"] as const;
export type ChannelSoundSlot = (typeof CHANNEL_SOUND_SLOTS)[number];

export type ChannelSoundEventKind = "channelEnter" | "channelExit";

/** Bundled zh-CN TeamSpeak prompts used until an administrator uploads a replacement. */
export const CHANNEL_SOUND_DEFAULT_URLS: Record<ChannelSoundSlot, string> = {
  "channel-enter": "/sounds/ts3-zh/channel-enter.wav",
  "channel-exit": "/sounds/ts3-zh/channel-exit.wav",
  "channel-disconnect": "/sounds/ts3-zh/channel-disconnect.wav",
};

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
  /** Bundled default or the versioned public URL of the uploaded prompt. */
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

/**
 * Accept only the exact same-origin URL shape produced by this server. A
 * manifest entry can never redirect a visitor's browser to a third-party host.
 */
export function channelSoundUrlFromManifest(slot: ChannelSoundSlot, value: unknown): string {
  if (typeof value === "string" && new RegExp(`^/api/channel-sounds/${slot}\\?v=[a-f0-9]{64}$`).test(value)) return value;
  return CHANNEL_SOUND_DEFAULT_URLS[slot];
}

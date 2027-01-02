import { preferenceStorage } from "../services/preference-storage.js";
import type { ScreenShareOutputSettings } from "./screen-share-quality.js";

export type ScreenShareResolutionPreset = "source" | "720p" | "1080p" | "1440p" | "2160p";

export type ScreenShareBitratePreset = "auto" | "1.5" | "3" | "5" | "8" | "12";

interface ScreenShareResolutionOption {
  value: ScreenShareResolutionPreset;
  width?: number;
  height?: number;
  label: string;
}

interface ScreenShareBitrateOption {
  value: ScreenShareBitratePreset;
  bitrate?: number;
  label: string;
}

export const resolutionOptions: ScreenShareResolutionOption[] = [
  { value: "source", label: "screenShareResolutionSource" },
  { value: "720p", width: 1280, height: 720, label: "screenShareResolution720p" },
  { value: "1080p", width: 1920, height: 1080, label: "screenShareResolution1080p" },
  { value: "1440p", width: 2560, height: 1440, label: "screenShareResolution1440p" },
  { value: "2160p", width: 3840, height: 2160, label: "screenShareResolution2160p" },
];
export const frameRateOptions = [5, 10, 15, 24, 30, 60];
export const bitrateOptions: ScreenShareBitrateOption[] = [
  { value: "auto", label: "screenShareBitrateAuto" },
  { value: "1.5", bitrate: 1_500_000, label: "screenShareBitrate1_5M" },
  { value: "3", bitrate: 3_000_000, label: "screenShareBitrate3M" },
  { value: "5", bitrate: 5_000_000, label: "screenShareBitrate5M" },
  { value: "8", bitrate: 8_000_000, label: "screenShareBitrate8M" },
  { value: "12", bitrate: 12_000_000, label: "screenShareBitrate12M" },
];
export const codecOptions = ["auto", "h264", "av1", "vp8"] as const;
export const audioOptions = [0, 64, 128, 192, 256];
export const preferenceOptions = [
  { value: "detail", label: "screenShareDetail" },
  { value: "motion", label: "screenShareMotion" },
  { value: "balanced", label: "screenShareBalanced" },
] as const;
export const adaptiveOptions = [
  { value: "off", label: "screenShareAdaptiveOff" },
  { value: "fps", label: "screenShareAdaptiveFps" },
  { value: "step", label: "screenShareAdaptiveStep" },
] as const;

export function loadSharePreferences() {
  const read = (name: string) => preferenceStorage.getItem("webspeak:screen-share-" + name);
  const resolution = read("resolution");
  const bitrate = read("bitrate");
  const frameRate = Number(read("framerate"));
  const codec = read("codec");
  const audio = read("audio");
  const preference = read("preference");
  const adaptive = read("adaptive");
  return {
    resolutionPreset: resolutionOptions.find(option => option.value === resolution)?.value ?? "1080p",
    frameRate: frameRateOptions.includes(frameRate) ? frameRate : 60,
    bitratePreset: bitrateOptions.find(option => option.value === bitrate)?.value ?? "auto",
    codec: codecOptions.find(value => value === codec) ?? "auto",
    preference: preferenceOptions.find(option => option.value === preference)?.value ?? "motion",
    audioKbps: audio && audioOptions.includes(+audio) ? +audio : 128,
    // Earlier clients persisted the checkbox as "true" or "false".
    adaptive: adaptive === "false" ? "off" as const : adaptiveOptions.find(option => option.value === adaptive)?.value ?? "step",
  };
}

export type SharePreferences = ReturnType<typeof loadSharePreferences>;

export function saveSharePreferences(settings: SharePreferences) {
  const write = (name: string, value: string | number | boolean) =>
    preferenceStorage.setItem("webspeak:screen-share-" + name, String(value));
  write("resolution", settings.resolutionPreset);
  write("framerate", settings.frameRate);
  write("bitrate", settings.bitratePreset);
  write("codec", settings.codec);
  write("preference", settings.preference);
  write("audio", settings.audioKbps);
  write("adaptive", settings.adaptive === "fps" ? "fps" : settings.adaptive !== "off");
}

export function shareRequest(settings: SharePreferences): [audio: boolean, output: ScreenShareOutputSettings] {
  const preset = resolutionOptions.find(option => option.value === settings.resolutionPreset);
  const bitrate = bitrateOptions.find(option => option.value === settings.bitratePreset)?.bitrate;
  return [settings.audioKbps > 0, {
    ...(preset?.width && preset.height ? { maxWidth: preset.width, maxHeight: preset.height } : {}),
    maxFrameRate: settings.frameRate,
    codec: settings.codec,
    preference: settings.preference,
    autoDowngrade: settings.adaptive !== "off",
    ...(settings.adaptive === "fps" ? { onlyReduceFrameRate: true } : {}),
    ...(settings.audioKbps ? { audioBitrate: settings.audioKbps * 1000 } : {}),
    ...(bitrate ? { maxBitrate: bitrate } : {}),
  }];
}

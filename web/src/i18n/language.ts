import { preferenceStorage } from "../services/preference-storage.js";
export type Language = "zh" | "en" | "de" | "ru" | "ja";

export function getInitialLanguage(): Language {
  const stored = preferenceStorage.getItem("webspeak:language");
  if (stored === "zh" || stored === "en" || stored === "de" || stored === "ru" || stored === "ja") return stored;
  if (typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("zh")) return "zh";
  if (typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("de")) return "de";
  if (typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("ru")) return "ru";
  if (typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("ja")) return "ja";
  return "en";
}

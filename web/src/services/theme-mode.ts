export type ThemeMode = "system" | "light" | "dark";

const THEME_KEY = "webspeak:theme";
export const BUILTIN_PRO_LIGHT_SKIN_ID = "builtin.pro-light";
export const BUILTIN_PRO_DARK_SKIN_ID = "builtin.pro-dark";

export function getStoredTheme(): ThemeMode {
  let value: string | null = null;
  try { value = typeof localStorage === "undefined" ? null : localStorage.getItem(THEME_KEY); }
  catch { /* A restricted browser still has a usable system theme. */ }
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}

export function isDarkTheme(theme: ThemeMode): boolean {
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)").matches
    : false;
}

/** Default built-in Pro skin for visitors without an explicit choice: follows the stored/system theme. */
export function defaultProSkinId(): string {
  return isDarkTheme(getStoredTheme()) ? BUILTIN_PRO_DARK_SKIN_ID : BUILTIN_PRO_LIGHT_SKIN_ID;
}

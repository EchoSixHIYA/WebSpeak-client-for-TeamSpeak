import { preferenceStorage } from "./preference-storage.js";
export type ThemeMode = "system" | "light" | "dark";

import lightManifest from "../skins/builtin/light/manifest.json";
import lightCss from "../skins/builtin/light/skin.css?inline";
import darkManifest from "../skins/builtin/dark/manifest.json";
import darkCss from "../skins/builtin/dark/skin.css?inline";

const THEME_KEY = "webspeak:theme";
const SKIN_STYLE_ELEMENT_ID = "webspeak-active-built-in-skin";
const LIGHT_THEME_COLOR = "#f5f7f8";
const DARK_THEME_COLOR = "#0e1214";
let activeThemeMode: ThemeMode = "system";

const builtinSkins = {
  light: { manifest: lightManifest, css: lightCss },
  dark: { manifest: darkManifest, css: darkCss },
} as const;

export function getBuiltinSkinCss(theme: Exclude<ThemeMode, "system">): string {
  return theme === "dark" ? builtinSkins.dark.css : builtinSkins.light.css;
}

export function getStoredTheme(): ThemeMode {
  let value: string | null = null;
  try { value = typeof localStorage === "undefined" ? null : localStorage.getItem(THEME_KEY); }
  catch { /* A restricted browser still has a usable system theme. */ }
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}

const BUILTIN_SKIN_IDS = new Set([
  builtinSkins.light.manifest.id,
  builtinSkins.dark.manifest.id,
  "builtin.pro-light",
  "builtin.pro-dark",
]);

export function applyTheme(theme: ThemeMode, options: { preserveCustomSkins?: boolean; builtinSkinId?: string } = {}): void {
  if (typeof document === "undefined") return;
  activeThemeMode = theme;
  const root = document.documentElement;
  const dark = isDarkTheme(theme);
  const activeSkin = isDarkTheme(theme) ? builtinSkins.dark : builtinSkins.light;

  // Keep data-theme for the admin console's independent appearance rules.
  // Built-in skin CSS is scoped to public roots and can never restyle /admin.
  root.dataset.theme = theme;
  root.dataset.wsAppearance = dark ? "dark" : "light";
  if (root.style) root.style.colorScheme = dark ? "dark" : "light";
  if (typeof document.querySelector === "function" && typeof document.createElement === "function" && document.head) {
    let themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!themeColor) {
      themeColor = document.createElement("meta");
      themeColor.name = "theme-color";
      document.head.append(themeColor);
    }
    themeColor.content = dark ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
  }
  document.querySelectorAll<HTMLElement>(".ws-skin-root").forEach((clientRoot) => {
    const currentSkin = clientRoot.dataset.wsSkin;
    const isCustomSkin = !currentSkin || !BUILTIN_SKIN_IDS.has(currentSkin);
    if (options.preserveCustomSkins && currentSkin && isCustomSkin) return;
    if (options.builtinSkinId) {
      clientRoot.dataset.wsSkin = options.builtinSkinId;
    } else if (currentSkin === "builtin.pro-light" || currentSkin === "builtin.pro-dark") {
      clientRoot.dataset.wsSkin = dark ? "builtin.pro-dark" : "builtin.pro-light";
    } else {
      clientRoot.dataset.wsSkin = activeSkin.manifest.id;
    }
  });

  let style = document.getElementById(SKIN_STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement("style");
    style.id = SKIN_STYLE_ELEMENT_ID;
    style.dataset.skinPackage = activeSkin.manifest.id;
    document.head.append(style);
  }
  style.dataset.skinPackage = activeSkin.manifest.id;
  style.textContent = activeSkin.css;
}

export function saveTheme(theme: ThemeMode, options: { preserveCustomSkins?: boolean; builtinSkinId?: string } = {}): void {
  preferenceStorage.setItem(THEME_KEY, theme);
  applyTheme(theme, options);
}

export function isDarkTheme(theme: ThemeMode): boolean {
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)").matches
    : false;
}

export function nextTheme(theme: ThemeMode): ThemeMode {
  return isDarkTheme(theme) ? "light" : "dark";
}

applyTheme(getStoredTheme());

if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
  const systemColorScheme = window.matchMedia("(prefers-color-scheme: dark)");
  const updateSystemSkin = () => {
    if (activeThemeMode === "system") applyTheme("system", { preserveCustomSkins: true });
  };
  if (systemColorScheme.addEventListener) systemColorScheme.addEventListener("change", updateSystemSkin);
  else systemColorScheme.addListener?.(updateSystemSkin);
}

import type { SiteLanguage } from "../../../src/site-copy.js";

// Display names belong to the catalog. Translations never change a stored skin ID.
const labels = new Map<string, Record<SiteLanguage, string>>([
  ["official.modern-light", { zh: "日间模式Pro", en: "Day mode Pro", de: "Tagesmodus Pro", ru: "Дневной режим Pro", ja: "昼モード Pro" }],
  ["official.modern-dark", { zh: "夜间模式Pro", en: "Night mode Pro", de: "Nachtmodus Pro", ru: "Ночной режим Pro", ja: "夜モード Pro" }],
]);

export function bundledSkinLabel(id: string, language: SiteLanguage): string | undefined {
  return labels.get(id)?.[language];
}

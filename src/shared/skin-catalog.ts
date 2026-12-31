export interface SkinCatalogEntry {
  id: string;
  name: string;
  version: string;
  author: string;
  license: string;
  description?: string;
  minAppVersion: string;
  previewUrl?: string;
  previewMimeType?: string;
  installedAt: number;
  builtIn?: boolean;
  enabled?: boolean;
  previewKind?: "day" | "night" | "illusia";
}

/** Applied when the instance has no explicit default. Keep the CSS-only recovery skins independent. */
export const DEFAULT_SKIN_ID = "official.modern-light";

/** Trusted release assets only. Entries bypass third-party consent and must never come from an instance or store. */
export const FIRST_PARTY_SKIN_PACKAGES = [
  {
    id: DEFAULT_SKIN_ID,
    name: "日间模式Pro",
    description: "A light split workspace with adjustable panels and a compact connection form.",
    file: "modern-light.wskin",
    previewKind: "day" as const,
  },
  {
    id: "official.modern-dark",
    name: "夜间模式Pro",
    description: "A dark split workspace with adjustable panels and a compact connection form.",
    file: "modern-dark.wskin",
    previewKind: "night" as const,
  },
].map(entry => ({
  ...entry,
  author: "OddTurtleHead & WebSpeak Project",
  version: "1.0.2",
  license: "AGPL-3.0-only",
  minAppVersion: "0.3.8",
}));

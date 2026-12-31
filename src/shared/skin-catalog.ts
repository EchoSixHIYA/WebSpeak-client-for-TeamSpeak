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

/** Trusted release assets only. Entries bypass third-party consent and must never come from an instance or store. */
export const FIRST_PARTY_SKIN_PACKAGES = [
  {
    id: "official.modern-light",
    name: "Modern Light",
    description: "A light split workspace with adjustable panels and a compact connection form.",
    file: "modern-light.wskin",
  },
  {
    id: "official.modern-dark",
    name: "Modern Dark",
    description: "A dark split workspace with adjustable panels and a compact connection form.",
    file: "modern-dark.wskin",
  },
].map(entry => ({
  ...entry,
  author: "OddTurtleHead & WebSpeak Project",
  version: "1.0.0",
  license: "AGPL-3.0-only",
  minAppVersion: "0.3.7",
}));

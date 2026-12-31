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

/** Applied when the instance has no explicit default. */
export const DEFAULT_SKIN_ID = "builtin.pro-light";

export interface FirstPartySkinPackage {
  id: string;
  name: string;
  description: string;
  file: string;
  author: string;
  version: string;
  license: string;
  minAppVersion: string;
}

/** Trusted release assets only. Entries bypass third-party consent and must never come from an instance or store. */
export const FIRST_PARTY_SKIN_PACKAGES: readonly FirstPartySkinPackage[] = [];

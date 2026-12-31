import { DEFAULT_SKIN_ID } from "../../../src/shared/skin-catalog.js";
import type { InstalledSkin } from "./skin-pack.js";
import { preferenceStorage } from "./preference-storage.js";

type Loaders = ReadonlyMap<string, () => Promise<InstalledSkin>>;
let loaders: Loaders = new Map();

/** Warm only the likely public page chunk. The directory still decides the
 * instance default, and the runtime checks the final ID, version and consent. */
export function registerBundledSkins(entries: Loaders, publicPage: boolean): void {
  loaders = entries;
  if (!publicPage) return;
  const id = preferenceStorage.getItem("webspeak:skin-choice")
    || document.querySelector<HTMLMetaElement>('meta[name="webspeak-default-skin"]')?.content
    || preferenceStorage.getItem("webspeak:active-skin") || DEFAULT_SKIN_ID;
  void loadPrecompiledSkin(id);
}

export async function loadPrecompiledSkin(id: string, version?: string): Promise<InstalledSkin | null> {
  const load = loaders.get(id);
  if (!load) return null;
  try {
    const skin = await load();
    if (skin.id === id && (!version || skin.version === version)) return skin;
  } catch { /* Cached clients can outlive a hashed chunk. Use the .wskin path. */ }
  return null;
}

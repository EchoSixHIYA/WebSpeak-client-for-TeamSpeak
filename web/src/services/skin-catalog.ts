import type { SkinCatalogEntry } from "../../../src/shared/skin-catalog.js";
import { createSkinOperation, type SkinLoadOptions } from "./skin-operation.js";
export type { SkinCatalogEntry } from "../../../src/shared/skin-catalog.js";

export const BUILTIN_ILLUSIA_SKIN_ID = "community.illusia-voice";
export const BUILTIN_KAAK_SKIN_ID = "community.kaak-voice";
export const BUILTIN_CLASSIC_SKIN_ID = "community.ts3-classic-console";

/**
 * Skins that keep the host's default voice workspace, so the host plugin
 * launcher lives in its header and the application library opens as a drawer
 * below it. Full-surface skins (KAAK, Classic) either declare their own
 * launcher presentation or fall back to the centred dialog. This is a
 * presentation rule only; it is deliberately independent of the instance
 * authorization allowlist.
 */
export const HOST_DEFAULT_TOOLBAR_SKIN_IDS: ReadonlySet<string> = new Set([
  "builtin.light",
  "builtin.dark",
  BUILTIN_ILLUSIA_SKIN_ID,
]);

export const BUILTIN_SKIN_CATALOG: SkinCatalogEntry[] = [
  {
    id: "builtin.light",
    name: "Day mode",
    version: "1.0.2",
    author: "WebSpeak",
    license: "AGPL-3.0-only",
    description: "The default light appearance.",
    minAppVersion: "0.2.6",
    installedAt: 0,
    builtIn: true,
    previewKind: "day",
  },
  {
    id: "builtin.dark",
    name: "Night mode",
    version: "1.0.2",
    author: "WebSpeak",
    license: "AGPL-3.0-only",
    description: "The default dark appearance.",
    minAppVersion: "0.2.6",
    installedAt: 0,
    builtIn: true,
    previewKind: "night",
  },
  {
    id: BUILTIN_ILLUSIA_SKIN_ID,
    name: "ILLUSIA风",
    version: "2.0.2",
    author: "WebSpeak Project",
    license: "All rights reserved",
    description: "A bright original-character art skin with a safe declarative live-channel badge.",
    minAppVersion: "0.2.7",
    previewUrl: "/skins/illusia-voice-preview.webp",
    installedAt: 0,
    builtIn: true,
    previewKind: "illusia",
  },
  {
    id: BUILTIN_KAAK_SKIN_ID,
    name: "KAAK",
    version: "3.1.134",
    author: "WebSpeak Project",
    license: "AGPL-3.0-only",
    description: "A KOOK-inspired WebSpeak skin with a split-screen connection home, searchable server header, TeamSpeak banner, nested channel members, unified chat with local history, and a compact audio dock.",
    minAppVersion: "0.3.2",
    installedAt: 0,
    builtIn: true,
  },
  {
    id: BUILTIN_CLASSIC_SKIN_ID,
    name: "Classic",
    version: "4.1.22",
    author: "WebSpeak Community",
    license: "CC-BY-4.0",
    description: "A community visual homage to the classic TeamSpeak 3 light desktop client for both the connection page and the voice workspace: a classic group-box connect window, a compact icon toolbar, a full-height server tree with members, a SERVER INFORMATION facts pane and a bottom SERVER LOG with chat.",
    minAppVersion: "0.3.4-dev.1",
    installedAt: 0,
    builtIn: true,
  },
];

const BUILTIN_ILLUSIA_PACKAGE_URL = "/skins/illusia-voice.wskin";
const BUILTIN_KAAK_PACKAGE_URL = "/skins/kaak-voice.wskin";
const BUILTIN_CLASSIC_PACKAGE_URL = "/skins/ts3-classic-console.wskin";
let publicDirectoryLoaded = false;
let publicEnabledSkinIds = new Set<string>(BUILTIN_SKIN_CATALOG.map((skin) => skin.id));
let publicDefaultSkinId = "builtin.light";
let pendingDirectory: ReturnType<typeof createSkinOperation> | null = null;

export function getPublicDefaultSkinId(): string {
  return isPublicSkinEnabled(publicDefaultSkinId) ? publicDefaultSkinId : "builtin.light";
}

export function isPublicSkinEnabled(id: string): boolean {
  if (BUILTIN_SKIN_CATALOG.some((skin) => skin.id === id)) return true;
  return !publicDirectoryLoaded || publicEnabledSkinIds.has(id);
}

export function getBundledSkinPackageUrl(id: string): string | null {
  if (id === BUILTIN_ILLUSIA_SKIN_ID) return BUILTIN_ILLUSIA_PACKAGE_URL;
  if (id === BUILTIN_KAAK_SKIN_ID) return BUILTIN_KAAK_PACKAGE_URL;
  if (id === BUILTIN_CLASSIC_SKIN_ID) return BUILTIN_CLASSIC_PACKAGE_URL;
  return null;
}

export async function listPublicSkins(options: SkinLoadOptions = {}): Promise<SkinCatalogEntry[]> {
  options.signal?.throwIfAborted();
  pendingDirectory?.cancel();
  const operation = createSkinOperation(options);
  pendingDirectory = operation;
  try {
    const response = await operation.wait(fetch("/api/skins", { headers: { accept: "application/json" }, cache: "no-cache", signal: operation.signal }));
    if (!response.ok) throw new Error("Skin directory unavailable");
    const payload: unknown = await operation.wait(response.json());
    if (!payload || typeof payload !== "object" || !Array.isArray((payload as { skins?: unknown }).skins)) throw new Error("Invalid skin directory");
    const directorySkins = (payload as { skins: unknown[] }).skins.flatMap((value) => {
      if (!value || typeof value !== "object") return [];
      const skin = value as Record<string, unknown>;
      if (typeof skin.id !== "string" || !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(skin.id) || skin.id.startsWith("builtin.") || BUILTIN_SKIN_CATALOG.some((entry) => entry.id === skin.id)) return [];
      if ([skin.name, skin.version, skin.author, skin.license, skin.minAppVersion].some((field) => typeof field !== "string")) return [];
      const previewUrl = typeof skin.previewUrl === "string" && skin.previewUrl === `/api/skins/${skin.id}/preview` ? skin.previewUrl : undefined;
      return [{
        id: skin.id,
        name: skin.name as string,
        version: skin.version as string,
        author: skin.author as string,
        license: skin.license as string,
        minAppVersion: skin.minAppVersion as string,
        ...(typeof skin.description === "string" ? { description: skin.description } : {}),
        ...(previewUrl ? { previewUrl } : {}),
        installedAt: Number.isFinite(skin.installedAt) ? Number(skin.installedAt) : 0,
        enabled: skin.enabled !== false,
      }];
    });
    publicDirectoryLoaded = true;
    publicEnabledSkinIds = new Set([
      ...BUILTIN_SKIN_CATALOG.map((skin) => skin.id),
      ...directorySkins.filter((skin) => skin.enabled).map((skin) => skin.id),
    ]);
    const requestedDefault = (payload as { defaultSkinId?: unknown }).defaultSkinId;
    publicDefaultSkinId = typeof requestedDefault === "string" && publicEnabledSkinIds.has(requestedDefault) ? requestedDefault : "builtin.light";
    return [...BUILTIN_SKIN_CATALOG, ...directorySkins.filter((skin) => skin.enabled)];
  } catch {
    operation.check();
    publicDirectoryLoaded = false;
    publicEnabledSkinIds = new Set(BUILTIN_SKIN_CATALOG.map((skin) => skin.id));
    publicDefaultSkinId = "builtin.light";
    return BUILTIN_SKIN_CATALOG;
  } finally {
    operation.finish();
    if (pendingDirectory === operation) pendingDirectory = null;
  }
}

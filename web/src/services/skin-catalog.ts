import { gatewayUrl } from "./gateway.js";
import { FIRST_PARTY_SKIN_PACKAGES, type SkinCatalogEntry } from "../../../src/shared/skin-catalog.js";
import { defaultProSkinId } from "./theme-mode.js";
import { createSkinOperation, type SkinLoadOptions } from "./skin-operation.js";
export type { SkinCatalogEntry } from "../../../src/shared/skin-catalog.js";

export const BUILTIN_ILLUSIA_SKIN_ID = "community.illusia-voice";
export const BUILTIN_KAAK_SKIN_ID = "community.kaak-voice";
export const BUILTIN_CLASSIC_SKIN_ID = "community.ts3-classic-console";

export const BUILTIN_SKIN_CATALOG: SkinCatalogEntry[] = [
  {
    id: "builtin.pro-light",
    name: "日间模式Pro",
    version: "1.0.2",
    author: "OddTurtleHead & WebSpeak Project",
    license: "AGPL-3.0-only",
    description: "A light split workspace with adjustable panels and a compact connection form.",
    minAppVersion: "0.3.8",
    installedAt: 0,
    builtIn: true,
    previewKind: "day",
  },
  {
    id: "builtin.pro-dark",
    name: "夜间模式Pro",
    version: "1.0.2",
    author: "OddTurtleHead & WebSpeak Project",
    license: "AGPL-3.0-only",
    description: "A dark split workspace with adjustable panels and a compact connection form.",
    minAppVersion: "0.3.8",
    installedAt: 0,
    builtIn: true,
    previewKind: "night",
  },
  {
    id: "builtin.light",
    name: "Day mode",
    version: "1.0.2",
    author: "WebSpeak",
    license: "AGPL-3.0-only",
    description: "Original day mode.",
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
    description: "Original night mode.",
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
    version: "3.1.135",
    author: "WebSpeak Project",
    license: "AGPL-3.0-only",
    description: "A KOOK-inspired WebSpeak skin with a split-screen connection home, searchable server header, TeamSpeak banner, nested channel members, unified chat with local history, and a compact audio dock.",
    minAppVersion: "0.3.8",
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
  ...FIRST_PARTY_SKIN_PACKAGES.map(({ file, ...entry }) => ({ ...entry, builtIn: true, installedAt: 0 })),
];

const BUILTIN_ILLUSIA_PACKAGE_URL = "/skins/illusia-voice.wskin";
const BUILTIN_KAAK_PACKAGE_URL = "/skins/kaak-voice.wskin";
const BUILTIN_CLASSIC_PACKAGE_URL = "/skins/ts3-classic-console.wskin";
let publicDirectoryLoaded = false;
let publicEnabledSkinIds = new Set<string>(BUILTIN_SKIN_CATALOG.map((skin) => skin.id));
let publicDefaultSkinId: string | null = null;
let pendingDirectory: ReturnType<typeof createSkinOperation> | null = null;

/** Explicit instance default when set; otherwise the built-in Pro skin matching the visitor's theme. */
export function getPublicDefaultSkinId(): string {
  if (publicDefaultSkinId && isPublicSkinEnabled(publicDefaultSkinId)) return publicDefaultSkinId;
  return defaultProSkinId();
}

export function isPublicSkinEnabled(id: string): boolean {
  if (BUILTIN_SKIN_CATALOG.some((skin) => skin.id === id)) return true;
  return !publicDirectoryLoaded || publicEnabledSkinIds.has(id);
}

export function getBundledSkinPackageUrl(id: string): string | null {
  const bundled = FIRST_PARTY_SKIN_PACKAGES.find(entry => entry.id === id);
  if (bundled) return "/skins/" + bundled.file;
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
    const response = await operation.wait(fetch(gatewayUrl("/api/skins"), { headers: { accept: "application/json" }, cache: "no-cache", signal: operation.signal }));
    if (!response.ok) throw new Error("Skin directory unavailable");
    const payload: unknown = await operation.wait(response.json());
    if (!payload || typeof payload !== "object" || !Array.isArray((payload as { skins?: unknown }).skins)) throw new Error("Invalid skin directory");
    const directorySkins = (payload as { skins: unknown[] }).skins.flatMap((value) => {
      if (!value || typeof value !== "object") return [];
      const skin = value as Record<string, unknown>;
      if (typeof skin.id !== "string" || !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(skin.id) || skin.id.startsWith("builtin.") || BUILTIN_SKIN_CATALOG.some((entry) => entry.id === skin.id)) return [];
      if ([skin.name, skin.version, skin.author, skin.license, skin.minAppVersion].some((field) => typeof field !== "string")) return [];
      const previewUrl = typeof skin.previewUrl === "string" && skin.previewUrl === `/api/skins/${skin.id}/preview` ? gatewayUrl(skin.previewUrl) : undefined;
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
    publicDefaultSkinId = typeof requestedDefault === "string" && publicEnabledSkinIds.has(requestedDefault) ? requestedDefault : null;
    return [...BUILTIN_SKIN_CATALOG, ...directorySkins.filter((skin) => skin.enabled)];
  } catch {
    operation.check();
    publicDirectoryLoaded = false;
    publicEnabledSkinIds = new Set(BUILTIN_SKIN_CATALOG.map((skin) => skin.id));
    publicDefaultSkinId = null;
    return BUILTIN_SKIN_CATALOG;
  } finally {
    operation.finish();
    if (pendingDirectory === operation) pendingDirectory = null;
  }
}

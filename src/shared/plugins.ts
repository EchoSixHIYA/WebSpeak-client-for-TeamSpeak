import { parsePluginCapabilities, type PluginHostCapability } from "./plugin-capabilities.js";

/** Portable application runtime. v2 remains the legacy trusted-context API. */
export const PLUGIN_API_VERSION = 2;
export const PLUGIN_SUPPORTED_API_VERSIONS = Object.freeze([2, 3] as const);
export const PLUGIN_STORE_REPOSITORY = "https://github.com/Huddle-Up-Forge/webspeak-plugin";
export const PLUGIN_STORE_INDEX = "https://raw.githubusercontent.com/Huddle-Up-Forge/webspeak-plugin/main/index.json";
export const PLUGIN_LIMIT_BYTES = 48 * 1024 * 1024;
export const PLUGIN_CONTENT_LIMIT_BYTES = 32 * 1024 * 1024;
export const PLUGIN_FILE_LIMIT_BYTES = 16 * 1024 * 1024;
export const PLUGIN_ICON_LIMIT_BYTES = 64 * 1024;
export const pluginId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9][a-z0-9.-]{0,79}$/.test(v);
export const pluginRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export type PluginScope = "server" | "instance";
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export interface PluginManifest {
  apiVersion: 2 | 3; id: string; name: string; version: string; author: string; license: string; description: string;
  scopes: PluginScope[]; client: { entry: string }; server?: { entry: string };
  /** Optional bundled raster image, never a remote URL or executable SVG. */
  icon?: string;
  capabilities?: PluginHostCapability[];
}
export interface PluginFile { encoding: "utf8" | "base64"; data: string }
export interface PluginPackage { manifest: PluginManifest; files: Record<string, PluginFile> }
export interface PluginSettings { enabled: boolean; trusted: boolean; toolbarPinned: boolean; scope: PluginScope; targets: string[]; config: JsonValue; hasServerConfig: boolean }
export interface PluginSettingsInput {
  enabled: boolean; trusted: boolean; toolbarPinned?: boolean; scope: PluginScope; targets: string[]; config: JsonValue;
  serverConfigAction?: "keep" | "replace" | "remove"; serverConfig?: JsonValue;
}
export interface PluginRuntimeStatus { state: "disabled" | "client" | "stopped" | "starting" | "running" | "failed"; error?: string }
export interface InstalledPlugin { manifest: PluginManifest; settings: PluginSettings; revision: string; installedAt: number; runtime?: PluginRuntimeStatus }
export interface PluginStoreEntry { id: string; repository: string; metadataPath: string; manifest: PluginManifest | null; revision: string; error: string | null }
export interface PluginCatalog { repository: string; entries: PluginStoreEntry[] }
/** Public context, never a TS private identity, voice socket or administrator credential. */
export interface PluginParticipant {
  id: string; nickname: string; uid?: string; target: string; channelId: string;
  members: { id: number; nickname: string; uid?: string }[];
}
export interface PluginRequestContext {
  apiVersion: 2 | 3; appId: string; capabilities?: PluginHostCapability[]; self: { id: string; nickname: string; uid?: string };
  connection: { target: string; channelId: string };
  scope: { type: PluginScope; key: string };
}
export interface PluginAppContext {
  apiVersion: 2 | 3;
  appId: string;
  capabilities?: PluginHostCapability[];
  self?: Partial<PluginRequestContext["self"]>;
  connection?: Partial<PluginRequestContext["connection"]> & { members?: PluginParticipant["members"] };
  scope: PluginRequestContext["scope"];
  plugin: PluginManifest;
  config: JsonValue;
  theme: "light" | "dark"; language: "zh" | "en" | "de" | "ru" | "ja";
  serverUrl: string | null; socketUrl: string | null; contextUrl: string;
}
export interface PluginAppLaunch { id: string; url: string; manifest: PluginManifest }
export interface PluginRuntimeSettings { publicOrigin: string; port: number; available: boolean; revision: string }
export class PluginError extends Error { constructor(readonly code: string) { super(code); this.name = "PluginError"; } }
export function pluginAssert(v: unknown, code = "PLUGIN_INVALID"): asserts v { if (!v) throw new PluginError(code); }
export function pluginPath(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= 500 && v.split("/").every(s =>
    /^[A-Za-z0-9._@+~-]+$/.test(s) && s !== "." && s !== ".." && !s.endsWith(".") && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s));
}
export function parsePluginManifest(v: unknown): PluginManifest {
  pluginAssert(pluginRecord(v));
  pluginAssert(v.apiVersion === 2 || v.apiVersion === 3, "PLUGIN_API_UNSUPPORTED");
  const apiVersion = v.apiVersion as 2 | 3;
  pluginAssert(pluginId(v.id));
  for (const [key,max] of [["name",80],["author",80],["license",80],["description",400],["version",32]] as const)
    pluginAssert(typeof v[key] === "string" && v[key].trim().length > 0 && v[key].length <= max && !/[\u0000-\u001f\u007f]/.test(v[key]));
  pluginAssert(/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(v.version as string));
  pluginAssert(Array.isArray(v.scopes) && v.scopes.length > 0 && v.scopes.length <= 2 && new Set(v.scopes).size === v.scopes.length && v.scopes.every(s => s === "server" || s === "instance"));
  pluginAssert(v.permissions === undefined, "PLUGIN_API_UNSUPPORTED");
  let capabilities: PluginHostCapability[] | undefined;
  try {
    capabilities = parsePluginCapabilities(v.capabilities, apiVersion);
  } catch (error) {
    throw new PluginError(error instanceof Error ? error.message : "PLUGIN_CAPABILITIES_INVALID");
  }
  pluginAssert(pluginRecord(v.client) && pluginPath(v.client.entry) && v.client.entry.startsWith("client/") && v.client.entry.endsWith(".html"));
  let icon: string | undefined;
  if (v.icon !== undefined) {
    pluginAssert(pluginPath(v.icon) && v.icon.startsWith("client/") && /\.png$/i.test(v.icon), "PLUGIN_ICON_INVALID");
    icon = v.icon;
  }
  let server: { entry: string } | undefined;
  if (v.server !== undefined) { pluginAssert(pluginRecord(v.server) && pluginPath(v.server.entry) && v.server.entry.startsWith("server/") && /\.(?:mjs|cjs)$/.test(v.server.entry)); server = {entry:v.server.entry}; }
  return {apiVersion,id:v.id,name:v.name as string,version:v.version as string,author:v.author as string,license:v.license as string,description:v.description as string,scopes:[...v.scopes],client:{entry:v.client.entry},...(server?{server}:{}),...(capabilities?{capabilities}:{}),...(icon?{icon}:{})};
}
export function pluginFileSize(file: PluginFile): number {
  return file.encoding === "utf8" ? new TextEncoder().encode(file.data).length : file.data.length / 4 * 3 - (file.data.endsWith("==") ? 2 : file.data.endsWith("=") ? 1 : 0);
}
export function pluginFileBytes(file: PluginFile): Uint8Array { return file.encoding === "utf8" ? new TextEncoder().encode(file.data) : Uint8Array.from(atob(file.data), c => c.charCodeAt(0)); }
const PLUGIN_ICON_PREFIX = "data:image/png;base64,";
/** Validate size and PNG signature/IHDR before exposing a tiny passive host image.
 * Browser decoding errors still fall back to the application initial. */
export function parsePluginIconDataUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.startsWith(PLUGIN_ICON_PREFIX)) return;
  const data = value.slice(PLUGIN_ICON_PREFIX.length);
  if (data.length > Math.ceil(PLUGIN_ICON_LIMIT_BYTES / 3) * 4 || data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return;
  try {
    const bytes = pluginFileBytes({encoding:"base64", data});
    if (bytes.length < 33 || bytes.length > PLUGIN_ICON_LIMIT_BYTES) return;
    if (![137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82].every((byte,index) => bytes[index] === byte)) return;
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = header.getUint32(16), height = header.getUint32(20);
    if (width < 1 || height < 1 || width > 512 || height > 512) return;
    // Disallow APNG animation and a second IHDR. Bounds-check every chunk;
    // the browser remains responsible for decoding the compressed image.
    let end = 8, seenImage = false;
    while (end + 12 <= bytes.length) {
      const length = header.getUint32(end), type = header.getUint32(end + 4);
      const next = end + 12 + length;
      if (next > bytes.length || type === 0x6163544c || type === 0x6663544c || type === 0x66644154 || (end !== 8 && type === 0x49484452)) return;
      if (type === 0x49444154) seenImage = true;
      if (type === 0x49454e44) return length === 0 && next === bytes.length && seenImage ? value : undefined;
      end = next;
    }
  } catch { /* malformed base64 or truncated PNG */ }
}
export function pluginIconDataUrl(pack: PluginPackage): string | undefined {
  if (!pack.manifest.icon) return;
  const file = pack.files[pack.manifest.icon];
  return file?.encoding === "base64" ? parsePluginIconDataUrl(PLUGIN_ICON_PREFIX + file.data) : undefined;
}
export function parsePluginPackage(v: unknown): PluginPackage {
  pluginAssert(pluginRecord(v)); const manifest = parsePluginManifest(v.manifest); pluginAssert(pluginRecord(v.files)); const entries = Object.entries(v.files);
  pluginAssert(entries.length > 0 && entries.length <= 4096);
  const files: Record<string,PluginFile> = Object.create(null), names = new Set<string>(); let total = 0;
  for (const [name,file] of entries) {
    pluginAssert(pluginPath(name) && (name.startsWith("client/") || name.startsWith("server/")) && !names.has(name.toLowerCase())); names.add(name.toLowerCase());
    pluginAssert(pluginRecord(file) && (file.encoding === "utf8" || file.encoding === "base64") && typeof file.data === "string" && file.data.length <= PLUGIN_LIMIT_BYTES);
    if (file.encoding === "base64") pluginAssert(file.data.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(file.data));
    const content: PluginFile = {encoding:file.encoding,data:file.data}; const size = pluginFileSize(content);
    pluginAssert(size <= PLUGIN_FILE_LIMIT_BYTES && (total += size) <= PLUGIN_CONTENT_LIMIT_BYTES,"PLUGIN_TOO_LARGE"); files[name] = content;
  }
  for (const name of names) for (let i=name.indexOf("/");i>=0;i=name.indexOf("/",i+1)) pluginAssert(!names.has(name.slice(0,i)));
  pluginAssert(files[manifest.client.entry]?.encoding === "utf8"); if (manifest.server) pluginAssert(files[manifest.server.entry]?.encoding === "utf8");
  if (manifest.icon) pluginAssert(pluginIconDataUrl({manifest,files}), "PLUGIN_ICON_INVALID");
  const result = {manifest,files}; pluginAssert(new TextEncoder().encode(JSON.stringify(result)).length <= PLUGIN_LIMIT_BYTES,"PLUGIN_TOO_LARGE"); return result;
}
export function parsePluginJson(v: unknown, maxBytes = 64 * 1024): JsonValue {
  let count = 0;
  function visit(item: unknown, depth: number): void {
    pluginAssert(depth <= 64 && ++count <= 100000);
    if (item === null || typeof item === "boolean" || typeof item === "string") return;
    if (typeof item === "number") { pluginAssert(Number.isFinite(item)); return; }
    pluginAssert(Array.isArray(item) || pluginRecord(item));
    if (Array.isArray(item)) item.forEach(child=>visit(child,depth+1));
    else for (const [key,child] of Object.entries(item)) { pluginAssert(!["__proto__","prototype","constructor"].includes(key)); visit(child,depth+1); }
  }
  visit(v,0); const json=JSON.stringify(v); pluginAssert(new TextEncoder().encode(json).length <= maxBytes,"PLUGIN_TOO_LARGE"); return JSON.parse(json) as JsonValue;
}
export function readInstalledPlugin(v: unknown): InstalledPlugin {
  pluginAssert(pluginRecord(v) && pluginRecord(v.settings) && typeof v.revision === "string" && /^[a-f0-9]{64}$/.test(v.revision) && typeof v.installedAt === "number" && Number.isFinite(v.installedAt));
  const manifest=parsePluginManifest(v.manifest),s=v.settings;
  pluginAssert(typeof s.enabled === "boolean" && typeof s.trusted === "boolean" && (s.toolbarPinned === undefined || typeof s.toolbarPinned === "boolean") && typeof s.hasServerConfig === "boolean" && manifest.scopes.includes(s.scope as PluginScope) && Array.isArray(s.targets) && s.targets.length <= 50 && s.targets.every(t=>typeof t === "string" && t.length <= 300));
  const result: InstalledPlugin={manifest,revision:v.revision,installedAt:v.installedAt,settings:{enabled:s.enabled,trusted:s.trusted,toolbarPinned:s.toolbarPinned===true,scope:s.scope as PluginScope,targets:[...s.targets],config:parsePluginJson(s.config),hasServerConfig:s.hasServerConfig}};
  if(v.runtime!==undefined){pluginAssert(pluginRecord(v.runtime) && ["disabled","client","stopped","starting","running","failed"].includes(String(v.runtime.state)) && (v.runtime.error===undefined||typeof v.runtime.error==="string"));result.runtime={state:v.runtime.state as PluginRuntimeStatus["state"],...(v.runtime.error?{error:v.runtime.error as string}:{})};}
  return result;
}
export const pluginResponses = {
  runtime(v:unknown):{runtime:PluginRuntimeSettings}{
    pluginAssert(pluginRecord(v)&&pluginRecord(v.runtime));const r=v.runtime;
    pluginAssert(typeof r.publicOrigin==='string'&&r.publicOrigin.length<=300&&typeof r.available==='boolean'&&typeof r.port==='number'&&Number.isInteger(r.port)&&r.port>=0&&r.port<=65535&&typeof r.revision==='string'&&/^[a-f0-9]{64}$/.test(r.revision));
    return {runtime:{publicOrigin:r.publicOrigin,port:r.port,available:r.available,revision:r.revision}};
  },
  installed(v: unknown): {plugins:InstalledPlugin[]} {pluginAssert(pluginRecord(v)&&Array.isArray(v.plugins)&&v.plugins.length<=50);return {plugins:v.plugins.map(readInstalledPlugin)};},
  saved(v: unknown): {plugin:InstalledPlugin} {pluginAssert(pluginRecord(v));return {plugin:readInstalledPlugin(v.plugin)};},
  catalog(v: unknown): PluginCatalog {
    pluginAssert(pluginRecord(v)&&v.repository===PLUGIN_STORE_REPOSITORY&&Array.isArray(v.entries)&&v.entries.length<=50);
    const entries=v.entries.map(e=>{pluginAssert(pluginRecord(e)&&pluginId(e.id)&&typeof e.repository==="string"&&/^https:\/\/github\.com\/[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/.test(e.repository)&&typeof e.metadataPath==="string"&&typeof e.revision==="string"&&(e.error===null||typeof e.error==="string"));return {id:e.id,repository:e.repository,metadataPath:e.metadataPath,revision:e.revision,error:e.error,manifest:e.manifest===null?null:parsePluginManifest(e.manifest)};});return {repository:v.repository,entries};
  },
};

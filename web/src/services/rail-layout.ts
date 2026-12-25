import { quickServerId, quickServerTargetKey } from "./quick-servers.js";

export const RAIL_LAYOUT_STORAGE_KEY = "webspeak:rail-layout:v1";
export const RAIL_LAYOUT_SCHEMA_VERSION = 1 as const;
export const MAX_RAIL_SERVERS = 100;
export const MAX_RAIL_TARGETS = 64;
export const MAX_RAIL_PLUGINS = 80;
export const MAX_RAIL_TARGET_KEY_LENGTH = 320;

const PLUGIN_ID = /^[a-z0-9][a-z0-9.-]{0,79}$/;
const CONTROL_CHAR = /[\u0000-\u001f\u007f]/;

export interface PluginRailLayout {
  order: string[];
  pins: Record<string, boolean>;
}

export interface RailLayout {
  schemaVersion: 1;
  serverOrder: string[];
  pluginLayouts: Record<string, PluginRailLayout>;
}

export interface RailLayoutStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface RailPluginOption {
  id: string;
  name: string;
  description: string;
  scope: "server" | "instance";
  toolbarPinned: boolean;
  runtimeState: "disabled" | "client" | "stopped" | "starting" | "running" | "failed";
  iconDataUrl?: string;
}

export function createEmptyRailLayout(): RailLayout {
  return { schemaVersion: RAIL_LAYOUT_SCHEMA_VERSION, serverOrder: [], pluginLayouts: {} };
}

export function normalizeRailTargetKey(target: string): string {
  if (typeof target !== "string") return "";
  const input = target.trim();
  if (!input || input.length > MAX_RAIL_TARGET_KEY_LENGTH || CONTROL_CHAR.test(input)) return "";
  const key = quickServerTargetKey(input) || input.toLowerCase();
  return key.length <= MAX_RAIL_TARGET_KEY_LENGTH && !CONTROL_CHAR.test(key) ? key : "";
}

export function sanitizeRailLayout(value: unknown): RailLayout {
  if (!isRecord(value) || value.schemaVersion !== RAIL_LAYOUT_SCHEMA_VERSION) return createEmptyRailLayout();
  const serverOrder = sanitizeServerOrder(value.serverOrder) ?? [];
  const pluginLayouts: Record<string, PluginRailLayout> = Object.create(null);
  if (isRecord(value.pluginLayouts)) {
    for (const [rawTarget, rawLayout] of Object.entries(value.pluginLayouts)) {
      const target = normalizeRailTargetKey(rawTarget);
      if (!target || pluginLayouts[target]) continue;
      const layout = sanitizePluginLayout(rawLayout);
      if (layout && (layout.order.length || Object.keys(layout.pins).length)) pluginLayouts[target] = layout;
    }
  }
  return { schemaVersion: RAIL_LAYOUT_SCHEMA_VERSION, serverOrder, pluginLayouts: limitPluginLayouts(pluginLayouts) };
}

export function parseRailLayout(raw: string | null): RailLayout {
  if (!raw) return createEmptyRailLayout();
  try {
    return sanitizeRailLayout(JSON.parse(raw));
  } catch {
    return createEmptyRailLayout();
  }
}

export function readRailLayout(storage: RailLayoutStorage | null = browserRailStorage()): RailLayout {
  if (!storage) return createEmptyRailLayout();
  try {
    return parseRailLayout(storage.getItem(RAIL_LAYOUT_STORAGE_KEY));
  } catch {
    return createEmptyRailLayout();
  }
}

export function writeRailLayout(layout: RailLayout, storage: RailLayoutStorage | null = browserRailStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(RAIL_LAYOUT_STORAGE_KEY, JSON.stringify(sanitizeRailLayout(layout)));
    return true;
  } catch {
    return false;
  }
}

export function clearRailLayout(storage: RailLayoutStorage | null = browserRailStorage()): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(RAIL_LAYOUT_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Favorites-only rail order: stored IDs first, then newly saved favorites by label. */
export function orderRailServers<T extends { id: string; label: string }>(favorites: readonly T[], order: readonly string[]): T[] {
  const byId = new Map<string, T>();
  for (const favorite of favorites) if (!byId.has(favorite.id)) byId.set(favorite.id, favorite);
  const result: T[] = [];
  const seen = new Set<string>();
  for (const rawId of order) {
    const id = quickServerId(rawId);
    const favorite = byId.get(id);
    if (!favorite || seen.has(id)) continue;
    result.push(favorite);
    seen.add(id);
  }
  const remaining = favorites
    .filter((favorite) => !seen.has(favorite.id) && byId.get(favorite.id) === favorite)
    .sort((left, right) => left.label.localeCompare(right.label));
  return [...result, ...remaining];
}

export function moveRailItem<T extends { id: string }>(items: readonly T[], id: string, finalIndex: number): T[] {
  const sourceIndex = items.findIndex((item) => item.id === id);
  if (sourceIndex < 0) return [...items];
  const next = [...items];
  const [moved] = next.splice(sourceIndex, 1);
  const index = Math.max(0, Math.min(next.length, Math.trunc(finalIndex)));
  next.splice(index, 0, moved);
  return next;
}

export function moveRailItemByOffset<T extends { id: string }>(items: readonly T[], id: string, delta: number): T[] {
  const index = items.findIndex((item) => item.id === id);
  if (index < 0) return [...items];
  const target = Math.max(0, Math.min(items.length - 1, index + Math.trunc(delta)));
  if (target === index) return [...items];
  return moveRailItem(items, id, target);
}

export function setRailServerOrder(layout: RailLayout, order: readonly string[]): RailLayout {
  const serverOrder = sanitizeServerOrder(order) ?? [];
  return { ...layout, serverOrder };
}

export function forgetRailServer(layout: RailLayout, id: string): RailLayout {
  const normalized = quickServerId(id);
  if (!layout.serverOrder.includes(normalized)) return layout;
  return { ...layout, serverOrder: layout.serverOrder.filter((item) => item !== normalized) };
}

function storedPluginLayout(layout: RailLayout, key: string): PluginRailLayout | undefined {
  return Object.prototype.hasOwnProperty.call(layout.pluginLayouts, key) ? layout.pluginLayouts[key] : undefined;
}

export function pluginRailLayout(layout: RailLayout, target: string): PluginRailLayout | undefined {
  const key = normalizeRailTargetKey(target);
  const stored = storedPluginLayout(layout, key);
  return stored ? { order: [...stored.order], pins: { ...stored.pins } } : undefined;
}

export function pluginAppEffectivePinned(
  app: { manifest: { id: string }; toolbarPinned: boolean },
  layout?: PluginRailLayout,
): boolean {
  return effectivePinned(app.manifest.id, app.toolbarPinned, layout);
}

export function railPluginOptionEffectivePinned(
  option: { id: string; toolbarPinned: boolean },
  layout?: PluginRailLayout,
): boolean {
  return effectivePinned(option.id, option.toolbarPinned, layout);
}

/** Filter to effectively pinned apps and apply the user's order without losing admin defaults. */
export function orderPluginApps<T extends { manifest: { id: string }; toolbarPinned: boolean }>(
  apps: readonly T[],
  layout?: PluginRailLayout,
): T[] {
  return orderPinned(apps, app => app.manifest.id, layout);
}

export function orderRailPluginOptions<T extends { id: string; toolbarPinned: boolean }>(
  options: readonly T[],
  layout?: PluginRailLayout,
): T[] {
  return orderPinned(options, option => option.id, layout);
}

function effectivePinned(id: string, defaultPinned: boolean, layout?: PluginRailLayout): boolean {
  const pins = layout?.pins;
  return pins && Object.prototype.hasOwnProperty.call(pins, id) ? pins[id] : defaultPinned;
}

function orderPinned<T extends { toolbarPinned: boolean }>(
  apps: readonly T[],
  idOf: (app: T) => string,
  layout?: PluginRailLayout,
): T[] {
  const order = new Map((layout?.order ?? []).map((id, index) => [id, index]));
  return apps
    .map((app, index) => ({ app, id: idOf(app), index }))
    .filter(({ id, app }) => effectivePinned(id, app.toolbarPinned, layout))
    .sort((left, right) => {
      const leftIndex = order.get(left.id);
      const rightIndex = order.get(right.id);
      if (leftIndex !== undefined && rightIndex !== undefined) return leftIndex - rightIndex;
      if (leftIndex !== undefined) return -1;
      if (rightIndex !== undefined) return 1;
      return left.index - right.index;
    })
    .map(({ app }) => app);
}

function clampPluginLayout(
  order: readonly string[],
  pins: Record<string, boolean>,
  priorityId?: string,
): PluginRailLayout {
  const clampedOrder = order.slice(0, MAX_RAIL_PLUGINS);
  const clampedPins: Record<string, boolean> = {};
  const keep = (id: string) => {
    if (Object.keys(clampedPins).length >= MAX_RAIL_PLUGINS) return;
    if (Object.prototype.hasOwnProperty.call(pins, id)) clampedPins[id] = pins[id];
  };
  if (priorityId) keep(priorityId);
  for (const id of clampedOrder) keep(id);
  for (const id of Object.keys(pins)) keep(id);
  return { order: [...clampedOrder], pins: clampedPins };
}

function limitPluginLayouts(pluginLayouts: Record<string, PluginRailLayout>): Record<string, PluginRailLayout> {
  return Object.fromEntries(Object.entries(pluginLayouts).slice(-MAX_RAIL_TARGETS));
}

/** Keep the most recently customized targets and discard empty overrides. */
function withPluginLayout(layout: RailLayout, key: string, next: PluginRailLayout): RailLayout {
  const pluginLayouts: Record<string, PluginRailLayout> = Object.assign(Object.create(null), layout.pluginLayouts);
  delete pluginLayouts[key];
  if (next.order.length || Object.keys(next.pins).length) pluginLayouts[key] = next;
  return { ...layout, pluginLayouts: limitPluginLayouts(pluginLayouts) };
}

export function setPluginRailPinned(
  layout: RailLayout,
  target: string,
  appId: string,
  pinned: boolean,
): RailLayout {
  const key = normalizeRailTargetKey(target);
  if (!key || !PLUGIN_ID.test(appId)) return layout;
  const current = storedPluginLayout(layout, key) ?? { order: [], pins: {} };
  const baseOrder = current.order.filter((id) => id !== appId);
  const order = pinned ? [...baseOrder.slice(0, MAX_RAIL_PLUGINS - 1), appId] : baseOrder;
  return withPluginLayout(layout, key, clampPluginLayout(order, { ...current.pins, [appId]: pinned }, appId));
}

/** Reorder visible apps first while retaining unavailable app IDs for when they return. */
export function setPluginRailOrder(
  layout: RailLayout,
  target: string,
  orderedVisibleIds: readonly string[],
): RailLayout {
  const key = normalizeRailTargetKey(target);
  if (!key) return layout;
  const visible = sanitizePluginOrder(orderedVisibleIds) ?? [];
  const current = storedPluginLayout(layout, key);
  const currentOrder = current?.order ?? [];
  const order = [...visible, ...currentOrder.filter((id) => !visible.includes(id))].slice(0, MAX_RAIL_PLUGINS);
  return withPluginLayout(layout, key, clampPluginLayout(order, { ...(current?.pins ?? {}) }));
}

function sanitizeServerOrder(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_RAIL_SERVERS) return null;
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") return null;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > MAX_RAIL_TARGET_KEY_LENGTH || CONTROL_CHAR.test(trimmed)) return null;
    const id = quickServerId(trimmed);
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

function sanitizePluginLayout(value: unknown): PluginRailLayout | null {
  if (!isRecord(value)) return null;
  const order = value.order === undefined ? [] : sanitizePluginOrder(value.order);
  const pins = value.pins === undefined ? {} : sanitizePluginPins(value.pins);
  if (!order || !pins) return null;
  return { order, pins };
}

function sanitizePluginOrder(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_RAIL_PLUGINS) return null;
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string" || !PLUGIN_ID.test(item)) return null;
    if (seen.has(item)) continue;
    seen.add(item);
    result.push(item);
  }
  return result;
}

function sanitizePluginPins(value: unknown): Record<string, boolean> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_RAIL_PLUGINS) return null;
  const pins: Record<string, boolean> = {};
  for (const [id, pinned] of entries) {
    if (!PLUGIN_ID.test(id) || typeof pinned !== "boolean") return null;
    pins[id] = pinned;
  }
  return pins;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function browserRailStorage(): RailLayoutStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Isolated key-value persistence for one skin runtime plugin.
 *
 * The browser storage key is owned by the host. Plugins never receive the raw
 * Storage object, other plugins' namespaces, or a way to enumerate host data.
 */
export const SKIN_PLUGIN_STORAGE_SCHEMA_VERSION = 1 as const;
export const SKIN_PLUGIN_STORAGE_KEY_LIMIT = 96;
export const SKIN_PLUGIN_STORAGE_VALUE_BYTES_LIMIT = 4 * 1024;
export const SKIN_PLUGIN_STORAGE_TOTAL_BYTES_LIMIT = 16 * 1024;
export const SKIN_PLUGIN_STORAGE_ENTRY_LIMIT = 64;

const STORAGE_PREFIX = "webspeak:skin-plugin-kv:v1:";
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/;
const KEY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,95}$/;
const WIRE_VERSION = 1;
const HOST_MANAGED_KEY_PREFIXES = ["ui-state:"] as const;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

export type SkinPluginStorageScalar = string | number | boolean | null;
export type SkinPluginStorageValue =
  | SkinPluginStorageScalar
  | readonly SkinPluginStorageValue[]
  | { readonly [key: string]: SkinPluginStorageValue };

export interface SkinPluginStorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface PersistedSkinPluginStore {
  schemaVersion: typeof SKIN_PLUGIN_STORAGE_SCHEMA_VERSION;
  values: Record<string, SkinPluginStorageValue>;
}

export class SkinPluginStorageError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "SkinPluginStorageError";
  }
}

function invalid(code: string, message: string): never {
  throw new SkinPluginStorageError(code, message);
}

export function isValidSkinPluginStorageKey(key: unknown): key is string {
  return typeof key === "string" && KEY_PATTERN.test(key);
}

/** Keys owned by host-rendered declarative components are not guest KV entries. */
export function isHostManagedSkinPluginStorageKey(key: string): boolean {
  return HOST_MANAGED_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function isWasmSkinPluginStorageKeyAllowed(key: unknown): key is string {
  return isValidSkinPluginStorageKey(key) && !isHostManagedSkinPluginStorageKey(key);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function byteLength(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength;
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}

function assertJsonValue(value: unknown, depth = 0): asserts value is SkinPluginStorageValue {
  if (depth > 8) invalid("SKIN_PLUGIN_STORAGE_VALUE_INVALID", "Stored values are nested too deeply.");
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) invalid("SKIN_PLUGIN_STORAGE_VALUE_INVALID", "Numbers must be finite.");
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 128) invalid("SKIN_PLUGIN_STORAGE_VALUE_INVALID", "Arrays are too large.");
    for (const item of value) assertJsonValue(item, depth + 1);
    return;
  }
  if (isRecord(value)) {
    const keys = Object.keys(value);
    if (keys.length > 128) invalid("SKIN_PLUGIN_STORAGE_VALUE_INVALID", "Objects have too many keys.");
    for (const key of keys) {
      if (key.length > 128) invalid("SKIN_PLUGIN_STORAGE_VALUE_INVALID", "Object keys are too long.");
      assertJsonValue(value[key], depth + 1);
    }
    return;
  }
  invalid("SKIN_PLUGIN_STORAGE_VALUE_INVALID", "Only JSON-compatible values can be stored.");
}

/**
 * Parses and migrates a plugin namespace. Corrupt or future-incompatible data
 * starts empty rather than exposing partially trusted entries.
 */
export function migrateSkinPluginKvStore(input: unknown): PersistedSkinPluginStore {
  if (input === null || input === undefined) {
    return { schemaVersion: SKIN_PLUGIN_STORAGE_SCHEMA_VERSION, values: Object.create(null) };
  }
  if (!isRecord(input) || input.schemaVersion !== SKIN_PLUGIN_STORAGE_SCHEMA_VERSION || !isRecord(input.values)) {
    return { schemaVersion: SKIN_PLUGIN_STORAGE_SCHEMA_VERSION, values: Object.create(null) };
  }

  const values: Record<string, SkinPluginStorageValue> = Object.create(null) as Record<string, SkinPluginStorageValue>;
  for (const [key, rawValue] of Object.entries(input.values)) {
    if (!KEY_PATTERN.test(key)) continue;
    try {
      assertJsonValue(rawValue);
      if (byteLength(rawValue) <= SKIN_PLUGIN_STORAGE_VALUE_BYTES_LIMIT) values[key] = rawValue;
    } catch {
      // Drop one invalid entry without preventing the remaining valid preferences from loading.
    }
  }
  return { schemaVersion: SKIN_PLUGIN_STORAGE_SCHEMA_VERSION, values };
}

export function skinPluginStorageNamespace(skinId: string, pluginId: string): string {
  if (!ID_PATTERN.test(skinId) || !ID_PATTERN.test(pluginId)) {
    invalid("SKIN_PLUGIN_STORAGE_NAMESPACE_INVALID", "The skin or plugin storage identity is invalid.");
  }
  return `${STORAGE_PREFIX}${skinId}:${pluginId}`;
}

export class SkinPluginKv {
  private readonly storageKey: string;

  constructor(
    skinId: string,
    private readonly pluginId: string,
    private readonly backend: SkinPluginStorageBackend,
  ) {
    this.storageKey = skinPluginStorageNamespace(skinId, pluginId);
  }

  private read(): PersistedSkinPluginStore {
    try {
      return migrateSkinPluginKvStore(JSON.parse(this.backend.getItem(this.storageKey) ?? "null"));
    } catch {
      return migrateSkinPluginKvStore(null);
    }
  }

  private write(store: PersistedSkinPluginStore): void {
    const serialized = JSON.stringify(store);
    if (new TextEncoder().encode(serialized).byteLength > SKIN_PLUGIN_STORAGE_TOTAL_BYTES_LIMIT) {
      invalid("SKIN_PLUGIN_STORAGE_QUOTA_EXCEEDED", "This plugin's storage exceeds its total quota.");
    }
    try {
      this.backend.setItem(this.storageKey, serialized);
    } catch {
      invalid("SKIN_PLUGIN_STORAGE_WRITE_FAILED", "The browser refused plugin storage.");
    }
  }

  keys(): readonly string[] {
    return Object.freeze(Object.keys(this.read().values));
  }

  entries(): Readonly<Record<string, SkinPluginStorageValue>> {
    return { ...this.read().values };
  }

  get<T extends SkinPluginStorageValue = SkinPluginStorageValue>(key: string): T | undefined {
    if (!KEY_PATTERN.test(key)) invalid("SKIN_PLUGIN_STORAGE_KEY_INVALID", "The storage key is invalid.");
    return this.read().values[key] as T | undefined;
  }

  set(key: string, value: SkinPluginStorageValue): void {
    if (!KEY_PATTERN.test(key)) invalid("SKIN_PLUGIN_STORAGE_KEY_INVALID", "The storage key is invalid.");
    assertJsonValue(value);
    const valueBytes = byteLength(value);
    if (valueBytes > SKIN_PLUGIN_STORAGE_VALUE_BYTES_LIMIT) {
      invalid("SKIN_PLUGIN_STORAGE_VALUE_TOO_LARGE", "The storage value exceeds its per-entry quota.");
    }

    const store = this.read();
    const existed = Object.hasOwn(store.values, key);
    if (!existed && Object.keys(store.values).length >= SKIN_PLUGIN_STORAGE_ENTRY_LIMIT) {
      invalid("SKIN_PLUGIN_STORAGE_ENTRY_LIMIT", "The plugin has too many stored keys.");
    }

    const nextValues = { ...store.values, [key]: value };
    const nextStore = { schemaVersion: SKIN_PLUGIN_STORAGE_SCHEMA_VERSION, values: nextValues };
    if (byteLength(nextStore) > SKIN_PLUGIN_STORAGE_TOTAL_BYTES_LIMIT) {
      invalid("SKIN_PLUGIN_STORAGE_QUOTA_EXCEEDED", "This plugin's storage exceeds its total quota.");
    }
    this.write(nextStore);
  }

  remove(key: string): void {
    if (!KEY_PATTERN.test(key)) invalid("SKIN_PLUGIN_STORAGE_KEY_INVALID", "The storage key is invalid.");
    const store = this.read();
    if (!Object.hasOwn(store.values, key)) return;
    const values = { ...store.values };
    delete values[key];
    this.write({ schemaVersion: SKIN_PLUGIN_STORAGE_SCHEMA_VERSION, values });
  }

  /** Applies one task's final dirty-key set as a single quota-checked write. */
  applyMutations(mutations: readonly SkinPluginKvMutation[]): void {
    if (!Array.isArray(mutations)) {
      invalid("SKIN_PLUGIN_STORAGE_MUTATIONS_INVALID", "Storage mutations must be an array.");
    }
    const store = this.read();
    const values = { ...store.values };
    for (const mutation of mutations) {
      if (!mutation || typeof mutation !== "object" || !isWasmSkinPluginStorageKeyAllowed(mutation.key)) {
        invalid("SKIN_PLUGIN_STORAGE_KEY_INVALID", "The storage key is invalid or host-managed.");
      }
      if ("delete" in mutation && mutation.delete === true) {
        delete values[mutation.key];
        continue;
      }
      if (!("value" in mutation)) {
        invalid("SKIN_PLUGIN_STORAGE_MUTATIONS_INVALID", "The storage mutation is missing a value.");
      }
      const value = mutation.value;
      assertJsonValue(value);
      if (byteLength(value) > SKIN_PLUGIN_STORAGE_VALUE_BYTES_LIMIT) {
        invalid("SKIN_PLUGIN_STORAGE_VALUE_TOO_LARGE", "The storage value exceeds its per-entry quota.");
      }
      values[mutation.key] = value;
    }

    if (Object.keys(values).length > SKIN_PLUGIN_STORAGE_ENTRY_LIMIT) {
      invalid("SKIN_PLUGIN_STORAGE_ENTRY_LIMIT", "The plugin has too many stored keys.");
    }
    const nextStore = { schemaVersion: SKIN_PLUGIN_STORAGE_SCHEMA_VERSION, values };
    if (byteLength(nextStore) > SKIN_PLUGIN_STORAGE_TOTAL_BYTES_LIMIT) {
      invalid("SKIN_PLUGIN_STORAGE_QUOTA_EXCEEDED", "This plugin's storage exceeds its total quota.");
    }
    this.write(nextStore);
  }

  clear(): void {
    this.backend.removeItem(this.storageKey);
  }
}

export function createBrowserSkinPluginKv(skinId: string, pluginId: string): SkinPluginKv | null {
  try {
    return new SkinPluginKv(skinId, pluginId, window.localStorage);
  } catch {
    return null;
  }
}

export type SkinPluginKvMutation =
  | { readonly key: string; readonly value: SkinPluginStorageValue }
  | { readonly key: string; readonly delete: true };

export interface SkinPluginStorageWireMutation {
  key: string;
  /** Serialized JSON value; null is a deletion tombstone. */
  valueJson: string | null;
}

/**
 * Compact little-endian snapshot wire format consumed by the bounded Wasm
 * interpreter. Each value is already JSON text; a zero value length is only
 * valid for a deletion tombstone in mutation output.
 */
export function encodeSkinPluginStorageSnapshot(
  values: Readonly<Record<string, SkinPluginStorageValue>>,
): Uint8Array {
  const keys = Object.keys(values);
  if (keys.length > SKIN_PLUGIN_STORAGE_ENTRY_LIMIT) {
    invalid("SKIN_PLUGIN_STORAGE_ENTRY_LIMIT", "The plugin has too many stored keys.");
  }

  const entries: Array<{ key: Uint8Array; value: Uint8Array }> = [];
  let payloadBytes = 0;
  for (const key of keys) {
    if (!isWasmSkinPluginStorageKeyAllowed(key)) {
      invalid("SKIN_PLUGIN_STORAGE_KEY_INVALID", "The storage key is invalid or host-managed.");
    }
    const valueJson = JSON.stringify(values[key]);
    const keyBytes = textEncoder.encode(key);
    const valueBytes = textEncoder.encode(valueJson);
    if (valueBytes.byteLength > SKIN_PLUGIN_STORAGE_VALUE_BYTES_LIMIT) {
      invalid("SKIN_PLUGIN_STORAGE_VALUE_TOO_LARGE", "The storage value exceeds its per-entry quota.");
    }
    payloadBytes += 2 + 4 + keyBytes.byteLength + valueBytes.byteLength;
    entries.push({ key: keyBytes, value: valueBytes });
  }
  if (payloadBytes > SKIN_PLUGIN_STORAGE_TOTAL_BYTES_LIMIT) {
    invalid("SKIN_PLUGIN_STORAGE_QUOTA_EXCEEDED", "The plugin storage snapshot exceeds its total quota.");
  }

  const output = new Uint8Array(5 + payloadBytes);
  const view = new DataView(output.buffer);
  let offset = 0;
  view.setUint8(offset, WIRE_VERSION);
  offset += 1;
  view.setUint32(offset, entries.length, true);
  offset += 4;
  for (const entry of entries) {
    view.setUint16(offset, entry.key.byteLength, true);
    offset += 2;
    view.setUint32(offset, entry.value.byteLength, true);
    offset += 4;
    output.set(entry.key, offset);
    offset += entry.key.byteLength;
    output.set(entry.value, offset);
    offset += entry.value.byteLength;
  }
  return output;
}

/** Decodes only the final dirty-key set returned by one Wasm invocation. */
export function decodeSkinPluginStorageMutations(bytes: Uint8Array): SkinPluginStorageWireMutation[] {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 5 || bytes.byteLength > SKIN_PLUGIN_STORAGE_TOTAL_BYTES_LIMIT + 4096) {
    invalid("SKIN_PLUGIN_STORAGE_WIRE_INVALID", "The storage mutation payload has an invalid size.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== WIRE_VERSION) {
    invalid("SKIN_PLUGIN_STORAGE_WIRE_INVALID", "The storage mutation version is unsupported.");
  }
  const count = view.getUint32(1, true);
  if (count > SKIN_PLUGIN_STORAGE_ENTRY_LIMIT) {
    invalid("SKIN_PLUGIN_STORAGE_WIRE_INVALID", "The storage mutation contains too many keys.");
  }

  let offset = 5;
  const mutations: SkinPluginStorageWireMutation[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < count; index += 1) {
    if (offset + 6 > bytes.byteLength) {
      invalid("SKIN_PLUGIN_STORAGE_WIRE_INVALID", "The storage mutation payload is truncated.");
    }
    const keyLength = view.getUint16(offset, true);
    offset += 2;
    const valueLength = view.getUint32(offset, true);
    offset += 4;
    if (keyLength === 0 || keyLength > SKIN_PLUGIN_STORAGE_KEY_LIMIT
      || valueLength > SKIN_PLUGIN_STORAGE_VALUE_BYTES_LIMIT
      || offset + keyLength + valueLength > bytes.byteLength) {
      invalid("SKIN_PLUGIN_STORAGE_WIRE_INVALID", "The storage mutation entry is out of bounds.");
    }
    let key: string;
    try {
      key = textDecoder.decode(bytes.subarray(offset, offset + keyLength));
    } catch {
      invalid("SKIN_PLUGIN_STORAGE_WIRE_INVALID", "The storage key is not valid UTF-8.");
    }
    offset += keyLength;
    if (!isWasmSkinPluginStorageKeyAllowed(key) || seen.has(key)) {
      invalid("SKIN_PLUGIN_STORAGE_WIRE_INVALID", "The storage key is invalid, host-managed, or duplicated.");
    }
    seen.add(key);

    let valueJson: string | null = null;
    if (valueLength > 0) {
      try {
        valueJson = textDecoder.decode(bytes.subarray(offset, offset + valueLength));
        JSON.parse(valueJson);
      } catch {
        invalid("SKIN_PLUGIN_STORAGE_WIRE_INVALID", "The stored value is not valid JSON text.");
      }
    }
    offset += valueLength;
    mutations.push({ key, valueJson });
  }
  if (offset !== bytes.byteLength) {
    invalid("SKIN_PLUGIN_STORAGE_WIRE_INVALID", "The storage mutation payload has trailing bytes.");
  }
  return mutations;
}

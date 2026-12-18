import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SkinPluginKv,
  SkinPluginStorageError,
  decodeSkinPluginStorageMutations,
  encodeSkinPluginStorageSnapshot,
  migrateSkinPluginKvStore,
  skinPluginStorageNamespace,
} from "./skin-plugin-storage.js";

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
  removeItem(key: string): void {
    this.values.delete(key);
  }
}

test("skin plugin KV isolates skin/plugin namespaces", () => {
  const backend = new MemoryStorage();
  const first = new SkinPluginKv("skin-a", "plugin-a", backend);
  const second = new SkinPluginKv("skin-a", "plugin-b", backend);

  first.set("volume", 42);
  second.set("volume", 7);

  assert.equal(first.get("volume"), 42);
  assert.equal(second.get("volume"), 7);
  assert.match(skinPluginStorageNamespace("skin-a", "plugin-a"), /^webspeak:skin-plugin-kv:v1:skin-a:plugin-a$/);
});

test("skin plugin KV removes and clears only its own namespace", () => {
  const backend = new MemoryStorage();
  const first = new SkinPluginKv("skin-a", "plugin-a", backend);
  const second = new SkinPluginKv("skin-a", "plugin-b", backend);
  first.set("a", true);
  first.set("b", "x");
  second.set("c", 1);

  first.remove("a");
  assert.deepEqual(first.keys(), ["b"]);

  first.clear();
  assert.deepEqual(first.keys(), []);
  assert.equal(second.get("c"), 1);
});

test("skin plugin KV rejects unsafe keys and non-JSON values", () => {
  const kv = new SkinPluginKv("skin-a", "plugin-a", new MemoryStorage());
  assert.throws(() => kv.set("../escape", 1), SkinPluginStorageError);
  assert.throws(() => kv.set("bad", Number.NaN), SkinPluginStorageError);
  assert.throws(() => kv.set("big", "x".repeat(5000)), /per-entry quota/);
});

test("skin plugin KV enforces total serialized quota", () => {
  const kv = new SkinPluginKv("skin-a", "plugin-a", new MemoryStorage());
  for (let index = 0; index < 4; index += 1) {
    kv.set(`item-${index}`, "x".repeat(3500));
  }
  assert.throws(() => kv.set("overflow", "x".repeat(3000)), /total quota/);
});

test("storage mutations commit as one batch and do not partially write invalid input", () => {
  const backend = new MemoryStorage();
  const kv = new SkinPluginKv("skin-a", "plugin-a", backend);
  kv.set("keep", 1);
  kv.set("removed", 2);

  assert.throws(() => kv.applyMutations([
    { key: "removed", delete: true },
    { key: "bad", value: Number.NaN },
  ]), SkinPluginStorageError);
  assert.equal(kv.get("removed"), 2);

  kv.applyMutations([
    { key: "removed", delete: true },
    { key: "volume", value: 0.5 },
  ]);
  assert.equal(kv.get("removed"), undefined);
  assert.equal(kv.get("volume"), 0.5);
  assert.equal(kv.get("keep"), 1);
});

test("Wasm storage wire format reserves host-managed component state keys", () => {
  assert.throws(() => encodeSkinPluginStorageSnapshot({ "ui-state:rail": {} }), /host-managed/);
  const key = new TextEncoder().encode("ui-state:rail");
  const bytes = new Uint8Array(5 + 6 + key.byteLength + 2);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, 1);
  view.setUint32(1, 1, true);
  view.setUint16(5, key.byteLength, true);
  view.setUint32(7, 2, true);
  bytes.set(key, 11);
  bytes.set([0x31, 0x3d], 11 + key.byteLength);
  assert.throws(() => decodeSkinPluginStorageMutations(bytes), /host-managed/);
});

test("storage mutations reject host-managed component state keys", () => {
  const kv = new SkinPluginKv("skin-a", "plugin-a", new MemoryStorage());
  assert.throws(() => kv.applyMutations([{ key: "ui-state:rail", value: {} }]), /host-managed/);
  kv.set("keep", 1);
  assert.equal(kv.get("ui-state:rail"), undefined);
});

test("skin plugin KV enforces the 64 entry limit and keeps failed batches atomic", () => {
  const kv = new SkinPluginKv("skin-a", "plugin-a", new MemoryStorage());
  for (let index = 0; index < 64; index += 1) kv.set(`key-${index}`, index);
  assert.equal(kv.keys().length, 64);
  assert.throws(() => kv.set("key-64", 64), /too many stored keys/);
  assert.throws(() => kv.applyMutations([
    { key: "key-0", delete: true },
    { key: "key-64", value: 64 },
    { key: "key-65", value: 65 },
  ]), /too many stored keys/);
  assert.equal(kv.get("key-0"), 0);
  assert.equal(kv.get("key-64"), undefined);
  kv.applyMutations([{ key: "key-0", delete: true }, { key: "key-64", value: 64 }].map((item) =>
    "delete" in item ? { key: item.key, delete: true as const } : item));
  assert.equal(kv.keys().length, 64);
});

test("skin plugin KV rejects invalid value shapes and oversized batches without writing", () => {
  const backend = new MemoryStorage();
  const kv = new SkinPluginKv("skin-a", "plugin-a", backend);
  kv.set("stable", 1);
  let deep: unknown = 1;
  for (let index = 0; index < 10; index += 1) deep = [deep];
  assert.throws(() => kv.set("deep", deep as never), SkinPluginStorageError);
  assert.throws(() => kv.set("wide", Array.from({ length: 129 }, (_, index) => index) as never), SkinPluginStorageError);
  assert.throws(() => kv.set("bad key", 1), SkinPluginStorageError);
  assert.throws(() => kv.applyMutations([
    { key: "new", value: 2 },
    { key: "oops", value: "x".repeat(5000) },
  ]), /per-entry quota/);
  assert.equal(kv.get("new"), undefined);
  assert.equal(kv.get("stable"), 1);
});

test("storage wire format round-trips JSON snapshot entries", () => {
  const bytes = encodeSkinPluginStorageSnapshot({ volume: 0.5, enabled: true, label: "Lobby" });
  const mutations = decodeSkinPluginStorageMutations(bytes);
  assert.deepEqual(mutations.map((item) => item.key).sort(), ["enabled", "label", "volume"]);
  assert.equal(JSON.parse(mutations.find((item) => item.key === "volume")!.valueJson!), 0.5);
  assert.equal(JSON.parse(mutations.find((item) => item.key === "label")!.valueJson!), "Lobby");
});

test("storage wire format accepts deletion tombstones and rejects trailing bytes", () => {
  const key = new TextEncoder().encode("removed");
  const bytes = new Uint8Array(5 + 6 + key.byteLength);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, 1);
  view.setUint32(1, 1, true);
  view.setUint16(5, key.byteLength, true);
  view.setUint32(7, 0, true);
  bytes.set(key, 11);

  assert.deepEqual(decodeSkinPluginStorageMutations(bytes), [{ key: "removed", valueJson: null }]);
  assert.throws(() => decodeSkinPluginStorageMutations(new Uint8Array([...bytes, 0])), /trailing bytes/);
});

test("migration drops corrupt entries but keeps valid bounded data", () => {
  const migrated = migrateSkinPluginKvStore({
    schemaVersion: 1,
    values: {
      valid: { enabled: true, count: 3 },
      "../not-allowed": "dropped",
      huge: "x".repeat(5000),
    },
  });
  assert.deepEqual(migrated.values.valid, { enabled: true, count: 3 });
  assert.equal("../not-allowed" in migrated.values, false);
  assert.equal("huge" in migrated.values, false);

  assert.equal(Object.keys(migrateSkinPluginKvStore(null).values).length, 0);
  assert.equal(Object.keys(migrateSkinPluginKvStore({ schemaVersion: 99 }).values).length, 0);
});

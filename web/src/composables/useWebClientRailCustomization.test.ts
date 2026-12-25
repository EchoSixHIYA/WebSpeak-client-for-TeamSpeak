import assert from "node:assert/strict";
import test from "node:test";
import { effectScope, nextTick, ref } from "vue";
import { useWebClientRailCustomization } from "./useWebClientRailCustomization.js";
import {
  RAIL_LAYOUT_STORAGE_KEY,
  createEmptyRailLayout,
  setPluginRailPinned,
  setRailServerOrder,
  type RailLayoutStorage,
} from "../services/rail-layout.js";

function memoryStorage(initial: Record<string, string> = {}): RailLayoutStorage & { values: Record<string, string> } {
  const values = { ...initial };
  return {
    values,
    getItem: key => values[key] ?? null,
    setItem: (key, value) => { values[key] = value; },
    removeItem: key => { delete values[key]; },
  };
}

function mount(storage: RailLayoutStorage | null, favoriteIds = ["voice.example:9987"], targetKey = "voice.example:9987") {
  const favorites = ref(favoriteIds);
  const target = ref(targetKey);
  const scope = effectScope();
  const model = scope.run(() => useWebClientRailCustomization({
    favoriteServerIds: favorites,
    targetKey: target,
    storage,
  }))!;
  return { model, favorites, target, scope };
}

test("rail customization persists server order and isolates plugin pin overrides per target", async () => {
  const storage = memoryStorage();
  const { model, favorites, target, scope } = mount(storage, ["b.example:9987", "a.example:9987"]);
  try {
    model.setServerOrder(["b.example:9987", "a.example:9987"]);
    model.setPluginPinned("beta", true);
    assert.equal(model.serverOrder.value[0], "b.example:9987");
    assert.deepEqual(model.currentPluginLayout.value?.pins, { beta: true });

    target.value = "games.example:9987";
    assert.equal(model.currentPluginLayout.value, undefined);
    model.setPluginPinned("gamma", false);
    target.value = "voice.example:9987";
    assert.deepEqual(model.currentPluginLayout.value?.pins, { beta: true });

    const stored = JSON.parse(storage.values[RAIL_LAYOUT_STORAGE_KEY] ?? "{}");
    assert.deepEqual(stored.serverOrder, ["b.example:9987", "a.example:9987"]);
    assert.deepEqual(Object.keys(stored.pluginLayouts).sort(), ["games.example:9987", "voice.example:9987"]);
    assert.equal(stored.pluginLayouts["games.example:9987"].pins.gamma, false);

    favorites.value = ["a.example:9987"];
    await nextTick();
    assert.deepEqual(model.serverOrder.value, ["a.example:9987"]);
    assert.deepEqual(JSON.parse(storage.values[RAIL_LAYOUT_STORAGE_KEY] ?? "{}").serverOrder, ["a.example:9987"]);
  } finally {
    scope.stop();
  }
});

test("rail customization keeps in-memory changes when storage is unavailable and clears its key", () => {
  const broken: RailLayoutStorage = {
    getItem: () => { throw new Error("denied"); },
    setItem: () => { throw new Error("quota"); },
    removeItem: () => { throw new Error("denied"); },
  };
  const { model, scope } = mount(broken);
  try {
    model.setServerOrder(["voice.example:9987"]);
    model.setPluginOrder(["alpha"]);
    assert.deepEqual(model.serverOrder.value, ["voice.example:9987"]);
    assert.deepEqual(model.currentPluginLayout.value?.order, ["alpha"]);

    const storage = memoryStorage();
    const second = mount(storage);
    try {
      second.model.setPluginPinned("alpha", true);
      assert.ok(storage.values[RAIL_LAYOUT_STORAGE_KEY]);
      second.model.resetDefaults();
      assert.deepEqual(second.model.layout.value, createEmptyRailLayout());
      assert.deepEqual(JSON.parse(storage.values[RAIL_LAYOUT_STORAGE_KEY] ?? "{}"), createEmptyRailLayout());
      second.model.clear();
      assert.equal(storage.values[RAIL_LAYOUT_STORAGE_KEY], undefined);
    } finally {
      second.scope.stop();
    }
  } finally {
    scope.stop();
  }
});

test("rail customization restores an existing stored layout on mount", () => {
  const stored = setPluginRailPinned(
    setRailServerOrder(createEmptyRailLayout(), ["b.example:9987", "a.example:9987"]),
    "voice.example:9987",
    "alpha",
    true,
  );
  const memory = memoryStorage({ [RAIL_LAYOUT_STORAGE_KEY]: JSON.stringify(stored) });
  const { model, scope } = mount(memory, ["a.example:9987", "b.example:9987"]);
  try {
    assert.deepEqual(model.serverOrder.value, ["b.example:9987", "a.example:9987"]);
    assert.deepEqual(model.currentPluginLayout.value, { order: ["alpha"], pins: { alpha: true } });
  } finally {
    scope.stop();
  }
});

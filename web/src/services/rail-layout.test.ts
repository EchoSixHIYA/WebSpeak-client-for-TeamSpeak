import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_RAIL_PLUGINS,
  MAX_RAIL_TARGETS,
  RAIL_LAYOUT_STORAGE_KEY,
  clearRailLayout,
  createEmptyRailLayout,
  forgetRailServer,
  moveRailItem,
  moveRailItemByOffset,
  orderPluginApps,
  orderRailServers,
  parseRailLayout,
  pluginAppEffectivePinned,
  pluginRailLayout,
  readRailLayout,
  sanitizeRailLayout,
  setPluginRailOrder,
  setPluginRailPinned,
  setRailServerOrder,
  writeRailLayout,
  type RailLayoutStorage,
} from "./rail-layout.js";

function memoryStorage(initial: Record<string, string> = {}): RailLayoutStorage & { values: Record<string, string> } {
  const values = { ...initial };
  return {
    values,
    getItem: key => values[key] ?? null,
    setItem: (key, value) => { values[key] = value; },
    removeItem: key => { delete values[key]; },
  };
}

const apps = [
  { manifest: { id: "alpha" }, toolbarPinned: true },
  { manifest: { id: "beta" }, toolbarPinned: false },
  { manifest: { id: "gamma" }, toolbarPinned: true },
  { manifest: { id: "delta" }, toolbarPinned: false },
];

test("rail layout parsing falls back safely for broken or oversized data", () => {
  assert.deepEqual(parseRailLayout("{broken"), createEmptyRailLayout());
  assert.deepEqual(parseRailLayout(JSON.stringify({ schemaVersion: 2, serverOrder: ["a"] })), createEmptyRailLayout());
  assert.deepEqual(parseRailLayout(JSON.stringify({
    schemaVersion: 1,
    serverOrder: Array.from({ length: 101 }, (_, index) => `server-${index}`),
    pluginLayouts: {},
  })).serverOrder, []);
  assert.deepEqual(parseRailLayout(JSON.stringify({
    schemaVersion: 1,
    serverOrder: ["voice.example:9987", "VOICE.EXAMPLE:9987", 42],
  })).serverOrder, []);
});

test("rail layout parsing normalizes duplicates and drops malformed plugin targets", () => {
  const parsed = parseRailLayout(JSON.stringify({
    schemaVersion: 1,
    extra: true,
    serverOrder: [" Voice.Example:9987 ", "voice.example:9987"],
    pluginLayouts: {
      "Voice.Example#9987": { order: ["alpha", "alpha", "beta"], pins: { beta: true, alpha: false }, extra: 1 },
      "voice.example:9987": { order: ["other"], pins: {} },
      bad: { order: ["alpha", "alpha"], pins: { alpha: "yes" } },
      "": { order: ["alpha"] },
      empty: { order: [], pins: {} },
    },
  }));
  assert.deepEqual(parsed.serverOrder, ["voice.example:9987"]);
  assert.deepEqual(Object.keys(parsed.pluginLayouts), ["voice.example:9987"]);
  assert.deepEqual(parsed.pluginLayouts["voice.example:9987"], {
    order: ["alpha", "beta"],
    pins: { beta: true, alpha: false },
  });
});

test("rail layout storage reads, writes, and clears one isolated key", () => {
  const storage = memoryStorage();
  const layout = setRailServerOrder(createEmptyRailLayout(), ["beta", "alpha"]);
  assert.equal(writeRailLayout(layout, storage), true);
  assert.equal(storage.values[RAIL_LAYOUT_STORAGE_KEY]?.includes("beta"), true);
  assert.deepEqual(readRailLayout(storage), layout);
  assert.equal(clearRailLayout(storage), true);
  assert.equal(storage.values[RAIL_LAYOUT_STORAGE_KEY], undefined);
  assert.deepEqual(readRailLayout(storage), createEmptyRailLayout());
  assert.deepEqual(readRailLayout(null), createEmptyRailLayout());
});

test("storage failures are contained and never block the caller", () => {
  const broken: RailLayoutStorage = {
    getItem: () => { throw new Error("denied"); },
    setItem: () => { throw new Error("quota"); },
    removeItem: () => { throw new Error("denied"); },
  };
  assert.deepEqual(readRailLayout(broken), createEmptyRailLayout());
  assert.equal(writeRailLayout(createEmptyRailLayout(), broken), false);
  assert.equal(clearRailLayout(broken), false);
});

test("rail servers follow stored order and append new favorites by label", () => {
  const favorites = [
    { id: "z.example:9987", label: "Zulu" },
    { id: "a.example:9987", label: "Alpha" },
    { id: "m.example:9987", label: "Mike" },
  ];
  assert.deepEqual(orderRailServers(favorites, ["z.example:9987", "stale:9987"]).map(item => item.label), [
    "Zulu",
    "Alpha",
    "Mike",
  ]);
  assert.deepEqual(orderRailServers([...favorites, { id: "b.example:9987", label: "Bravo" }], ["m.example:9987"]).map(item => item.label), [
    "Mike",
    "Alpha",
    "Bravo",
    "Zulu",
  ]);
  assert.deepEqual(orderRailServers(favorites, []).map(item => item.label), ["Alpha", "Mike", "Zulu"]);
});

test("rail reorder helpers clamp offsets and keep exact final indexes", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(moveRailItem(items, "a", 2).map(item => item.id), ["b", "c", "a"]);
  assert.deepEqual(moveRailItemByOffset(items, "c", -1).map(item => item.id), ["a", "c", "b"]);
  assert.deepEqual(moveRailItemByOffset(items, "a", -1).map(item => item.id), ["a", "b", "c"]);
  assert.deepEqual(moveRailItemByOffset(items, "missing", 1).map(item => item.id), ["a", "b", "c"]);
});

test("forgetting a server clears its saved order without touching favorites themselves", () => {
  const layout = setRailServerOrder(createEmptyRailLayout(), ["voice.example:9987", "games.example:9987"]);
  const next = forgetRailServer(layout, "VOICE.EXAMPLE:9987");
  assert.deepEqual(next.serverOrder, ["games.example:9987"]);
  assert.deepEqual(layout.serverOrder, ["voice.example:9987", "games.example:9987"]);
});

test("plugins without user layout keep admin toolbarPinned defaults and original order", () => {
  assert.deepEqual(orderPluginApps(apps).map(app => app.manifest.id), ["alpha", "gamma"]);
  assert.deepEqual(orderPluginApps(apps, { order: [], pins: {} }).map(app => app.manifest.id), ["alpha", "gamma"]);
});

test("plugin pin overrides and user order overcome defaults without hiding new admin defaults", () => {
  const layout = { order: ["gamma", "alpha"], pins: { beta: true, delta: false, alpha: true } };
  assert.deepEqual(orderPluginApps(apps, layout).map(app => app.manifest.id), ["gamma", "alpha", "beta"]);
  assert.equal(pluginAppEffectivePinned(apps[1], layout), true);
  assert.equal(pluginAppEffectivePinned(apps[3], layout), false);

  const newDefault = [...apps, { manifest: { id: "epsilon" }, toolbarPinned: true }];
  assert.deepEqual(orderPluginApps(newDefault, layout).map(app => app.manifest.id), ["gamma", "alpha", "beta", "epsilon"]);

  const changedDefault = apps.map(app => app.manifest.id === "gamma" ? { ...app, toolbarPinned: false } : app);
  assert.deepEqual(orderPluginApps(changedDefault, layout).map(app => app.manifest.id), ["alpha", "beta"]);
});

test("pinning appends to user order; unpinning removes order but keeps an explicit override", () => {
  let layout = setPluginRailPinned(createEmptyRailLayout(), "Voice.Example#9987", "beta", true);
  layout = setPluginRailPinned(layout, "voice.example:9987", "alpha", true);
  assert.deepEqual(pluginRailLayout(layout, "voice.example:9987"), {
    order: ["beta", "alpha"],
    pins: { beta: true, alpha: true },
  });

  layout = setPluginRailPinned(layout, "voice.example:9987", "beta", false);
  assert.deepEqual(pluginRailLayout(layout, "voice.example:9987"), {
    order: ["alpha"],
    pins: { beta: false, alpha: true },
  });

  const invalid = setPluginRailPinned(layout, "voice.example:9987", "../bad", true);
  assert.equal(invalid, layout);
});

test("plugin reorder retains unavailable apps at the end and isolates targets", () => {
  let layout = setPluginRailPinned(createEmptyRailLayout(), "voice.example:9987", "alpha", true);
  layout = setPluginRailPinned(layout, "voice.example:9987", "beta", true);
  layout = setPluginRailPinned(layout, "games.example:9987", "gamma", true);
  layout = setPluginRailOrder(layout, "voice.example:9987", ["beta", "alpha"]);
  assert.deepEqual(pluginRailLayout(layout, "voice.example:9987")?.order, ["beta", "alpha"]);
  assert.deepEqual(pluginRailLayout(layout, "games.example:9987")?.order, ["gamma"]);

  layout = setPluginRailOrder(layout, "voice.example:9987", ["beta"]);
  assert.deepEqual(pluginRailLayout(layout, "voice.example:9987")?.order, ["beta", "alpha"]);
  assert.deepEqual(pluginRailLayout(layout, "invalid\u0000target"), undefined);
});

test("sanitizing a written layout discards unknown fields and keeps recent valid targets at the cap", () => {
  const tooManyTargets = Object.fromEntries(Array.from({ length: MAX_RAIL_TARGETS + 1 }, (_, index) => [`server-${index}.example:9987`, { order: ["alpha"], pins: {} }]));
  const sanitized = sanitizeRailLayout({
    schemaVersion: 1,
    serverOrder: ["voice.example:9987"],
    pluginLayouts: tooManyTargets,
    malicious: { order: ["alpha"] },
  });
  assert.equal(Object.keys(sanitized.pluginLayouts).length, MAX_RAIL_TARGETS);
  assert.equal(pluginRailLayout(sanitized, "server-0.example:9987"), undefined);
  assert.deepEqual(pluginRailLayout(sanitized, `server-${MAX_RAIL_TARGETS}.example:9987`), { order: ["alpha"], pins: {} });
  assert.deepEqual(Object.keys(sanitized).sort(), ["pluginLayouts", "schemaVersion", "serverOrder"]);
});

test("pinning and reordering a new target retain the most recently edited layouts across storage reload", () => {
  for (const addTarget of [
    (layout: ReturnType<typeof createEmptyRailLayout>, target: string) => setPluginRailPinned(layout, target, "beta", true),
    (layout: ReturnType<typeof createEmptyRailLayout>, target: string) => setPluginRailOrder(layout, target, ["beta"]),
  ]) {
    let layout = createEmptyRailLayout();
    for (let index = 0; index < MAX_RAIL_TARGETS; index++) {
      layout = setPluginRailPinned(layout, `server-${index}.example:9987`, "alpha", true);
    }
    layout = setPluginRailPinned(layout, "server-0.example:9987", "gamma", true);
    layout = addTarget(layout, "new.example:9987");
    assert.equal(Object.keys(layout.pluginLayouts).length, MAX_RAIL_TARGETS);
    assert.equal(pluginRailLayout(layout, "server-1.example:9987"), undefined);
    assert.deepEqual(pluginRailLayout(layout, "server-0.example:9987")?.order, ["alpha", "gamma"]);
    assert.deepEqual(pluginRailLayout(layout, "new.example:9987")?.order, ["beta"]);

    const storage = memoryStorage();
    assert.equal(writeRailLayout(layout, storage), true);
    assert.deepEqual(readRailLayout(storage), layout);

    const withoutEmptyTarget = setPluginRailOrder(layout, "empty.example:9987", []);
    assert.deepEqual(withoutEmptyTarget, layout);
  }
});

test("plugin pin and reorder stay within MAX_RAIL_PLUGINS so writes are not discarded", () => {
  const ids = Array.from({ length: MAX_RAIL_PLUGINS }, (_, index) => `plugin.${index}`);
  const hidden = Array.from({ length: MAX_RAIL_PLUGINS }, (_, index) => `hidden.${index}`);
  let layout = createEmptyRailLayout();
  for (const id of [...ids, ...hidden]) {
    layout = setPluginRailPinned(layout, "voice.example:9987", id, true);
  }
  const stored = pluginRailLayout(layout, "voice.example:9987");
  assert.ok(stored);
  assert.equal(stored.order.length, MAX_RAIL_PLUGINS);
  assert.ok(Object.keys(stored.pins).length <= MAX_RAIL_PLUGINS);
  assert.equal(stored.order[stored.order.length - 1], "hidden.79");

  const storage = memoryStorage();
  assert.equal(writeRailLayout(layout, storage), true);
  assert.deepEqual(pluginRailLayout(parseRailLayout(storage.values[RAIL_LAYOUT_STORAGE_KEY]), "voice.example:9987"), stored);

  layout = setPluginRailOrder(layout, "voice.example:9987", [...ids].reverse());
  const reordered = pluginRailLayout(layout, "voice.example:9987");
  assert.equal(reordered?.order.length, MAX_RAIL_PLUGINS);
  assert.equal(reordered?.order[0], "plugin.79");
});

test("target keys survive repeated browser saves for SRV, nickname and IPv6 connections", () => {
  const storage = memoryStorage();
  const targets = ["Voice.Example", "voice.example:9987", "[2001:db8::1]:9987", "[2001:db8::1]:9988",
    "Lobby", "https://named.myteamspeak.com/lookup?name=Lobby#9987", "constructor", "__proto__"];
  let layout = createEmptyRailLayout();
  for (const [i, target] of targets.entries()) {
    assert.equal(pluginRailLayout(layout, target), undefined);
    layout = setPluginRailPinned(layout, target, "app." + i, true);
    assert.equal(writeRailLayout(layout, storage), true);
    layout = readRailLayout(storage);
  }
  for (const [i, target] of targets.entries()) {
    assert.deepEqual(pluginRailLayout(layout, target)?.order, ["app." + i], target);
  }
  assert.deepEqual(pluginRailLayout(layout, "VOICE.EXAMPLE#9987")?.order, ["app.1"]);
});

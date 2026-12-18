import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { effectScope, nextTick, ref } from "vue";
let vite, useVoiceWorkspace;
before(async () => {
  vite = await createServer({ configFile: false, root: fileURLToPath(new URL("../", import.meta.url)), server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom" });
  ({ useVoiceWorkspace } = await vite.ssrLoadModule("/src/composables/useVoiceWorkspace.ts"));
});
after(async () => { await vite?.close(); });
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return {promise, resolve}; }
function mount(t, save = async () => undefined) {
  const scope = effectScope(), enabled = ref(true), connected = ref(false), writes = [];
  const model = scope.run(() => useVoiceWorkspace({ enabled, connected, save: (value, signal) => { writes.push({value,signal}); return save(value,signal); } }));
  t.after(() => scope.stop());
  return { ...model, enabled, connected, writes, scope };
}
const snapshot = (preferences = {}, recent = []) => ({ preferences: {schemaVersion: 1, ...preferences}, recent });
test("a first-time or failed connection retains onboarding, while success persists the workspace", async t => {
  const model = mount(t); await model.restore(async () => snapshot());
  assert.equal(model.active.value, false);
  model.connected.value = true; model.connected.value = false;
  assert.equal(model.active.value, true);
  assert.deepEqual(model.writes[0].value, {schemaVersion: 1, hasConnected: true});
});
test("returning users restore the workspace without starting voice or requiring saved targets", async t => {
  const model = mount(t); await model.restore(async () => snapshot({hasConnected: true}));
  assert.equal(model.active.value, true); assert.equal(model.connected.value, false);
  assert.equal(model.writes.length, 0);
});
test("recent success history migrates even when its displayed entry is also a favorite", async t => {
  const model = mount(t); await model.restore(async () => snapshot({}, [{id:'opaque-test',lastConnectedAt:1}]));
  assert.equal(model.active.value, true); assert.equal(model.writes.length, 1);
});
test("a saved nickname is not evidence of a successful connection", async t => {
  const model = mount(t); await model.restore(async () => snapshot({lastNickname:'Failed attempt'}));
  assert.equal(model.active.value, false);
});
test("the selected package's policy controls the flow without hard-coded skin IDs", async t => {
  const model = mount(t); await model.restore(async () => snapshot({hasConnected:true}));
  model.enabled.value = false; assert.equal(model.active.value, false);
  model.enabled.value = true; assert.equal(model.active.value, true);
});
test("late preference restoration cannot undo a successful live connection", async t => {
  const model = mount(t), load = deferred(); const pending = model.restore(() => load.promise);
  model.connected.value = true; model.connected.value = false;
  load.resolve(snapshot()); await pending;
  assert.equal(model.active.value, true);
});
test("clearing local data retires pending restoration and aborts outstanding preference writes", async t => {
  const model = mount(t), load = deferred(); const pending = model.restore(() => load.promise);
  model.connected.value = true; const oldSignal = model.writes[0].signal;
  model.reset(); assert.equal(oldSignal.aborted, true);
  load.resolve(snapshot({hasConnected:true})); assert.equal(await pending, undefined);
  assert.equal(model.active.value, false);
});
test("disposal discards late restoration and prevents late history writes", async t => {
  const model = mount(t), load = deferred(); const pending = model.restore(() => load.promise);
  model.scope.stop(); load.resolve(snapshot({}, [{id:'late',lastConnectedAt:1}]));
  assert.equal(await pending, undefined); assert.equal(model.writes.length,0);
});
test("unavailable optional browser storage does not break a successful live connection", async t => {
  const model = mount(t,async () => {throw new Error('blocked storage');});
  assert.equal(await model.restore(async () => {throw new Error('unavailable');}),undefined);
  model.connected.value = true; await Promise.resolve();
  assert.equal(model.active.value,true);
});


test("retired restoration cannot apply target or language preferences to a replacement page", async t => {
  const model = mount(t), load = deferred(), applied = [];
  const pending = model.restore(() => load.promise, value => applied.push(value));
  model.reset();
  load.resolve(snapshot({hasConnected:true,lastNickname:'Retired'}));
  await pending;
  assert.deepEqual(applied, []);
});

test("the center pane preserves inactive windows and only falls back when the selected window ends", async t => {
  const { useVoiceStage } = await vite.ssrLoadModule("/src/composables/useVoiceStage.ts");
  const scope = effectScope();
  t.after(() => scope.stop());
  const screenSharePreview = ref(null), screenShareViewingStreamId = ref("");
  let visible = false, page = "chat";
  const pluginPanelRef = ref({
    reveal() { visible = true; },
    hideStage() { visible = false; },
  });
  const stage = scope.run(() => useVoiceStage({
    screenSharePreview, screenShareViewingStreamId, pluginPanelRef,
    t: key => key, pluginLabel: () => "Plugins", showVoicePage() { page = "voice"; },
  }));
  const ids = () => stage.stageTabs.value.map(tab => tab.id);
  const active = () => stage.activeStage.value;
  assert.deepEqual(ids(), ["voice"]);
  stage.onPluginStage({ open: true, visible: true, title: "" });
  assert.equal(page, "voice");
  page = "chat";
  stage.onPluginStage({ open: true, visible: true, title: "Notes" });
  assert.equal(page, "chat", "async plugin metadata cannot override mobile navigation");
  assert.equal(active(), "plugin");
  assert.equal(stage.stageTabs.value.at(-1).label, "Notes");
  stage.selectStage("voice");
  assert.equal(visible, false);
  stage.onPluginStage({ open: true, visible: false, title: "Notes" });
  assert.deepEqual(ids(), ["voice", "plugin"]);
  stage.selectStage("plugin");
  assert.equal(visible, true);
  screenShareViewingStreamId.value = "first";
  await nextTick();
  assert.equal(active(), "screen");
  assert.equal(visible, false);
  screenSharePreview.value = {};
  await nextTick();
  assert.equal(active(), "preview");
  assert.deepEqual(ids(), ["voice", "preview", "screen", "plugin"]);
  stage.selectStage("plugin");
  screenSharePreview.value = null;
  await nextTick();
  assert.equal(active(), "plugin");
  screenShareViewingStreamId.value = "second";
  await nextTick();
  assert.equal(active(), "screen");
  stage.onPluginStage({ open: false, visible: false, title: "" });
  assert.equal(active(), "screen");
  screenShareViewingStreamId.value = "";
  await nextTick();
  assert.deepEqual(ids(), ["voice"]);
  assert.equal(active(), "voice");
  stage.selectStage("plugin");
  assert.equal(active(), "voice");
});

test("built-in stages use header tabs, external plugin close, and original brand artwork", async () => {
  const source = await readFile(new URL("../src/views/WebClient.vue", import.meta.url), "utf8");
  const header = source.slice(source.indexOf('class="workspace-header"'), source.indexOf('</header>', source.indexOf('class="workspace-header"')));
  assert.match(header, /<VoiceStageTabs/);
  assert.match(header, /@close="closeStagePlugin"/);
  const tabs = await readFile(new URL("../src/components/web-client/VoiceStageTabs.vue", import.meta.url), "utf8");
  assert.match(tabs, /data-ws-part="voice.stage-tabs"/);
  assert.ok(source.includes('class="rail-brand" src="/webspeak-icon.jpg"'));
  assert.ok(source.includes('@plugin-target="stagePluginHost = $event"'));
  assert.ok(source.includes('activeSkin.value?.workspace?.stage === "tabs"'));
  assert.ok(source.includes('"voice.stage-tabs": renderSkinStageTabs'));
  assert.ok(source.includes('"voice.stage-content": renderSkinStageContent'));
  assert.ok(source.includes("pluginPanelRef.value?.close()"));
});

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { computed, effectScope, nextTick, ref } from "vue";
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

test("built-in stages use header tabs, an inner plugin close control, and original brand artwork", async () => {
  const source = await readFile(new URL("../src/views/WebClient.vue", import.meta.url), "utf8");
  const header = source.slice(source.indexOf('class="workspace-header"'), source.indexOf('</header>', source.indexOf('class="workspace-header"')));
  assert.match(header, /<VoiceStageTabs/);
  assert.match(header, /@close="closeStagePlugin"/);
  const tabs = await readFile(new URL("../src/components/web-client/VoiceStageTabs.vue", import.meta.url), "utf8");
  assert.match(tabs, /data-ws-part="voice.stage-tabs"/);
  assert.match(tabs, /<template v-for="tab in tabs"[\s\S]*?role="tab"[\s\S]*?<\/button>\s*<button v-if="tab.id === 'plugin' && pluginOpen"[\s\S]*?voice.stage-close/);
  assert.match(tabs, /event.key === "Delete"/);
  assert.ok(source.includes('class="rail-brand" src="/webspeak-icon.jpg"'));
  assert.ok(source.includes('@plugin-target="stagePluginHost = $event"'));
  assert.ok(source.includes('activeSkin.value?.workspace?.stage === "tabs"'));
  assert.ok(source.includes('"voice.stage-tabs": renderSkinStageTabs'));
  assert.ok(source.includes('"voice.stage-content": renderSkinStageContent'));
  assert.ok(source.includes("pluginPanelRef.value?.close()"));
});

test("workspace startup initializes the skin before the synchronous sizing watcher reads it", async t => {
  const source = await readFile(new URL("../src/views/WebClient.vue", import.meta.url), "utf8");
  const { useWorkspacePanelWidths } = await vite.ssrLoadModule("/src/composables/useWorkspacePanelWidths.ts");
  // Run the actual setup declarations in source order: even a post-flush watcher
  // reads its sources during registration, before the first render.
  const declarations = [
    /const \{ activeSkinId, skinReady, skinLoadError, installedSkins, catalogSkins,\s*select: onSkinChange, initialize: initializeSkin, switchToBuiltIn, switchToBuiltInAfterLoadError \} = publicSkin;/,
    /const builtinWorkspace = computed\(\(\) => activeSkinId\.value\.startsWith\("builtin\."\)\);/,
    /const workspaceShell = ref<HTMLElement \| null>\(null\);/,
    /const workspaceSizingEnabled = computed\(\(\) => builtinWorkspace\.value && wideWorkspace\.value\);/,
    /const workspaceSizing = useWorkspacePanelWidths\(workspaceShell, workspaceSizingEnabled\);/,
  ].map(pattern => {
    const match = source.match(pattern);
    assert.ok(match, `missing setup declaration: ${pattern}`);
    return match;
  }).sort((a, b) => a.index - b.index);
  const setup = new Function("computed", "ref", "useWorkspacePanelWidths", "wideWorkspace", "publicSkin",
    declarations.map(match => match[0].replace("ref<HTMLElement | null>", "ref")).join("\n") + "\nreturn workspaceSizing;");
  const scope = effectScope();
  t.after(() => scope.stop());
  const activeSkinId = ref("builtin.light"), wideWorkspace = ref(true);
  const model = scope.run(() => setup(computed, ref, useWorkspacePanelWidths, wideWorkspace, { activeSkinId }));
  assert.ok(model.style.value?.["--ws-channel-width"]);
  activeSkinId.value = "builtin.dark";
  assert.ok(model.style.value?.["--ws-chat-width"]);
  activeSkinId.value = "community.example";
  assert.equal(model.style.value, undefined);
  activeSkinId.value = "builtin.light";
  wideWorkspace.value = false;
  assert.equal(model.style.value, undefined);
  await nextTick();
});

test("workspace widths are independently adjustable and preserve enough stage space", async () => {
  const { defaultWorkspaceWidths, fitWorkspaceWidths, resizeWorkspaceWidth, workspaceWidthLimit, parseWorkspaceWidths } = await vite.ssrLoadModule("/src/composables/useWorkspacePanelWidths.ts");
  const base = defaultWorkspaceWidths(1440);
  assert.deepEqual(base, {channels:288, chat:374});
  assert.deepEqual(resizeWorkspaceWidth(1440, "channels", base, 220), {channels:220, chat:374});
  assert.deepEqual(resizeWorkspaceWidth(1440, "chat", base, 240), {channels:288, chat:240});
  assert.equal(resizeWorkspaceWidth(1440, "channels", base, -100).channels, 200);
  assert.equal(resizeWorkspaceWidth(1440, "chat", base, 999).chat, 560);
  const preferred = {channels:480, chat:560};
  const fitted = fitWorkspaceWidths(981, preferred);
  assert.equal(fitted.channels + fitted.chat, 981 - 64 - 340);
  assert.ok(fitted.channels >= 200 && fitted.chat >= 240);
  assert.equal(workspaceWidthLimit(981, "channels", fitted), fitted.channels);
  assert.deepEqual(fitWorkspaceWidths(1600, preferred), preferred);
  assert.deepEqual(parseWorkspaceWidths({channels:-10,chat:10000}), {channels:200,chat:560});
  assert.equal(parseWorkspaceWidths({channels:NaN,chat:300}), null);
  assert.equal(parseWorkspaceWidths({channels:"300",chat:300}), null);
});
test("desktop splitters are opt-in to the built-in workspace and preserve skin hooks", async () => {
  const source = await readFile(new URL("../src/views/WebClient.vue", import.meta.url), "utf8");
  const splitter = await readFile(new URL("../src/components/web-client/WorkspaceSplitter.vue", import.meta.url), "utf8");
  const css = await readFile(new URL("../src/styles/official-ui.css", import.meta.url), "utf8");
  assert.match(source, /workspaceSizingEnabled = computed\(\(\) => builtinWorkspace.value && wideWorkspace.value\)/);
  assert.match(source, /<WorkspaceSplitter v-if="workspaceSizingEnabled" side="channels"/);
  assert.match(source, /<WorkspaceSplitter v-if="workspaceSizingEnabled" side="chat"/);
  assert.match(splitter, /role="separator" tabindex="0"/);
  assert.match(splitter, /setPointerCapture/);
  assert.match(splitter, /@dblclick.stop.prevent="emit\('reset'\)"/);
  assert.match(css, /var\(--ws-channel-width,/);
  assert.match(css, /var\(--ws-chat-width,/);
  assert.match(css, /data-ws-resizing="true"[^\n]*ws-plugin-docked[^\n]*\{\s*pointer-events: none !important/);
});

test("changing a constrained side preserves the other saved width across viewport changes and reloads", async () => {
  const { resolveWorkspaceWidths, updateWorkspaceWidth, parseWorkspaceWidthState } = await vite.ssrLoadModule("/src/composables/useWorkspacePanelWidths.ts");
  const initial = parseWorkspaceWidthState({channels:480,chat:560});
  const narrow = resolveWorkspaceWidths(981, initial);
  const resized = updateWorkspaceWidth(981, initial, "chat", 240);
  assert.deepEqual(resized.preferred, {channels:480,chat:240});
  assert.deepEqual(resolveWorkspaceWidths(981, resized), {channels:narrow.channels,chat:240});
  const reloaded = parseWorkspaceWidthState(JSON.parse(JSON.stringify({...resized.preferred,applied:resized.applied})));
  assert.deepEqual(resolveWorkspaceWidths(981, reloaded), {channels:narrow.channels,chat:240});
  assert.deepEqual(resolveWorkspaceWidths(1600, reloaded), {channels:480,chat:240});
  assert.equal(updateWorkspaceWidth(981, initial, "channels", narrow.channels), initial, "a no-op drag must not replace a larger preference");
});
test("reset clears only one customization and restores responsive defaults", async () => {
  const { resolveWorkspaceWidths, updateWorkspaceWidth, parseWorkspaceWidthState, defaultWorkspaceWidths } = await vite.ssrLoadModule("/src/composables/useWorkspacePanelWidths.ts");
  const initial = parseWorkspaceWidthState({channels:480,chat:560});
  const reset = updateWorkspaceWidth(1100, initial, "channels", null);
  assert.deepEqual(reset.preferred, {chat:560});
  assert.deepEqual(resolveWorkspaceWidths(1920, reset), {channels:292,chat:560});
  assert.deepEqual(parseWorkspaceWidthState({chat:560}).preferred, {chat:560});
  const both = updateWorkspaceWidth(1100, reset, "chat", null);
  assert.deepEqual(both, {preferred:{}});
  assert.deepEqual(resolveWorkspaceWidths(1920, both), defaultWorkspaceWidths(1920));
  const malformed = parseWorkspaceWidthState({channels:300,applied:{width:981,widths:{channels:480,chat:560}}});
  assert.equal(malformed.applied, undefined);
});

test("the classic independent welcome body is restored without overriding the new header and stage", async () => {
  const css = await readFile(new URL("../src/styles/official-ui.css", import.meta.url), "utf8");
  const legacy = await readFile(new URL("../src/styles/web-client.css", import.meta.url), "utf8");
  const polish = await readFile(new URL("../src/styles/builtin-polish.css", import.meta.url), "utf8");
  const postcss = (await import("postcss")).default;
  const root = postcss.parse(css);
  const welcomeRules = [];
  root.walkRules(rule => {
    if (rule.selectors.some(selector => /\.join-(content|copy|card)(?![\w-])/.test(selector) && !selector.includes(":not(.join-content *)"))) {
      welcomeRules.push(rule);
    }
  });
  assert.ok(welcomeRules.length > 0);
  for (const rule of welcomeRules) {
    for (const declaration of rule.nodes) if (declaration.type === "decl") {
      assert.ok(["overflow-x", "overflow-y", "overscroll-behavior-y", "min-height", "align-content", "justify-content", "grid-auto-rows", "flex-shrink", "min-width"].includes(declaration.prop),
        `welcome visual properties should come from original styles: ${declaration.prop}`);
    }
  }
  assert.match(legacy, /width: min\(1240px, calc\(100% - 64px\)\)/);
  assert.match(legacy, /grid-template-columns: minmax\(0, 1fr\) minmax\(480px, 520px\);/);
  assert.match(legacy, /gap: clamp\(40px, 6vw, 88px\)/);
  assert.match(legacy, /font-size: clamp\(52px, 6\.6vw, 90px\)/);
  assert.match(legacy, /\.join-card \{\s*padding: 30px;[\s\S]*?border-radius: 20px;/);
  assert.match(legacy, /\.join-page \.join-card h2 \{\s*font-size: 33\.75px;/);
  assert.match(legacy, /\.join-page \.join-description \{\s*font-size: 21\.25px;/);
  assert.match(legacy, /--welcome-canvas: #f7f9f8/);
  assert.match(legacy, /--welcome-canvas: #101918/);
  const legacyRules = postcss.parse(legacy);
  legacyRules.walkRules(rule => {
    // No shared border/background should be restored around the hero and card.
    if (rule.selectors.some(selector => selector.endsWith(".join-content"))) {
      for (const decl of rule.nodes) if (decl.type === "decl") {
        assert.ok(!/^(border|background|box-shadow)/.test(decl.prop), `welcome must not become a combined panel: ${decl.prop}`);
      }
    }
  });
  assert.doesNotMatch(polish, /\.join-card|\.join-copy h1|\.promise-item b/);
  assert.match(polish, /\.field-wrap:where\(:not\(\.join-content \*\)\)/);
  assert.match(polish, /\.connect-button:where\(:not\(\.join-content \*\)\)/);
  assert.match(css, /--join-wide: 1800px/);
  assert.match(css, /data-ws-page="home"\] \.join-header \{/);
  assert.match(css, /var\(--ws-channel-width,/);
  assert.match(css, /var\(--ws-chat-width,/);
});


test("mobile shell page selection cannot be overridden by stage display rules", async () => {
  const source = await readFile(new URL("../src/views/WebClient.vue", import.meta.url), "utf8");
  const css = await readFile(new URL("../src/styles/web-client-mobile.css", import.meta.url), "utf8");
  assert.match(source, /class="workspace-header"\s+:data-ws-mobile-inactive="isMobileViewport && mobileSection !== 'voice'/);
  assert.match(source, /:data-ws-mobile-inactive="isMobileViewport && stageTabs.length === 1/);
  assert.match(source, /:data-ws-mobile-inactive="isMobileViewport && mobileSection !== 'voice' \? 'true' : undefined"\s+data-ws-part="voice.activity"/);
  assert.match(source, /v-if="!isMobileViewport \|\| mobileSection === 'voice'" class="mobile-voice-controls"/);
  assert.match(source, /v-if="isMobileViewport && mobileSection === 'channels'" class="mobile-member-controls"/);
  assert.match(css, /\[data-ws-mobile-inactive="true"\]\) \{ display: none !important; \}/);
  assert.match(css, /\.mobile-member-controls \.mobile-member-leave,\s+\.mobile-voice-controls \.mobile-voice-leave \{\s+display: grid;\s+place-items: center;/);
  assert.match(source, /:mobile-menu-section="isMobileViewport && showVoiceShell && !skinPluginSurfaceActive && !skinRuntimePluginSurfaceActive \? mobileSection : undefined"/);
});

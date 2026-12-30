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
  assert.equal(model.rightCollapsed.value, false);
  assert.equal(model.style.value, undefined);
  model.resize("left", 320);
  model.resize("right", 310);
  assert.equal(model.style.value?.["--ws-left-size"], "320px");
  assert.equal(model.style.value?.["--ws-right-size"], "310px");
  activeSkinId.value = "builtin.dark";
  assert.equal(model.style.value?.["--ws-left-size"], "320px");
  activeSkinId.value = "community.example";
  assert.equal(model.style.value, undefined);
  activeSkinId.value = "builtin.light";
  wideWorkspace.value = false;
  assert.equal(model.style.value, undefined);
  await nextTick();
});

test("dual-pane macOS sizing clamps widths, preserves center minimum, and handles collapse", async () => {
  const {
    LEFT_MIN, LEFT_MAX, RIGHT_MIN, RIGHT_MAX, CENTER_MIN,
    defaultPaneWidth, minimumCenterWidth, paneLimits, fitPaneWidths,
    resizePane, setRightCollapsed, resetPaneWidth,
  } = await vite.ssrLoadModule("/src/composables/useWorkspacePanelWidths.ts");
  assert.equal(LEFT_MIN, 184);
  assert.equal(LEFT_MAX, 400);
  assert.equal(RIGHT_MIN, 190);
  assert.equal(RIGHT_MAX, 400);
  assert.equal(CENTER_MIN, 300);
  assert.equal(defaultPaneWidth("left", 1000), 240);
  assert.equal(defaultPaneWidth("right", 1000), 240);
  assert.equal(minimumCenterWidth(1200, false), 300);
  assert.equal(minimumCenterWidth(600, false), 226);
  assert.equal(minimumCenterWidth(600, true), 300);

  const base = { preferred: {}, rightCollapsed: false };
  const wide = fitPaneWidths(1200, base);
  assert.equal(wide.left, 288);
  assert.equal(wide.right, 288);
  const clamped = resizePane(1200, base, "left", 999);
  assert.equal(clamped.preferred.left, 400);
  const clampedMin = resizePane(1200, clamped, "left", 50);
  assert.equal(clampedMin.preferred.left, 184);

  const squeezed = fitPaneWidths(720, { preferred: { left: 360, right: 360 }, rightCollapsed: false });
  assert.ok(squeezed.left >= LEFT_MIN && squeezed.right >= RIGHT_MIN);
  assert.ok(squeezed.left + squeezed.right <= 720 - minimumCenterWidth(720, false));

  const limits = paneLimits("right", 900, 300, 250, false);
  assert.equal(limits.min, RIGHT_MIN);
  assert.equal(limits.max, 300);

  const collapsed = setRightCollapsed(clamped, true);
  assert.equal(collapsed.rightCollapsed, true);
  assert.equal(resizePane(1200, collapsed, "right", 350), collapsed, "cannot resize collapsed right pane");
  assert.deepEqual(resetPaneWidth(clamped, "left"), base);
});

test("chatFirst stage mode starts on chat, opens plugins with folder icon, and falls back to chat", async t => {
  const { useVoiceStage } = await vite.ssrLoadModule("/src/composables/useVoiceStage.ts");
  const scope = effectScope();
  t.after(() => scope.stop());
  const screenSharePreview = ref(null), screenShareViewingStreamId = ref("");
  const chatFirst = ref(true);
  const pluginPanelRef = ref({ reveal() {}, hideStage() {} });
  const stage = scope.run(() => useVoiceStage({
    screenSharePreview, screenShareViewingStreamId, pluginPanelRef, chatFirst,
    t: key => key, pluginLabel: () => "Plugins", showVoicePage() {},
  }));
  assert.equal(stage.activeStage.value, "chat");
  assert.deepEqual(stage.stageTabs.value.map(tab => [tab.id, tab.icon]), [["chat", "message"]]);
  stage.onPluginStage({ open: true, visible: true, title: "Files" });
  assert.equal(stage.activeStage.value, "plugin");
  assert.equal(stage.stageTabs.value.at(-1)?.icon, "folder");
  stage.onPluginStage({ open: false, visible: false, title: "" });
  assert.equal(stage.activeStage.value, "chat");
  chatFirst.value = false;
  await nextTick();
  assert.equal(stage.activeStage.value, "voice");
});

test("desktop splitters and secondary menu spec are opt-in to the built-in macOS workspace", async () => {
  const source = await readFile(new URL("../src/views/WebClient.vue", import.meta.url), "utf8");
  const splitter = await readFile(new URL("../src/components/web-client/WorkspaceSplitter.vue", import.meta.url), "utf8");
  const memberMenu = await readFile(new URL("../src/components/web-client/MemberActionsMenu.vue", import.meta.url), "utf8");
  const audioDock = await readFile(new URL("../src/components/web-client/AudioDock.vue", import.meta.url), "utf8");
  const langSwitcher = await readFile(new URL("../src/components/LanguageSwitcher.vue", import.meta.url), "utf8");
  const css = await readFile(new URL("../src/styles/official-ui.css", import.meta.url), "utf8");
  assert.match(source, /ws-macos-shell/);
  assert.match(source, /ws-self-card/);
  assert.match(source, /data-ws-voice-center/);
  assert.match(source, /@dblclick-tab="onStageTabDblClick"/);
  assert.match(source, /@heading-dblclick="toggleVoiceCenterMode"/);
  assert.match(source, /workspaceSizingEnabled = computed\(\(\) => builtinWorkspace\.value && wideWorkspace\.value\)/);
  assert.match(source, /<WorkspaceSplitter[\s\S]*?side="left"/);
  assert.match(source, /<WorkspaceSplitter[\s\S]*?side="right"/);
  assert.match(source, /ws-pane-toggle/);
  assert.match(source, /<PinnedAppsPopover/);
  assert.match(source, /:macos-layout="true"/);
  assert.match(splitter, /role="separator"/);
  assert.match(splitter, /setPointerCapture/);
  assert.match(splitter, /@dblclick\.stop\.prevent="emit\('reset'\)"/);
  assert.match(memberMenu, /<output>.*%<\/output>/);
  assert.match(memberMenu, /class="submenu-back"/);
  assert.match(audioDock, /ws-audio-popover/);
  assert.match(audioDock, /moreAudioSettings/);
  assert.match(langSwitcher, /language-option-check/);
  assert.match(langSwitcher, /简体中文/);
  assert.match(css, /\.ws-macos-shell/);
  assert.match(css, /--ws-left-size/);
  assert.match(css, /--ws-right-size/);
  assert.match(css, /data-right-collapsed="true"/);
  assert.match(css, /min\(224px, calc\(100vw - 16px\)\)/);
  assert.match(css, /min\(244px, calc\(100vw - 16px\)\)/);
  assert.match(css, /min\(192px, calc\(100vw - 16px\)\)/);
  assert.match(css, /min\(254px, calc\(100vw - 16px\)\)/);
  assert.match(css, /border-radius: 16px/);
  assert.match(css, /border-radius: 17px/);
  assert.match(css, /border-radius: 10px/);
  assert.match(css, /data-ws-resizing="true"[^\n]*ws-plugin-docked[^\n]*\{\s*pointer-events: none !important/);
});

test("pane preferences survive reloads, ignore legacy shapes, and clear resets storage", async t => {
  const { parseWorkspacePaneState, serializeWorkspacePaneState, setVoiceCenter, useWorkspacePanelWidths, WORKSPACE_WIDTHS_KEY } = await vite.ssrLoadModule("/src/composables/useWorkspacePanelWidths.ts");
  assert.deepEqual(parseWorkspacePaneState(null), { preferred: {}, rightCollapsed: false });
  assert.deepEqual(parseWorkspacePaneState({ chat: 374, stacked: true, collapsed: true }), { preferred: {}, rightCollapsed: false });
  assert.deepEqual(parseWorkspacePaneState({ left: 100, right: 999, rightCollapsed: true }), { preferred: { left: 184, right: 400 }, rightCollapsed: true });
  assert.deepEqual(parseWorkspacePaneState({ voiceCenter: true }), { preferred: {}, rightCollapsed: false, voiceCenter: true });
  assert.deepEqual(setVoiceCenter({ preferred: {}, rightCollapsed: false }, true), { preferred: {}, rightCollapsed: false, voiceCenter: true });
  assert.deepEqual(setVoiceCenter({ preferred: {}, rightCollapsed: false, voiceCenter: true }, false), { preferred: {}, rightCollapsed: false });
  const roundTripped = parseWorkspacePaneState(JSON.parse(serializeWorkspacePaneState({ preferred: { left: 260, right: 280 }, rightCollapsed: true, voiceCenter: true })));
  assert.deepEqual(roundTripped, { preferred: { left: 260, right: 280 }, rightCollapsed: true, voiceCenter: true });

  const store = new Map();
  const previousLocalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: key => { store.delete(key); },
  } });
  t.after(() => {
    if (previousLocalStorage) Object.defineProperty(globalThis, "localStorage", previousLocalStorage);
    else delete globalThis.localStorage;
  });
  const scope = effectScope();
  t.after(() => scope.stop());
  const model = scope.run(() => useWorkspacePanelWidths(ref(null), ref(true)));
  model.setRightCollapsed(true);
  assert.equal(model.rightCollapsed.value, true);
  assert.match(store.get(WORKSPACE_WIDTHS_KEY) ?? "", /"rightCollapsed":true/);
  model.clear();
  assert.equal(model.rightCollapsed.value, false);
  assert.equal(store.has(WORKSPACE_WIDTHS_KEY), false);
});

test("the classic independent welcome body is restored without overriding the new header and stage", async () => {
  const css = await readFile(new URL("../src/styles/official-ui.css", import.meta.url), "utf8");
  const legacy = await readFile(new URL("../src/styles/web-client.css", import.meta.url), "utf8");
  const polish = await readFile(new URL("../src/styles/builtin-polish.css", import.meta.url), "utf8");
  const postcss = (await import("postcss")).default;
  const root = postcss.parse(css);
  const welcomeRules = [];
  root.walkRules(rule => {
    if (rule.selectors.some(selector => /\.join-(content|copy)(?![\w-])/.test(selector) && !selector.includes(":not(.join-content *)"))) {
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
  const joinForm = await readFile(new URL("../src/components/web-client/JoinForm.vue", import.meta.url), "utf8");
  assert.match(joinForm, /aria-controls="join-more-options"/);
  assert.match(joinForm, /:aria-expanded="optionsOpen"/);
  assert.match(joinForm, /moreConnectionOptions/);
  assert.match(css, /data-ws-skin\^="builtin\."\]\[data-ws-page="home"\] \.join-card/);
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
  assert.match(css, /--join-wide: 100%/);
  assert.match(css, /data-ws-page="home"\] \.join-header \{/);
  assert.match(css, /--join-gutter: clamp\(16px, 1\.6vw, 24px\)/);
  assert.match(css, /var\(--ws-chat-width,/);
});


test("mobile shell page selection cannot be overridden by stage display rules", async () => {
  const source = await readFile(new URL("../src/views/WebClient.vue", import.meta.url), "utf8");
  const css = await readFile(new URL("../src/styles/web-client-mobile.css", import.meta.url), "utf8");
  assert.match(source, /<header\s+v-if="!isMobileViewport"\s+class="workspace-header"/);
  assert.match(source, /v-if="isMobileViewport && mobileSection === 'voice' && standardStageEnabled && stageTabs.length > 1"\s+class="mobile-stage-tabs"/);
  assert.match(source, /v-if="!isMobileViewport \|\| mobileSection === 'channels'"\s+class="favorite-server-strip"/);
  assert.match(source, /class="mobile-library-entry"\s+data-ws-part="voice.mobile-plugin-library"\s+:disabled="!pluginLibraryAvailable"/);
  assert.match(source, /class="mobile-more-panel"\s+:data-ws-mobile-inactive="mobileSection !== 'more'/);
  assert.match(source, /:mount-revision="`\$\{accessMode\}:\$\{isMobileViewport\}`"/);
  assert.match(source, /:hide-toolbar="mobileWorkspaceNavigation \|\| builtinWorkspace"/);
  assert.match(source, /class="ws-mobile-audio-host"/);
  assert.match(source, /:data-ws-mobile-inactive="isMobileViewport && mobileSection !== 'voice' \? 'true' : undefined"\s+data-ws-part="voice.activity"/);
  assert.match(source, /v-if="!isMobileViewport \|\| mobileSection === 'voice'" class="mobile-voice-controls"/);
  assert.match(source, /v-if="isMobileViewport && mobileSection === 'channels'" class="mobile-member-controls"/);
  assert.match(css, /\[data-ws-mobile-inactive="true"\]\) \{ display: none !important; \}/);
  assert.match(css, /\.mobile-member-controls \.mobile-member-leave,\s+\.mobile-voice-controls \.mobile-voice-leave \{\s+display: grid;\s+place-items: center;/);
  assert.match(source, /:mobile-menu-section="isMobileViewport && showVoiceShell && !skinPluginSurfaceActive && !skinRuntimePluginSurfaceActive \? mobileSection : undefined"/);
});

test("connection failures and status notices float without pushing page content down", async () => {
  const postcss = (await import("postcss")).default;
  const source = await readFile(new URL("../src/views/WebClient.vue", import.meta.url), "utf8");
  const joinForm = await readFile(new URL("../src/components/web-client/JoinForm.vue", import.meta.url), "utf8");
  const css = postcss.parse(await readFile(new URL("../src/styles/web-client.css", import.meta.url), "utf8"));
  const declaration = (root, selector, prop, media = null) => {
    let found;
    root.walkRules(rule => {
      if (rule.selector.replace(/\s+/g, " ").trim() !== selector) return;
      const parent = rule.parent;
      const isMedia = parent?.type === "atrule" && parent.name === "media";
      if (media === null ? isMedia : (!isMedia || parent.params !== media)) return;
      rule.walkDecls(prop, decl => { found = decl.value; });
    });
    return found;
  };

  // Home: all five home.notice blocks render in the floating .join-notices layer instead
  // of inside the join card or JoinForm, so they cannot resize the card.
  const anchorStart = source.indexOf('class="join-notices-anchor"');
  const noticesStart = source.indexOf('class="join-notices"');
  const noticesEnd = source.indexOf("<main", noticesStart);
  assert.ok(anchorStart > 0 && anchorStart < noticesStart, "missing .join-notices anchor");
  assert.ok(noticesStart > 0 && noticesEnd > noticesStart, "missing .join-notices layer");
  const joinNotices = source.slice(noticesStart, noticesEnd);
  assert.equal((joinNotices.match(/data-ws-part="home\.notice"/g) || []).length, 5, "all home notices must live in the floating layer");
  assert.equal((source.match(/data-ws-part="home\.notice"/g) || []).length, 5, "no home notice may stay inside the join card");
  assert.match(joinForm, /v-if="openTargetPrefillBlocked"/);
  assert.match(source, /openTargetPrefillBlocked: openTargetPrefillBlocked\.value/);
  assert.doesNotMatch(source, /:open-target-prefill-blocked=/);
  const joinCard = source.slice(source.indexOf('class="join-card"'), source.indexOf("<JoinForm", source.indexOf('class="join-card"')));
  assert.doesNotMatch(joinCard, /home\.notice|class="notice/);

  // Workspace: reconnect, audio and favorite-switch banners share one out-of-flow layer.
  const layerStart = source.indexOf('class="workspace-banners"');
  const layerEnd = source.indexOf('class="workspace-notifications"', layerStart);
  assert.ok(layerStart > 0 && layerEnd > layerStart, "missing .workspace-banners layer");
  const workspaceBanners = source.slice(layerStart, layerEnd);
  for (const part of ['voice.favorite-servers.switch-status', 'voice.connection-status', 'voice.audio-status']) {
    assert.ok(workspaceBanners.includes(`data-ws-part="${part}"`), `missing ${part} inside .workspace-banners`);
  }
  assert.match(workspaceBanners, /data-action="reconnect-webrtc"/);
  assert.match(workspaceBanners, /@click="reconnectWebRtc"/);
  assert.match(workspaceBanners, /:disabled="voiceState\.webrtcReconnecting"/);
  // One copy of the controls follows the visible tab even if .workspace is hidden.
  assert.equal((source.match(/data-ws-part="voice\.favorite-servers\.switch-status"/g) || []).length, 2);
  assert.ok(source.indexOf('ref="mobileNoticeAnchor"') > 0);
  assert.match(source, /:to="mobileNoticeAnchor/);
  assert.ok(source.indexOf('class="workspace-notifications"') < source.indexOf('class="ws-macos-workspace-body"'));

  // CSS: both layers are positioned out of flow and never take space in the page flow.
  assert.equal(declaration(css, ".join-notices-anchor", "position"), "sticky");
  assert.equal(declaration(css, ".join-notices-anchor", "height"), "0");
  assert.equal(declaration(css, ".join-notices-anchor", "z-index"), "5");
  assert.equal(declaration(css, ".join-notices", "position"), "absolute");
  assert.equal(declaration(css, ".join-notices", "top"), "8px");
  assert.equal(declaration(css, ".join-notices", "pointer-events"), "none");
  assert.equal(declaration(css, ".join-notices > .notice", "margin"), "0");
  assert.equal(declaration(css, ".join-header", "z-index"), "10");
  assert.equal(declaration(css, ".workspace-notices-anchor", "position"), "relative");
  assert.equal(declaration(css, ".workspace-banners", "position"), "absolute");
  assert.equal(declaration(css, ".workspace-banners", "pointer-events"), "none");
  assert.equal(declaration(css, ".workspace-banners > .reconnect-banner, .workspace-banners > .favorite-switch-banner", "margin"), "0");
  assert.equal(declaration(css, ".workspace-notices-anchor", "height"), "0");
  assert.equal(declaration(css, ".workspace-banners", "top"), "8px");
  assert.equal(declaration(css, ".workspace-notifications", "position"), undefined);
});

test("redesigned built-in mobile shell uses contextual header, mini-bar/call dock, server sheet, and keyboard clearance", async () => {
  const source = await readFile(new URL("../src/views/WebClient.vue", import.meta.url), "utf8");
  const audioDock = await readFile(new URL("../src/components/web-client/AudioDock.vue", import.meta.url), "utf8");
  const serverSheet = await readFile(new URL("../src/components/web-client/MobileServerSheet.vue", import.meta.url), "utf8");
  const perfPanel = await readFile(new URL("../src/components/web-client/VoicePerformancePanel.vue", import.meta.url), "utf8");
  const memberMenu = await readFile(new URL("../src/components/web-client/MemberActionsMenu.vue", import.meta.url), "utf8");
  const css = await readFile(new URL("../src/styles/official-ui.css", import.meta.url), "utf8");

  assert.match(source, /<MobileServerSheet/);
  assert.match(source, /class="ws-mobile-topbar"/);
  assert.match(source, /class="ws-mobile-diag-host"/);
  assert.match(source, /:mobile-mode="mobileSection === 'voice' \? 'dock' : 'mini'"/);
  assert.match(source, /class="ws-mobile-inset-group"/);
  assert.match(source, /class="ws-nav-live-dot"/);
  assert.match(audioDock, /class="ws-mobile-mini-bar"/);
  assert.match(audioDock, /class="ws-mobile-call-dock"/);
  assert.match(audioDock, /class="ws-ns-seg"/);
  assert.match(serverSheet, /data-ws-part="voice\.mobile-server-sheet"/);
  assert.match(serverSheet, /class="ws-mobile-sheet-select"/);
  assert.match(serverSheet, /class="ws-mobile-sheet-star/);
  assert.doesNotMatch(serverSheet, /<button[^>]*>[\s\S]*?<span[^>]*role="button"[\s\S]*?<\/button>/);
  assert.match(serverSheet, /mobileFavoriteServers/);
  assert.match(serverSheet, /mobileRecentServers/);
  assert.match(source, /:recents="mobileSheetRecents"/);
  assert.match(perfPanel, /ws-perf-backdrop/);
  assert.match(memberMenu, /ws-sheet-grabber/);
  assert.match(css, /\.ws-mobile-topbar/);
  assert.match(css, /\.ws-mobile-mini-bar/);
  assert.match(css, /\.ws-mobile-call-dock/);
  assert.match(css, /\.ws-mobile-sheet/);
  assert.match(css, /@keyframes ws-mini-eq-pulse/);
  assert.match(css, /\.ws-ns-seg button:disabled/);
  assert.match(css, /\.member-menu-backdrop\s*\{\s*z-index:\s*1000;/);
  assert.match(css, /keyboard-open \.ws-macos-shell :is\(\.ws-mobile-audio-host, \.ws-mobile-nav\)/);
});

test("currentMembers pins the current user to the top while preserving others' order", async t => {
  const { useWebClientChannels } = await vite.ssrLoadModule("/src/composables/useWebClientChannels.ts");
  const scope = effectScope();
  t.after(() => scope.stop());
  const channels = [{
    id: "1",
    parentID: "0",
    name: "Room",
    description: "",
    members: [
      { id: 10, nickname: "MusicBot" },
      { id: 2, nickname: "VVEll" },
      { id: 15, nickname: "VVEll1" },
    ],
  }];
  const view = scope.run(() => useWebClientChannels({
    channels,
    members: [],
    clientId: ref(2),
    selectedChannelId: ref("1"),
    channelName: ref("Room"),
    memberQuery: ref(""),
    whisperTargetIds: new Set(),
    t: key => key,
  }));
  assert.deepEqual(view.currentMembers.value.map(member => member.id), [2, 10, 15]);
  assert.equal(view.currentMembers.value[0].isSelf, true);
});

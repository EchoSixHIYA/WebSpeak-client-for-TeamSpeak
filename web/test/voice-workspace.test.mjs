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
    /const builtinWorkspace = computed\(\(\) => activeSkinId\.value === BUILTIN_LIGHT_SKIN \|\| activeSkinId\.value === BUILTIN_DARK_SKIN\);/,
    /const workspaceShell = ref<HTMLElement \| null>\(null\);/,
    /const workspaceSizingEnabled = computed\(\(\) => builtinWorkspace\.value && wideWorkspace\.value\);/,
    /const workspaceSizing = useWorkspacePanelWidths\(workspaceShell, workspaceSizingEnabled\);/,
  ].map(pattern => {
    const match = source.match(pattern);
    assert.ok(match, `missing setup declaration: ${pattern}`);
    return match;
  }).sort((a, b) => a.index - b.index);
  const setup = new Function("computed", "ref", "useWorkspacePanelWidths", "wideWorkspace", "publicSkin", "BUILTIN_LIGHT_SKIN", "BUILTIN_DARK_SKIN",
    declarations.map(match => match[0].replace("ref<HTMLElement | null>", "ref")).join("\n") + "\nreturn workspaceSizing;");
  const scope = effectScope();
  t.after(() => scope.stop());
  const activeSkinId = ref("builtin.light"), wideWorkspace = ref(true);
  const model = scope.run(() => setup(computed, ref, useWorkspacePanelWidths, wideWorkspace, { activeSkinId }, "builtin.light", "builtin.dark"));
  assert.equal(model.stacked.value, true, "new workspaces default to the stacked chat layout");
  assert.equal(model.style.value, undefined);
  model.setStacked(false);
  assert.ok(model.style.value?.["--ws-chat-width"]);
  assert.equal(model.style.value?.["--ws-channel-width"], undefined);
  activeSkinId.value = "builtin.dark";
  assert.ok(model.style.value?.["--ws-chat-width"]);
  const origin = model.width.value;
  for (const threshold of [210, model.max.value + 25]) {
    model.dragging.value = true;
    model.resize(origin - 20, origin);
    model.resize(threshold, origin);
    model.dragging.value = false;
    model.setCollapsed(false);
    model.setStacked(false);
    assert.equal(model.width.value, origin, "crossing a threshold must not save an intermediate width");
  }
  activeSkinId.value = "builtin.pro-light";
  assert.equal(model.style.value, undefined);
  activeSkinId.value = "community.example";
  assert.equal(model.style.value, undefined);
  activeSkinId.value = "builtin.light";
  wideWorkspace.value = false;
  assert.equal(model.style.value, undefined);
  await nextTick();
});

test("the channel tree width is fixed and the chat dock collapses or stacks past its thresholds", async () => {
  const { channelTreeWidth, workspaceWidth, defaultChatWidth, chatWidthLimit, fitChatWidth, resolveChatWidth, resizeChat, setChatCollapsed, setChatStacked, workspaceLayoutMode, CHAT_MIN } = await vite.ssrLoadModule("/src/composables/useWorkspacePanelWidths.ts");
  assert.equal(workspaceLayoutMode({ preferred: {}, collapsed: false, stacked: false }), "dock");
  assert.equal(workspaceLayoutMode({ preferred: {}, collapsed: true, stacked: false }), "collapsed");
  assert.equal(workspaceLayoutMode({ preferred: {}, collapsed: false, stacked: true }), "stacked");
  assert.equal(workspaceLayoutMode({ preferred: {}, collapsed: true, stacked: true }), "collapsed");
  assert.equal(channelTreeWidth(1440), 288);
  assert.equal(channelTreeWidth(900), 220);
  assert.equal(channelTreeWidth(1920), 292);
  assert.equal(workspaceWidth(1440), 1088);
  assert.equal(defaultChatWidth(1440), 374);
  assert.equal(chatWidthLimit(1440), 544);
  assert.equal(chatWidthLimit(981), 348);
  assert.equal(chatWidthLimit(1920), 560);
  assert.equal(fitChatWidth(981, 560), 348);
  const base = { preferred: {}, collapsed: false, stacked: false };
  assert.equal(resolveChatWidth(1440, base), 374);
  let state = resizeChat(1440, base, 520, 374);
  assert.equal(state.preferred.chat, 520);
  assert.equal(resolveChatWidth(1440, state), 520);
  // Pulling wider than the side-dock limit stacks chat below the stage instead of widening it further.
  const stacked = resizeChat(1440, state, 545, 520);
  assert.equal(stacked.stacked, true);
  assert.equal(stacked.collapsed, false);
  assert.equal(stacked.preferred.chat, 520);
  assert.equal(resolveChatWidth(1440, stacked), 520);
  assert.equal(resizeChat(1440, stacked, 400, 520), stacked, "a stale drag must not leave the stacked layout");
  // Narrowing below the minimum hides the dock; the saved width stays for reopening.
  const collapsed = resizeChat(1440, state, CHAT_MIN - 1, 520);
  assert.equal(collapsed.collapsed, true);
  assert.equal(collapsed.preferred.chat, 520);
  assert.equal(resolveChatWidth(1440, collapsed), 520);
  assert.equal(resolveChatWidth(1440, setChatCollapsed(collapsed, false)), 520);
  assert.equal(setChatCollapsed(base, false), base);
  // Restoring from the stacked layout returns to the saved side-dock width.
  const restored = setChatStacked(stacked, false);
  assert.equal(restored.stacked, false);
  assert.equal(restored.collapsed, false);
  assert.equal(resolveChatWidth(1440, restored), 520);
  assert.equal(setChatCollapsed(stacked, true).stacked, true);
  assert.equal(setChatStacked(collapsed, true).collapsed, false);
  assert.equal(setChatStacked(collapsed, true).stacked, true);
});

test("split workspace keeps both dividers under the pointer when narrowing a wide session", async () => {
  const { fitPaneWidths, resizePane, paneLimits, setRightCollapsed, parseWorkspacePaneState,
    serializeWorkspacePaneState } = await vite.ssrLoadModule("/src/composables/useSplitWorkspace.ts");
  const initial = parseWorkspacePaneState({ left: 318, right: 322, voiceCenter: true });
  for (const available of [725, 810, 1140]) {
    const fitted = fitPaneWidths(available, initial);
    for (const side of ["left", "right"]) {
      const opposite = side === "left" ? "right" : "left";
      const limits = paneLimits(side, available, fitted.left, fitted.right, false);
      for (const requested of [fitted[side] - 12, fitted[side] + 22, 999]) {
        const next = resizePane(available, initial, side, requested);
        const sizes = fitPaneWidths(available, next);
        assert.equal(sizes[side], Math.min(requested, limits.max));
        assert.equal(sizes[opposite], fitted[opposite]);
        assert.ok(available - sizes.left - sizes.right >= 300);
        assert.deepEqual(parseWorkspacePaneState(JSON.parse(serializeWorkspacePaneState(next))), next);
      }
    }
  }
  const collapsed = setRightCollapsed(initial, true);
  assert.equal(resizePane(725, collapsed, "right", 400), collapsed);
  assert.equal(fitPaneWidths(725, collapsed).left, 318);
});

test("desktop splitters are opt-in to the built-in workspace and preserve skin hooks", async () => {
  const source = await readFile(new URL("../src/views/WebClient.vue", import.meta.url), "utf8");
  const splitter = await readFile(new URL("../src/components/web-client/WorkspaceSplitter.vue", import.meta.url), "utf8");
  const chat = await readFile(new URL("../src/components/web-client/ChatPanel.vue", import.meta.url), "utf8");
  const css = await readFile(new URL("../src/styles/official-ui.css", import.meta.url), "utf8");
  const widthsSource = await readFile(new URL("../src/composables/useWorkspacePanelWidths.ts", import.meta.url), "utf8");
  assert.match(source, /workspaceSizingEnabled = computed\(\(\) => builtinWorkspace\.value && wideWorkspace\.value\)/);
  assert.match(source, /<WorkspaceSplitter v-if="workspaceSizingEnabled" side="chat"/);
  assert.doesNotMatch(source, /WorkspaceSplitter[^>]*side="channels"/);
  const original = source.slice(source.indexOf("<!-- Connected application shell -->"));
  assert.doesNotMatch(original, /resizeChannelPanel|chat-collapsed-rail/);
  assert.match(source, /builtinProWorkspace\.value \|\| activeSkin\.value\?\.workspace\?\.layout === "split"/);
  assert.match(source, /<SplitWorkspaceDivider\s+v-if="splitDesktop"\s+side="left"/);
  assert.match(source, /data-ws-chat-collapsed="workspaceSizingEnabled && workspaceChatCollapsed \? 'true' : undefined"/);
  assert.match(source, /data-ws-chat-stacked="workspaceSizingEnabled && workspaceChatStacked && !workspaceChatCollapsed \? 'true' : undefined"/);
  assert.match(source, /data-ws-stage-full="workspaceSizingEnabled && workspaceChatStacked && !workspaceChatCollapsed && stageFillsWorkspace \? 'true' : undefined"/);
  assert.match(source, /const stageFillsWorkspace = computed\(\(\) => activeStage\.value === "plugin" \|\| activeStage\.value === "preview" \|\| activeStage\.value === "screen"\)/);
  const header = source.slice(source.indexOf('class="workspace-header"'), source.indexOf('</header>', source.indexOf('class="workspace-header"')));
  assert.match(header, /v-if="workspaceSizingEnabled && workspaceChatCollapsed"[\s\S]*?data-ws-part="voice\.chat\.expand"[\s\S]*?workspaceSizing\.setCollapsed\(false\)[\s\S]*?<Icon\s+name="hash"/);
  assert.match(source, /:restorable="workspaceSizingEnabled && workspaceChatStacked"/);
  assert.match(source, /@restore="workspaceSizing\.setStacked\(false\)"/);
  assert.match(source, /@collapse="workspaceSizing\.setCollapsed\(true\)"/);
  assert.match(source, /const sidebarDockActive = computed\(\(\) => builtinWorkspace\.value && wideWorkspace\.value && Boolean\(sidebarDockTarget\.value\)\s*&& \(activeStage\.value === "plugin" \|\| \(workspaceChatStacked\.value && !workspaceChatCollapsed\.value\)\)\);/);
  assert.match(chat, /v-if="collapsible"[\s\S]*?data-ws-part="voice\.chat\.collapse"/);
  assert.match(chat, /v-if="restorable"[\s\S]*?data-ws-part="voice\.chat\.restore"[\s\S]*?emit\('restore'\)/);
  assert.match(splitter, /role="separator" tabindex="0"/);
  assert.match(splitter, /setPointerCapture/);
  assert.match(splitter, /emit\("resize",[^\n]*drag\.origin\);/);
  assert.match(splitter, /@dblclick.stop.prevent="emit\('reset'\)"/);
  assert.match(css, /grid-template-columns: 64px clamp\(220px, 20vw, 292px\) minmax\(0, 1fr\)/);
  assert.doesNotMatch(css, /--ws-channel-width|workspace-splitter-channels|chat-collapsed-rail|chat-collapsed-toggle/);
  assert.match(css, /var\(--ws-chat-width,/);
  assert.match(css, /data-ws-chat-collapsed="true"\]\s*\.chat-panel\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css, /data-ws-chat-collapsed="true"\]\s*\.workspace-content\s*\{\s*grid-template-columns:\s*minmax\(0, 1fr\);\s*\}/);
  assert.match(css, /data-ws-chat-collapsed="true"\]\s*\.workspace-splitter,\s*[^}]*data-ws-chat-stacked="true"\]\s*\.workspace-splitter\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css, /data-ws-chat-stacked="true"\]\s*\.workspace-scroll\s*\{[^}]*overflow-y:\s*auto[^}]*background:\s*var\(--ws-color-surface\)/);
  assert.match(css, /data-ws-chat-stacked="true"\]\s*\.workspace-content\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*width:\s*min\(1360px, calc\(100% - 64px\)\)[^}]*height:\s*100%/);
  assert.match(css, /data-ws-chat-stacked="true"\]\s*\.voice-section\s*\{[^}]*height:\s*clamp\(280px, 44dvh, 420px\)[^}]*overflow:\s*hidden/);
  assert.match(css, /data-ws-chat-stacked="true"\]\s*\.chat-panel\s*\{[^}]*flex:\s*1 1 0;[^}]*border-top:\s*1px solid[^}]*background:\s*transparent/);
  assert.match(css, /data-ws-chat-stacked="true"\]\s*\.chat-panel \.chat-heading\s*\{[^}]*order:\s*0/);
  assert.match(css, /data-ws-chat-stacked="true"\]\s*\.chat-panel \.message-list\s*\{[^}]*flex:\s*1 1 auto;[^}]*max-height:\s*none;[^}]*overflow-y:\s*auto/);
  assert.match(css, /data-ws-chat-stacked="true"\]\s*\.chat-panel \.chat-empty\[data-ws-state="messages-empty"\]\s*\{[^}]*min-height:\s*0;[^}]*height:\s*100%/);
  assert.match(css, /data-ws-chat-stacked="true"\]\s*\.chat-panel \.message-composer\s*\{[^}]*position:\s*relative;[^}]*flex:\s*0 0 auto/);
  assert.match(css, /data-ws-stage-full="true"\]\s*\.workspace-scroll\s*\{[^}]*overflow:\s*hidden/);
  assert.match(css, /data-ws-stage-full="true"\]\s*\.workspace-content\s*\{[^}]*display:\s*grid;[^}]*height:\s*100%;[^}]*padding:\s*0/);
  assert.match(css, /data-ws-stage-full="true"\]\s*\.voice-section\s*\{[^}]*height:\s*auto;[^}]*overflow:\s*hidden/);
  assert.match(css, /data-ws-stage-full="true"\]\s*\.chat-panel\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css, /data-ws-stage-full="true"\]\s*\.workspace-splitter\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css, /\.app-shell \.voice-section \{ view-transition-name: ws-voice-stage; \}/);
  assert.match(css, /\.app-shell \.chat-panel \{ view-transition-name: ws-chat-panel; \}/);
  assert.match(css, /\.app-shell \.stage-dock \{ view-transition-name: ws-audio-dock; \}/);
  assert.match(css, /\.chat-header-toggle \{ view-transition-name: ws-chat-toggle; \}/);
  assert.match(css, /::view-transition-group\(\*\)[\s\S]*?animation-duration:\s*var\(--ws-duration-slow, 220ms\)/);
  assert.match(css, /\[data-ws-vt="switch"\]::view-transition-old\(ws-chat-panel\)\s*\{\s*animation:\s*ws-chat-panel-slide-out/);
  assert.match(css, /\[data-ws-vt="switch"\]::view-transition-new\(ws-chat-panel\)\s*\{\s*animation:\s*ws-chat-panel-slide-in/);
  assert.match(css, /\[data-ws-vt="collapse"\]::view-transition-old\(ws-chat-panel\)\s*\{\s*animation:\s*ws-chat-panel-collapse-out/);
  assert.match(css, /\[data-ws-vt="expand"\]::view-transition-new\(ws-chat-panel\)\s*\{\s*animation:\s*ws-chat-panel-expand-in/);
  assert.match(css, /\[data-ws-vt="collapse"\]::view-transition-new\(ws-chat-toggle\)\s*\{\s*animation:\s*ws-chat-toggle-pop/);
  assert.match(css, /\[data-ws-vt="expand"\]::view-transition-old\(ws-chat-toggle\)/);
  assert.match(css, /@keyframes ws-chat-panel-slide-in/);
  assert.match(css, /@keyframes ws-chat-panel-slide-out/);
  assert.match(css, /@keyframes ws-chat-panel-collapse-out[\s\S]*?var\(--ws-chat-collapse-x/);
  assert.match(css, /@keyframes ws-chat-panel-expand-in[\s\S]*?var\(--ws-chat-collapse-x/);
  assert.match(css, /@keyframes ws-chat-toggle-pop/);
  assert.match(css, /@keyframes ws-chat-toggle-out/);
  assert.match(css, /@keyframes ws-chat-toggle-in/);
  assert.match(css, /@supports not \(view-transition-name: none\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*html\[data-ws-route="webclient"\]::view-transition-group\(\*\)/);
  assert.match(widthsSource, /startViewTransition/);
  assert.match(widthsSource, /await nextTick\(\)/);
  assert.match(widthsSource, /prefers-reduced-motion: reduce/);
  assert.match(widthsSource, /export function workspaceLayoutMode/);
  assert.match(widthsSource, /export function defaultWorkspaceChatState/);
  assert.match(widthsSource, /dataset\.wsVt/);
  assert.match(widthsSource, /--ws-chat-collapse-x/);
  assert.match(widthsSource, /\.animate\(/);
  assert.match(widthsSource, /if \(queued\) \{ queued = next; return; \}/);
  assert.match(css, /\.chat-restore-button\s*\{/);
  assert.match(css, /data-ws-resizing="true"[^\n]*ws-plugin-docked[^\n]*\{\s*pointer-events: none !important/);
  const proCss = await readFile(new URL("../src/styles/pro-ui.css", import.meta.url), "utf8");
  assert.doesNotMatch(proCss, /\.ws-dock-avatar\s*\{[^}]*color:\s*white/);
  assert.doesNotMatch(proCss, /\.ws-split-workspace\s*\{[^}]*border-right:/);
  assert.doesNotMatch(proCss, /\.ws-voice-member\s+\.voice-avatar-wrap\s*\{[^}]*margin-right:\s*6px/);
  assert.match(proCss, /\.ws-tree-member\.ws-tree-self::after/);
  assert.match(proCss, /border-radius:\s*0 0 0 17px/);
  assert.match(proCss, /border-radius:\s*0 0 17px 17px/);
  assert.match(proCss, /\.settings-modal[\s\S]*\.performance-panel[\s\S]*\.screen-share-settings-modal/);
  assert.match(proCss, /\.screen-share-status/);
  assert.match(proCss, /\.screen-share-inline-error/);
});

test("chat width preferences survive constrained viewports, reloads, collapse and stacked state", async () => {
  const { resolveChatWidth, resizeChat, parseWorkspaceChatState, setChatCollapsed, setChatStacked, serializeWorkspaceChatState } = await vite.ssrLoadModule("/src/composables/useWorkspacePanelWidths.ts");
  const initial = parseWorkspaceChatState({ chat: 560 });
  const narrow = resolveChatWidth(981, initial);
  assert.equal(narrow, 348);
  assert.equal(resizeChat(981, initial, 348, narrow), initial, "a no-op drag must not replace a larger preference");
  const resized = resizeChat(981, initial, 300, narrow);
  assert.equal(resized.preferred.chat, 300);
  const reloaded = parseWorkspaceChatState(JSON.parse(serializeWorkspaceChatState(resized)));
  assert.equal(resolveChatWidth(981, reloaded), 300);
  assert.equal(resolveChatWidth(1600, reloaded), 300);
  const collapsed = setChatCollapsed(reloaded, true);
  const storedCollapsed = parseWorkspaceChatState(JSON.parse(serializeWorkspaceChatState(collapsed)));
  assert.equal(storedCollapsed.collapsed, true);
  assert.equal(storedCollapsed.stacked, false);
  assert.equal(resolveChatWidth(1600, storedCollapsed), 300);
  assert.equal(resolveChatWidth(1600, setChatCollapsed(storedCollapsed, false)), 300);
  const stackedCollapsed = setChatCollapsed(setChatStacked(reloaded, true), true);
  const storedStacked = parseWorkspaceChatState(JSON.parse(serializeWorkspaceChatState(stackedCollapsed)));
  assert.equal(storedStacked.stacked, true);
  assert.equal(storedStacked.collapsed, true);
  assert.equal(resolveChatWidth(1600, setChatCollapsed(storedStacked, false)), 300);
  assert.equal(setChatStacked(storedStacked, false).stacked, false);
  const legacy = parseWorkspaceChatState({ channels: 288, chat: 374, applied: { width: 1440, widths: { channels: 288, chat: 374 } } });
  assert.equal(legacy.collapsed, false);
  assert.equal(legacy.stacked, false);
  assert.equal(resolveChatWidth(1440, legacy), 374);
});

test("reset clears chat customization and malformed storage falls back to defaults", async () => {
  const { defaultChatWidth, resolveChatWidth, parseWorkspaceChatState, serializeWorkspaceChatState } = await vite.ssrLoadModule("/src/composables/useWorkspacePanelWidths.ts");
  const dock = { preferred: {}, collapsed: false, stacked: false };
  assert.deepEqual(parseWorkspaceChatState(JSON.parse(serializeWorkspaceChatState(dock))), dock);
  assert.deepEqual(parseWorkspaceChatState({ chat: -50, collapsed: "yes" }), { preferred: { chat: 240 }, collapsed: false, stacked: false });
  assert.equal(parseWorkspaceChatState({ chat: "300", collapsed: true }).preferred.chat, undefined);
  assert.equal(parseWorkspaceChatState({ chat: NaN, collapsed: true }).preferred.chat, undefined);
  assert.equal(parseWorkspaceChatState({ collapsed: true }).collapsed, true);
  assert.equal(parseWorkspaceChatState({ stacked: true }).stacked, true);
  assert.deepEqual(parseWorkspaceChatState(null), { preferred: {}, collapsed: false, stacked: true });
  const malformed = parseWorkspaceChatState({ chat: 300, applied: { width: 981, widths: { chat: 560 } } });
  assert.equal(malformed.applied, undefined);
  const overLimit = parseWorkspaceChatState({ chat: 560, applied: { width: 1440, chat: 560 } });
  assert.equal(overLimit.applied, undefined);
  assert.equal(resolveChatWidth(1920, parseWorkspaceChatState(null)), defaultChatWidth(1920));
});

test("layout mode transitions run through view transitions and clear retires pending updates", async t => {
  const { useWorkspacePanelWidths } = await vite.ssrLoadModule("/src/composables/useWorkspacePanelWidths.ts");
  const store = new Map();
  const callbacks = [];
  const previousLocalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: key => { store.delete(key); },
  } });
  const documentElement = { dataset: {}, style: { setProperty() {}, removeProperty() {} } };
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    documentElement,
    querySelector() { return null; },
    startViewTransition(callback) { callbacks.push(callback); return { finished: Promise.resolve() }; },
  } });
  t.after(() => {
    if (previousLocalStorage) Object.defineProperty(globalThis, "localStorage", previousLocalStorage);
    else delete globalThis.localStorage;
    if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
    else delete globalThis.document;
  });
  const scope = effectScope();
  t.after(() => scope.stop());
  const enabled = ref(true), shell = ref(null);
  const model = scope.run(() => useWorkspacePanelWidths(shell, enabled));
  model.setCollapsed(true);
  assert.equal(callbacks.length, 1, "mode change should schedule a view transition");
  assert.equal(model.collapsed.value, false, "rendered state waits for the transition update callback");
  assert.match(store.get("webspeak:workspace-panel-widths") ?? "", /"collapsed":true/, "target state persists before the transition finishes");
  await callbacks.shift()();
  await nextTick();
  assert.equal(model.collapsed.value, true);
  // Expanding schedules another transition; clearing while it is pending must win over the stale callback.
  model.setCollapsed(false);
  assert.equal(callbacks.length, 1);
  model.clear();
  await callbacks.shift()();
  await nextTick();
  assert.equal(model.collapsed.value, false);
  assert.equal(model.stacked.value, true);
  assert.equal(store.has("webspeak:workspace-panel-widths"), false);
  // Return to the side dock, then verify width-only changes stay immediate and never schedule a transition.
  model.setStacked(false);
  assert.equal(callbacks.length, 1);
  await callbacks.shift()();
  await nextTick();
  assert.equal(model.stacked.value, false);
  const transitionsBeforeResize = callbacks.length;
  model.resize(300, 286);
  assert.equal(callbacks.length, transitionsBeforeResize, "plain width changes must not use view transitions");
  assert.equal(model.width.value, 300);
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
  assert.match(source, /:hide-toolbar="mobileWorkspaceNavigation \|\| builtinProWorkspace"/);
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
  const joinCard = source.slice(source.indexOf('class="join-card"'), source.indexOf('<component :is="compactForm'));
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
  const originalShell = source.indexOf("<!-- Connected application shell -->");
  for (const shell of [source.slice(0, originalShell), source.slice(originalShell)]) {
    assert.equal((shell.match(/data-ws-part="voice\.favorite-servers\.switch-status"/g) || []).length, 1);
  }
  assert.ok(source.indexOf('ref="mobileNoticeAnchor"') > 0);
  assert.ok(source.indexOf('ref="mobileNoticeAnchor"') < source.indexOf('class="workspace"'));
  assert.match(source, /:to="mobileNoticeAnchor/);
  const originalBanners = source.indexOf('class="workspace-banners"', originalShell);
  assert.ok(source.indexOf('class="workspace-notifications"', originalBanners) < source.indexOf("</Teleport>", originalBanners));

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

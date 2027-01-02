import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import vue from "@vitejs/plugin-vue";
import { createServer } from "vite";
import { createRenderer, createSSRApp, nextTick, shallowRef, markRaw } from "vue";
import { renderToString } from "@vue/server-renderer";
let vite, useWebClientScreenShare, VoiceMemberCards, VoiceChannelTree, ChannelMemberPanel, VoiceStagePanels, MemberAvatarContent, nativeMemberAvatars;
const renderer = createRenderer({ createComment: text => ({ text }), createText: text => ({ text }), createElement: () => ({}), insert() {}, remove() {}, setText() {}, setElementText() {}, patchProp() {}, parentNode: () => null, nextSibling: () => null });
before(async () => {
  vite = await createServer({ configFile: false, plugins: [vue()], root: fileURLToPath(new URL("../", import.meta.url)), server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom" });
  ({ useWebClientScreenShare } = await vite.ssrLoadModule("/src/composables/useWebClientScreenShare.ts"));
  ({ default: VoiceMemberCards } = await vite.ssrLoadModule("/src/components/web-client/VoiceMemberCards.vue"));
  ({ default: VoiceChannelTree } = await vite.ssrLoadModule("/src/components/web-client/VoiceChannelTree.vue"));
  ({ default: ChannelMemberPanel } = await vite.ssrLoadModule("/src/components/web-client/ChannelMemberPanel.vue"));
  ({ default: VoiceStagePanels } = await vite.ssrLoadModule("/src/components/web-client/VoiceStagePanels.vue"));
  ({ default: MemberAvatarContent } = await vite.ssrLoadModule("/src/components/web-client/MemberAvatarContent.vue"));
  ({ nativeMemberAvatars } = await vite.ssrLoadModule("/src/services/member-avatar-presentation.ts"));
});
after(async () => { await vite?.close(); });

test("built-in avatars render a real image with a temporary initial, while existing skin markup stays compatible", async () => {
  const image = "data:image/png;base64,TEST";
  const native = createSSRApp(MemberAvatarContent, { avatar: image, initial: "L" });
  native.provide(nativeMemberAvatars, shallowRef(true));
  const html = await renderToString(native);
  assert.match(html, /<img[^>]*src="data:image\/png;base64,TEST"[^>]*class="ws-member-avatar-image"/);
  assert.match(html, />L</, "the initial stays visible while the image decodes");
  const missing = createSSRApp(MemberAvatarContent, { initial: "L" });
  missing.provide(nativeMemberAvatars, shallowRef(true));
  const fallback = await renderToString(missing);
  assert.doesNotMatch(fallback, /<img/);
  assert.match(fallback, />L</);
  const legacy = await renderToString(createSSRApp(MemberAvatarContent, { avatar: image, initial: "L" }));
  assert.doesNotMatch(legacy, /<img|>L</, "legacy skins still display their styled background without extra image or label");
});

test("both tree layouts render spacer labels without channel icons/counts, and preserve children and members", async () => {
  const channels = [
    { id: "1", parentID: "0", depth: 0, name: "[cspacer0]🏔 后山 🏔", isPermanent: true, members: [{ id: 7, nickname: "Visible member" }] },
    { id: "2", parentID: "1", depth: 1, name: "[cspacer1]Nested ordinary", isPermanent: true, members: [] },
    { id: "3", parentID: "0", depth: 0, name: "[*spacer3]★", isPermanent: true, members: [] },
    { id: "4", parentID: "0", depth: 0, name: "[cspacer4]", isPermanent: true, members: [] },
    { id: "5", parentID: "0", depth: 0, name: "[cspacer5]<img src=x onerror=alert(1)>", isPermanent: true, members: [] },
  ];
  for (const layout of ["default", "server-sidebar"]) {
    const html = await renderToString(createSSRApp(VoiceChannelTree, {
      channels, layout, avatarStyle: () => ({}), avatarInitial: name => name[0], isSpeaking: () => false, t: key => key,
    }));
    assert.equal((html.match(/data-ws-part="voice.channel-spacer"/g) ?? []).length, 4);
    assert.equal((html.match(/data-ws-part="voice.channel-tree.icon"/g) ?? []).length, 1);
    assert.equal((html.match(/data-ws-part="voice.channel-tree.count"/g) ?? []).length, 1);
    assert.match(html, /Visible member/);
    assert.match(html, /\[cspacer1\]Nested ordinary/);
    assert.doesNotMatch(html, /\[cspacer0\]|\[\*spacer3\]|\[cspacer4\]|<img/);
    assert.match(html, /&lt;img/);
  }
});

test("the standard member panel uses the same spacer display and hides only empty spacer hints", async () => {
  const html = await renderToString(createSSRApp(ChannelMemberPanel, {
    model: { memberDisplayName: member => member.nickname, isSpeaking: () => false }, query: "",
    filteredMemberChannels: [
      { id: "1", parentID: "0", depth: 0, name: "[rspacer0]右侧标题", isPermanent: true, members: [] },
      { id: "2", parentID: "0", depth: 0, name: "Ordinary", members: [] },
    ],
    mobileVisible: true, isMobileViewport: false, volumes: {}, avatarStyle: () => ({}), avatarInitial: name => name[0], rangeStyle: () => ({}), t: key => key,
  }));
  assert.match(html, /data-alignment="right"/);
  assert.match(html, /右侧标题/);
  assert.doesNotMatch(html, /\[rspacer0\]/);
  assert.equal((html.match(/noMembersInChannel/g) ?? []).length, 1);
});

function mount(t, initialStream = null, memberAvatar = () => "") {
  const listeners = new Set(), starts = [], storage = new Map(); let exits = 0, ui;
  class Element {}
  class Video extends Element {
    srcObject = null; volume = 1; plays = 0; paused = true; resets = 0;
    async play() { this.plays++; this.paused = false; }
    pause() { this.paused = true; }
    load() { assert.equal(this.srcObject, null); assert.ok(this.paused); this.resets++; }
  }
  const doc = { fullscreenElement: null, addEventListener: (_event, fn) => listeners.add(fn), removeEventListener: (_event, fn) => listeners.delete(fn), async exitFullscreen() { exits++; doc.fullscreenElement = null; for (const fn of listeners) fn(); } };
  for (const [key, value] of Object.entries({ HTMLElement: Element, HTMLVideoElement: Video, document: doc, localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) } })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => { if (original) Object.defineProperty(globalThis, key, original); else delete globalThis[key]; });
  }
  const viewing = shallowRef(true), stream = shallowRef(initialStream), volume = shallowRef(.4), streams = [];
  const app = renderer.createApp({ setup() { ui = useWebClientScreenShare({ streams, delivery: { screenShareGateway: shallowRef(true), screenShareActive: shallowRef(false) }, viewing, viewingStreamId: shallowRef("s"), remoteStream: stream, remoteVolume: volume, error: shallowRef(""), errorCode: shallowRef(""), startScreenShare: async (...args) => starts.push(args), joinScreenShare() {}, leaveScreenShare() {}, nickname: shallowRef("Self"), avatarStyle: () => ({}), memberAvatar, t: key => key }); return () => null; } });
  app.mount({});
  return { ui, app, doc, viewing, stream, volume, streams, starts, storage, listeners, exits: () => exits, video: () => markRaw(new Video()), player: () => markRaw(new Element()) };
}

test("a newly mounted or replaced video receives the existing stream and volume", async t => {
  const media = { id: "stream" }, f = mount(t, media);
  try {
    const first = f.video(); f.ui.setVideoElement(first); await nextTick();
    assert.equal(first.srcObject, media); assert.equal(first.volume, .4); assert.equal(first.plays, 1);
    const second = f.video(); f.ui.setVideoElement(second); await nextTick();
    assert.equal(first.srcObject, null); assert.equal(second.srcObject, media); assert.equal(second.volume, .4);
    assert.equal(first.resets, 1);
    f.volume.value = .7; await nextTick(); assert.equal(second.volume, .7);
    assert.equal(second.plays, 1, "volume changes must not restart playback");
    f.ui.setVideoElement(second); await nextTick();
    assert.equal(second.plays, 1, "a repeated Vue ref callback must not rebind playback");
    f.stream.value = null;
    assert.equal(second.resets, 1, "release the decoder without waiting for another render");
    f.ui.setVideoElement(null);
    assert.equal(second.resets, 1, "unmount is idempotent");
  } finally { f.app.unmount(); }
});

test("changing volume retries playback when autoplay was rejected", async t => {
  const media = { id: "stream" }, f = mount(t, media);
  try {
    const video = f.video();
    const play = video.play.bind(video);
    video.play = async () => { throw new Error("autoplay blocked"); };
    f.ui.setVideoElement(video);
    await nextTick();
    assert.equal(video.paused, true);
    video.play = play;
    f.volume.value = .7;
    await nextTick();
    assert.equal(video.paused, false);
    assert.equal(video.srcObject, media);
    assert.equal(video.plays, 1);
    f.volume.value = .8;
    await nextTick();
    assert.equal(video.plays, 1);
  } finally { f.app.unmount(); }
});

test("screen-share player fills the content width, limits height, and letterboxes in black", async () => {
  const css = await readFile(new URL("../src/styles/web-client.css", import.meta.url), "utf8");
  const fullscreenCss = await readFile(new URL("../src/styles/screen-share-fullscreen.css", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/App.vue", import.meta.url), "utf8");
  const component = await readFile(new URL("../src/components/web-client/ScreenSharePlayer.vue", import.meta.url), "utf8");
  const playerRule = css.match(/:deep\(\.screen-share-player\)\s*\{([^}]*)\}/)?.[1] ?? "";
  const stageRule = css.match(/:deep\(\.screen-share-player-stage\)\s*\{([^}]*)\}/)?.[1] ?? "";
  const videoRule = css.match(/:deep\(\.screen-share-player-video\)\s*\{([^}]*)\}/)?.[1] ?? "";
  const fullscreenRule = fullscreenCss.match(/:is\(\.screen-share-player, \.stage-panel-preview\):fullscreen\s*\{([^}]*)\}/)?.[1] ?? "";
  const fullscreenStageRule = fullscreenCss.match(/\.screen-share-player:fullscreen > \.screen-share-player-stage\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.match(playerRule, /width:\s*100%/);
  assert.doesNotMatch(playerRule, /width:\s*fit-content/);
  assert.match(stageRule, /width:\s*100%/);
  assert.match(stageRule, /height:\s*min\(64vh,\s*640px\)/);
  assert.match(stageRule, /background:\s*#000/);
  assert.match(videoRule, /object-fit:\s*contain/);
  assert.match(videoRule, /background:\s*#000/);
  assert.match(fullscreenRule, /position:\s*fixed/);
  assert.match(fullscreenRule, /inset:\s*0/);
  assert.match(fullscreenRule, /width:\s*100%\s*!important/);
  assert.match(fullscreenRule, /height:\s*100%\s*!important/);
  assert.match(fullscreenRule, /max-height:\s*none\s*!important/);
  assert.match(fullscreenRule, /background:\s*#000/);
  assert.match(fullscreenStageRule, /height:\s*100%\s*!important/);
  assert.match(fullscreenStageRule, /min-height:\s*0\s*!important/);
  assert.match(fullscreenStageRule, /max-height:\s*none\s*!important/, "skin compact sizing cannot constrain fullscreen");
  assert.match(app, /@layer ws-native-fullscreen;/, "reserve the host layer before open skins can load");
  assert.match(fullscreenCss, /@layer ws-native-fullscreen\s*\{\s*:is\(/, "host fullscreen sizes must override important skin rules");
  assert.match(fullscreenCss, /#app:has\(\.screen-share-player:fullscreen, \.stage-panel-preview:fullscreen\)\s*\{\s*--ui-scale:\s*1;/);
  assert.doesNotMatch(fullscreenCss, /\b100(?:dvh|vh|vw)\b/, "native viewport geometry must not be multiplied by desktop CSS zoom");
  assert.match(component, /<style src="\.\.\/\.\.\/styles\/screen-share-fullscreen\.css">/);
  assert.doesNotMatch(component, /updateStageSize|setInlineStyle|loadedmetadata|addEventListener/, "fullscreen geometry must be managed by CSS instead of repeated DOM writes");
  assert.doesNotMatch(component, /video\.video(?:Width|Height)/, "source dimensions must not resize the player stage");
  assert.doesNotMatch(component, /ResizeObserver/, "player sizing must not create a resize-feedback loop while video starts");
  assert.match(component, /:ref="setPlayerElement"/);
  assert.match(component, /:ref="setScreenVideoElement"/);
  assert.match(playerRule, /z-index:\s*3/, "the shared video must layer above decorative activity artwork");
});

test("fullscreen uses opaque controls and stops continuous video-layer effects without changing embedded skins", async () => {
  const css = await readFile(new URL("../src/styles/screen-share-fullscreen.css", import.meta.url), "utf8");
  const overlay = css.match(/\.screen-share-player:fullscreen :is\([^\n]+\),\s*\.stage-panel-preview:fullscreen \.stage-panel-preview-fullscreen\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.match(overlay, /background:\s*var\(--surface-1,/);
  assert.match(overlay, /backdrop-filter:\s*none\s*!important/);
  assert.match(overlay, /box-shadow:\s*none\s*!important/);
  assert.match(css, /\.screen-share-player:fullscreen \.screen-share-player-live i\s*\{\s*animation:\s*none\s*!important/);
  assert.match(css, /\.stage-panel-preview:fullscreen > video\)\s*\{[^}]*object-fit:\s*contain\s*!important/);
});

test("native fullscreen entry, exit and Escape keep the existing media element playing", async t => {
  const media = { id: "share" }, f = mount(t, media);
  try {
    const player = f.player(), video = f.video();
    let requests = 0;
    player.requestFullscreen = async () => {
      requests++;
      f.doc.fullscreenElement = player;
      for (const listener of f.listeners) listener();
    };
    f.ui.setPlayerElement(player);
    f.ui.setVideoElement(video);
    await nextTick();
    await Promise.all([f.ui.toggleFullscreen(), f.ui.toggleFullscreen()]);
    assert.equal(requests, 1);
    assert.equal(f.ui.fullscreen.value, true);
    await f.ui.toggleFullscreen();
    assert.equal(f.ui.fullscreen.value, false);
    await f.ui.toggleFullscreen();
    await f.doc.exitFullscreen(); // browser Escape
    await nextTick();
    assert.equal(f.ui.fullscreen.value, false);
    assert.equal(video.srcObject, media);
    assert.equal(video.plays, 1);
    assert.equal(video.volume, .4);
  } finally { f.app.unmount(); }
});

test("a fullscreen request that finishes after viewing stops is retired; a rejection permits retry", async t => {
  const f = mount(t);
  try {
    const player = f.player();
    f.ui.setPlayerElement(player);
    player.requestFullscreen = async () => { throw new Error("denied"); };
    await f.ui.toggleFullscreen();
    assert.equal(f.ui.fullscreen.value, false);
    let finish;
    player.requestFullscreen = () => new Promise(resolve => { finish = () => {
      f.doc.fullscreenElement = player;
      for (const listener of f.listeners) listener();
      resolve();
    }; });
    const pending = f.ui.toggleFullscreen();
    f.viewing.value = false;
    await nextTick();
    finish();
    await pending;
    assert.equal(f.doc.fullscreenElement, null);
    assert.equal(f.ui.fullscreen.value, false);
    assert.equal(f.exits(), 1);
  } finally { f.app.unmount(); }
});

test("unmount detaches video and retires a pending binding without stopping its stream", async t => {
  let stops = 0; const media = { getTracks: () => [{ stop: () => stops++ }] }, f = mount(t, media);
  try { const video = f.video(); f.ui.setVideoElement(video); await nextTick();
    f.volume.value = .8; f.app.unmount(); await nextTick();
    assert.equal(video.srcObject, null); assert.equal(stops, 0); assert.equal(f.listeners.size, 0);
  } finally { if (f.listeners.size) f.app.unmount(); }
});

test("absent player is never fullscreen and does not request fullscreen exit", async t => {
  const f = mount(t);
  try { f.ui.syncFullscreen(); assert.equal(f.ui.fullscreen.value, false); f.viewing.value = false; await nextTick(); assert.equal(f.exits(), 0); }
  finally { f.app.unmount(); }
});

test("removing a fullscreen player exits only that player's fullscreen", async t => {
  const f = mount(t);
  try { const player = f.player(); f.ui.setPlayerElement(player); f.doc.fullscreenElement = player; f.ui.syncFullscreen();
    assert.equal(f.ui.fullscreen.value, true); f.ui.setPlayerElement(null); await nextTick();
    assert.equal(f.exits(), 1); assert.equal(f.ui.fullscreen.value, false);
    f.ui.setPlayerElement(f.player()); f.doc.fullscreenElement = f.player(); f.ui.setPlayerElement(null);
    assert.equal(f.exits(), 1);
  } finally { f.app.unmount(); }
});

test("known screen owner IDs cannot fall back to another member with the same nickname", t => {
  const f = mount(t);
  try { f.streams.push({ streamId: "s", ownerClientId: 7, ownerPeerId: "peer", ownerNickname: "Same", source: "browser" });
    assert.equal(f.ui.streamForMember({ id: 8, nickname: "Same" }), null);
    assert.equal(f.ui.streamForMember({ id: 7, nickname: "Renamed" }).streamId, "s");
    f.streams[0] = { streamId: "ts", ownerPeerId: "ts-7", ownerNickname: "Same", source: "teamspeak" };
    assert.equal(f.ui.streamForMember({ id: 8, nickname: "Same" }), null);
    f.streams[0] = { streamId: "legacy", ownerPeerId: "unknown", ownerNickname: "Same", source: "browser" };
    assert.equal(f.ui.streamForMember({ id: 8, nickname: "Same" }).streamId, "legacy");
  } finally { f.app.unmount(); }
});

test("viewers resolve their avatar locally from a client id instead of the roster payload", async t => {
  // `streams` is a plain array, so `viewers` (a computed) caches its first read:
  // each scenario needs its own mount.
  async function avatarFor(viewer, memberAvatar = () => "") {
    const f = mount(t, null, memberAvatar);
    try {
      f.streams[0] = { streamId: "s", viewers: [viewer] };
      await nextTick();
      assert.equal(f.ui.viewers.value.length, 1);
      return f.ui.viewers.value[0].avatar;
    } finally { f.app.unmount(); }
  }
  // Current gateway: the roster carries a client id and the avatar comes from the directory.
  assert.equal(
    await avatarFor({ peerId: "v", nickname: "Visitor", clientId: 42 }, clientId => (clientId === 42 ? "data:image/png;base64,LOCAL" : "")),
    "data:image/png;base64,LOCAL",
  );
  // Legacy gateway: the inline avatar still renders.
  assert.equal(
    await avatarFor({ peerId: "v", nickname: "Visitor", avatar: "data:image/png;base64,LEGACY" }),
    "data:image/png;base64,LEGACY",
  );
  // Unknown member: degrades to the initial instead of throwing.
  assert.equal(await avatarFor({ peerId: "v", nickname: "Visitor", clientId: 99 }), "");
});

test("member cards detect and expose a remote share without depending on local share status", async () => {
  let lookupCount = 0;
  const html = await renderToString(createSSRApp(VoiceMemberCards, {
    currentMembers: [
      { id: 7, nickname: "Remote sharer", isSelf: false, inputMuted: false },
      { id: 8, nickname: "Local viewer", isSelf: true, inputMuted: false },
    ],
    isMobileViewport: false,
    controls: {
      streamForMember: member => { lookupCount++; return member.id === 7 ? { streamId: "active-share" } : null; },
      toggleForMember() {},
      startWithSettings() {},
    },
    isSpeaking: () => false,
    avatarStyle: () => ({}),
    avatarInitial: nickname => nickname[0],
    t: key => key,
  }));

  assert.ok(lookupCount > 0, "member cards query the available share controls");
  assert.match(html, /screen-share-live-indicator/);
  assert.match(html, /sharingScreen/);
  assert.match(html, /screen-share-card-button/);
  assert.match(html, /watchScreenShare/);
  assert.equal((html.match(/screen-share-card-actions/g) ?? []).length, 1);
  assert.doesNotMatch(html, /startScreenShare/);
});

test("channel tree marks only members who own an active screen share", async () => {
  const component = await readFile(new URL("../src/components/web-client/VoiceChannelTreeItem.vue", import.meta.url), "utf8");
  const html = await renderToString(createSSRApp(VoiceChannelTree, {
    channels: [{
      id: "channel-1",
      parentID: "0",
      depth: 0,
      name: "General",
      members: [
        { id: 7, nickname: "MeissS" },
        { id: 8, nickname: "NoShare" },
      ],
    }],
    currentChannelId: "channel-1",
    layout: "server-sidebar",
    avatarStyle: () => ({}),
    avatarInitial: nickname => nickname[0],
    isSpeaking: () => false,
    isScreenSharing: member => member.id === 7,
    t: key => key,
  }));

  assert.equal((html.match(/data-ws-part="voice\.channel-tree\.member-screen-share"/g) ?? []).length, 1);
  assert.match(html, /aria-label="screenShare"/);
  assert.match(html, /d="M4 4h16v12H4zM8 20h8M12 16v4"/);
  assert.match(component, /background:\s*#72c800/);
});

test("a skin can explicitly opt the member-card widget out of screen-share UI", async () => {
  const html = await renderToString(createSSRApp(VoiceMemberCards, {
    currentMembers: [{ id: 7, nickname: "Remote sharer", isSelf: false, inputMuted: false }],
    isMobileViewport: false,
    showScreenShare: false,
    controls: { streamForMember: () => ({ streamId: "active-share" }), toggleForMember() {}, startWithSettings() {} },
    isSpeaking: () => false,
    avatarStyle: () => ({}),
    avatarInitial: nickname => nickname[0],
    t: key => key,
  }));

  assert.doesNotMatch(html, /screen-share-live-indicator|screen-share-card-button/);
});

test("share settings submit the selected resolution and frame rate", async t => {
  const f = mount(t);
  try { f.ui.settingsOpen.value = true; f.ui.resolutionPreset.value = "720p"; f.ui.frameRate.value = 30; await f.ui.startWithSettings();
    assert.deepEqual(f.starts, [[true, { maxWidth: 1280, maxHeight: 720, maxFrameRate: 30, preference: "motion", codec: "auto", autoDowngrade: true, audioBitrate: 128000 }]]);
    assert.equal(f.ui.settingsOpen.value, false); assert.equal(f.storage.get("webspeak:screen-share-framerate"), "30");
  } finally { f.app.unmount(); }
});

test("the local share preview exposes a fullscreen toggle alongside stop sharing", async () => {
  const panels = await readFile(new URL("../src/components/web-client/VoiceStagePanels.vue", import.meta.url), "utf8");
  const css = await readFile(new URL("../src/styles/official-ui.css", import.meta.url), "utf8");
  const fullscreenCss = await readFile(new URL("../src/styles/screen-share-fullscreen.css", import.meta.url), "utf8");
  const html = await renderToString(createSSRApp(VoiceStagePanels, {
    active: "preview", pluginOpen: false, screenSharePreview: { id: "preview" }, screenShareViewing: false,
    screenShareRemoteStream: null, screenShareRemoteVolume: 1, screenShareError: "", screenShareErrorText: "",
    screenShareControls: {}, leaveScreenShare() {}, avatarInitial: name => name[0], t: key => key,
  }));
  assert.match(html, /class="stage-panel-preview-actions"/);
  assert.match(html, /data-ws-part="voice\.screen-preview\.settings"[^>]*aria-label="screenShareSettings"/);
  assert.match(html, /data-ws-part="voice\.screen-preview\.fullscreen"[^>]*aria-label="screenShareFullscreen"[^>]*title="screenShareFullscreen"/);
  assert.match(html, /M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5/);
  assert.match(html, /data-ws-part="voice\.screen-preview\.stop"[^>]*>[\s\S]*?stopScreenShare/);
  assert.match(panels, /const previewPanel = ref<HTMLElement \| null>\(null\)/);
  assert.match(panels, /document\.fullscreenElement === previewPanel\.value/);
  assert.match(panels, /await panel\.requestFullscreen\?\.\(\)/);
  assert.match(panels, /document\.addEventListener\("fullscreenchange", syncPreviewFullscreen\)/);
  assert.match(panels, /:data-ws-fullscreen="previewFullscreen \? 'true' : undefined"/);
  assert.match(fullscreenCss, /:is\(\.screen-share-player, \.stage-panel-preview\):fullscreen\s*\{[^}]*height:\s*100%\s*!important;[^}]*background:\s*#000/);
  assert.match(panels, /previewFullscreenPending/);
  assert.match(css, /\.stage-panel-preview-actions\s*\{[^}]*position:\s*absolute;[^}]*top:\s*12px;[^}]*right:\s*12px/);
  assert.match(css, /\.stage-panel-preview \.stage-panel-preview-fullscreen\s*\{[^}]*width:\s*38px;[^}]*border-radius:\s*50%/);
});

test("the built-in voice grid has one dedicated share action and keeps the member name", async () => {
  const props = {
    stageLayout: true, currentMembers: [{ id: 1, nickname: "Lin", isSelf: true }],
    isMobileViewport: false, isSpeaking: () => false,
    avatarStyle: () => ({}), avatarInitial: name => name[0], t: key => key,
    controls: { streamForMember: () => null },
    sharing: { screenShareActive: shallowRef(false), screenShareStarting: shallowRef(false),
      screenShareViewingStreamId: shallowRef(""), settingsOpen: shallowRef(false) },
  };
  const render = () => renderToString(createSSRApp(VoiceMemberCards, props));
  const html = await render();
  assert.match(html, /class="stage-share"/);
  assert.match(html, /Lin<small[^>]*>you/);
  assert.equal(html.match(/startScreenShare/g)?.length, 1);
  props.sharing.screenShareActive.value = true;
  const live = await render();
  assert.doesNotMatch(live, /class="stage-share"/);
  assert.match(live, /voice.member.stop-share/);
});

test("the share form defaults to 1080p60, honors disabled sound and uses automatic gateway fallback", async t => {
  const f = mount(t);
  try {
    await f.ui.startWithSettings();
    assert.deepEqual(f.starts[0], [true, { maxWidth: 1920, maxHeight: 1080, maxFrameRate: 60, codec: "auto",
      preference: "motion", autoDowngrade: true, audioBitrate: 128000 }]);
    f.ui.resolutionPreset.value = "2160p";
    f.ui.codec.value = "av1";
    f.ui.audioKbps.value = 0;
    f.ui.adaptive.value = "off";
    f.ui.preference.value = "detail";
    await f.ui.startWithSettings();
    assert.deepEqual(f.starts[1], [false, { maxWidth: 3840, maxHeight: 2160, maxFrameRate: 60, codec: "av1",
      preference: "detail", autoDowngrade: false }]);
    assert.equal(f.storage.get("webspeak:screen-share-audio"), "0");
    assert.equal(f.storage.get("webspeak:screen-share-codec"), "av1");
  } finally { f.app.unmount(); }
});

test("both lightweight clients start with normal share settings, including source resolution and disabled audio", async t => {
  const { createShareControls } = await vite.ssrLoadModule("/src/lite/share-controls.ts");
  const f = mount(t);
  const starts = [];
  const lite = () => createShareControls(key => key, async (...args) => starts.push(args), () => false, () => false, async () => false);
  try {
    lite().start();
    await f.ui.startWithSettings();
    assert.deepEqual(starts[0], f.starts[0]);
    assert.equal(starts[0][1].maxFrameRate, 60);
    assert.equal(starts[0][1].maxHeight, 1080);
    f.ui.resolutionPreset.value = "2160p";
    f.ui.codec.value = "av1";
    f.ui.audioKbps.value = 256;
    f.ui.bitratePreset.value = "12";
    f.ui.adaptive.value = "off";
    f.ui.preference.value = "detail";
    await f.ui.startWithSettings();
    lite().start();
    assert.deepEqual(starts[1], f.starts[1]);
    assert.equal(starts[1][1].maxWidth, 3840);
    assert.equal(starts[1][1].audioBitrate, 256000);
    f.ui.resolutionPreset.value = "source";
    f.ui.bitratePreset.value = "auto";
    f.ui.audioKbps.value = 0;
    await f.ui.startWithSettings();
    lite().start();
    assert.deepEqual(starts[2], [false, { maxFrameRate: 60, codec: "av1", preference: "detail", autoDowngrade: false }]);
    assert.equal(f.storage.get("webspeak:screen-share-adaptive"), "false");
    f.ui.adaptive.value = "fps";
    f.ui.preference.value = "balanced";
    await f.ui.startWithSettings();
    lite().start();
    assert.deepEqual(starts[3], [false, { maxFrameRate: 60, codec: "av1", preference: "balanced", autoDowngrade: true, onlyReduceFrameRate: true }]);
    for (const key of f.storage.keys()) f.storage.set(key, "unknown");
    lite().start();
    assert.deepEqual(starts[4], starts[0]);
  } finally { f.app.unmount(); }
});

test("a live settings dialog applies sender controls without starting another capture", async t => {
  const { default: Dialog } = await vite.ssrLoadModule("/src/components/web-client/ScreenShareSettingsDialog.vue");
  const f = mount(t);
  try {
    const calls = [];
    f.ui.delivery.screenShareActive.value = true;
    f.ui.delivery.updateScreenShareQuality = async request => calls.push(request) > 1;
    await nextTick();
    f.ui.settingsOpen.value = true;
    const html = await renderToString(createSSRApp(Dialog, { model: f.ui, t: key => key }));
    assert.equal((html.match(/<select/g) ?? []).length, 3);
    assert.match(html, /screenShareApply/);
    assert.doesNotMatch(html, /startScreenShare|screenShareCodec|screenShareAudio|screenShareFrameRate/);
    f.ui.adaptive.value = "off";
    f.ui.preference.value = "detail";
    f.ui.bitratePreset.value = "8";
    assert.equal(await f.ui.applyLiveSettings(), false);
    assert.equal(f.ui.settingsOpen.value, true);
    assert.equal(f.storage.size, 0);
    assert.equal(await f.ui.applyLiveSettings(), true);
    assert.equal(f.ui.settingsOpen.value, false);
    assert.equal(calls[1].autoDowngrade, false);
    assert.equal(calls[1].maxBitrate, 8_000_000);
    assert.equal(f.storage.get("webspeak:screen-share-preference"), "detail");
    assert.equal(f.starts.length, 0);
  } finally { f.app.unmount(); }
});

test("the localized settings component renders quality controls and hides a disabled SFU", async t => {
  const { default: Dialog } = await vite.ssrLoadModule("/src/components/web-client/ScreenShareSettingsDialog.vue");
  const { webClientTranslations } = await vite.ssrLoadModule("/src/i18n/web-client.ts");
  const f = mount(t);
  try {
    for (const language of ["zh", "en", "de", "ja", "ru"]) {
      const messages = webClientTranslations[language];
      for (const enabled of [true, false]) {
        f.ui.delivery.screenShareGateway.value = enabled;
        const html = await renderToString(createSSRApp(Dialog, { model: f.ui, t: key => messages[key] ?? key }));
        assert.equal((html.match(/<select/g) ?? []).length, 7);
        assert.equal(html.includes(messages.screenShareGateway), enabled);
        assert.ok(html.includes(messages.screenShareAdaptiveFps) && html.includes(messages.screenShareBalanced));
        assert.ok(html.includes(messages.screenShareAdaptiveOff) && html.includes(messages.screenShareAdaptiveNote));
        assert.ok(html.includes(messages.screenShareAdaptive));
        assert.ok(html.includes("4K") && html.includes("60 FPS") && html.includes("128 kbps"));
        assert.doesNotMatch(html, />screenShare[A-Z]/);
      }
    }
  } finally { f.app.unmount(); }
});

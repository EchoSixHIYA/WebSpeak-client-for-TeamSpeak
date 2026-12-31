import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { SkinRegistry, SkinRegistryError } from "./skin-registry.js";

    const manifest = {
  schemaVersion: 1,
  id: "sample-skin",
  name: "Sample skin",
  version: "1.0.0",
  author: "WebSpeak test",
  license: "MIT",
  minAppVersion: "0.2.4",
  entry: "skin.css",
  content: "content.json",
  preview: "assets/preview.png",
};

test("skin registry validates, lists, replaces, serves, and removes packages", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "webspeak-skin-registry-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const registry = new SkinRegistry(directory);

  assert.equal(await registry.readArchive("sample-skin"), null);
  const firstArchive = createZip([
    ["manifest.json", Buffer.from(JSON.stringify(manifest))],
    ["skin.css", Buffer.from('[data-ws-part="voice.member"] { background: url(assets/background.png); }')],
    ["content.json", Buffer.from(JSON.stringify({ defaultLocale: "en", locales: { en: { home: { title: "Hello" } } } }))],
    ["assets/background.png", Buffer.from([1, 2, 3, 4])],
    ["assets/preview.png", Buffer.from([5, 6, 7, 8])],
  ]);
  const first = await registry.save(firstArchive, "sample-skin");
  assert.equal(first.id, "sample-skin");
  assert.equal(first.previewUrl, "/api/skins/sample-skin/preview");
  assert.equal((await registry.list()).length, 1);
  assert.deepEqual(await registry.readArchive("sample-skin"), firstArchive);
  assert.deepEqual((await registry.readPreview("sample-skin"))?.bytes, Buffer.from([5, 6, 7, 8]));
  await registry.setEnabled("sample-skin", false);
  assert.equal(await registry.readArchive("sample-skin"), null);
  assert.equal(await registry.readPreview("sample-skin"), null);
  await registry.setEnabled("sample-skin", true);

  const replacement = { ...manifest, version: "2.0.0", content: undefined, preview: undefined };
  const secondArchive = createZip([
    ["manifest.json", Buffer.from(JSON.stringify(replacement))],
    ["skin.css", Buffer.from('[data-ws-part="voice.member"] { border-radius: 0; }')],
  ]);
  const second = await registry.save(secondArchive, "sample-skin");
  assert.equal(second.version, "2.0.0");
  assert.equal(second.installedAt, first.installedAt);
  assert.equal(await registry.readPreview("sample-skin"), null);
  assert.deepEqual(await registry.readArchive("sample-skin"), secondArchive);

  assert.equal(await registry.remove("sample-skin"), true);
  assert.deepEqual(await registry.list(), []);
  assert.equal(await registry.readArchive("sample-skin"), null);
  assert.equal(await registry.remove("sample-skin"), false);
});

test("custom skins can be enabled, disabled, and selected as the instance default", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "webspeak-skin-settings-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const registry = new SkinRegistry(directory);
  const archive = createZip([
    ["manifest.json", Buffer.from(JSON.stringify({ ...manifest, content: undefined, preview: undefined }))],
    ["skin.css", Buffer.from("[data-ws-part=\"demo.voice-card\"] { color: teal; }")],
  ]);

  const skin = await registry.save(archive, "sample-skin");
  assert.equal(skin.enabled, true);
  assert.equal(await registry.getDefaultSkinId(), "official.modern-light");
  await registry.setDefaultSkin("sample-skin");
  assert.equal(await registry.getDefaultSkinId(), "sample-skin");

  const disabled = await registry.setEnabled("sample-skin", false);
  assert.equal(disabled.enabled, false);
  assert.equal(await registry.readArchive("sample-skin"), null);
  assert.equal(await registry.getDefaultSkinId(), "official.modern-light");
  await assert.rejects(registry.setDefaultSkin("sample-skin"), (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_DEFAULT_INVALID");

  await registry.setEnabled("sample-skin", true);
  assert.deepEqual(await registry.readArchive("sample-skin"), archive);
  await registry.setDefaultSkin("sample-skin");
  assert.equal(await registry.remove("sample-skin"), true);
  assert.equal(await registry.getDefaultSkinId(), "official.modern-light");
});

test("the bundled KAAK skin can be selected as the instance default without a custom installation", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "webspeak-skin-kaak-default-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const registry = new SkinRegistry(directory);

  await registry.setDefaultSkin("community.kaak-voice");

  assert.equal(await registry.getDefaultSkinId(), "community.kaak-voice");
  assert.deepEqual(await registry.list(), []);
});

test("the bundled Classic skin can be selected as the instance default without a custom installation", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "webspeak-skin-classic-default-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const registry = new SkinRegistry(directory);

  await registry.setDefaultSkin("community.ts3-classic-console");

  assert.equal(await registry.getDefaultSkinId(), "community.ts3-classic-console");
  assert.deepEqual(await registry.list(), []);
});

test("server accepts validated declarative v2 layouts and rejects permissions or unregistered components", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "webspeak-skin-v2-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const registry = new SkinRegistry(directory);
  const manifestV2 = {
    ...manifest,
    schemaVersion: 2,
    packageType: "layout-skin",
    permissions: [],
    layout: "layout.json",
    content: undefined,
    preview: undefined,
  };
  const layout = {
    schemaVersion: 1,
    pages: { home: { desktop: { "home.header": { x: 24, visible: true, background: "#123456" } } } },
  };
  const archive = createZip([
    ["manifest.json", Buffer.from(JSON.stringify(manifestV2))],
    ["skin.css", Buffer.from('[data-ws-part="home.header"] { color: teal; }')],
    ["layout.json", Buffer.from(JSON.stringify(layout))],
  ]);
  const saved = await registry.save(archive, "sample-skin");
  assert.equal(saved.id, "sample-skin");
  assert.deepEqual(await registry.readArchive("sample-skin"), archive);

  const permissionsArchive = createZip([
    ["manifest.json", Buffer.from(JSON.stringify({ ...manifestV2, permissions: ["network.fetch"] }))],
    ["skin.css", Buffer.from("")],
    ["layout.json", Buffer.from(JSON.stringify(layout))],
  ]);
  await assert.rejects(registry.save(permissionsArchive, "sample-skin"), (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_PERMISSION_INVALID");
  const unknownManifestField = createZip([
    ["manifest.json", Buffer.from(JSON.stringify({ ...manifestV2, capabilities: ["network.fetch"] }))],
    ["skin.css", Buffer.from('[data-ws-part="home.header"] { color: teal; }')],
    ["layout.json", Buffer.from(JSON.stringify({ schemaVersion: 1, pages: {} }))],
  ]);
  await assert.rejects(registry.save(unknownManifestField, "sample-skin"), (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_MANIFEST_INVALID");

  const unknownComponentArchive = createZip([
    ["manifest.json", Buffer.from(JSON.stringify(manifestV2))],
    ["skin.css", Buffer.from('[data-ws-part="voice.member"] { color: teal; }')],
    ["layout.json", Buffer.from(JSON.stringify({ schemaVersion: 1, pages: { home: { desktop: { "home.unknown": { x: 1 } } } } }))],
  ]);
  await assert.rejects(registry.save(unknownComponentArchive, "sample-skin"), (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_LAYOUT_INVALID");
});

test("server accepts v3 declarative components and rejects unapproved capability declarations", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "webspeak-skin-v3-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const registry = new SkinRegistry(directory);
  const manifestV3 = {
    ...manifest,
    schemaVersion: 3,
    packageType: "open-skin",
    content: undefined,
    preview: undefined,
    components: "components.json",
  };
  const components = {
    schemaVersion: 1,
    components: [{
      id: "channels",
      name: "Channels",
      page: "voice",
      accessibleName: "TeamSpeak channels",
      permissions: ["session.channels.read", "session.channel.join"],
      actions: { join: { type: "voice.joinChannel", args: { channelId: "{{channel.id}}" } } },
      root: { tag: "nav", repeat: { path: "session.channels", as: "channel" }, children: [{ tag: "button", events: { dblclick: "join" }, children: [{ text: "{{channel.name}}" }] }] },
    }],
  };
  const archive = createZip([
    ["manifest.json", Buffer.from(JSON.stringify(manifestV3))],
    ["skin.css", Buffer.from('[data-ws-part="voice.channel-group"] { display: none; }')],
    ["components.json", Buffer.from(JSON.stringify(components))],
  ]);
  const saved = await registry.save(archive, "sample-skin");
  assert.equal(saved.id, "sample-skin");
  assert.deepEqual(await registry.readArchive("sample-skin"), archive);

  const unapproved = structuredClone(components) as typeof components;
  unapproved.components[0].permissions = ["network.fetch"];
  const unsafeArchive = createZip([
    ["manifest.json", Buffer.from(JSON.stringify(manifestV3))],
    ["skin.css", Buffer.from("[data-ws-part=app] { color: red; }")],
    ["components.json", Buffer.from(JSON.stringify(unapproved))],
  ]);
  await assert.rejects(registry.save(unsafeArchive, "sample-skin"), (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_PLUGIN_INVALID");
});

test("server accepts a v3 open visual skin without a components document", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "webspeak-skin-v3-visual-only-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const registry = new SkinRegistry(directory);
  const archive = createZip([
    ["manifest.json", Buffer.from(JSON.stringify({ ...manifest, schemaVersion: 3, packageType: "open-skin", content: undefined, preview: undefined }))],
    ["skin.css", Buffer.from('[data-ws-part="app"] { position: fixed; }')],
  ]);
  const saved = await registry.save(archive, "sample-skin");
  assert.equal(saved.id, "sample-skin");
  assert.deepEqual(await registry.readArchive("sample-skin"), archive);
});

test("server applies the browser CSS scope and package-only resource policy to every stylesheet", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "webspeak-skin-css-policy-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const registry = new SkinRegistry(directory);
  const unsafeLegacySelector = createZip([
    ["manifest.json", Buffer.from(JSON.stringify({ ...manifest, content: undefined, preview: undefined }))],
    ["skin.css", Buffer.from(".private-class { color: teal; }")],
  ]);
  await assert.rejects(registry.save(unsafeLegacySelector, "sample-skin"), (error: unknown) =>
    error instanceof SkinRegistryError && error.code === "SKIN_CSS_SELECTOR");

  const remoteSkinCss = createZip([
    ["manifest.json", Buffer.from(JSON.stringify({ ...manifest, content: undefined, preview: undefined }))],
    ["skin.css", Buffer.from('[data-ws-part="app"] { background-image: url("https://example.invalid/track.png"); }')],
  ]);
  await assert.rejects(registry.save(remoteSkinCss, "sample-skin"), (error: unknown) =>
    error instanceof SkinRegistryError && error.code === "SKIN_EXTERNAL_RESOURCE");

  const manifestV4 = {
    ...manifest,
    schemaVersion: 4,
    packageType: "open-skin",
    content: undefined,
    preview: undefined,
    plugins: "plugins.json",
  };
  const plugins = {
    schemaVersion: 1,
    plugins: [{
      id: "voice-toolbar",
      name: "Voice toolbar",
      version: "1.0.0",
      apiVersion: 1,
      page: "voice",
      mode: "widget",
      entry: "plugins/voice-toolbar/index.js",
      style: "plugins/voice-toolbar/style.css",
      assets: [],
      permissions: [],
    }],
  };
  const remotePluginCss = createZip([
    ["manifest.json", Buffer.from(JSON.stringify(manifestV4))],
    ["skin.css", Buffer.from('[data-ws-part="app"] { color: teal; }')],
    ["plugins.json", Buffer.from(JSON.stringify(plugins))],
    ["plugins/voice-toolbar/index.js", Buffer.from("export {}; ")],
    ["plugins/voice-toolbar/style.css", Buffer.from('.toolbar { background-image: u\\72l("https://example.invalid/track.png"); }')],
  ]);
  await assert.rejects(registry.save(remotePluginCss, "sample-skin"), (error: unknown) =>
    error instanceof SkinRegistryError && error.code === "SKIN_EXTERNAL_RESOURCE");
});

test("server validates v4 plugin manifests and package files without executing author code", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "webspeak-skin-v4-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const registry = new SkinRegistry(directory);
  const manifestV4 = {
    ...manifest,
    schemaVersion: 4,
    packageType: "open-skin",
    content: undefined,
    preview: undefined,
    plugins: "plugins.json",
  };
  const plugins = {
    schemaVersion: 1,
    plugins: [{
      id: "voice-toolbar",
      name: "Voice toolbar",
      version: "1.0.0",
      apiVersion: 1,
      page: "voice",
      mode: "widget",
      entry: "plugins/voice-toolbar/index.js",
      style: "plugins/voice-toolbar/style.css",
      assets: ["plugins/voice-toolbar/assets/icon.png"],
      permissions: ["session.channels.read"],
    }],
  };
  const archive = createZip([
    ["manifest.json", Buffer.from(JSON.stringify(manifestV4))],
    ["skin.css", Buffer.from('[data-ws-part="app"] { position: fixed; }')],
    ["plugins.json", Buffer.from(JSON.stringify(plugins))],
    ["plugins/voice-toolbar/index.js", Buffer.from("export const render = () => document.createElement('button');")],
    ["plugins/voice-toolbar/style.css", Buffer.from(".toolbar { color: teal; }")],
    ["plugins/voice-toolbar/assets/icon.png", Buffer.from([1, 2, 3, 4])],
  ]);
  const saved = await registry.save(archive, "sample-skin");
  assert.equal(saved.id, "sample-skin");
  assert.deepEqual(await registry.readArchive("sample-skin"), archive);

  const layout = {
    schemaVersion: 1,
    pages: { voice: { desktop: { "skin.voice.runtime_plugin_root_voice-toolbar": { order: 2, visible: true } } } },
  };
  const archiveWithLayout = createZip([
    ["manifest.json", Buffer.from(JSON.stringify({ ...manifestV4, layout: "layout.json" }))],
    ["skin.css", Buffer.from('[data-ws-part="app"] { position: fixed; }')],
    ["plugins.json", Buffer.from(JSON.stringify(plugins))],
    ["plugins/voice-toolbar/index.js", Buffer.from("export const render = () => document.createElement('button');")],
    ["plugins/voice-toolbar/style.css", Buffer.from(".toolbar { color: teal; }")],
    ["plugins/voice-toolbar/assets/icon.png", Buffer.from([1, 2, 3, 4])],
    ["layout.json", Buffer.from(JSON.stringify(layout))],
  ]);
  const layoutSaved = await registry.save(archiveWithLayout, "sample-skin");
  assert.equal(layoutSaved.id, "sample-skin");
  assert.deepEqual(await registry.readArchive("sample-skin"), archiveWithLayout);

  const invalidLayoutArchive = createZip([
    ["manifest.json", Buffer.from(JSON.stringify({ ...manifestV4, layout: "layout.json" }))],
    ["skin.css", Buffer.from('[data-ws-part="app"] { position: fixed; }')],
    ["plugins.json", Buffer.from(JSON.stringify(plugins))],
    ["plugins/voice-toolbar/index.js", Buffer.from("export {}; ")],
    ["plugins/voice-toolbar/style.css", Buffer.from(".toolbar { color: teal; }")],
    ["plugins/voice-toolbar/assets/icon.png", Buffer.from([1, 2, 3, 4])],
    ["layout.json", Buffer.from(JSON.stringify({ schemaVersion: 1, pages: { voice: { desktop: { "voice.not-registered": { order: 2 } } } } }))],
  ]);
  await assert.rejects(registry.save(invalidLayoutArchive, "sample-skin"), (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_LAYOUT_INVALID");

  const wasmPlugins = {
    schemaVersion: 1,
    plugins: [{
      id: "bounded-widget",
      name: "Bounded widget",
      version: "1.0.0",
      apiVersion: 1,
      runtime: "wasm",
      page: "voice",
      mode: "widget",
      entry: "plugins/bounded-widget/index.wasm",
      assets: [],
      permissions: [],
    }],
  };
  const wasmManifest = { ...manifestV4, id: "wasm-skin" };
  const wasmArchive = createZip([
    ["manifest.json", Buffer.from(JSON.stringify(wasmManifest))],
    ["skin.css", Buffer.from('[data-ws-part="app"] { position: fixed; }')],
    ["plugins.json", Buffer.from(JSON.stringify(wasmPlugins))],
    ["plugins/bounded-widget/index.wasm", Buffer.from([0, 97, 115, 109, 1, 0, 0, 0])],
  ]);
  const wasmSaved = await registry.save(wasmArchive, "wasm-skin");
  assert.equal(wasmSaved.id, "wasm-skin");
  assert.deepEqual(await registry.readArchive("wasm-skin"), wasmArchive);

  const missingEntry = createZip([
    ["manifest.json", Buffer.from(JSON.stringify(manifestV4))],
    ["skin.css", Buffer.from("[data-ws-part=app] { color: teal; }")],
    ["plugins.json", Buffer.from(JSON.stringify(plugins))],
  ]);
  await assert.rejects(registry.save(missingEntry, "sample-skin"), (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_RUNTIME_PLUGIN_FILE_MISSING");

  const unlistedScript = createZip([
    ["manifest.json", Buffer.from(JSON.stringify(manifestV4))],
    ["skin.css", Buffer.from("[data-ws-part=app] { color: teal; }")],
    ["plugins.json", Buffer.from(JSON.stringify(plugins))],
    ["plugins/voice-toolbar/index.js", Buffer.from("export {};")],
    ["plugins/voice-toolbar/style.css", Buffer.from(".toolbar { color: teal; }")],
    ["plugins/voice-toolbar/assets/icon.png", Buffer.from([1, 2, 3, 4])],
    ["plugins/other/rogue.js", Buffer.from("export {};")],
  ]);
  await assert.rejects(registry.save(unlistedScript, "sample-skin"), (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_FILE_UNSUPPORTED");
});

test("skin registry rejects path traversal and mismatched local ZIP headers", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "webspeak-skin-invalid-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const registry = new SkinRegistry(directory);
  const goodFiles: Array<[string, Buffer]> = [
    ["manifest.json", Buffer.from(JSON.stringify({ ...manifest, content: undefined, preview: undefined }))],
    ["skin.css", Buffer.from('[data-ws-part="voice.member"] { color: teal; }')],
  ];

  await assert.rejects(registry.save(createZip([["../escape.png", Buffer.from([1])], ...goodFiles]), "sample-skin"), (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_PATH_INVALID");
  const mismatched = createZip(goodFiles);
  mismatched[30] ^= 1;
  await assert.rejects(registry.save(mismatched, "sample-skin"), (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_ZIP_INVALID");

  await writeFile(path.join(directory, "orphan.wskin"), createZip(goodFiles));
  assert.equal(await registry.readArchive("orphan"), null);
  assert.deepEqual(await registry.list(), []);
});

test("bundled skins cannot be replaced or removed through the registry", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "webspeak-skin-builtins-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const registry = new SkinRegistry(directory);
  for (const id of ["builtin.light", "builtin.dark", "community.illusia-voice", "community.kaak-voice", "community.ts3-classic-console", "official.modern-light", "official.modern-dark"]) {
    await assert.rejects(registry.save(Buffer.alloc(22), id), (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_BUILTIN_PROTECTED");
    await assert.rejects(registry.remove(id), (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_BUILTIN_PROTECTED");
    await assert.rejects(registry.setEnabled(id, false), (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_BUILTIN_PROTECTED");
  }
});

function createZip(files: Array<[string, Buffer]>): Buffer {
  const localRecords: Buffer[] = [];
  const centralRecords: Buffer[] = [];
  let localOffset = 0;
  for (const [name, bytes] of files) {
    const filename = Buffer.from(name, "utf8");
    const checksum = crc32(bytes);
    const local = Buffer.alloc(30 + filename.length + bytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(bytes.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(filename.length, 26);
    filename.copy(local, 30);
    bytes.copy(local, 30 + filename.length);
    localRecords.push(local);

    const central = Buffer.alloc(46 + filename.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(bytes.length, 20);
    central.writeUInt32LE(bytes.length, 24);
    central.writeUInt16LE(filename.length, 28);
    central.writeUInt32LE(0x81a40000, 38);
    central.writeUInt32LE(localOffset, 42);
    filename.copy(central, 46);
    centralRecords.push(central);
    localOffset += local.length;
  }
  const centralDirectory = Buffer.concat(centralRecords);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localRecords, centralDirectory, end]);
}

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

test("the registry validates chrome.json hidden parts and icon bitmaps without executing skin code", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "webspeak-skin-chrome-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const registry = new SkinRegistry(directory);
  const chromeManifest = {
    ...manifest,
    schemaVersion: 3,
    packageType: "open-skin",
    content: undefined,
    preview: undefined,
    chrome: "chrome.json",
  };
  const chrome = (hiddenParts: string[], iconPath = "assets/icons/language.png") => JSON.stringify({
    schemaVersion: 1,
    hiddenParts,
    icons: { "language.trigger": iconPath },
  });
  const goodFiles: Array<[string, Buffer]> = [
    ["manifest.json", Buffer.from(JSON.stringify(chromeManifest))],
    ["skin.css", Buffer.from('[data-ws-part="host.plugins.launcher"] { color: teal; }')],
    ["chrome.json", Buffer.from(chrome(["host.watermark", "host.hint"]))],
    ["assets/icons/language.png", Buffer.from([137, 80, 78, 71, 1, 2, 3])],
  ];
  const saved = await registry.save(createZip(goodFiles), "sample-skin");
  assert.equal((saved as unknown as { chrome?: string }).chrome, "chrome.json");

  const protectedChrome = [...goodFiles];
  protectedChrome[2] = ["chrome.json", Buffer.from(chrome(["voice.audio-dock"]))];
  await assert.rejects(registry.save(createZip(protectedChrome), "sample-skin"),
    (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_CHROME_HIDDEN_INVALID");

  const missingIcon = goodFiles.filter(([name]) => name !== "assets/icons/language.png");
  await assert.rejects(registry.save(createZip(missingIcon), "sample-skin"),
    (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_ICON_MISSING");

  const badIconPath = [...goodFiles];
  badIconPath[2] = ["chrome.json", Buffer.from(chrome(["host.hint"], "../../escape.png"))];
  await assert.rejects(registry.save(createZip(badIconPath), "sample-skin"),
    (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_ICON_PATH");

  const oversizedIcon = [...goodFiles];
  oversizedIcon[3] = ["assets/icons/language.png", Buffer.alloc(64 * 1024 + 1)];
  await assert.rejects(registry.save(createZip(oversizedIcon), "sample-skin"),
    (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_ICON_SIZE");

  // v1/v2 packages cannot declare host chrome options.
  const legacy = [...goodFiles];
  legacy[0] = ["manifest.json", Buffer.from(JSON.stringify({ ...manifest, content: undefined, preview: undefined, chrome: "chrome.json" }))];
  await assert.rejects(registry.save(createZip(legacy), "sample-skin"),
    (error: unknown) => error instanceof SkinRegistryError && error.code === "SKIN_SCHEMA_VERSION");
});

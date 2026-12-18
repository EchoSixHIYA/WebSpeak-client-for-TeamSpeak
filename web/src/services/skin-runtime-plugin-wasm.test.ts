import assert from "node:assert/strict";
import test from "node:test";
import "./skin-runtime-plugin-session.test.js";
import "./skin-runtime-plugin-wasm-governor.test.js";
import {
  computeSkinRuntimePluginDigest,
  createSkinRuntimePluginApproval,
} from "../../../src/shared/skin-runtime-plugin-approval.js";
import { parseSkinRuntimePluginDocument } from "../../../src/shared/skin-runtime-plugins.js";
import { createSkinExtensionWasmPrefixByteImmediateProbe } from "../../test/skin-extension-wasm-fixture.js";
import {
  createSkinRuntimePluginWasmSandbox,
  SkinRuntimePluginWasmError,
} from "./skin-runtime-plugin-wasm.js";
import { SkinPluginKv } from "../../../src/shared/skin-plugin-storage.js";

const plugin = parseSkinRuntimePluginDocument({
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
}).plugins[0];

async function approvedFiles(source = createSkinExtensionWasmPrefixByteImmediateProbe()) {
  const files = { [plugin.entry]: new Blob([source]) };
  const digest = await computeSkinRuntimePluginDigest(plugin, files);
  return { files, digest, approval: createSkinRuntimePluginApproval("community.sample", "2.0.0", plugin, digest) };
}

test('revocation while package bytes are being verified prevents worker startup', async () => {
  const { files, approval } = await approvedFiles();
  const controller = new AbortController(), original = files[plugin.entry];
  class RevokedBlob extends Blob {
    override async arrayBuffer(): Promise<ArrayBuffer> { controller.abort(); return super.arrayBuffer(); }
  }
  await assert.rejects(createSkinRuntimePluginWasmSandbox({
    skinId: 'community.sample', skinVersion: '2.0.0', plugin, approval,
    files: { [plugin.entry]: new RevokedBlob([original]) }, signal: controller.signal,
    readSessionStatus: async () => ({ connected: true, channelName: 'Test', memberCount: 1 }),
  }), { name: 'AbortError' });
});

test("Wasm plugin startup rechecks the exact digest approval before creating a Worker", async () => {
  const { files, approval } = await approvedFiles();
  const staleApproval = { ...approval, digest: "0".repeat(64) };
  await assert.rejects(createSkinRuntimePluginWasmSandbox({
    skinId: "community.sample",
    skinVersion: "2.0.0",
    plugin,
    approval: staleApproval,
    files,
    readSessionStatus: () => ({ connected: false, channelName: null, memberCount: 0 }),
  }), (error: unknown) => error instanceof SkinRuntimePluginWasmError && error.code === "SKIN_EXTENSION_WASM_APPROVAL_INVALID");
});

test("Wasm prototype accepts a host-mediated channel join permission", async () => {
  const writePlugin = parseSkinRuntimePluginDocument({
    schemaVersion: 1,
    plugins: [{ ...plugin, permissions: ["session.channel.join"] }],
  }).plugins[0];
  const files = { [writePlugin.entry]: new Blob([createSkinExtensionWasmPrefixByteImmediateProbe()]) };
  const digest = await computeSkinRuntimePluginDigest(writePlugin, files);
  const approval = createSkinRuntimePluginApproval("community.sample", "2.0.0", writePlugin, digest);
  const previousWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  class FakeWorker {
    onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    onerror: (() => void) | null = null;
    postMessage(): void {
      queueMicrotask(() => {
        this.onmessage?.({ data: { type: "running" } } as MessageEvent<unknown>);
        this.onmessage?.({ data: {
          type: "complete", result: 1, linearMemoryBytes: 65_536, statusReadCount: 0, uiInputReadCount: 0, uiOutput: null, storageMutations: [],
        } } as MessageEvent<unknown>);
      });
    }
    terminate(): void { /* The test worker has no external resources. */ }
  }
  Object.defineProperty(globalThis, "Worker", { configurable: true, value: FakeWorker });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { setTimeout, clearTimeout } });
  try {
    const handle = await createSkinRuntimePluginWasmSandbox({
      skinId: "community.sample",
      skinVersion: "2.0.0",
      plugin: writePlugin,
      approval,
      files,
      readSessionStatus: () => ({ connected: false, channelName: null, memberCount: 0 }),
    });
    assert.equal((await handle.result).uiOutput, null);
  } finally {
    if (previousWorker) Object.defineProperty(globalThis, "Worker", previousWorker);
    else Reflect.deleteProperty(globalThis, "Worker");
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("approved Wasm storage mutations are persisted to the isolated KV", async () => {
  const storagePlugin = parseSkinRuntimePluginDocument({
    schemaVersion: 1,
    plugins: [{ ...plugin, permissions: ["plugin.storage.local"] }],
  }).plugins[0];
  const files = { [storagePlugin.entry]: new Blob([createSkinExtensionWasmPrefixByteImmediateProbe()]) };
  const digest = await computeSkinRuntimePluginDigest(storagePlugin, files);
  const approval = createSkinRuntimePluginApproval("community.sample", "2.0.0", storagePlugin, digest);
  const backend = new Map<string, string>();
  const storage = new SkinPluginKv("community.sample", storagePlugin.id, {
    getItem: (key) => backend.get(key) ?? null,
    setItem: (key, value) => { backend.set(key, value); },
    removeItem: (key) => { backend.delete(key); },
  });
  storage.set("removed", 1);

  const previousWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  let runMessage: { storage?: string; storageGranted?: boolean } | undefined;
  class StorageWorker {
    onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    onerror: (() => void) | null = null;
    postMessage(message: unknown): void {
      runMessage = message as typeof runMessage;
      queueMicrotask(() => {
        this.onmessage?.({ data: { type: "running" } } as MessageEvent<unknown>);
        this.onmessage?.({ data: {
          type: "complete",
          result: 1,
          linearMemoryBytes: 65_536,
          statusReadCount: 0,
          uiInputReadCount: 0,
          uiOutput: null,
          storageMutations: [
            { key: "volume", valueJson: "0.5" },
            { key: "removed", valueJson: null },
          ],
        } } as MessageEvent<unknown>);
      });
    }
    terminate(): void { /* no resources */ }
  }
  Object.defineProperty(globalThis, "Worker", { configurable: true, value: StorageWorker });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { setTimeout, clearTimeout } });
  try {
    const handle = await createSkinRuntimePluginWasmSandbox({
      skinId: "community.sample",
      skinVersion: "2.0.0",
      plugin: storagePlugin,
      approval,
      files,
      storage,
      readSessionStatus: () => ({ connected: false, channelName: null, memberCount: 0 }),
    });
    const result = await handle.result;
    assert.equal(result.storagePersisted, true);
    assert.equal(runMessage?.storageGranted, true);
    assert.match(runMessage?.storage ?? "", /removed/);
    assert.equal(storage.get("volume"), 0.5);
    assert.equal(storage.get("removed"), undefined);
  } finally {
    if (previousWorker) Object.defineProperty(globalThis, "Worker", previousWorker);
    else Reflect.deleteProperty(globalThis, "Worker");
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("Wasm plugins without storage permission cannot persist worker storage mutations", async () => {
  const { files, approval } = await approvedFiles();
  const previousWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  class MutatingWorker {
    onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    onerror: (() => void) | null = null;
    postMessage(): void {
      queueMicrotask(() => {
        this.onmessage?.({ data: { type: "running" } } as MessageEvent<unknown>);
        this.onmessage?.({ data: {
          type: "complete", result: 1, linearMemoryBytes: 65_536, statusReadCount: 0, uiInputReadCount: 0, uiOutput: null,
          storageMutations: [{ key: "injected", valueJson: "1" }],
        } } as MessageEvent<unknown>);
      });
    }
    terminate(): void { /* no resources */ }
  }
  Object.defineProperty(globalThis, "Worker", { configurable: true, value: MutatingWorker });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { setTimeout, clearTimeout } });
  try {
    const handle = await createSkinRuntimePluginWasmSandbox({
      skinId: "community.sample", skinVersion: "2.0.0", plugin, approval, files,
      readSessionStatus: () => ({ connected: false, channelName: null, memberCount: 0 }),
    });
    await assert.rejects(handle.result, (error: unknown) =>
      error instanceof Error && "code" in error && error.code === "SKIN_EXTENSION_WASM_RESULT_INVALID");
  } finally {
    if (previousWorker) Object.defineProperty(globalThis, "Worker", previousWorker);
    else Reflect.deleteProperty(globalThis, "Worker");
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("Wasm storage failures and host-managed keys are reported without partial writes", async () => {
  const storagePlugin = parseSkinRuntimePluginDocument({
    schemaVersion: 1,
    plugins: [{ ...plugin, permissions: ["plugin.storage.local"] }],
  }).plugins[0];
  const files = { [storagePlugin.entry]: new Blob([createSkinExtensionWasmPrefixByteImmediateProbe()]) };
  const digest = await computeSkinRuntimePluginDigest(storagePlugin, files);
  const approval = createSkinRuntimePluginApproval("community.sample", "2.0.0", storagePlugin, digest);
  const previousWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const backend = new Map<string, string>();
  const storage = new SkinPluginKv("community.sample", storagePlugin.id, {
    getItem: (key) => backend.get(key) ?? null,
    setItem: (key, value) => { backend.set(key, value); },
    removeItem: (key) => { backend.delete(key); },
  });
  for (let index = 0; index < 4; index += 1) storage.set(`full-${index}`, "x".repeat(3500));
  let mutations: Array<{ key: string; valueJson: string | null }> = [];
  class FailureWorker {
    onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    onerror: (() => void) | null = null;
    postMessage(): void {
      queueMicrotask(() => {
        this.onmessage?.({ data: { type: "running" } } as MessageEvent<unknown>);
        this.onmessage?.({ data: {
          type: "complete", result: 1, linearMemoryBytes: 65_536, statusReadCount: 0, uiInputReadCount: 0, uiOutput: null,
          storageMutations: mutations,
        } } as MessageEvent<unknown>);
      });
    }
    terminate(): void { /* no resources */ }
  }
  Object.defineProperty(globalThis, "Worker", { configurable: true, value: FailureWorker });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { setTimeout, clearTimeout } });
  try {
    mutations = [{ key: "ui-state:rail", valueJson: "{}" }];
    const hostKeyHandle = await createSkinRuntimePluginWasmSandbox({
      skinId: "community.sample", skinVersion: "2.0.0", plugin: storagePlugin, approval, files, storage,
      readSessionStatus: () => ({ connected: false, channelName: null, memberCount: 0 }),
    });
    const hostKeyResult = await hostKeyHandle.result;
    assert.equal(hostKeyResult.storagePersisted, false);
    assert.match(hostKeyResult.storageError ?? "", /host-managed/);
    assert.equal(storage.get("ui-state:rail"), undefined);

    mutations = [{ key: "overflow", valueJson: JSON.stringify("y".repeat(3000)) }];
    const quotaHandle = await createSkinRuntimePluginWasmSandbox({
      skinId: "community.sample", skinVersion: "2.0.0", plugin: storagePlugin, approval, files, storage,
      readSessionStatus: () => ({ connected: false, channelName: null, memberCount: 0 }),
    });
    const quotaResult = await quotaHandle.result;
    assert.equal(quotaResult.storagePersisted, false);
    assert.match(quotaResult.storageError ?? "", /total quota/);
    assert.equal(storage.get("overflow"), undefined);
  } finally {
    if (previousWorker) Object.defineProperty(globalThis, "Worker", previousWorker);
    else Reflect.deleteProperty(globalThis, "Worker");
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("approved ui.input.read is forwarded to the Wasm job permission contract", async () => {
  const inputPlugin = parseSkinRuntimePluginDocument({
    schemaVersion: 1,
    plugins: [{ ...plugin, permissions: ["ui.input.read"] }],
  }).plugins[0];
  const files = { [inputPlugin.entry]: new Blob([createSkinExtensionWasmPrefixByteImmediateProbe()]) };
  const digest = await computeSkinRuntimePluginDigest(inputPlugin, files);
  const approval = createSkinRuntimePluginApproval("community.sample", "2.0.0", inputPlugin, digest);
  const previousWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  let approvedPermissions: string[] = [];
  class PermissionWorker {
    onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    onerror: (() => void) | null = null;
    postMessage(message: unknown): void {
      if (message && typeof message === "object" && "approvedPermissions" in message) {
        approvedPermissions = [...(message as { approvedPermissions: string[] }).approvedPermissions];
      }
      queueMicrotask(() => {
        this.onmessage?.({ data: { type: "running" } } as MessageEvent<unknown>);
        this.onmessage?.({ data: {
          type: "complete", result: 1, linearMemoryBytes: 65_536, statusReadCount: 0, uiInputReadCount: 0, uiOutput: null, storageMutations: [],
        } } as MessageEvent<unknown>);
      });
    }
    terminate(): void { /* no resources */ }
  }
  Object.defineProperty(globalThis, "Worker", { configurable: true, value: PermissionWorker });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { setTimeout, clearTimeout } });
  try {
    const handle = await createSkinRuntimePluginWasmSandbox({
      skinId: "community.sample", skinVersion: "2.0.0", plugin: inputPlugin, approval, files,
      readSessionStatus: () => ({ connected: false, channelName: null, memberCount: 0 }),
    });
    await handle.result;
    assert.deepEqual(approvedPermissions, ["ui.input.read"]);
  } finally {
    if (previousWorker) Object.defineProperty(globalThis, "Worker", previousWorker);
    else Reflect.deleteProperty(globalThis, "Worker");
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("approved read permissions project only their public fields into each Wasm job", async () => {
  const readPlugin = parseSkinRuntimePluginDocument({
    schemaVersion: 1,
    plugins: [{ ...plugin, permissions: ["session.channels.read"] }],
  }).plugins[0];
  const files = { [readPlugin.entry]: new Blob([createSkinExtensionWasmPrefixByteImmediateProbe()]) };
  const digest = await computeSkinRuntimePluginDigest(readPlugin, files);
  const approval = createSkinRuntimePluginApproval("community.sample", "2.0.0", readPlugin, digest);
  const previousWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  let inputJson = "";
  class FakeWorker {
    onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    onerror: (() => void) | null = null;
    postMessage(message: unknown): void {
      if (message && typeof message === "object" && "input" in message && typeof message.input === "string") inputJson = message.input;
      queueMicrotask(() => {
        this.onmessage?.({ data: { type: "running" } } as MessageEvent<unknown>);
        this.onmessage?.({ data: {
          type: "complete", result: 1, linearMemoryBytes: 65_536, statusReadCount: 0, uiInputReadCount: 0, uiOutput: null, storageMutations: [],
        } } as MessageEvent<unknown>);
      });
    }
    terminate(): void { /* The test worker has no external resources. */ }
  }
  Object.defineProperty(globalThis, "Worker", { configurable: true, value: FakeWorker });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { setTimeout, clearTimeout } });
  try {
    const handle = await createSkinRuntimePluginWasmSandbox({
      skinId: "community.sample",
      skinVersion: "2.0.0",
      plugin: readPlugin,
      approval,
      files,
      context: {
        session: {
          status: { connected: true, serverLabel: "private.example:9987" },
          channels: [{ id: "lobby", name: "Lobby", depth: 0, memberCount: 1, current: true, address: "voice.internal.example:9987" }],
        },
        favorites: { items: [{ id: "favorite-1", label: "Saved", address: "another-private.example:9987" }] },
      },
      readSessionStatus: () => ({ connected: false, channelName: null, memberCount: 0 }),
    });
    await handle.result;
    const parsedInput = JSON.parse(inputJson) as { data: unknown };
    assert.deepEqual(JSON.parse(JSON.stringify(parsedInput.data)), {
      session: { channels: [{ id: "lobby", name: "Lobby", depth: 0, memberCount: 1, current: true }] },
    });
    assert.equal(inputJson.includes("private.example"), false);
    assert.equal(inputJson.includes("voice.internal.example"), false);
    assert.equal(inputJson.includes("favorite-1"), false);
  } finally {
    if (previousWorker) Object.defineProperty(globalThis, "Worker", previousWorker);
    else Reflect.deleteProperty(globalThis, "Worker");
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("approved Wasm entries run as disposable workers with bounded interpreter output", async () => {
  const { files, approval } = await approvedFiles();
  const previousWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  let terminated = 0;
  class FakeWorker {
    onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    onerror: (() => void) | null = null;
    postMessage(): void {
      queueMicrotask(() => {
        this.onmessage?.({ data: { type: "running" } } as MessageEvent<unknown>);
        this.onmessage?.({ data: {
          type: "complete", result: 7, linearMemoryBytes: 65_536, statusReadCount: 0, uiInputReadCount: 0, uiOutput: null, storageMutations: [],
        } } as MessageEvent<unknown>);
      });
    }
    terminate(): void { terminated += 1; }
  }
  Object.defineProperty(globalThis, "Worker", { configurable: true, value: FakeWorker });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { setTimeout, clearTimeout } });
  try {
    const handle = await createSkinRuntimePluginWasmSandbox({
      skinId: "community.sample",
      skinVersion: "2.0.0",
      plugin,
      approval,
      files,
      readSessionStatus: () => ({ connected: false, channelName: null, memberCount: 0 }),
    });
    assert.deepEqual(await handle.result, {
      result: 7,
      linearMemoryBytes: 65_536,
      statusReadCount: 0,
      uiInputReadCount: 0,
      uiOutput: null,
      storagePersisted: true,
    });
    assert.equal(handle.closeReason, "completed");
    assert.equal(terminated, 1);
  } finally {
    if (previousWorker) Object.defineProperty(globalThis, "Worker", previousWorker);
    else Reflect.deleteProperty(globalThis, "Worker");
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("a worker that exceeds the execution deadline is terminated and releases its handle", async () => {
  const { files, approval } = await approvedFiles();
  const previousWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  let terminated = 0;
  class HangingWorker {
    onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    onerror: (() => void) | null = null;
    postMessage(): void {
      queueMicrotask(() => this.onmessage?.({ data: { type: "running" } } as MessageEvent<unknown>));
    }
    terminate(): void { terminated += 1; }
  }
  Object.defineProperty(globalThis, "Worker", { configurable: true, value: HangingWorker });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { setTimeout, clearTimeout } });
  try {
    const handle = await createSkinRuntimePluginWasmSandbox({
      skinId: "community.sample",
      skinVersion: "2.0.0",
      plugin,
      approval,
      files,
      readSessionStatus: () => ({ connected: false, channelName: null, memberCount: 0 }),
    });
    await handle.ready;
    await assert.rejects(handle.result, (error: unknown) =>
      error instanceof Error && "code" in error && error.code === "SKIN_EXTENSION_WASM_EXECUTION_TIMEOUT");
    await handle.stopped;
    assert.equal(handle.closeReason, "execution-timeout");
    assert.equal(handle.closed, true);
    assert.equal(terminated, 1, "the host must terminate the worker when its execution deadline expires");
  } finally {
    if (previousWorker) Object.defineProperty(globalThis, "Worker", previousWorker);
    else Reflect.deleteProperty(globalThis, "Worker");
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

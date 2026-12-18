import assert from "node:assert/strict";
import test from "node:test";
import { parsePluginManifest } from "./plugins.js";
import {
  isPluginRpcRequest,
  parsePluginCapabilities,
  pluginHostCapabilityGranted,
  PluginRpcRateLimiter,
  PLUGIN_RPC_REQUEST_TYPE,
  validatePluginRpcArgs,
} from "./plugin-capabilities.js";

const baseManifest = {
  id: "test.host-bridge",
  name: "Host Bridge",
  version: "1.0.0",
  author: "Test",
  license: "MIT",
  description: "Test manifest",
  scopes: ["instance"],
  client: { entry: "client/index.html" },
};

test("plugin manifests keep v2 legacy behavior and require explicit v3 capabilities", () => {
  const legacy = parsePluginManifest({ ...baseManifest, apiVersion: 2 });
  assert.equal(legacy.apiVersion, 2);
  assert.equal(legacy.capabilities, undefined);

  const explicit = parsePluginManifest({
    ...baseManifest,
    apiVersion: 3,
    capabilities: ["host.theme.read", "host.window.control"],
  });
  assert.deepEqual(explicit.capabilities, ["host.theme.read", "host.window.control"]);

  assert.throws(
    () => parsePluginManifest({ ...baseManifest, apiVersion: 3 }),
    /PLUGIN_CAPABILITIES_REQUIRED/,
  );
  assert.throws(
    () => parsePluginManifest({ ...baseManifest, apiVersion: 3, capabilities: ["network.fetch"] }),
    /PLUGIN_CAPABILITY_UNKNOWN/,
  );
  assert.throws(
    () => parsePluginManifest({ ...baseManifest, apiVersion: 4 }),
    /PLUGIN_API_UNSUPPORTED/,
  );
  assert.throws(
    () => parsePluginManifest({ ...baseManifest, apiVersion: 2, capabilities: ["host.chat.send"] }),
    /PLUGIN_CAPABILITIES_UNSUPPORTED/,
  );
  assert.throws(
    () => parsePluginManifest({ ...baseManifest, apiVersion: 2, capabilities: [] }),
    /PLUGIN_CAPABILITIES_UNSUPPORTED/,
  );
  assert.equal(pluginHostCapabilityGranted({ apiVersion: 2, capabilities: ["host.chat.send"] }, "host.chat.send"), false);
  assert.equal(pluginHostCapabilityGranted({ apiVersion: 3, capabilities: ["host.chat.send"] }, "host.chat.send"), true);
  assert.equal(pluginHostCapabilityGranted({ apiVersion: 3, capabilities: ["host.theme.read"] }, "host.chat.send"), false);
});

test("RPC requests are bounded and capability arguments are strictly shaped", () => {
  const request = {
    type: PLUGIN_RPC_REQUEST_TYPE,
    protocol: 1,
    appId: "app-12345678",
    requestId: "req-12345678",
    capability: "host.audio.control",
    args: { action: "toggleMicrophone" },
  };
  assert.equal(isPluginRpcRequest(request, "app-12345678"), true);
  assert.equal(isPluginRpcRequest({ ...request, appId: "other" }, "app-12345678"), false);
  assert.equal(isPluginRpcRequest({ ...request, appId: "short" }), false);
  assert.equal(isPluginRpcRequest({ ...request, requestId: "bad id" }), false);
  assert.equal(isPluginRpcRequest({ ...request, args: { nested: { x: 1 } } }), false);
  assert.equal(isPluginRpcRequest({ ...request, args: { a: null } }), false);
  assert.equal(isPluginRpcRequest({ ...request, args: Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`k${index}`, 1])) }), false);

  assert.equal(validatePluginRpcArgs("host.audio.control", { action: "toggleMicrophone" }), null);
  assert.equal(validatePluginRpcArgs("host.audio.control", { action: "rm" }), "PLUGIN_RPC_ARGS_INVALID");
  assert.equal(validatePluginRpcArgs("host.window.control", { action: "minimize", extra: 1 }), "PLUGIN_RPC_ARGS_INVALID");
  assert.equal(validatePluginRpcArgs("host.chat.send", { text: "hi" }), null);
  assert.equal(validatePluginRpcArgs("host.chat.send", { text: "" }), "PLUGIN_RPC_ARGS_INVALID");
  assert.equal(validatePluginRpcArgs("host.chat.send", { text: "x".repeat(1001) }), "PLUGIN_RPC_ARGS_INVALID");
  assert.equal(validatePluginRpcArgs("host.chat.send", { text: "hi\u0000there" }), "PLUGIN_RPC_ARGS_INVALID");
  assert.equal(validatePluginRpcArgs("host.chat.send", { text: "hi", extra: 1 }), "PLUGIN_RPC_ARGS_INVALID");
  assert.equal(validatePluginRpcArgs("host.theme.read", {}), null);
  assert.equal(validatePluginRpcArgs("host.theme.read", { unexpected: 1 }), "PLUGIN_RPC_ARGS_INVALID");
});

test("RPC rate limiter uses a fixed window and can reset per app session", () => {
  let now = 1_000;
  const limiter = new PluginRpcRateLimiter(2, 100, () => now);
  assert.equal(limiter.allow(), true);
  assert.equal(limiter.allow(), true);
  assert.equal(limiter.allow(), false);
  now += 101;
  assert.equal(limiter.allow(), true);
  limiter.reset();
  assert.equal(limiter.allow(), true);
});

test("capability parser rejects duplicates, oversized lists and unknown names", () => {
  assert.deepEqual(parsePluginCapabilities(["host.theme.read"], 3), ["host.theme.read"]);
  assert.throws(() => parsePluginCapabilities(["host.theme.read", "host.theme.read"], 3));
  assert.throws(() => parsePluginCapabilities(Array(33).fill("host.theme.read"), 3));
});

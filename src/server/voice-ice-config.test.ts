import assert from "node:assert/strict";
import { test } from "node:test";
import { readVoiceIceConfig, resolveScreenShareIceServers, resolveVoiceIceServers } from "./voice-ice-config.js";
import { createTurnRestCredential } from "./turn-credentials.js";
import { DEFAULT_SCREEN_SHARE_ICE_SERVERS } from "../shared/screen-share.js";

test("voice ICE env parses static servers and direct-first defaults", () => {
  const config = readVoiceIceConfig({
    WEBSPEAK_VOICE_ICE_SERVERS: '[{"urls":"stun:stun.example.com:3478"}]',
  });
  assert.deepEqual(config.servers, [{ urls: "stun:stun.example.com:3478" }]);
  assert.equal(config.transportPolicy, "all");
  assert.equal(config.gatewayTransportPolicy, "all");
  assert.equal(config.profile, "auto");
  assert.equal(config.opusWebSocket, true);
  assert.equal(config.jitterMaxMs, 300);
  assert.equal(config.downlinkFrameMs, 20);
  assert.equal(config.ingressMode, "auto");
  assert.equal(config.assumeCloudflare, false);
  assert.equal(config.autoRelayRetry, true);
  assert.equal(config.turnRest, undefined);
});

test("voice profile is explicit-only for Opus and can force legacy or adaptive", () => {
  assert.equal(readVoiceIceConfig({}).profile, "auto");
  assert.equal(readVoiceIceConfig({ WEBSPEAK_VOICE_PROFILE: "legacy" }).profile, "legacy");
  assert.equal(readVoiceIceConfig({ WEBSPEAK_VOICE_PROFILE: "adaptive" }).profile, "adaptive");
  assert.equal(readVoiceIceConfig({ WEBSPEAK_VOICE_PROFILE: "invalid" }).profile, "auto");
  assert.equal(readVoiceIceConfig({ WEBSPEAK_VOICE_PROFILE: "adaptive", WEBSPEAK_VOICE_OPUS_WS: "1" }).opusWebSocket, true);
  assert.equal(readVoiceIceConfig({ WEBSPEAK_VOICE_OPUS_WS: "0" }).opusWebSocket, false);
  assert.equal(readVoiceIceConfig({ WEBSPEAK_VOICE_FRAME_MS: "40" }).downlinkFrameMs, 40);
  assert.equal(readVoiceIceConfig({ WEBSPEAK_ASSUME_CLOUDFLARE: "1" }).assumeCloudflare, true);
  assert.equal(readVoiceIceConfig({ WEBSPEAK_VOICE_AUTO_RELAY_RETRY: "0" }).autoRelayRetry, false);
});

test("voice ingress mode parses the three-state option and keeps the legacy toggle as a mapping", () => {
  const defaults = readVoiceIceConfig({});
  assert.equal(defaults.ingressMode, "auto");
  assert.equal(defaults.assumeCloudflare, false);

  const direct = readVoiceIceConfig({ WEBSPEAK_VOICE_INGRESS_MODE: "direct-dns", WEBSPEAK_ASSUME_CLOUDFLARE: "1" });
  assert.equal(direct.ingressMode, "direct-dns");
  assert.equal(direct.assumeCloudflare, false);

  const tunnel = readVoiceIceConfig({ WEBSPEAK_VOICE_INGRESS_MODE: "cloudflare-tunnel" });
  assert.equal(tunnel.ingressMode, "cloudflare-tunnel");
  assert.equal(tunnel.assumeCloudflare, true);

  const legacy = readVoiceIceConfig({ WEBSPEAK_ASSUME_CLOUDFLARE: "1" });
  assert.equal(legacy.ingressMode, "cloudflare-tunnel");
  assert.equal(legacy.assumeCloudflare, true);

  assert.equal(readVoiceIceConfig({ WEBSPEAK_VOICE_INGRESS_MODE: "unknown" }).ingressMode, "auto");
});

test("TURN REST env mints a per-session credential and keeps direct-first policy", () => {
  const config = readVoiceIceConfig({
    WEBSPEAK_TURN_REST_URLS: "turns:turn.example.com:443?transport=tcp,turn:turn.example.com:3478?transport=udp",
    WEBSPEAK_TURN_REST_SECRET: "a-test-secret-with-enough-length",
    WEBSPEAK_TURN_REST_TTL_SECONDS: "3600",
    WEBSPEAK_VOICE_ICE_TRANSPORT_POLICY: "relay",
  });
  assert.equal(config.transportPolicy, "relay");
  assert.ok(config.turnRest);
  const servers = resolveVoiceIceServers(config, "session-a", 1_000_000);
  assert.equal(servers.length, 1);
  assert.match(servers[0]!.username!, /^[0-9]+:session-a$/);
  assert.ok(servers[0]!.credential);
});

test("short TURN secret is ignored instead of starting a broken relay", () => {
  const config = readVoiceIceConfig({
    WEBSPEAK_TURN_REST_URLS: "turns:turn.example.com:443",
    WEBSPEAK_TURN_REST_SECRET: "short",
  });
  assert.equal(config.turnRest, undefined);
  assert.deepEqual(resolveVoiceIceServers(config, "x"), []);
});

test("screen share ICE keeps the default STUN list when TURN REST is not configured", () => {
  const config = readVoiceIceConfig({});
  const servers = resolveScreenShareIceServers(config, "session-a");
  assert.deepEqual(servers, DEFAULT_SCREEN_SHARE_ICE_SERVERS.map((server) => ({ ...server })));
});

test("screen share ICE appends a per-connection TURN REST credential after the default STUN list", () => {
  const config = readVoiceIceConfig({
    WEBSPEAK_TURN_REST_URLS: "turn:turn.example.com:3478?transport=udp",
    WEBSPEAK_TURN_REST_SECRET: "a-test-secret-with-enough-length",
    WEBSPEAK_TURN_REST_TTL_SECONDS: "3600",
  });
  const servers = resolveScreenShareIceServers(config, "session-a", undefined, 1_000_000);
  assert.equal(servers.length, 3);
  assert.deepEqual(servers.slice(0, 2), DEFAULT_SCREEN_SHARE_ICE_SERVERS.map((server) => ({ ...server })));
  const expectedUrls = ["turn:turn.example.com:3478?transport=udp", "turn:turn.example.com:3478?transport=tcp"];
  const expected = createTurnRestCredential({ urls: expectedUrls, secret: "a-test-secret-with-enough-length", ttlSeconds: 3600 }, "session-a", 1_000_000);
  assert.deepEqual(servers[2], expected);
  assert.equal(servers[2]!.username, "4600:session-a");
  assert.deepEqual(servers[2]!.urls, expectedUrls);
});

test("explicitly configured screen share ICE servers take precedence over TURN REST defaults", () => {
  const config = readVoiceIceConfig({
    WEBSPEAK_TURN_REST_URLS: "turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp",
    WEBSPEAK_TURN_REST_SECRET: "a-test-secret-with-enough-length",
  });
  const configured = [
    { urls: "turn:explicit.example.com:3478?transport=udp", username: "operator", credential: "operator-secret" },
    { urls: "stun:stun.example.com:3478" },
  ];
  const servers = resolveScreenShareIceServers(config, "session-a", configured, 1_000_000);
  assert.deepEqual(servers, configured);
});


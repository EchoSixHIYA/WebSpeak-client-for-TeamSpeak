import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import express from "express";
import { WebSpeakDatabase } from "../../src/persistence/database.js";
import type { Logger } from "../../src/logger.js";
import { AdminService } from "../../src/admin/admin-service.js";
import { AdminSessionStore } from "../../src/admin/admin-session.js";
import { SkinRegistry } from "../../src/admin/skin-registry.js";
import { createAdminRouter } from "../../src/admin/admin-router.js";
import { createAdminApi } from "../src/services/admin-api.js";
import { adminResponses } from "../../src/shared/admin-responses.js";
import type { QueryClient, QueryClientOptions } from "@honeybbq/teamspeak/query";
import { decryptSecret } from "../../src/security/secret-crypto.js";
import { DEFAULT_VOICE_ICE_CONFIG, type VoiceIceConfig } from "../../src/server/voice-ice-config.js";

const logger: Logger = { debug() {}, info() {}, warn() {}, error() {}, child() { return this; } };

test("schema 7 upgrades preserve the previously unused public host and initialize ICE defaults", t => {
  const directory = mkdtempSync(join(tmpdir(), "webspeak-ice-migration-"));
  const filename = join(directory, "test.db");
  const original = new WebSpeakDatabase(filename);
  original.close();
  const legacy = new DatabaseSync(filename);
  legacy.exec("DROP TABLE ts_admin_settings; ALTER TABLE relay_nodes DROP COLUMN voice_endpoint; ALTER TABLE settings DROP COLUMN ts_target; ALTER TABLE managed_invites DROP COLUMN target_text; ALTER TABLE settings DROP COLUMN webrtc_ipv6_enabled; ALTER TABLE settings DROP COLUMN webrtc_stun_server; DROP TABLE workspace_invites; PRAGMA user_version = 7;");
  legacy.prepare("UPDATE settings SET webrtc_public_host = ?").run("media.example.com");
  legacy.close();
  const migrated = new WebSpeakDatabase(filename);
  t.after(() => {
    migrated.close();
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    assert.ok(directory.includes("webspeak-ice-migration-"));
    rmSync(directory, { recursive: true, force: true });
  });
  assert.equal(migrated.getSettings().webRtcPublicHost, "media.example.com");
  assert.equal(migrated.getSettings().webRtcIpv6Enabled, false);
  assert.equal(migrated.getSettings().webRtcStunServer, "");
});

test("voice console overrides preserve environment inheritance until explicitly changed", t => {
  const directory = mkdtempSync(join(tmpdir(), "webspeak-voice-admin-"));
  const database = new WebSpeakDatabase(join(directory, "test.db"));
  t.after(() => {
    database.close();
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    assert.ok(directory.includes("webspeak-voice-admin-"));
    rmSync(directory, { recursive: true, force: true });
  });
  const defaults: VoiceIceConfig = {
    ...DEFAULT_VOICE_ICE_CONFIG,
    profile: "adaptive",
    opusWebSocket: true,
    jitterMaxMs: 180,
    turnRest: { urls: ["turn:turn.example.com:3478"], secret: "environment-turn-secret", ttlSeconds: 3600 },
  };
  const service = new AdminService(database, Buffer.alloc(32, 7), logger, join(directory, "absent-config.json"), undefined, "test-version", undefined, defaults);
  const view = service.getAdminSettings();
  const base = { target: view.target, accessMode: view.accessMode, siteName: view.siteName, welcomeText: view.welcomeText, webRtcEnabled: view.webRtcEnabled };
  service.updateSettings({ ...base, siteName: "Renamed" });
  const inherited = database.getSettings();
  assert.equal(inherited.voiceProfile, null);
  assert.equal(inherited.voiceTurnUrls, null);
  assert.equal(inherited.voiceTurnSecretEncrypted, null);
  assert.equal(inherited.voiceTurnTtlSeconds, null);
  assert.equal(inherited.voiceOpusWs, null);
  assert.equal(inherited.voiceJitterMaxMs, null);
  assert.deepEqual(service.getVoiceIceConfig(), defaults);

  service.updateSettings({ ...base, voiceProfile: "legacy", voiceTurnUrls: "", voiceTurnSecretAction: "remove", voiceOpusWs: false, voiceJitterMaxMs: 80 });
  const overridden = database.getSettings();
  assert.equal(overridden.voiceProfile, "legacy");
  assert.equal(overridden.voiceTurnUrls, "");
  assert.equal(overridden.voiceTurnSecretEncrypted, "");
  assert.equal(overridden.voiceOpusWs, false);
  assert.equal(overridden.voiceJitterMaxMs, 80);
  assert.equal(service.getVoiceIceConfig().turnRest, undefined);
});

test("browser admin API consumes the actual HTTP router and preserves keep/replace/remove secrets", async t => {
  const directory = mkdtempSync(join(tmpdir(), "webspeak-admin-api-"));
  const database = new WebSpeakDatabase(join(directory, "test.db"));
  t.after(() => {
    database.close();
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    assert.ok(directory.includes("webspeak-admin-api-"));
    rmSync(directory, { recursive: true, force: true });
  });
  let mismatchHostKey = true;
  const queryFactory = (queryOptions: QueryClientOptions) => ({
    async connect() {
      if (queryOptions.transport.kind !== "ssh") throw new Error("expected SSH transport");
      queryOptions.transport.hostKey({
        host: "127.0.0.1", port: queryOptions.transport.port ?? 10022, keyType: "ssh-ed25519",
        key: new Uint8Array(), fingerprint: `SHA256:${(mismatchHostKey ? "B" : "A").repeat(43)}`,
      });
    },
    async disconnect() {},
    serverVersion: "6.0.0-beta-test",
    serverFamily: "ts6",
    async send(request: { command: string }) {
      if (request.command === "serverinfo") return [{ virtualserver_name: "Test TeamSpeak",
        virtualserver_antiflood_points_tick_reduce: "5", virtualserver_antiflood_points_needed_command_block: "150",
        virtualserver_antiflood_points_needed_ip_block: "250" }];
      if (request.command === "serveredit") return [];
      if (request.command === "channellist") return [{
        cid: "1", cpid: "0", channel_name: "Lobby", channel_flag_password: "0", channel_flag_default: "1",
        channel_flag_permanent: "1", channel_flag_semi_permanent: "0", channel_codec: "4", channel_codec_quality: "6",
        channel_maxclients: "-1", channel_maxfamilyclients: "-1", total_clients: "1", total_clients_family: "1",
        channel_needed_talk_power: "0", channel_order: "0", channel_icon_id: "0",
      }];
      if (request.command === "clientlist") return [{
        clid: "42", client_nickname: "Guest", client_unique_identifier: "", cid: "1", client_type: "0",
        client_servergroups: "6,7", client_channel_group_id: "1", client_away: "0", client_is_recording: "0", client_is_talker: "0",
      }];
      throw new Error(`Unexpected ServerQuery command ${request.command}`);
    },
  }) as unknown as QueryClient;
  const service = new AdminService(database, Buffer.alloc(32, 7), logger, join(directory, "absent-config.json"), undefined, "test-version", queryFactory);
  await service.initialize();
  await service.changePassword("test-only-admin-password");
  const app = express();
  app.use(express.json());
  app.use("/api/admin", createAdminRouter({ service, skinRegistry: new SkinRegistry(join(directory, "skins")), sessions: new AdminSessionStore(), logger, getActiveSessions: () => 0, getPeakSessions: () => 0, startedAt: Date.now(), version: "test-version" }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  t.after(() => { server.closeAllConnections(); return new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  let cookie = "";
  let csrf = "";
  const api = createAdminApi({ csrfToken: () => csrf, fetch: async (path, init) => {
    const headers = new Headers(init?.headers);
    headers.set("origin", origin);
    if (cookie) headers.set("cookie", cookie);
    const response = await fetch(`${origin}${path}`, { ...init, headers });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) cookie = setCookie.split(";")[0];
    return response;
  } });
  assert.equal((await api.session()).authenticated, false);
  const actionPath = `${origin}/api/admin/ts-admin/action`;
  assert.equal((await fetch(actionPath, { method: "POST", headers: { origin, "content-type": "application/json" }, body: '{}' })).status, 401);
  csrf = (await api.login("admin", "test-only-admin-password")).csrfToken;
  assert.equal((await api.session()).authenticated, true);
  assert.equal((await fetch(actionPath, { method: "POST", headers: { origin, cookie, "content-type": "application/json" }, body: '{}' })).status, 403);
  assert.equal((await fetch(actionPath, { method: "POST", headers: { origin: "https://untrusted.example", cookie, "x-csrf-token": csrf, "content-type": "application/json" }, body: '{}' })).status, 403);
  assert.equal((await api.overview()).gateway.version, "test-version");
  const tsAdminInitial = await api.tsAdminSettings();
  assert.deepEqual({ fixedMode: tsAdminInitial.fixedMode, enabled: tsAdminInitial.enabled, hasPassword: tsAdminInitial.hasPassword }, { fixedMode: true, enabled: false, hasPassword: false });
  const original = await api.settings();
  const voiceKeys = new Set(["voiceProfile", "voiceTurnUrls", "hasVoiceTurnSecret", "voiceTurnTtlSeconds", "voiceOpusWs", "voiceJitterMaxMs"]);
  const withoutVoiceSettings = (value: typeof original) => Object.fromEntries(Object.entries(value).filter(([key]) => !voiceKeys.has(key))) as typeof original;
  assert.equal(original.webRtcPublicHost, "");
  assert.equal(original.webRtcIpv6Enabled, false);
  assert.equal(original.webRtcStunServer, "");
  assert.equal(original.voiceProfile, "auto");
  assert.equal(original.voiceTurnUrls, "");
  assert.equal(original.hasVoiceTurnSecret, false);
  assert.equal(original.voiceTurnTtlSeconds, 21600);
  assert.equal(original.voiceOpusWs, true);
  assert.equal(original.voiceJitterMaxMs, 300);
  const network = { webRtcPublicHost: " MEDIA.example.com ", webRtcIpv6Enabled: true, webRtcStunServer: "stun:stun.example.com" };
  const updated = await api.saveSettings({ ...withoutVoiceSettings(original), ...network });
  assert.equal(updated.settings.webRtcPublicHost, "media.example.com");
  assert.equal(updated.settings.webRtcStunServer, "stun:stun.example.com:3478");
  assert.deepEqual(service.getWebRtcAudioOptions(), { enabled: false, publicHost: "media.example.com", ipv6Enabled: true, stunServer: "stun:stun.example.com:3478", udpPortRange: [40000, 40099] });
  const legacyInput = withoutVoiceSettings(original);
  delete (legacyInput as Partial<typeof original>).webRtcPublicHost;
  delete (legacyInput as Partial<typeof original>).webRtcIpv6Enabled;
  delete (legacyInput as Partial<typeof original>).webRtcStunServer;
  await api.saveSettings(legacyInput);
  assert.equal((await api.settings()).webRtcPublicHost, "media.example.com", "older clients must preserve the new settings");
  const inheritedVoice = database.getSettings();
  assert.equal(inheritedVoice.voiceProfile, null);
  assert.equal(inheritedVoice.voiceTurnUrls, null);
  assert.equal(inheritedVoice.voiceTurnSecretEncrypted, null);
  assert.equal(inheritedVoice.voiceTurnTtlSeconds, null);
  assert.equal(inheritedVoice.voiceOpusWs, null);
  assert.equal(inheritedVoice.voiceJitterMaxMs, null);
  for (const [key, value, code] of [
    ["webRtcPublicHost", "https://media.example.com", "INVALID_WEBRTC_PUBLIC_HOST"],
    ["webRtcPublicHost", null, "INVALID_WEBRTC_PUBLIC_HOST"],
    ["webRtcStunServer", "turn:user:password@example.com", "INVALID_WEBRTC_STUN_SERVER"],
    ["webRtcStunServer", [], "INVALID_WEBRTC_STUN_SERVER"],
    ["webRtcIpv6Enabled", "true", "INVALID_WEBRTC_IPV6"],
  ] as const) {
    await assert.rejects(api.saveSettings({ ...original, [key]: value } as never), (error: any) => error.code === code);
    assert.equal(database.getSettings().webRtcIpv6Enabled, true, "rejected updates must not change stored settings");
  }
  for (const passwordAction of ["replace", "keep", "remove"] as const) {
    const body = {
      ...original, passwordAction, ...(passwordAction === "replace" ? { serverPassword: "test-server-password" } : {}),
      relayNodes: [{ id: "relay-test", name: "Test relay", target: "relay.example.invalid:1234", enabled: passwordAction !== "remove", tokenAction: passwordAction, ...(passwordAction === "replace" ? { token: "test-relay-token" } : {}) }],
    };
    const saved = await api.saveSettings(body);
    assert.equal(saved.settings.hasPassword, passwordAction !== "remove");
    assert.equal(service.getConnectionPolicy().serverPassword, passwordAction === "remove" ? "" : "test-server-password");
    assert.equal(saved.settings.relayNodes[0].hasToken, passwordAction !== "remove");
    assert.equal(service.getAccelerationRelayOptions()[0]?.token, passwordAction === "remove" ? undefined : "test-relay-token");
  }
  const verifiedFingerprint = `SHA256:${"A".repeat(43)}`;
  const tsAdminSaved = await api.saveTsAdminSettings({
    enabled: true, transport: "ssh", queryPort: 10022, username: "query-admin", passwordAction: "replace",
    password: "query-secret-test", hostKeyFingerprint: verifiedFingerprint,
  });
  assert.equal(tsAdminSaved.settings.hasPassword, true);
  assert.equal(tsAdminSaved.settings.hostKeyFingerprint, verifiedFingerprint);
  assert.equal(JSON.stringify(tsAdminSaved).includes("query-secret-test"), false);
  assert.notEqual(database.getTsAdminSettings().passwordEncrypted, "query-secret-test");
  assert.equal(decryptSecret(database.getTsAdminSettings().passwordEncrypted, Buffer.alloc(32, 7), "webspeak:ts-admin-query-password:v1"), "query-secret-test");
  assert.throws(() => decryptSecret(database.getTsAdminSettings().passwordEncrypted, Buffer.alloc(32, 7)));
  assert.deepEqual(adminResponses.tsAdminSettings({ ...service.getTsAdminSettings(), password: "query-secret-test" }), service.getTsAdminSettings());
  await assert.rejects(api.tsAdminOverview(), (error: any) => error.code === "TS_ADMIN_HOST_KEY_MISMATCH");
  mismatchHostKey = false;
  const tsAdminOverview = await api.tsAdminOverview();
  const previous = { tickReduce: 5, commandBlock: 150, ipBlock: 250 };
  assert.deepEqual(tsAdminOverview.antiFlood, previous);
  await api.tsAdminAction({ configurationRevision: tsAdminOverview.configurationRevision, operation: {
    action: "server.antiflood", previous, values: { ...previous, ipBlock: 400 },
  } });
  assert.equal(tsAdminOverview.serverName, "Test TeamSpeak");
  assert.equal(tsAdminOverview.serverFamily, "ts6");
  assert.equal(tsAdminOverview.channels[0].name, "Lobby");
  assert.equal(tsAdminOverview.clients[0].nickname, "Guest");
  assert.deepEqual(tsAdminOverview.clients[0].serverGroups, ["6", "7"]);
  await assert.rejects(api.tsAdminAction({ configurationRevision: tsAdminOverview.configurationRevision, operation: { action: "channel.delete", channelId: "0" } }), (error: any) => error.code === "INVALID_TS_ADMIN_ACTION");
  await assert.rejects(api.tsAdminAction({ configurationRevision: tsAdminOverview.configurationRevision, operation: { action: "client.kick", clientId: 42, clientUid: "stale", reason: "" } }), (error: any) => error.code === "TS_ADMIN_CLIENT_CHANGED");
  mismatchHostKey = true;
  await assert.rejects(api.tsAdminOverview(), (error: any) => error.code === "TS_ADMIN_HOST_KEY_MISMATCH");
  assert.equal((await api.overview()).gateway.version, "test-version", "WebSpeak management does not depend on TS management connectivity");
  assert.equal((await api.settings()).accessMode, "fixed");
  const settingsWithOpenMode = service.getAdminSettings();
  await api.saveSettings({ ...settingsWithOpenMode, accessMode: "open" });
  assert.equal((await api.tsAdminSettings()).fixedMode, false);
  assert.equal((await api.tsAdminSettings()).enabled, false, "switching to open mode disables the TeamSpeak admin panel");
  await assert.rejects(api.tsAdminOverview(), (error: any) => error.code === "TS_ADMIN_FIXED_MODE_REQUIRED");
  await assert.rejects(api.saveTsAdminSettings({ enabled: true, queryPort: 10022, username: "query-admin", hostKeyFingerprint: verifiedFingerprint }), (error: any) => error.code === "TS_ADMIN_FIXED_MODE_REQUIRED");
  const voiceInput = {
    ...(await api.settings()),
    voiceProfile: "adaptive" as const,
    voiceTurnUrls: "turn:turn.example.com:3478\nturns:turn.example.com:5349?transport=tcp",
    voiceTurnSecret: "fixture-turn-shared-secret",
    voiceTurnSecretAction: "replace" as const,
    voiceTurnTtlSeconds: 3600,
    voiceOpusWs: true,
    voiceJitterMaxMs: 200,
    voiceDownlinkFrameMs: 40 as const,
    voiceAssumeCloudflare: true,
    voiceAutoRelayRetry: false,
  };
  const savedVoice = await api.saveSettings(voiceInput);
  assert.equal(savedVoice.settings.voiceProfile, "adaptive");
  assert.equal(savedVoice.settings.hasVoiceTurnSecret, true);
  assert.equal(savedVoice.settings.voiceTurnTtlSeconds, 3600);
  assert.equal(savedVoice.settings.voiceOpusWs, true);
  assert.equal(savedVoice.settings.voiceJitterMaxMs, 200);
  assert.equal(savedVoice.settings.voiceDownlinkFrameMs, 40);
  assert.equal(savedVoice.settings.voiceIngressMode, "cloudflare-tunnel");
  assert.equal(savedVoice.settings.voiceAssumeCloudflare, true);
  assert.equal(savedVoice.settings.voiceAutoRelayRetry, false);
  assert.equal(JSON.stringify(savedVoice).includes("fixture-turn-shared-secret"), false, "the TURN secret must never be returned");
  const storedVoice = database.getSettings();
  assert.ok(storedVoice.voiceTurnSecretEncrypted, "stored TURN secret must not be plaintext or empty");
  assert.notEqual(storedVoice.voiceTurnSecretEncrypted, "fixture-turn-shared-secret");
  assert.equal(decryptSecret(storedVoice.voiceTurnSecretEncrypted, Buffer.alloc(32, 7), "webspeak:voice-turn-rest-secret:v1"), "fixture-turn-shared-secret");
  const voiceConfig = service.getVoiceIceConfig();
  assert.equal(voiceConfig.profile, "adaptive");
  assert.equal(voiceConfig.opusWebSocket, true);
  assert.equal(voiceConfig.jitterMaxMs, 200);
  assert.equal(voiceConfig.downlinkFrameMs, 40);
  assert.equal(voiceConfig.ingressMode, "cloudflare-tunnel");
  assert.equal(voiceConfig.assumeCloudflare, true);
  assert.equal(voiceConfig.autoRelayRetry, false);
  assert.deepEqual(voiceConfig.turnRest, {
    urls: ["turn:turn.example.com:3478", "turns:turn.example.com:5349?transport=tcp"],
    secret: "fixture-turn-shared-secret",
    ttlSeconds: 3600,
  });
  await assert.rejects(api.saveSettings({ ...voiceInput, voiceTurnUrls: "stun:stun.example.com:3478" }), (error: any) => error.code === "INVALID_VOICE_TURN_URLS");
  await assert.rejects(api.saveSettings({ ...voiceInput, voiceTurnSecret: "short-secret", voiceTurnSecretAction: "replace" }), (error: any) => error.code === "INVALID_VOICE_TURN_SECRET");
  const removedTurnSecret = await api.saveSettings({ ...(await api.settings()), voiceTurnSecretAction: "remove" });
  assert.equal(removedTurnSecret.settings.hasVoiceTurnSecret, false);
  assert.equal(service.getVoiceIceConfig().turnRest, undefined);
  const directIngress = await api.saveSettings({ ...(await api.settings()), voiceIngressMode: "direct-dns" });
  assert.equal(directIngress.settings.voiceIngressMode, "direct-dns");
  assert.equal(directIngress.settings.voiceAssumeCloudflare, false);
  const echoed = await api.saveSettings({ ...(await api.settings()), siteName: "Direct server" });
  assert.equal(echoed.settings.voiceIngressMode, "direct-dns", "echoing the derived legacy flag preserves direct mode");
  assert.equal(service.getVoiceIceConfig().ingressMode, "direct-dns");
  assert.equal(service.getVoiceIceConfig().assumeCloudflare, false);
  await assert.rejects(
    api.saveSettings({ ...(await api.settings()), voiceIngressMode: "invalid" as never }),
    (error: any) => error.code === "INVALID_VOICE_INGRESS_MODE",
  );
  await assert.rejects(
    api.saveSettings({ ...(await api.settings()), voiceIngressMode: null as never }),
    (error: any) => error.code === "INVALID_VOICE_INGRESS_MODE",
  );
  const { voiceIngressMode: _omittedIngressMode, ...legacySettings } = await api.settings();
  assert.equal(_omittedIngressMode, "direct-dns");
  const legacyTunnel = await api.saveSettings({ ...legacySettings, voiceAssumeCloudflare: true });
  assert.equal(legacyTunnel.settings.voiceIngressMode, "cloudflare-tunnel", "legacy boolean true maps to tunnel");
  assert.equal(service.getVoiceIceConfig().ingressMode, "cloudflare-tunnel");
  const legacyAuto = await api.saveSettings({ ...legacySettings, voiceAssumeCloudflare: false });
  assert.equal(legacyAuto.settings.voiceIngressMode, "auto", "legacy boolean false maps to auto when no ingress mode is sent");
  assert.equal(service.getVoiceIceConfig().ingressMode, "auto");
  const settings = service.getAdminSettings();
  assert.deepEqual(adminResponses.settings({ ...settings, passwordAction: "remove", serverPassword: "injected" }), settings);
  const created = await api.createInvite({ channel: "Lobby", expiresInHours: 1, maxUses: 1 });
  assert.equal((await api.invites()).invites[0].id, created.invite.id);
  await api.revokeInvite(created.invite.id);
  assert.equal((await api.invites()).invites[0].status, "revoked");
  assert.deepEqual((await api.sessions()).sessions, []);
  assert.equal((await api.diagnostics()).gateway.version, "test-version");
  assert.equal((await api.logs()).available, false);
  assert.ok((await api.audit()).events.length > 0);
  assert.equal((await api.skins()).defaultSkinId, "official.modern-light");
  await api.setDefaultSkin("builtin.light");
  assert.equal((await api.skins()).defaultSkinId, "builtin.light");
  const backup = Buffer.from(await (await api.backup()).arrayBuffer());
  assert.equal(backup.subarray(0, 16).toString(), "SQLite format 3\0");
  await api.logout();
  assert.equal((await api.session()).authenticated, false);
});

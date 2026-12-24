import { Router, raw as expressRaw, type NextFunction, type Request, type Response } from "express";
import { existsSync, readFileSync } from "node:fs";
import type { Logger } from "../logger.js";
import { AdminInputError, AdminService, type AdminSettingsInput, type RelayNodeInput, type TsAdminSettingsInput } from "./admin-service.js";
import { AdminSessionStore, isSecureRequest } from "./admin-session.js";
import { AdminLoginRateLimiter, waitFor } from "./login-rate-limit.js";
import { TeamSpeakProbeError } from "../server/teamspeak-probe.js";
import type { AdminSessionSummary } from "../server/voice-bridge.js";
import { SkinRegistry, SkinRegistryError } from "./skin-registry.js";
import { SkinStore } from "./skin-store.js";
import { ChannelSoundStore, ChannelSoundStoreError } from "./channel-sound-store.js";
import {
  CHANNEL_SOUND_SLOTS, channelSoundSummary, isChannelSoundLanguage, isChannelSoundSlot,
} from "../shared/channel-sounds.js";
import { createPluginAdminRouter } from "../plugins/admin-router.js";
import type { PluginRegistry } from "../plugins/registry.js";
import type { PluginStore } from "../plugins/store.js";
import type { PluginRuntime } from "../plugins/runtime.js";
import { UpdateError, type UpdateService } from "../updater/update-service.js";

export interface AdminConnectionRecord {
  id: string;
  nickname: string;
  clientIp: string;
  target: string;
  relayName: string | null;
  relayTarget: string | null;
  startedAt: string;
  connectedAt: string | null;
  disconnectedAt: string | null;
  durationSeconds: number | null;
  status: "active" | "connecting" | "disconnected" | "failed";
  reason: string | null;
  failureDetail: string | null;
}

export interface AdminRouterOptions {
  service: AdminService;
  sessions: AdminSessionStore;
  logger: Logger;
  getActiveSessions(): number;
  getPeakSessions(): number;
  getCreatedSessions?: () => number;
  getSessionSummaries?: () => AdminSessionSummary[];
  terminateSession?: (id: string) => Promise<boolean>;
  version?: string;
  logFile?: string;
  skinRegistry?: SkinRegistry;
  skinStore?: SkinStore;
  channelSoundStore?: ChannelSoundStore;
  pluginRegistry?: PluginRegistry;
  pluginStore?: PluginStore;
  pluginRuntime?: PluginRuntime;
  updateService?: UpdateService;
  /** Stops the current process after the update response has been flushed. */
  restartAfterUpdate?: () => void;
  startedAt: number;
  clientIp?: (request: Request) => string;
}

export function createAdminRouter(options: AdminRouterOptions): Router {
  const router = Router();
  const limiter = new AdminLoginRateLimiter();
  const logger = options.logger.child({ component: "admin-api" });
  const skinStore = options.skinStore ?? new SkinStore(options.version ?? "0.0.0");
  // Include uploads, enable/default changes and deletion in the same queue as store installs.
  let skinMutation: Promise<unknown> = Promise.resolve();
  function mutateSkins<T>(run: () => Promise<T>): Promise<T> {
    const next = skinMutation.then(run, run);
    skinMutation = next.catch(() => undefined);
    return next;
  }
  function sendStoreError(response: Response, error: unknown) {
    if (error instanceof SkinRegistryError) {
      const status = error.code === "SKIN_STORE_UNAVAILABLE" ? 502 : error.code === "SKIN_STORE_NOT_FOUND" ? 404
        : ["SKIN_STORE_CHANGED", "SKIN_STORE_INSTALLED_CHANGED", "SKIN_STORE_NOT_NEWER", "SKIN_STORE_INCOMPATIBLE"].includes(error.code) ? 409 : 400;
      response.status(status).json({ ok: false, code: error.code });
    } else sendAdminError(response, error);
  }

  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.get("/status", (_request, response) => {
    response.json({ initialized: options.service.isInitialized() });
  });

  router.get("/session", (request, response) => {
    const session = options.sessions.get(request);
    response.json({
      initialized: options.service.isInitialized(),
      authenticated: Boolean(session),
      mustChangePassword: Boolean(session) && options.service.isPasswordChangeRequired(),
      ...(session ? { csrfToken: session.csrfToken, expiresAt: session.expiresAt } : {}),
    });
  });

  router.post("/login", requireSameOrigin, async (request, response) => {
    if (!options.service.isInitialized()) {
      response.status(409).json({ ok: false, code: "NOT_INITIALIZED" });
      return;
    }
    const peer = options.clientIp?.(request) ?? request.socket.remoteAddress ?? "unknown";
    const body = asRecord(request.body);
    const username = readString(body, "username", 64).trim();
    const password = readOptionalString(body, "password", 1024);
    const reservation = limiter.reserve(peer);
    if (!reservation.allowed) {
      response.setHeader("Retry-After", String(Math.ceil(reservation.retryAfterMs / 1000)));
      response.status(429).json({ ok: false, code: "RATE_LIMITED", retryAfterMs: reservation.retryAfterMs });
      return;
    }
    const revision = options.service.credentialRevision;
    let verified: boolean;
    try { verified = await options.service.verifyPassword(username, password); }
    catch (error) { reservation.finish("cancelled"); sendAdminError(response, error); return; }
    if (!verified || revision !== options.service.credentialRevision) {
      const delayMs = reservation.finish("failure");
      await waitFor(delayMs);
      options.service.database.addAudit("ADMIN_LOGIN_FAILED");
      logger.warn("Administrator login failed");
      response.status(401).json({ ok: false, code: "INVALID_PASSWORD" });
      return;
    }
    reservation.finish("success");
    options.service.database.addAudit("ADMIN_LOGIN_SUCCEEDED");
    const session = options.sessions.create(response, isSecureRequest(request));
    response.json({ ok: true, csrfToken: session.csrfToken, expiresAt: session.expiresAt, mustChangePassword: options.service.isPasswordChangeRequired() });
  });

  router.post("/change-password", requireSameOrigin, requireCsrf(options.sessions), async (request, response) => {
    try {
      const body = asRecord(request.body);
      await options.service.changePassword(readString(body, "newPassword", 1024));
      options.sessions.revokeOthers(request);
      response.json({ ok: true, mustChangePassword: false });
    } catch (error: unknown) {
      sendAdminError(response, error);
    }
  });

  router.post("/logout", requireSameOrigin, requireCsrf(options.sessions), (request, response) => {
    options.sessions.destroy(request, response, isSecureRequest(request));
    options.service.database.addAudit("ADMIN_LOGOUT");
    response.json({ ok: true });
  });

  router.use(requireAdmin(options.sessions, options.service));
  router.use("/plugins", createPluginAdminRouter({ registry: options.pluginRegistry, store: options.pluginStore, runtime: options.pluginRuntime,
    protect: [requireSameOrigin, requireCsrf(options.sessions)],
    audit: (event, data) => options.service.database.addAudit(event, data),
  }));

  router.get("/overview", (_request, response) => {
    response.json(options.service.getOverview(
      options.getActiveSessions(),
      options.getPeakSessions(),
      options.startedAt,
    ));
  });

  router.get("/server", (_request, response) => {
    response.json(options.service.getAdminSettings());
  });

  router.get("/sounds", async (_request, response) => {
    try {
      const defaultLanguage = options.channelSoundStore
        ? await options.channelSoundStore.defaultLanguage()
        : "zh";
      const sounds = options.channelSoundStore
        ? await options.channelSoundStore.list()
        : CHANNEL_SOUND_SLOTS.map(slot => ({ slot, custom: false as const }));
      response.json({ sounds: sounds.map(sound => channelSoundSummary(sound, defaultLanguage)), defaultLanguage });
    } catch (error: unknown) {
      sendChannelSoundError(response, error);
    }
  });

  router.put("/sounds/language", requireSameOrigin, requireCsrf(options.sessions), async (request, response) => {
    try {
      if (!options.channelSoundStore) throw new ChannelSoundStoreError("SOUND_STORAGE_UNAVAILABLE", "Sound storage is unavailable.");
      const language = asRecord(request.body).language;
      if (!isChannelSoundLanguage(language)) throw new ChannelSoundStoreError("SOUND_LANGUAGE_INVALID", "Unknown channel sound language.");
      await options.channelSoundStore.setDefaultLanguage(language);
      options.service.database.addAudit("ADMIN_CHANNEL_SOUND_LANGUAGE_UPDATED", { language });
      response.json({ ok: true, defaultLanguage: language });
    } catch (error: unknown) {
      sendChannelSoundError(response, error);
    }
  });

  router.put("/sounds/:slot", requireSameOriginBinary, requireCsrf(options.sessions), expressRaw({ type: "application/octet-stream", limit: "3mb" }), async (request, response) => {
    try {
      const slot = request.params.slot;
      if (!isChannelSoundSlot(slot)) throw new ChannelSoundStoreError("SOUND_SLOT_INVALID", "Unknown channel sound slot.");
      if (!options.channelSoundStore) throw new ChannelSoundStoreError("SOUND_STORAGE_UNAVAILABLE", "Sound storage is unavailable.");
      if (!Buffer.isBuffer(request.body)) throw new ChannelSoundStoreError("SOUND_EMPTY", "The uploaded sound is empty.");
      const sound = await options.channelSoundStore.save(slot, request.body, readSoundFilename(request.header("x-sound-name")));
      options.service.database.addAudit("ADMIN_CHANNEL_SOUND_UPDATED", {
        slot, name: sound.name ?? "", size: sound.size ?? 0, version: sound.version ?? "",
      });
      response.status(201).json({ ok: true, sound: channelSoundSummary(sound, await options.channelSoundStore.defaultLanguage()) });
    } catch (error: unknown) {
      sendChannelSoundError(response, error);
    }
  });

  router.delete("/sounds/:slot", requireSameOrigin, requireCsrf(options.sessions), async (request, response) => {
    try {
      const slot = request.params.slot;
      if (!isChannelSoundSlot(slot)) throw new ChannelSoundStoreError("SOUND_SLOT_INVALID", "Unknown channel sound slot.");
      if (!options.channelSoundStore) throw new ChannelSoundStoreError("SOUND_STORAGE_UNAVAILABLE", "Sound storage is unavailable.");
      await options.channelSoundStore.remove(slot);
      options.service.database.addAudit("ADMIN_CHANNEL_SOUND_RESET", { slot });
      response.json({
        ok: true,
        sound: channelSoundSummary(await options.channelSoundStore.info(slot), await options.channelSoundStore.defaultLanguage()),
      });
    } catch (error: unknown) {
      sendChannelSoundError(response, error);
    }
  });

  router.get("/ts-admin/settings", (_request, response) => {
    response.json(options.service.getTsAdminSettings());
  });

  router.put("/ts-admin/settings", requireSameOrigin, requireCsrf(options.sessions), (request, response) => {
    try {
      options.service.saveTsAdminSettings(readTsAdminSettingsInput(asRecord(request.body)));
      response.json({ ok: true, settings: options.service.getTsAdminSettings() });
    } catch (error: unknown) {
      sendAdminError(response, error);
    }
  });

  router.post("/ts-admin/overview", requireSameOrigin, requireCsrf(options.sessions), async (_request, response) => {
    try {
      response.json(await options.service.getTsAdminOverview());
    } catch (error: unknown) {
      sendAdminError(response, error);
    }
  });

  router.post("/ts-admin/action", requireSameOrigin, requireCsrf(options.sessions), async (request, response) => {
    try { response.json(await options.service.runTsAdminAction(request.body)); }
    catch (error: unknown) { sendAdminError(response, error); }
  });

  router.get("/skins", async (_request, response) => {
    response.json({
      skins: await options.skinRegistry?.list() ?? [],
      defaultSkinId: await options.skinRegistry?.getDefaultSkinId() ?? "builtin.light",
    });
  });

  router.get("/skin-store", async (_request, response) => {
    try { response.json(await skinStore.list()); }
    catch (error) { sendStoreError(response, error); }
  });

  router.post("/skin-store/refresh", requireSameOrigin, requireCsrf(options.sessions), async (_request, response) => {
    try { response.json(await skinStore.list(true)); }
    catch (error) { sendStoreError(response, error); }
  });

  router.post("/skin-store/install", requireSameOrigin, requireCsrf(options.sessions), async (request, response) => {
    try {
      if (!options.skinRegistry) throw new SkinRegistryError("Skin storage is unavailable.", "SKIN_STORAGE_UNAVAILABLE");
      const registry = options.skinRegistry;
      const skin = await mutateSkins(() => skinStore.install(registry, request.body));
      options.service.database.addAudit("ADMIN_SKIN_INSTALLED", { id: skin.id, version: skin.version, source: "github-store" });
      response.status(201).json({ ok: true, skin });
    } catch (error) { sendStoreError(response, error); }
  });

  router.put("/skins/default", requireSameOrigin, requireCsrf(options.sessions), async (request, response) => {
    try {
      if (!options.skinRegistry) throw new SkinRegistryError("Skin storage is unavailable.", "SKIN_STORAGE_UNAVAILABLE");
      const id = typeof asRecord(request.body).id === "string" ? (asRecord(request.body).id as string).trim() : "";
      const registry = options.skinRegistry;
      const settings = await mutateSkins(() => registry.setDefaultSkin(id));
      response.json({ ok: true, defaultSkinId: settings.defaultSkinId });
    } catch (error: unknown) {
      if (error instanceof SkinRegistryError) {
        response.status(error.code === "SKIN_DEFAULT_INVALID" ? 400 : 409).json({ ok: false, code: error.code, message: error.message });
        return;
      }
      sendAdminError(response, error);
    }
  });

  router.put("/skins/:id/enabled", requireSameOrigin, requireCsrf(options.sessions), async (request, response) => {
    try {
      const id = typeof request.params.id === "string" ? request.params.id : "";
      const body = asRecord(request.body);
      if (!options.skinRegistry || typeof body.enabled !== "boolean") throw new SkinRegistryError("A skin and boolean enabled value are required.", "SKIN_ENABLE_INVALID");
      const registry = options.skinRegistry, enabled = body.enabled;
      const skin = await mutateSkins(() => registry.setEnabled(id, enabled));
      options.service.database.addAudit(body.enabled ? "ADMIN_SKIN_ENABLED" : "ADMIN_SKIN_DISABLED", { id });
      response.json({ ok: true, skin, defaultSkinId: await options.skinRegistry.getDefaultSkinId() });
    } catch (error: unknown) {
      if (error instanceof SkinRegistryError) {
        const status = error.code === "SKIN_NOT_FOUND" ? 404 : error.code === "SKIN_ENABLE_INVALID" ? 400 : 409;
        response.status(status).json({ ok: false, code: error.code, message: error.message });
        return;
      }
      sendAdminError(response, error);
    }
  });

  router.put("/skins/:id", requireSameOriginBinary, requireCsrf(options.sessions), expressRaw({ type: "application/octet-stream", limit: "20mb" }), async (request, response) => {
    try {
      const id = typeof request.params.id === "string" ? request.params.id : "";
      if (!options.skinRegistry || !Buffer.isBuffer(request.body)) throw new SkinRegistryError("Skin storage is unavailable.", "SKIN_STORAGE_UNAVAILABLE");
      const registry = options.skinRegistry, bytes = request.body;
      const skin = await mutateSkins(() => registry.save(bytes, id));
      options.service.database.addAudit("ADMIN_SKIN_INSTALLED", { id: skin.id, version: skin.version });
      response.status(201).json({ ok: true, skin });
    } catch (error: unknown) {
      if (error instanceof SkinRegistryError) {
        const status = error.code === "SKIN_LIMIT" || error.code === "SKIN_STORAGE_LIMIT" || error.code === "SKIN_BUILTIN_PROTECTED" ? 409 : 400;
        response.status(status).json({ ok: false, code: error.code, message: error.message });
        return;
      }
      sendAdminError(response, error);
    }
  });

  router.delete("/skins/:id", requireSameOrigin, requireCsrf(options.sessions), async (request, response) => {
    const id = typeof request.params.id === "string" ? request.params.id : "";
    try {
      const registry = options.skinRegistry;
      if (!registry || !await mutateSkins(() => registry.remove(id))) {
        response.status(404).json({ ok: false, code: "SKIN_NOT_FOUND" });
        return;
      }
      options.service.database.addAudit("ADMIN_SKIN_REMOVED", { id });
      response.json({ ok: true });
    } catch (error: unknown) {
      if (error instanceof SkinRegistryError) {
        response.status(error.code === "SKIN_BUILTIN_PROTECTED" ? 409 : 400).json({ ok: false, code: error.code, message: error.message });
        return;
      }
      sendAdminError(response, error);
    }
  });

  router.get("/sessions", (_request, response) => {
    response.json({ sessions: options.getSessionSummaries?.() ?? [] });
  });

  router.post("/sessions/:id/terminate", requireSameOrigin, requireCsrf(options.sessions), async (request, response) => {
    const id = typeof request.params.id === "string" ? request.params.id : "";
    if (!options.terminateSession || !id || !(await options.terminateSession(id))) {
      response.status(404).json({ ok: false, code: "SESSION_NOT_FOUND" });
      return;
    }
    options.service.database.addAudit("ADMIN_SESSION_TERMINATED", { id });
    response.json({ ok: true });
  });

  router.get("/invites", (_request, response) => {
    response.json({ invites: options.service.listManagedInvites() });
  });

  router.post("/invites", requireSameOrigin, requireCsrf(options.sessions), (request, response) => {
    try {
      const body = asRecord(request.body);
      const created = options.service.createManagedInvite({
        channel: readOptionalString(body, "channel", 100),
        expiresInHours: readOptionalNumber(body, "expiresInHours", 1),
        maxUses: readOptionalNumber(body, "maxUses", 0),
      });
      response.status(201).json({ ok: true, ...created });
    } catch (error: unknown) {
      sendAdminError(response, error);
    }
  });

  router.post("/invites/:id/revoke", requireSameOrigin, requireCsrf(options.sessions), (request, response) => {
    try {
      const id = typeof request.params.id === "string" ? request.params.id : "";
      if (!id) throw new AdminInputError("INVALID_INVITE_ID", "Invite id is invalid");
      if (!options.service.revokeManagedInvite(id)) {
        response.status(404).json({ ok: false, code: "INVITE_NOT_FOUND" });
        return;
      }
      response.json({ ok: true });
    } catch (error: unknown) {
      sendAdminError(response, error);
    }
  });

  router.get("/audit", (request, response) => {
    response.json({ events: options.service.database.recentAudit(readLimit(request.query.limit, 50)) });
  });

  router.get("/logs", (request, response) => {
    const limit = readLimit(request.query.limit, 100);
    response.json({
      available: Boolean(options.logFile && existsSync(options.logFile)),
      entries: readRecentLogs(options.logFile, limit),
      sessions: readConnectionHistory(options.logFile, limit),
    });
  });

  router.get("/diagnostics", (_request, response) => {
    const overview = options.service.getOverview(
      options.getActiveSessions(),
      options.getPeakSessions(),
      options.startedAt,
    );
    response.json({
      generatedAt: new Date().toISOString(),
      gateway: {
        version: options.version ?? "0.1.0",
        uptimeSeconds: overview.gateway.uptimeSeconds,
        node: process.version,
        platform: process.platform,
        arch: process.arch,
      },
      sessions: {
        active: options.getActiveSessions(),
        peak: options.getPeakSessions(),
        created: options.getCreatedSessions?.() ?? 0,
        limit: 100,
      },
      teamSpeak: overview.teamSpeak,
      database: { schemaVersion: options.service.database.schemaVersion },
      logs: { available: Boolean(options.logFile && existsSync(options.logFile)) },
    });
  });

  router.get("/diagnostics/report", (_request, response) => {
    const overview = options.service.getOverview(
      options.getActiveSessions(),
      options.getPeakSessions(),
      options.startedAt,
    );
    const report = {
      generatedAt: new Date().toISOString(),
      gateway: {
        version: options.version ?? "0.1.0",
        uptimeSeconds: overview.gateway.uptimeSeconds,
        node: process.version,
        platform: process.platform,
        arch: process.arch,
      },
      sessions: {
        active: options.getActiveSessions(),
        peak: options.getPeakSessions(),
        created: options.getCreatedSessions?.() ?? 0,
        limit: 100,
      },
      teamSpeak: {
        status: overview.teamSpeak.status,
        lastTestAt: overview.teamSpeak.lastTestAt,
        latencyMs: overview.teamSpeak.latencyMs,
        lastError: overview.teamSpeak.lastError,
      },
      database: { schemaVersion: options.service.database.schemaVersion },
      audit: options.service.database.recentAudit(50),
    };
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.setHeader("Content-Disposition", `attachment; filename="webspeak-diagnostic-report.json"`);
    response.send(JSON.stringify(report, null, 2));
  });

  router.get("/backup", (_request, response) => {
    try {
      const backup = options.service.database.exportBackup();
      options.service.database.addAudit("ADMIN_BACKUP_EXPORTED");
      response.setHeader("Content-Type", "application/octet-stream");
      response.setHeader("Content-Disposition", `attachment; filename="webspeak-backup-${new Date().toISOString().slice(0, 10)}.db"`);
      response.send(backup);
    } catch {
      response.status(500).json({ ok: false, code: "BACKUP_FAILED" });
    }
  });

  router.get("/update", (_request, response) => {
    if (!options.updateService) {
      response.json({
        currentVersion: options.version ?? "0.0.0",
        deployment: {
          mode: "source",
          platform: process.platform,
          architecture: process.arch,
          applyAllowed: false,
          reasonCode: "UPDATE_UNAVAILABLE",
          upgradePath: "source",
        },
        task: null,
      });
      return;
    }
    response.json(options.updateService.getStatus());
  });

  router.post("/update/check", requireSameOrigin, requireCsrf(options.sessions), async (_request, response) => {
    if (!options.updateService) {
      response.status(503).json({ ok: false, code: "UPDATE_UNAVAILABLE" });
      return;
    }
    try {
      response.json(await options.updateService.checkForUpdates());
    } catch (error: unknown) {
      sendUpdateError(response, error);
    }
  });

  router.post("/update/apply", requireSameOrigin, requireCsrf(options.sessions), async (request, response) => {
    if (!options.updateService) {
      response.status(503).json({ ok: false, code: "UPDATE_UNAVAILABLE" });
      return;
    }
    if (!options.restartAfterUpdate) {
      response.status(503).json({ ok: false, code: "UPDATE_RESTART_UNAVAILABLE" });
      return;
    }
    try {
      const body = asRecord(request.body);
      const version = readString(body, "version", 32);
      const confirmVersion = readString(body, "confirmVersion", 32);
      if (version !== confirmVersion) throw new UpdateError("UPDATE_CONFIRMATION_REQUIRED", "The confirmation does not match the selected version.");
      const task = await options.updateService.applyUpdate(version, confirmVersion);
      options.service.database.addAudit("ADMIN_UPDATE_STARTED", { version });
      response.status(202).json({ ok: true, task });
      // Do not wait for the response to finish: a reverse proxy or a client
      // that disconnects early must not leave the restart runner waiting for
      // this process until its timeout expires.
      setTimeout(() => options.restartAfterUpdate?.(), 250).unref();
    } catch (error: unknown) {
      sendUpdateError(response, error);
    }
  });

  router.put("/server", requireSameOrigin, requireCsrf(options.sessions), (request, response) => {
    try {
      options.service.updateSettings(readSettingsInput(asRecord(request.body)));
      response.json({ ok: true, settings: options.service.getAdminSettings() });
    } catch (error: unknown) {
      sendAdminError(response, error);
    }
  });

  router.post("/server/test", requireSameOrigin, requireCsrf(options.sessions), async (request, response) => {
    const body = asRecord(request.body);
    const action = readPasswordAction(body.passwordAction);
    const password = action === "remove"
      ? ""
      : typeof body.serverPassword === "string"
        ? body.serverPassword.slice(0, 512)
        : options.service.getConnectionPolicy().serverPassword;
    await runProbe(options.service, response, readString(body, "target", 300), password, true);
  });

  router.post("/legacy-import/dismiss", requireSameOrigin, requireCsrf(options.sessions), (_request, response) => {
    options.service.dismissLegacyImportNotice();
    response.json({ ok: true });
  });

  router.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    sendAdminError(response, error);
  });

  return router;
}

function requireAdmin(sessions: AdminSessionStore, service: AdminService) {
  return (request: Request, response: Response, next: NextFunction): void => {
    if (!sessions.get(request)) {
      response.status(401).json({ ok: false, code: "AUTH_REQUIRED" });
      return;
    }
    if (service.isPasswordChangeRequired()) {
      response.status(403).json({ ok: false, code: "PASSWORD_CHANGE_REQUIRED" });
      return;
    }
    next();
  };
}

function requireCsrf(sessions: AdminSessionStore) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const session = sessions.get(request);
    const csrf = request.header("x-csrf-token");
    if (!session || !csrf || csrf !== session.csrfToken) {
      response.status(403).json({ ok: false, code: "CSRF_REJECTED" });
      return;
    }
    next();
  };
}

function requireSameOrigin(request: Request, response: Response, next: NextFunction): void {
  if (!request.is("application/json")) {
    response.status(415).json({ ok: false, code: "JSON_REQUIRED" });
    return;
  }
  const origin = request.header("origin");
  const host = request.header("host");
  try {
    if (!origin || !host || new URL(origin).host !== host) throw new Error("origin mismatch");
  } catch {
    response.status(403).json({ ok: false, code: "ORIGIN_REJECTED" });
    return;
  }
  next();
}

function requireSameOriginBinary(request: Request, response: Response, next: NextFunction): void {
  if (!request.is("application/octet-stream")) {
    response.status(415).json({ ok: false, code: "BINARY_REQUIRED" });
    return;
  }
  const origin = request.header("origin");
  const host = request.header("host");
  try {
    if (!origin || !host || new URL(origin).host !== host) throw new Error("origin mismatch");
  } catch {
    response.status(403).json({ ok: false, code: "ORIGIN_REJECTED" });
    return;
  }
  next();
}

async function runProbe(
  service: AdminService,
  response: Response,
  target: string,
  password: string,
  persistResult: boolean,
): Promise<void> {
  try {
    response.json(await service.testConnection(target, password, persistResult));
  } catch (error: unknown) {
    if (error instanceof TeamSpeakProbeError) {
      response.status(400).json({ ok: false, code: error.code });
      return;
    }
    sendAdminError(response, error);
  }
}

function readSettingsInput(body: Record<string, unknown>): AdminSettingsInput {
  const relayNodes = Array.isArray(body.relayNodes)
    ? body.relayNodes.map((value): RelayNodeInput => {
      const node = asRecord(value);
      return {
        id: typeof node.id === "string" ? node.id.slice(0, 110) : undefined,
        name: typeof node.name === "string" ? node.name.slice(0, 80) : "",
        target: typeof node.target === "string" ? node.target.slice(0, 300) : "",
        voiceEndpoint: typeof node.voiceEndpoint === "string" ? node.voiceEndpoint.slice(0, 300) : undefined,
        enabled: node.enabled === true,
        token: typeof node.token === "string" ? node.token.slice(0, 512) : undefined,
        tokenAction: readPasswordAction(node.tokenAction),
      };
    })
    : undefined;
  return {
    target: readString(body, "target", 300),
    serverPassword: typeof body.serverPassword === "string" ? body.serverPassword.slice(0, 512) : undefined,
    passwordAction: readPasswordAction(body.passwordAction),
    accessMode: body.accessMode === "open" ? "open" : body.accessMode === "fixed" ? "fixed" : body.accessMode as never,
    siteName: readString(body, "siteName", 80),
    welcomeText: readOptionalString(body, "welcomeText", 500),
    welcomeTextEn: typeof body.welcomeTextEn === "string" ? body.welcomeTextEn.slice(0, 500) : undefined,
    welcomeTextDe: typeof body.welcomeTextDe === "string" ? body.welcomeTextDe.slice(0, 500) : undefined,
    welcomeTextRu: typeof body.welcomeTextRu === "string" ? body.welcomeTextRu.slice(0, 500) : undefined,
    welcomeTextJa: typeof body.welcomeTextJa === "string" ? body.welcomeTextJa.slice(0, 500) : undefined,
    webRtcEnabled: body.webRtcEnabled === true,
    webRtcPublicHost: body.webRtcPublicHost as string | undefined,
    webRtcIpv6Enabled: body.webRtcIpv6Enabled as boolean | undefined,
    webRtcStunServer: body.webRtcStunServer as string | undefined,
    webRtcUdpStart: readOptionalInteger(body, "webRtcUdpStart"),
    webRtcUdpEnd: readOptionalInteger(body, "webRtcUdpEnd"),
    voiceProfile: body.voiceProfile as AdminSettingsInput["voiceProfile"],
    voiceTurnUrls: typeof body.voiceTurnUrls === "string" ? body.voiceTurnUrls.slice(0, 4096) : undefined,
    voiceTurnSecret: typeof body.voiceTurnSecret === "string" ? body.voiceTurnSecret.slice(0, 512) : undefined,
    voiceTurnSecretAction: readPasswordAction(body.voiceTurnSecretAction),
    voiceTurnTtlSeconds: readOptionalInteger(body, "voiceTurnTtlSeconds"),
    voiceOpusWs: typeof body.voiceOpusWs === "boolean" ? body.voiceOpusWs : undefined,
    voiceJitterMaxMs: readOptionalInteger(body, "voiceJitterMaxMs"),
    voiceDownlinkFrameMs: body.voiceDownlinkFrameMs === 20 || body.voiceDownlinkFrameMs === 40 ? body.voiceDownlinkFrameMs : undefined,
    voiceIngressMode: body.voiceIngressMode === undefined ? undefined : body.voiceIngressMode as AdminSettingsInput["voiceIngressMode"],
    voiceAssumeCloudflare: typeof body.voiceAssumeCloudflare === "boolean" ? body.voiceAssumeCloudflare : undefined,
    voiceAutoRelayRetry: typeof body.voiceAutoRelayRetry === "boolean" ? body.voiceAutoRelayRetry : undefined,
    relaySettingsAction: readRelaySettingsAction(body.relaySettingsAction),
    relayEnabled: body.relayEnabled === true,
    relayName: typeof body.relayName === "string" ? body.relayName.slice(0, 80) : undefined,
    relayTarget: typeof body.relayTarget === "string" ? body.relayTarget.slice(0, 300) : undefined,
    relayToken: typeof body.relayToken === "string" ? body.relayToken.slice(0, 512) : undefined,
    relayTokenAction: readPasswordAction(body.relayTokenAction),
    relayNodes,
  };
}

function readTsAdminSettingsInput(body: Record<string, unknown>): TsAdminSettingsInput {
  if (typeof body.enabled !== "boolean") throw new AdminInputError("INVALID_TS_ADMIN_SETTINGS", "Expected enabled flag");
  if (body.transport !== undefined && !["web", "ssh", "tcp"].includes(String(body.transport))) throw new AdminInputError("INVALID_TS_ADMIN_SETTINGS", "Invalid transport");
  for (const key of ["apiKeyAction", "passwordAction"]) {
    if (body[key] !== undefined && !["keep", "replace", "remove"].includes(String(body[key]))) throw new AdminInputError("INVALID_TS_ADMIN_SETTINGS", "Invalid credential action");
  }
  return {
    enabled: body.enabled === true,
    transport: body.transport as TsAdminSettingsInput["transport"],
    queryHost: body.queryHost === undefined ? undefined : readString(body, "queryHost", 253),
    webQueryUrl: body.webQueryUrl === undefined ? undefined : readString(body, "webQueryUrl", 2048),
    apiKey: body.apiKey === undefined ? undefined : readString(body, "apiKey", 4096),
    apiKeyAction: readPasswordAction(body.apiKeyAction),
    serverId: body.serverId === undefined ? undefined : readOptionalNumber(body, "serverId", 0),
    queryPort: readOptionalNumber(body, "queryPort", 10022),
    username: readOptionalString(body, "username", 128),
    password: readOptionalString(body, "password", 1024),
    passwordAction: readPasswordAction(body.passwordAction),
    hostKeyFingerprint: readOptionalString(body, "hostKeyFingerprint", 128),
  };
}

function readRelaySettingsAction(value: unknown): "keep" | "replace" | "remove" {
  return value === "replace" || value === "remove" ? value : "keep";
}

function readPasswordAction(value: unknown): "keep" | "replace" | "remove" {
  return value === "replace" || value === "remove" ? value : "keep";
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new AdminInputError("INVALID_REQUEST", "Request body is invalid");
  return value as Record<string, unknown>;
}

function readString(body: Record<string, unknown>, key: string, max: number): string {
  if (typeof body[key] !== "string" || body[key].length > max) throw new AdminInputError("INVALID_REQUEST", `${key} is invalid`);
  return body[key];
}

function readOptionalInteger(body: Record<string, unknown>, key: string): number | undefined {
  if (body[key] === undefined) return undefined;
  if (typeof body[key] !== "number" || !Number.isSafeInteger(body[key])) {
    throw new AdminInputError("INVALID_REQUEST", `${key} is invalid`);
  }
  return body[key];
}

function readOptionalString(body: Record<string, unknown>, key: string, max: number): string {
  return typeof body[key] === "string" ? body[key].slice(0, max) : "";
}

function readOptionalNumber(body: Record<string, unknown>, key: string, fallback: number): number {
  return body[key] === undefined ? fallback : typeof body[key] === "number" ? body[key] : Number.NaN;
}

function readLimit(value: unknown, fallback: number): number {
  const limit = typeof value === "string" ? Number(value) : fallback;
  return Number.isFinite(limit) ? Math.max(1, Math.min(200, Math.floor(limit))) : fallback;
}

interface AdminLogEntry {
  timestamp: string | null;
  level: string;
  message: string;
  context: Record<string, string | number | boolean>;
}

function readRecentLogs(logFile: string | undefined, limit: number): AdminLogEntry[] {
  if (!logFile) return [];
  try {
    const lines = readFileSync(logFile, "utf8").split(/\r?\n/).filter(Boolean).slice(-limit);
    return lines.map((line) => {
      try {
        const raw = JSON.parse(line) as Record<string, unknown>;
        const context: Record<string, string | number | boolean> = {};
        for (const key of ["component", "entryId", "code", "reason", "attempt", "target", "nickname", "clientIp", "relayName", "relayTarget", "channel", "reconnect", "port"]) {
          const value = raw[key];
          if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") context[key] = value;
        }
        return {
          timestamp: typeof raw.time === "string" ? raw.time : null,
          level: logLevelName(raw.level),
          message: typeof raw.msg === "string" ? raw.msg : "",
          context,
        };
      } catch {
        return { timestamp: null, level: "INFO", message: line.slice(0, 1000), context: {} };
      }
    });
  } catch {
    return [];
  }
}

interface StructuredLogEntry {
  timestamp: string | null;
  message: string;
  raw: Record<string, unknown>;
}

export function readConnectionHistory(logFile: string | undefined, limit: number): AdminConnectionRecord[] {
  if (!logFile) return [];
  const records = new Map<string, {
    id: string;
    nickname: string;
    clientIp: string;
    target: string;
    relayName: string;
    relayTarget: string;
    startedAt: string | null;
    connectedAt: string | null;
    disconnectedAt: string | null;
    durationSeconds: number | null;
    status: AdminConnectionRecord["status"];
    reason: string | null;
    failureDetail: string | null;
  }>();
  for (const log of readStructuredLogs(logFile)) {
    const entryId = typeof log.raw.entryId === "string" ? log.raw.entryId : "";
    if (!entryId || !log.timestamp) continue;
    const current = records.get(entryId) ?? {
      id: entryId,
      nickname: "",
      clientIp: "",
      target: "",
      relayName: "",
      relayTarget: "",
      startedAt: null,
      connectedAt: null,
      disconnectedAt: null,
      durationSeconds: null,
      status: "connecting" as const,
      reason: null,
      failureDetail: null,
    };
    const nickname = typeof log.raw.nickname === "string" ? log.raw.nickname : "";
    const clientIp = typeof log.raw.clientIp === "string" ? log.raw.clientIp : "";
    const target = typeof log.raw.target === "string" ? log.raw.target : "";
    const relayName = typeof log.raw.relayName === "string" ? log.raw.relayName : "";
    const relayTarget = typeof log.raw.relayTarget === "string" ? log.raw.relayTarget : "";
    if (nickname) current.nickname = nickname;
    if (clientIp) current.clientIp = clientIp;
    if (target) current.target = target;
    if (relayName) current.relayName = relayName;
    if (relayTarget) current.relayTarget = relayTarget;
    if (typeof log.raw.failureDetail === "string" && log.raw.failureDetail) current.failureDetail = log.raw.failureDetail;
    if (log.message === "WebClient connecting") {
      current.startedAt ??= log.timestamp;
      current.status = "connecting";
    } else if (log.message === "TS connect failed") {
      current.reason = typeof log.raw.code === "string" ? log.raw.code : current.reason;
      current.status = "failed";
    } else if (log.message === "Web client connected to TeamSpeak") {
      current.startedAt ??= log.timestamp;
      current.connectedAt = log.timestamp;
      current.status = "active";
    } else if (log.message === "Client session torn down") {
      current.startedAt ??= log.timestamp;
      current.disconnectedAt = log.timestamp;
      current.durationSeconds = current.connectedAt && typeof log.raw.durationSeconds === "number"
        ? Math.max(0, Math.floor(log.raw.durationSeconds))
        : current.connectedAt
          ? Math.max(0, Math.floor((Date.parse(log.timestamp) - Date.parse(current.connectedAt)) / 1000))
          : null;
      current.status = current.connectedAt ? "disconnected" : "failed";
      // `reason` is also used for ordinary lifecycle teardown (for example
      // websocket-close when a user clicks Leave). Only preserve an explicit
      // TeamSpeak failure code here; otherwise a normal disconnect would be
      // rendered by the admin UI as the generic request-failed message.
      current.reason = typeof log.raw.failureCode === "string" && log.raw.failureCode
        ? log.raw.failureCode
        : current.reason;
    }
    records.set(entryId, current);
  }
  const now = Date.now();
  return [...records.values()]
    .filter((record): record is typeof record & { startedAt: string } => Boolean(record.startedAt))
    .map((record) => {
      const start = record.connectedAt ?? record.startedAt;
      const end = record.disconnectedAt ? Date.parse(record.disconnectedAt) : now;
      return {
        id: record.id,
        nickname: record.nickname || "—",
        clientIp: record.clientIp || "—",
        target: record.target || "—",
        relayName: record.relayName || null,
        relayTarget: record.relayTarget || null,
        startedAt: record.startedAt,
        connectedAt: record.connectedAt,
        disconnectedAt: record.disconnectedAt,
        durationSeconds: record.durationSeconds ?? (record.status === "active" || record.status === "connecting"
          ? Math.max(0, Math.floor((end - Date.parse(start)) / 1000))
          : null),
        status: record.status,
        // Older sessions may only contain a teardown record without a
        // structured failure code. Keep normal disconnects quiet, but make
        // an untraceable failed connection explicitly visible as the generic
        // request-failed message instead of implying a guessed cause.
        reason: record.reason ?? (record.status === "failed" ? "CONNECTION_FAILED" : null),
        failureDetail: record.failureDetail,
      };
    })
    .sort((left, right) => Date.parse(right.disconnectedAt ?? right.startedAt) - Date.parse(left.disconnectedAt ?? left.startedAt))
    .slice(0, limit);
}

function readStructuredLogs(logFile: string): StructuredLogEntry[] {
  const paths = [logFile, `${logFile}.1`, `${logFile}.2`, `${logFile}.3`].filter((value, index, all) => value && all.indexOf(value) === index);
  const entries: StructuredLogEntry[] = [];
  for (const path of paths) {
    if (!existsSync(path)) continue;
    try {
      for (const line of readFileSync(path, "utf8").split(/\r?\n/).filter(Boolean)) {
        try {
          const raw = JSON.parse(line) as Record<string, unknown>;
          entries.push({
            timestamp: typeof raw.time === "string" ? raw.time : null,
            message: typeof raw.msg === "string" ? raw.msg : "",
            raw,
          });
        } catch {
          // Non-JSON lines are still shown by the normal log viewer, but cannot
          // be associated with a user session safely.
        }
      }
    } catch {
      // A rotated file can disappear between existsSync and readFileSync.
    }
  }
  return entries.sort((left, right) => Date.parse(left.timestamp ?? "") - Date.parse(right.timestamp ?? ""));
}

function logLevelName(level: unknown): string {
  if (level === 10) return "DEBUG";
  if (level === 30) return "INFO";
  if (level === 40) return "WARN";
  if (level === 50) return "ERROR";
  if (level === 60) return "FATAL";
  return typeof level === "string" ? level.toUpperCase() : "INFO";
}

/** The file name is display-only; the store strips paths and control characters. */
function readSoundFilename(value: string | undefined): string {
  if (!value) return "";
  try { return decodeURIComponent(value).slice(0, 240); }
  catch { return ""; }
}

function sendChannelSoundError(response: Response, error: unknown): void {
  if (error instanceof ChannelSoundStoreError) {
    response.status(error.code === "SOUND_STORAGE_UNAVAILABLE" ? 503 : 400)
      .json({ ok: false, code: error.code, message: error.message });
    return;
  }
  sendAdminError(response, error);
}

function sendAdminError(response: Response, error: unknown): void {
  if (error instanceof AdminInputError) {
    response.status(error.code === "AUTH_REQUIRED" ? 401 : 400).json({ ok: false, code: error.code });
    return;
  }
  response.status(500).json({ ok: false, code: "INTERNAL_ERROR" });
}

function sendUpdateError(response: Response, error: unknown): void {
  if (error instanceof UpdateError) {
    response.status(error.statusCode).json({ ok: false, code: error.code, message: error.message });
    return;
  }
  if (error instanceof AdminInputError) {
    response.status(400).json({ ok: false, code: error.code });
    return;
  }
  response.status(500).json({ ok: false, code: "UPDATE_FAILED" });
}

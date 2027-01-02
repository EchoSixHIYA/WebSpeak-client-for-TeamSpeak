import { DEFAULT_SKIN_ID } from "../shared/skin-catalog.js";
import express from "express";
import { plainEntryHeaders } from "../shared/plain-entry.js";
import { acceptsOrigin, frontendCors, needsFirstPartyContext } from "./frontend-origin.js";
import { deploymentOrigin } from "../shared/deployment-origin.js";
import { createServer as createHttpsServer } from "node:https";
import { createServer as createHttpServer } from "node:http";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { VoiceBridge, createTrustedProxies, resolveClientIp, type VoiceBridgeOptions } from "./voice-bridge.js";
import type { Logger } from "../logger.js";
import type { TeamSpeakTarget } from "../domain/teamspeak-target.js";
import { formatTeamSpeakConnectionTarget, parseTeamSpeakConnectionTarget } from "../domain/teamspeak-connection-target.js";
import { resolveTeamSpeakTarget, TeamSpeakAliasLookupError } from "./teamspeak-alias.js";
import { createAdminRouter } from "../admin/admin-router.js";
import type { AdminService } from "../admin/admin-service.js";
import { AdminSessionStore } from "../admin/admin-session.js";
import { isSafeOpenTargetForPrefill, resolveSafeOpenTarget, TeamSpeakTargetResolutionError } from "../security/open-target-policy.js";
import { parseIdentity } from "@honeybbq/teamspeak/client";
import { JoinRateLimiter } from "./join-rate-limit.js";
import type { ConfiguredAccelerationRelay } from "./acceleration-relay.js";
import { parseDelegatedVoiceSession, createVoiceGatewayAuthHeaders, type DelegatedVoiceSession } from "./voice-gateway-auth.js";
import type { SkinRegistry } from "../admin/skin-registry.js";
import type { ChannelSoundStore } from "../admin/channel-sound-store.js";
import {
  CHANNEL_SOUND_SLOTS, channelSoundDefaultUrl, channelSoundSummary, isChannelSoundSlot,
  type ChannelSoundLanguage,
} from "../shared/channel-sounds.js";
import { resolveVisitorTotal } from "./visitor-count.js";
import type { PluginRegistry } from "../plugins/registry.js";
import { PluginRuntime } from "../plugins/runtime.js";
import { createPluginRuntimeRouter } from "../plugins/runtime-router.js";
import { parseHiddenHostParts } from "../shared/skin-chrome.js";
import type { UpdateService } from "../updater/update-service.js";

export interface WebServerOptions {
  port: number;
  version?: string;
  logFile?: string;
  staticDir?: string;
  frontendOrigin?: string;
  certDir?: string; // path to cert.pem + key.pem for HTTPS
  voiceBridgeOptions: VoiceBridgeOptions;
  adminService: AdminService;
  skinRegistry?: SkinRegistry;
  channelSoundStore?: ChannelSoundStore;
  pluginRegistry?: PluginRegistry;
  pluginRuntime?: { port?: number; host?: string; publicOrigin?: string; maxWorkers?: number };
  logger: Logger;
  nextVisitorNumber?: () => number;
  visitorCount?: () => number;
  updateService?: UpdateService;
  restartAfterUpdate?: () => void;
}

export interface WebServer {
  start(): Promise<void>;
  stop(): Promise<void>;
}

const VISITOR_NUMBER_COOKIE = "webspeak_visitor_number";

export function createWebServer(options: WebServerOptions): WebServer {
  const app = express();
  const frontendOrigin = deploymentOrigin(options.frontendOrigin);
  const logger = options.logger.child({ component: "web" });

  let server: ReturnType<typeof createHttpsServer> | ReturnType<typeof createHttpServer>;

  if (options.certDir) {
    const cert = readFileSync(path.join(options.certDir, "cert.pem"));
    const key = readFileSync(path.join(options.certDir, "key.pem"));
    server = createHttpsServer({ cert, key }, app);
    logger.info("HTTPS enabled");
  } else {
    server = createHttpServer(app);
  }

  if (frontendOrigin) app.use("/api", frontendCors(frontendOrigin));
  const json = express.json({ limit: "100kb" });
  app.use((request, response, next) => request.path.startsWith("/api/admin/plugins") ? next() : json(request, response, next));

  const voiceBridge = new VoiceBridge({ ...options.voiceBridgeOptions, createWorkspaceInvite: (credentials, minutes) => options.adminService.createWorkspaceInvite(credentials, minutes), pluginRuntimeEnabled: !!options.pluginRegistry }, logger);
  const pluginRuntime = options.pluginRegistry ? new PluginRuntime({ registry: options.pluginRegistry, participant: token => voiceBridge.resolvePluginParticipant(token), logger,
    ...options.pluginRuntime, ...(options.certDir ? { tls: { cert: readFileSync(path.join(options.certDir,"cert.pem")), key: readFileSync(path.join(options.certDir,"key.pem")) } } : {}) }) : undefined;
  app.use("/api/plugins", createPluginRuntimeRouter(pluginRuntime));
  const adminSessions = new AdminSessionStore();
  const joinRateLimiter = new JoinRateLimiter();
  const trustedProxies = createTrustedProxies(options.voiceBridgeOptions.trustedProxies);
  const clientIp = (request: express.Request) => resolveClientIp(request, trustedProxies);
  const startedAt = Date.now();

  const healthHandler: express.RequestHandler = (_request, response) => {
    response.json({ status: "ok", version: options.version ?? "0.1.0" });
  };
  app.get("/health", healthHandler);
  app.get("/api/health", healthHandler);

  app.get("/api/public-config", async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    const acceleration = resolveAccelerationOptions(options.voiceBridgeOptions.acceleration);
    const frontendVisitor = needsFirstPartyContext(request, frontendOrigin);
    let visitorNumber = frontendVisitor ? null : readVisitorNumberCookie(request.header("cookie"));
    // Cross-site requests cannot return the Lax cookie. Only allocate on a first visit.
    const assignVisitor = frontendVisitor ? request.query.visitor === "new" : visitorNumber === null;
    if (assignVisitor && options.nextVisitorNumber) {
      try {
        visitorNumber = options.nextVisitorNumber();
        if (!frontendVisitor) {
          response.setHeader(
            "Set-Cookie",
            `${VISITOR_NUMBER_COOKIE}=${visitorNumber}; Max-Age=31536000; Path=/; SameSite=Lax${options.certDir ? "; Secure" : ""}`,
          );
        }
      } catch (error: unknown) {
        logger.warn({ err: error instanceof Error ? error.message : String(error) }, "Visitor number could not be assigned");
      }
    }
    let visitorTotal = resolveVisitorTotal(visitorNumber, null);
    if (options.visitorCount) {
      try {
        visitorTotal = resolveVisitorTotal(visitorNumber, options.visitorCount());
      } catch (error: unknown) {
        logger.warn({ err: error instanceof Error ? error.message : String(error) }, "Visitor total could not be read");
      }
    } else if (visitorNumber !== null) {
      visitorTotal = visitorNumber;
    }
    const publicConfig = options.adminService.getPublicConfig();
    let target = typeof publicConfig.target === "string" ? publicConfig.target : "";
    let targetPrefillBlocked = false;
    if (publicConfig.accessMode === "open" && target.trim()) {
      try {
        targetPrefillBlocked = !await isSafeOpenTargetForPrefill(await resolveTeamSpeakTarget(target));
      } catch {
        targetPrefillBlocked = true;
      }
      if (targetPrefillBlocked) target = "";
    }
    response.json({
      ...publicConfig,
      target,
      targetPrefillBlocked,
      ...(frontendVisitor ? { visitorStorage: "frontend" } : {}),
      ...(visitorNumber === null ? {} : { visitorNumber }),
      ...(visitorTotal === null ? {} : { visitorTotal }),
      accelerationAvailable: acceleration.length > 0,
      accelerationRelays: acceleration.map((relay) => ({ id: relay.id, name: relay.name })),
      // Instance-level default for non-critical host decorations. Unknown or
      // protected names are ignored by the shared validator.
      hiddenHostParts: parseHiddenHostParts(process.env.WEBSPEAK_HOST_CHROME_HIDDEN_PARTS),
    });
  });

  app.get("/api/skins", async (_request, response) => {
    response.setHeader("Cache-Control", "no-cache");
    response.json({
      skins: await options.skinRegistry?.list() ?? [],
      defaultSkinId: await options.skinRegistry?.getDefaultSkinId() ?? DEFAULT_SKIN_ID,
    });
  });

  app.get("/api/skins/:id/package", async (request, response) => {
    const id = typeof request.params.id === "string" ? request.params.id : "";
    const archive = await options.skinRegistry?.readArchive(id);
    if (!archive) {
      response.status(404).json({ ok: false, code: "SKIN_NOT_FOUND" });
      return;
    }
    response.setHeader("Cache-Control", "no-cache");
    response.setHeader("Content-Type", "application/octet-stream");
    response.setHeader("Content-Disposition", `attachment; filename="${id}.wskin"`);
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.send(archive);
  });

  app.get("/api/skins/:id/preview", async (request, response) => {
    const id = typeof request.params.id === "string" ? request.params.id : "";
    const preview = await options.skinRegistry?.readPreview(id);
    if (!preview) {
      response.status(404).end();
      return;
    }
    response.setHeader("Cache-Control", "public, max-age=300");
    response.setHeader("Content-Type", preview.mimeType);
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.send(preview.bytes);
  });

  // All three URLs are published so a client follows the instance language
  // without having to know which bundled pack is active. Uploaded slots win.
  app.get("/api/channel-sounds", async (_request, response) => {
    response.setHeader("Cache-Control", "no-store");
    let defaultLanguage: ChannelSoundLanguage = "zh";
    let sounds: Record<string, { url: string }> = {};
    try {
      const stored = await options.channelSoundStore?.list() ?? [];
      if (options.channelSoundStore) defaultLanguage = await options.channelSoundStore.defaultLanguage();
      const bySlot = new Map(stored.map(sound => [sound.slot, sound]));
      sounds = Object.fromEntries(CHANNEL_SOUND_SLOTS.map(slot => {
        const sound = bySlot.get(slot) ?? { slot, custom: false as const };
        return [slot, { url: channelSoundSummary(sound, defaultLanguage).url }];
      }));
    } catch (error: unknown) {
      logger.warn({ err: error instanceof Error ? error.message : String(error) }, "Channel sound manifest could not be read");
      defaultLanguage = "zh";
      sounds = Object.fromEntries(CHANNEL_SOUND_SLOTS.map(slot => [slot, { url: channelSoundDefaultUrl("zh", slot) }]));
    }
    response.json({ defaultLanguage, sounds });
  });

  app.get("/api/channel-sounds/:slot", async (request, response) => {
    const slot = request.params.slot;
    if (!isChannelSoundSlot(slot)) {
      response.status(404).json({ ok: false, code: "SOUND_SLOT_INVALID" });
      return;
    }
    try {
      const sound = await options.channelSoundStore?.read(slot);
      if (!sound) {
        response.status(404).json({ ok: false, code: "SOUND_NOT_FOUND" });
        return;
      }
      response.setHeader("Content-Type", sound.mime);
      response.setHeader("Cache-Control", request.query.v === sound.version
        ? "public, max-age=31536000, immutable"
        : "no-cache");
      sendAudioBytes(request, response, sound.bytes);
    } catch (error: unknown) {
      logger.warn({ err: error instanceof Error ? error.message : String(error), slot }, "Channel sound could not be read");
      response.status(503).json({ ok: false, code: "SOUND_STORAGE_UNAVAILABLE" });
    }
  });

  app.post("/api/join-ticket", async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    if (!request.is("application/json") || !acceptsOrigin(request, frontendOrigin)) {
      response.status(403).json({ ok: false, code: "ORIGIN_REJECTED" });
      return;
    }
    if (!options.adminService.isInitialized()) {
      response.status(503).json({ ok: false, code: "NOT_INITIALIZED" });
      return;
    }
    if (!joinRateLimiter.allow(clientIp(request))) {
      response.status(429).json({ ok: false, code: "RATE_LIMITED" });
      return;
    }
    const body = isRecord(request.body) ? request.body : {};
    const nickname = typeof body.nickname === "string" ? body.nickname.trim().slice(0, 30) : "";
    const requestedChannel = typeof body.channel === "string" ? body.channel.trim().slice(0, 100) : "";
    const inviteToken = typeof body.invite === "string" ? body.invite.trim().slice(0, 128) : "";
    const requestedIdentity = typeof body.identity === "string" && body.identity.length <= 8192 ? body.identity : "";
    let identity: string | undefined;
    if (requestedIdentity) {
      try {
        parseIdentity(requestedIdentity);
        identity = requestedIdentity;
      } catch {
        // A stale/corrupt local identity must not block a normal ephemeral join.
      }
    }
    if (!nickname) {
      response.status(400).json({ ok: false, code: "INVALID_NICKNAME" });
      return;
    }

    const policy = options.adminService.getConnectionPolicy();
    const isWorkspaceInvite = /^wi_[A-Za-z0-9_-]{43}$/.test(inviteToken);
    let workspaceInvite = isWorkspaceInvite ? options.adminService.getWorkspaceInvite(inviteToken) : null;
    if (!workspaceInvite && isWorkspaceInvite) {
      const relays = resolveAccelerationOptions(options.voiceBridgeOptions.acceleration).filter(relay => relay.voiceEndpoint);
      const accesses = await Promise.all(relays.map(relay => resolveRemoteWorkspaceInvite(relay, inviteToken)));
      workspaceInvite = accesses.find(access => access !== null) ?? null;
    }
    const managedInvite = inviteToken && !isWorkspaceInvite ? options.adminService.getManagedInvite(inviteToken) : null;
    if (inviteToken && !managedInvite && !workspaceInvite) {
      response.status(400).json({ ok: false, code: "INVITE_INVALID" });
      return;
    }
    let targetText = workspaceInvite ? formatTeamSpeakConnectionTarget({ kind: "address", target: workspaceInvite.target }) : managedInvite?.target ?? policy.defaultTarget;
    let target: TeamSpeakTarget;
    let invitationTarget: TeamSpeakTarget;
    let serverPassword = workspaceInvite?.serverPassword ?? policy.serverPassword;
    const channel = workspaceInvite ? "" : requestedChannel || managedInvite?.channel || "";
    const requestedRelayId = typeof body.accelerationRelayId === "string" ? body.accelerationRelayId.trim().slice(0, 110) : "";
    const accelerationRequested = body.accelerated === true || Boolean(requestedRelayId);
    const acceleration = resolveAccelerationOptions(options.voiceBridgeOptions.acceleration);
    if (accelerationRequested && acceleration.length === 0) {
      response.status(400).json({ ok: false, code: "ACCELERATION_UNAVAILABLE" });
      return;
    }
    if (requestedRelayId && !acceleration.some((relay) => relay.id === requestedRelayId)) {
      response.status(400).json({ ok: false, code: "ACCELERATION_UNAVAILABLE" });
      return;
    }
    try {
      if (!managedInvite && !workspaceInvite) {
        if (policy.accessMode === "open" && typeof body.target === "string" && body.target.trim()) {
          targetText = formatTeamSpeakConnectionTarget(parseTeamSpeakConnectionTarget(body.target));
          const isDefault = targetText === policy.defaultTarget;
          if (!isDefault) serverPassword = typeof body.serverPassword === "string" ? body.serverPassword.slice(0, 512) : "";
          else if (typeof body.serverPassword === "string" && body.serverPassword.trim()) serverPassword = body.serverPassword.slice(0, 512);
        } else if (policy.accessMode === "fixed" && typeof body.serverPassword === "string" && body.serverPassword.trim()) {
          // The fixed target remains administrator-controlled, but a user may
          // retry its server password after the gateway reports that one is
          // required. The target itself is never taken from this request.
          serverPassword = body.serverPassword.slice(0, 512);
        }
      }
      target = await resolveTeamSpeakTarget(targetText);
      invitationTarget = { ...target };
      // Open-mode defaults are user targets too; validate the resolved address
      // and pass that exact IP to the voice connection to prevent DNS rebinding.
      if (!managedInvite && policy.accessMode === "open") target = await resolveSafeOpenTarget(target);
    } catch (error) {
      response.status(400).json({ ok: false, code: error instanceof TeamSpeakAliasLookupError || error instanceof TeamSpeakTargetResolutionError ? "HOST_NOT_FOUND" : "TARGET_NOT_ALLOWED" });
      return;
    }

    if (managedInvite) {
      const consumedInvite = options.adminService.consumeManagedInvite(inviteToken);
      if (!consumedInvite) {
        response.status(400).json({ ok: false, code: "INVITE_INVALID" });
        return;
      }
      serverPassword = consumedInvite.serverPassword;
    }

    const sessionPayload: DelegatedVoiceSession = {
      target,
      invitationTarget,
      serverPassword,
      nickname,
      ...(channel ? { channel } : {}),
      ...(workspaceInvite ? { channelId: workspaceInvite.channelId, channelPassword: workspaceInvite.channelPassword, inviteExpiresAt: workspaceInvite.expiresAt } : {}),
      ...(identity ? { identity, rememberIdentity: true } : body.rememberIdentity === true ? { rememberIdentity: true } : {}),
    };
    const selectedRelay = accelerationRequested
      ? requestedRelayId ? acceleration.find((relay) => relay.id === requestedRelayId) : acceleration[0]
      : undefined;
    if (selectedRelay?.voiceEndpoint) {
      try {
        const ticket = await createRemoteVoiceTicket(selectedRelay, sessionPayload);
        response.status(201).json({ ok: true, ticket, voiceEndpoint: selectedRelay.voiceEndpoint });
        return;
      } catch (error: unknown) {
        logger.warn({ relayId: selectedRelay.id, err: error instanceof Error ? error.message : String(error) }, "Relay voice gateway ticket request failed; using legacy UDP acceleration");
      }
    }

    const ticket = options.voiceBridgeOptions.joinTickets.create({
      ...sessionPayload,
      ...(accelerationRequested && selectedRelay ? { accelerated: true, accelerationRelayId: selectedRelay.id } : {}),
    });
    response.status(201).json({ ok: true, ticket });
  });

  app.use("/api/admin", createAdminRouter({
    service: options.adminService,
    sessions: adminSessions,
    frontendOrigin,
    logger,
    getActiveSessions: () => voiceBridge.getActiveCount(),
    getPeakSessions: () => voiceBridge.getPeakCount(),
    getCreatedSessions: () => voiceBridge.getCreatedCount(),
    getSessionSummaries: () => voiceBridge.getSessionSummaries(),
    terminateSession: (id) => voiceBridge.terminateSession(id),
    skinRegistry: options.skinRegistry,
    channelSoundStore: options.channelSoundStore,
    pluginRegistry: options.pluginRegistry,
    pluginRuntime,
    updateService: options.updateService,
    restartAfterUpdate: options.restartAfterUpdate,
    version: options.version,
    logFile: options.logFile,
    startedAt,
    clientIp,
  }));

  // Serve static frontend
  if (options.staticDir) {
    // Give public HTML a paint hint before the asynchronous catalog arrives.
    // No theme content or client preferences are served by this route.
    const registry = options.skinRegistry;
    if (registry) {
      const index = path.join(options.staticDir, "index.html");
      app.get(["/", "/join", "/demo"], async (_req, res, next) => {
        try {
          const [html, id] = await Promise.all([readFile(index, "utf8"), registry.getDefaultSkinId()]);
          if (!/^[a-z0-9.-]{1,128}$/.test(id)) return next();
          res.set("Cache-Control", "no-cache").type("html").send(html.replace(
            'name="webspeak-default-skin" content=""', `name="webspeak-default-skin" content="${id}"`,
          ));
        } catch { next(); }
      });
    }
    const plainEntry = path.resolve(options.staticDir, "lite/plain/index.html");
    app.use(express.static(options.staticDir, {
      setHeaders(res, file) {
        if (file === plainEntry) {
          for (const [key, value] of Object.entries(plainEntryHeaders)) res.setHeader(key, value);
        }
      },
    }));
    app.get(/^(?!\/api|\/ws)/, (_req, res) => {
      res.sendFile(path.join(options.staticDir!, "index.html"));
    });
  }

  voiceBridge.attach(server);

  return {
    async start(): Promise<void> {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(options.port, () => { server.off("error", reject); logger.info({ port: options.port }, "Web server started"); resolve(); });
      });
      if (pluginRuntime) {
        try { await pluginRuntime.start(); }
        catch { logger.warn({code:"PLUGIN_RUNTIME_UNAVAILABLE"},"Plugin application origin could not start; voice and administration remain available"); }
      }
    },
    async stop(): Promise<void> {
      await pluginRuntime?.close();
      await voiceBridge.shutdown();
      adminSessions.clear();
      return new Promise((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

function resolveAccelerationOptions(
  configured: ConfiguredAccelerationRelay[] | (() => ConfiguredAccelerationRelay[]) | undefined,
): ConfiguredAccelerationRelay[] {
  const value = typeof configured === "function" ? configured() : configured;
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

async function resolveRemoteWorkspaceInvite(relay: ConfiguredAccelerationRelay, token: string): Promise<import("./workspace-invites.js").WorkspaceInviteAccess | null> {
  const body = { token, purpose: "workspace-invite" };
  try {
    const response = await fetch(new URL("/api/relay/workspace-invite", relay.voiceEndpoint), {
      method: "POST", headers: { "content-type": "application/json", ...createVoiceGatewayAuthHeaders(relay.token, body) },
      body: JSON.stringify(body), signal: AbortSignal.timeout(4000), cache: "no-store", redirect: "error",
    });
    if (!response.ok) return null;
    const result: unknown = await response.json();
    if (!isRecord(result) || result.ok !== true || !isRecord(result.access)) return null;
    const value = result.access;
    const session = parseDelegatedVoiceSession({ ...value, nickname: "Invite validation", inviteExpiresAt: value.expiresAt });
    if (!session?.channelId || session.channelPassword === undefined || typeof value.expiresAt !== "number") return null;
    return { target: session.target, serverPassword: session.serverPassword, channelId: session.channelId, channelPassword: session.channelPassword, expiresAt: value.expiresAt };
  } catch { return null; }
}

async function createRemoteVoiceTicket(relay: ConfiguredAccelerationRelay, payload: DelegatedVoiceSession): Promise<string> {
  const endpoint = new URL("/api/relay/voice-ticket", relay.voiceEndpoint);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...createVoiceGatewayAuthHeaders(relay.token, payload),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Relay voice gateway returned HTTP ${response.status}`);
  const result: unknown = await response.json().catch(() => null);
  if (!isRecord(result) || result.ok !== true || typeof result.ticket !== "string" || result.ticket.length < 16) {
    throw new Error("Relay voice gateway returned an invalid ticket");
  }
  return result.ticket;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readVisitorNumberCookie(header: string | undefined): number | null {
  if (!header) return null;
  for (const entry of header.split(";")) {
    const separator = entry.indexOf("=");
    if (separator < 0) continue;
    const name = entry.slice(0, separator).trim();
    if (name !== VISITOR_NUMBER_COOKIE) continue;
    const rawValue = entry.slice(separator + 1).trim();
    const number = Number.parseInt(rawValue, 10);
    return Number.isSafeInteger(number) && number > 0 ? number : null;
  }
  return null;
}

/** Small audio files are served whole unless the player asks for one byte range. */
function sendAudioBytes(request: express.Request, response: express.Response, bytes: Buffer): void {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Accept-Ranges", "bytes");
  const range = request.header("range")?.trim();
  if (!range) {
    response.setHeader("Content-Length", String(bytes.length));
    response.send(bytes);
    return;
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) {
    response.status(416).setHeader("Content-Range", `bytes */${bytes.length}`).end();
    return;
  }
  let start: number;
  let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) {
      response.status(416).setHeader("Content-Range", `bytes */${bytes.length}`).end();
      return;
    }
    start = Math.max(0, bytes.length - suffix);
    end = bytes.length - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : bytes.length - 1;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= bytes.length || end < start) {
    response.status(416).setHeader("Content-Range", `bytes */${bytes.length}`).end();
    return;
  }
  end = Math.min(end, bytes.length - 1);
  response.status(206);
  response.setHeader("Content-Range", `bytes ${start}-${end}/${bytes.length}`);
  response.setHeader("Content-Length", String(end - start + 1));
  response.end(bytes.subarray(start, end + 1));
}

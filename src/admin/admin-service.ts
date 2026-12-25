import { WorkspaceInvites, type WorkspaceInviteCredentials } from "../server/workspace-invites.js";
import type { AdminSettingsInput, RelayNodeInput, ManagedInviteInput, TsAdminSettingsInput } from "../shared/admin-inputs.js";
export type { AdminSettingsInput, RelayNodeInput, ManagedInviteInput, TsAdminSettingsInput } from "../shared/admin-inputs.js";
import type { AdminOverview, AdminSettings } from "../shared/admin-responses.js";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { isIP } from "node:net";
import type { Logger } from "../logger.js";
import { loadConfig } from "../config.js";
import { DEFAULT_TEAM_SPEAK_PORT, formatTeamSpeakTarget, isTeamSpeakDnsHost, parseTeamSpeakTarget, type TeamSpeakTarget } from "../domain/teamspeak-target.js";
import { formatTeamSpeakConnectionTarget, parseTeamSpeakConnectionTarget, type TeamSpeakConnectionTarget } from "../domain/teamspeak-connection-target.js";
import { resolveTeamSpeakTarget, TeamSpeakAliasLookupError } from "../server/teamspeak-alias.js";
import { type AccessMode, type ManagedInviteRecord, type PersistedRelayNode, type SettingsUpdate, WebSpeakDatabase } from "../persistence/database.js";
import { hashAdminPassword, validateAdminPassword, verifyAdminPassword } from "../security/admin-password.js";
import { decryptSecret, encryptSecret } from "../security/secret-crypto.js";
import { probeTeamSpeak, TeamSpeakProbeError } from "../server/teamspeak-probe.js";
import { resolveTeamSpeakSrv } from "../server/teamspeak-resolver.js";
import { pingTeamSpeakHost } from "../server/network-probe.js";
import { normalizeVoiceMediaHost, normalizeVoiceStunServer, normalizeVoiceTurnRestUrls, VOICE_JITTER_MAX_MS, VOICE_JITTER_MIN_MS, VOICE_TURN_MIN_SECRET_LENGTH, VOICE_TURN_TTL_DEFAULT_SECONDS, VOICE_TURN_TTL_MAX_SECONDS, VOICE_TURN_TTL_MIN_SECONDS } from "../shared/voice-ice.js";
import type { WebRtcAudioOptions } from "../server/webrtc-audio.js";
import { DEFAULT_VOICE_ICE_CONFIG, type VoiceIceConfig } from "../server/voice-ice-config.js";
import { isVoiceProfileSetting } from "../shared/voice-profile.js";
import { ingressModeToAssumeCloudflare, isVoiceIngressMode, legacyAssumeCloudflareToIngressMode, type VoiceIngressMode } from "../shared/voice-ingress.js";
import { DEFAULT_ACCELERATION_RELAY_PORT, type ConfiguredAccelerationRelay } from "../server/acceleration-relay.js";
import { DEFAULT_WEBRTC_UDP_PORT_RANGE, WEBRTC_UDP_PORT_MAX, WEBRTC_UDP_PORT_MIN } from "../server/webrtc-config.js";
import { DEFAULT_WELCOME_TEXTS, resolveWelcomeTexts } from "../site-copy.js";
import { TsAdminService, type TsAdminQueryClientFactory } from "./ts-admin-service.js";
import { AdminInputError } from "./admin-errors.js";
export { AdminInputError } from "./admin-errors.js";

export interface ConnectionPolicy {
  defaultTarget: string;
  serverPassword: string;
  accessMode: AccessMode;
}

export interface ManagedInviteView {
  id: string;
  target: string;
  channel: string;
  expiresAt: string;
  maxUses: number;
  useCount: number;
  createdAt: string;
  revokedAt: string | null;
  status: "active" | "expired" | "exhausted" | "revoked";
}

type ProbeFunction = typeof probeTeamSpeak;
const VOICE_TURN_SECRET_PURPOSE = "webspeak:voice-turn-rest-secret:v1";

export class AdminService {
  private readonly tsAdmin: TsAdminService;
  private revision = 0;
  get credentialRevision(): number { return this.revision; }
  constructor(
    readonly database: WebSpeakDatabase,
    private readonly masterSecret: Buffer,
    private readonly logger: Logger,
    private readonly legacyConfigPath: string,
    private readonly probe: ProbeFunction = probeTeamSpeak,
    private readonly version = "0.1.0",
    tsAdminClientFactory?: TsAdminQueryClientFactory,
    /** Environment baseline; console values override it without requiring a restart. */
    private readonly voiceIceDefaults: VoiceIceConfig = DEFAULT_VOICE_ICE_CONFIG,
  ) {
    this.tsAdmin = new TsAdminService(database, masterSecret, logger, () => {
      const settings = database.getSettings();
      return { mode: settings.accessMode, target: settingsTarget(settings) };
    }, tsAdminClientFactory);
  }

  async initialize(): Promise<void> {
    this.importLegacyConfigOnce();
    if (!this.database.hasAdmin()) {
      const credential = await hashAdminPassword("admin", { username: "admin", mustChangePassword: true, allowWeakPassword: true });
      this.database.initializeAdmin(credential, this.toSettingsUpdate(this.database.getSettings()));
      this.logger.warn("Default admin account created. Change the password on first login.");
    }
  }

  isInitialized(): boolean {
    return this.database.hasAdmin();
  }

  async verifyPassword(username: string, password: string): Promise<boolean> {
    const revision = this.revision;
    const credential = this.database.getAdminCredential();
    return credential?.username === username && await verifyAdminPassword(password, credential) && revision === this.revision;
  }

  isPasswordChangeRequired(): boolean {
    return this.database.getAdminCredential()?.mustChangePassword === true;
  }

  async changePassword(password: string): Promise<void> {
    const revision = this.revision;
    const credential = this.database.getAdminCredential();
    if (!credential) throw new AdminInputError("NOT_INITIALIZED", "The administrator account is not initialized");
    const passwordError = validateAdminPassword(password);
    if (passwordError) throw new AdminInputError("INVALID_ADMIN_PASSWORD", passwordError);
    const replacement = await hashAdminPassword(password, { username: credential.username, mustChangePassword: false });
    if (revision !== this.revision) throw new AdminInputError("AUTH_REQUIRED", "Administrator credentials changed during the request");
    this.database.updateAdminCredential(replacement);
    this.revision++;
    this.database.addAudit("ADMIN_PASSWORD_CHANGED");
  }

  getPublicConfig(): Record<string, unknown> {
    const settings = this.database.getSettings();
    const welcomeTexts = resolveWelcomeTexts({
      zh: settings.welcomeText,
      en: settings.welcomeTextEn,
      de: settings.welcomeTextDe,
      ru: settings.welcomeTextRu,
      ja: settings.welcomeTextJa,
    });
    return {
      version: this.version,
      initialized: this.isInitialized(),
      siteName: settings.siteName,
      // Keep the old fields for older clients, but return the complete,
      // already-fallback-resolved map for current clients.
      welcomeText: welcomeTexts.zh,
      welcomeTextEn: welcomeTexts.en,
      welcomeTexts,
      accessMode: settings.accessMode,
      target: settingsTarget(settings),
    };
  }

  getAdminSettings(): AdminSettings {
    const settings = this.database.getSettings();
    const turn = this.resolveVoiceTurnSettings(settings);
    const voiceIngressMode = this.effectiveVoiceIngressMode(settings);
    return {
      target: settingsTarget(settings),
      hasPassword: Boolean(settings.tsPasswordEncrypted),
      accessMode: settings.accessMode,
      siteName: settings.siteName,
      welcomeText: settings.welcomeText,
      welcomeTextEn: settings.welcomeTextEn,
      welcomeTextDe: settings.welcomeTextDe,
      welcomeTextRu: settings.welcomeTextRu,
      welcomeTextJa: settings.welcomeTextJa,
      welcomeDefaults: DEFAULT_WELCOME_TEXTS,
      lastTestAt: settings.lastTestAt,
      lastTestLatencyMs: settings.lastTestLatencyMs,
      lastTestError: settings.lastTestError,
      webRtcEnabled: settings.webRtcEnabled,
      webRtcPublicHost: settings.webRtcPublicHost,
      webRtcIpv6Enabled: settings.webRtcIpv6Enabled,
      webRtcStunServer: settings.webRtcStunServer,
      webRtcUdpStart: settings.webRtcUdpStart,
      webRtcUdpEnd: settings.webRtcUdpEnd,
      voiceProfile: settings.voiceProfile ?? this.voiceIceDefaults.profile,
      voiceTurnUrls: turn.urls.join("\n"),
      hasVoiceTurnSecret: turn.secret.length > 0,
      voiceTurnTtlSeconds: turn.ttlSeconds,
      voiceOpusWs: settings.voiceOpusWs ?? this.voiceIceDefaults.opusWebSocket,
      voiceJitterMaxMs: settings.voiceJitterMaxMs ?? this.voiceIceDefaults.jitterMaxMs,
      voiceDownlinkFrameMs: settings.voiceDownlinkFrameMs ?? this.voiceIceDefaults.downlinkFrameMs,
      voiceIngressMode,
      voiceAssumeCloudflare: ingressModeToAssumeCloudflare(voiceIngressMode),
      voiceAutoRelayRetry: settings.voiceAutoRelayRetry ?? this.voiceIceDefaults.autoRelayRetry,
      relayConfigured: settings.relayConfigured,
      relayEnabled: settings.relayEnabled,
      relayName: settings.relayName,
      relayTarget: settings.relayHost ? formatRelayTarget(settings.relayHost, settings.relayPort) : "",
      hasRelayToken: Boolean(settings.relayTokenEncrypted),
      relayNodes: this.getRelayNodeViews(),
      internalPort: 3040,
      updatedAt: settings.updatedAt,
    };
  }

  getWebRtcAudioOptions(): WebRtcAudioOptions {
    const settings = this.database.getSettings();
    return {
      enabled: settings.webRtcEnabled,
      publicHost: settings.webRtcPublicHost,
      ipv6Enabled: settings.webRtcIpv6Enabled,
      stunServer: settings.webRtcStunServer,
      udpPortRange: [settings.webRtcUdpStart, settings.webRtcUdpEnd],
    };
  }

  /** Resolve environment defaults plus console overrides for every new voice connection. */
  getVoiceIceConfig(): VoiceIceConfig {
    const settings = this.database.getSettings();
    const turn = this.resolveVoiceTurnSettings(settings);
    const voiceIngressMode = this.effectiveVoiceIngressMode(settings);
    const turnRest = turn.urls.length > 0 && turn.secret.length >= VOICE_TURN_MIN_SECRET_LENGTH
      ? { urls: turn.urls, secret: turn.secret, ttlSeconds: turn.ttlSeconds }
      : undefined;
    return {
      servers: [...this.voiceIceDefaults.servers],
      ...(turnRest ? { turnRest } : {}),
      transportPolicy: this.voiceIceDefaults.transportPolicy,
      gatewayTransportPolicy: this.voiceIceDefaults.gatewayTransportPolicy,
      profile: settings.voiceProfile ?? this.voiceIceDefaults.profile,
      opusWebSocket: settings.voiceOpusWs ?? this.voiceIceDefaults.opusWebSocket,
      jitterMaxMs: settings.voiceJitterMaxMs ?? this.voiceIceDefaults.jitterMaxMs,
      downlinkFrameMs: settings.voiceDownlinkFrameMs ?? this.voiceIceDefaults.downlinkFrameMs,
      ingressMode: voiceIngressMode,
      assumeCloudflare: ingressModeToAssumeCloudflare(voiceIngressMode),
      autoRelayRetry: settings.voiceAutoRelayRetry ?? this.voiceIceDefaults.autoRelayRetry,
    };
  }

  private effectiveVoiceIngressMode(settings: ReturnType<WebSpeakDatabase["getSettings"]>): VoiceIngressMode {
    if (settings.voiceIngressMode) return settings.voiceIngressMode;
    if (isVoiceIngressMode(this.voiceIceDefaults.ingressMode)) return this.voiceIceDefaults.ingressMode;
    return this.voiceIceDefaults.assumeCloudflare ? "cloudflare-tunnel" : "auto";
  }

  private resolveVoiceTurnSettings(settings: ReturnType<WebSpeakDatabase["getSettings"]>): { urls: string[]; secret: string; ttlSeconds: number } {
    const baseline = this.voiceIceDefaults.turnRest;
    const urls = settings.voiceTurnUrls === null
      ? baseline?.urls ?? []
      : normalizeVoiceTurnRestUrls(settings.voiceTurnUrls) ?? [];
    const ttlSeconds = settings.voiceTurnTtlSeconds ?? baseline?.ttlSeconds ?? VOICE_TURN_TTL_DEFAULT_SECONDS;
    let secret = "";
    if (settings.voiceTurnSecretEncrypted === null) {
      secret = baseline?.secret ?? "";
    } else if (settings.voiceTurnSecretEncrypted !== "") {
      try {
        secret = decryptSecret(settings.voiceTurnSecretEncrypted, this.masterSecret, VOICE_TURN_SECRET_PURPOSE);
      } catch (error: unknown) {
        this.logger.error({ err: error instanceof Error ? error.message : String(error) }, "Stored TURN shared secret could not be decrypted");
      }
    }
    return { urls, secret, ttlSeconds };
  }

  getAccelerationRelayOptions(): ConfiguredAccelerationRelay[] {
    const relays: ConfiguredAccelerationRelay[] = [];
    for (const node of this.database.listRelayNodes()) {
      if (!node.enabled || !node.host || !node.tokenEncrypted) continue;
      try {
        const token = decryptSecret(node.tokenEncrypted, this.masterSecret);
        relays.push({ id: node.id, name: node.name, relayHost: node.host, relayPort: node.port, token, voiceEndpoint: node.voiceEndpoint || defaultRelayVoiceEndpoint(node.host) });
      } catch (error: unknown) {
        this.logger.error({ err: error instanceof Error ? error.message : String(error), relayId: node.id }, "Stored acceleration relay token could not be decrypted");
      }
    }
    return relays;
  }

  getAccelerationRelayName(): string | undefined {
    return this.getAccelerationRelayOptions()[0]?.name;
  }

  updateSettings(input: AdminSettingsInput): void {
    const current = this.database.getSettings();
    const relayNodes = input.relayNodes === undefined ? undefined : this.normalizeRelayNodes(input.relayNodes);
    const settings = this.normalizeSettings(input, current, relayNodes);
    const targetChanged = current.tsHost !== settings.tsHost || current.tsPort !== settings.tsPort || current.tsTarget !== settings.tsTarget;
    this.database.updateSettings(settings);
    if (settings.accessMode === "open") {
      const tsAdmin = this.database.getTsAdminSettings();
      if (tsAdmin.enabled) this.database.updateTsAdminSettings({ ...tsAdmin, enabled: false });
    }
    if (relayNodes !== undefined) {
      this.database.replaceRelayNodes(relayNodes);
    } else if (input.relaySettingsAction && input.relaySettingsAction !== "keep") {
      this.database.replaceRelayNodes(this.legacyRelayNodesFromSettings(settings));
    }
    if (targetChanged) this.database.clearConnectionTest();
  }

  getConnectionPolicy(): ConnectionPolicy {
    const settings = this.database.getSettings();
    let serverPassword = "";
    try {
      serverPassword = decryptSecret(settings.tsPasswordEncrypted, this.masterSecret);
    } catch (error: unknown) {
      this.logger.error({ err: error instanceof Error ? error.message : String(error) }, "Stored TeamSpeak password could not be decrypted");
    }
    return {
      defaultTarget: settingsTarget(settings),
      serverPassword,
      accessMode: settings.accessMode,
    };
  }

  async testConnection(targetText: string, password: string, persistResult: boolean): Promise<{ ok: boolean; checkType: "network" | "protocol"; passwordVerified: boolean; latencyMs: number; serverName: string | null; requiresPassword: boolean; packetLossPercent?: number; attempts?: number; successfulAttempts?: number; errorCode?: string }> {
    let target: TeamSpeakTarget;
    try {
      parseTeamSpeakConnectionTarget(targetText);
    } catch {
      throw new AdminInputError("INVALID_TARGET", "TeamSpeak target is invalid");
    }
    try {
      target = await resolveTeamSpeakTarget(targetText);
      // The admin connection test must not create a temporary TeamSpeak
      // client: that client becomes visible in the target channel. Use the
      // WebSpeak host's ICMP route measurement instead. The injected probe is
      // retained for unit tests and explicit protocol-probe callers.
      if (this.probe === probeTeamSpeak) {
        const [advertised] = await resolveTeamSpeakSrv(target);
        const result = await pingTeamSpeakHost(advertised?.host ?? target.host, { attempts: 4 });
        const publicResult = {
          ok: result.ok,
          checkType: "network" as const,
          passwordVerified: false,
          latencyMs: result.latencyMs ?? 0,
          serverName: null,
          requiresPassword: false,
          packetLossPercent: result.packetLossPercent,
          attempts: result.attempts,
          successfulAttempts: result.successfulAttempts,
          ...(result.errorCode ? { errorCode: result.errorCode } : {}),
        };
        if (persistResult) {
          this.database.recordConnectionTest({ protocol: null, latencyMs: result.latencyMs, error: result.ok ? null : (result.errorCode ?? "UNREACHABLE") });
          this.database.addAudit(result.ok ? "CONNECTION_TEST_SUCCEEDED" : "CONNECTION_TEST_FAILED", {
            latencyMs: result.latencyMs,
            packetLossPercent: result.packetLossPercent,
            ...(result.errorCode ? { code: result.errorCode } : {}),
          });
        }
        return publicResult;
      }
      const result = await this.probe(target, password, this.logger);
      if (persistResult) {
        this.database.recordConnectionTest({ protocol: result.protocol, latencyMs: result.latencyMs, error: null });
        this.database.addAudit("CONNECTION_TEST_SUCCEEDED", { protocol: result.protocol, latencyMs: result.latencyMs });
      }
      const { protocol: _protocol, ...publicResult } = result;
      return { ...publicResult, checkType: "protocol", passwordVerified: true };
    } catch (error: unknown) {
      const probeError = error instanceof TeamSpeakProbeError
        ? error
        : error instanceof TeamSpeakAliasLookupError
          ? new TeamSpeakProbeError("HOST_NOT_FOUND", "TeamSpeak server nickname could not be resolved", error)
          : new TeamSpeakProbeError("INTERNAL_ERROR", "Connection test failed", error);
      if (persistResult) {
        this.database.recordConnectionTest({ protocol: null, latencyMs: null, error: probeError.code });
        this.database.addAudit("CONNECTION_TEST_FAILED", { code: probeError.code });
      }
      throw probeError;
    }
  }

  getOverview(activeSessions: number, peakSessions: number, startedAt: number): AdminOverview {
    const settings = this.database.getSettings();
    return {
      gateway: {
        status: "running",
        version: this.version,
        uptimeSeconds: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
      },
      teamSpeak: {
        target: settingsTarget(settings),
        status: settings.lastTestError ? "unreachable" : settings.lastTestAt ? "reachable" : "unknown",
        lastTestAt: settings.lastTestAt,
        latencyMs: settings.lastTestLatencyMs,
        lastError: settings.lastTestError,
      },
      sessions: { active: activeSessions, peak: peakSessions, limit: 100 },
      recentEvents: this.database.recentAudit(),
      legacyConfigImported: this.database.getMeta("legacy_import_notice_pending") === "1",
    };
  }

  createWorkspaceInvite(credentials: WorkspaceInviteCredentials, expiresInMinutes: number, now = Date.now()) {
    return new WorkspaceInvites(this.database, this.masterSecret).create(credentials, expiresInMinutes, now);
  }

  getWorkspaceInvite(token: string, now = Date.now()) {
    return new WorkspaceInvites(this.database, this.masterSecret).get(token, now);
  }

  createManagedInvite(input: ManagedInviteInput): { invite: ManagedInviteView; token: string } {
    const channel = input.channel.trim();
    if (channel.length > 100) throw new AdminInputError("INVALID_INVITE_CHANNEL", "Invite channel cannot exceed 100 characters");
    if (!Number.isFinite(input.expiresInHours) || input.expiresInHours < 1 || input.expiresInHours > 720) {
      throw new AdminInputError("INVALID_INVITE_EXPIRY", "Invite expiry must be between 1 and 720 hours");
    }
    if (!Number.isInteger(input.maxUses) || input.maxUses < 0 || input.maxUses > 10000) {
      throw new AdminInputError("INVALID_INVITE_USES", "Invite max uses must be between 0 and 10000");
    }
    const settings = this.database.getSettings();
    const token = randomBytes(32).toString("base64url");
    const record = this.database.createManagedInvite({
      id: `invite-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`,
      tokenHash: hashInviteToken(token),
      targetHost: settings.tsHost,
      targetPort: settings.tsPort,
      targetText: settings.tsTarget,
      serverPasswordEncrypted: settings.tsPasswordEncrypted,
      channel,
      expiresAt: new Date(Date.now() + input.expiresInHours * 60 * 60 * 1000).toISOString(),
      maxUses: input.maxUses,
    });
    this.database.addAudit("INVITE_CREATED", { id: record.id, channel, maxUses: input.maxUses });
    return { invite: this.toInviteView(record), token };
  }

  listManagedInvites(): ManagedInviteView[] {
    return this.database.listManagedInvites().map((record) => this.toInviteView(record));
  }

  revokeManagedInvite(id: string): boolean {
    if (!/^invite-[a-z0-9-]+$/i.test(id) || id.length > 100) throw new AdminInputError("INVALID_INVITE_ID", "Invite id is invalid");
    const revoked = this.database.revokeManagedInvite(id);
    if (revoked) this.database.addAudit("INVITE_REVOKED", { id });
    return revoked;
  }

  getTsAdminSettings() { return this.tsAdmin.settings(); }
  saveTsAdminSettings(input: TsAdminSettingsInput): void { this.tsAdmin.save(input); }
  getTsAdminOverview() { return this.tsAdmin.overview(); }
  runTsAdminAction(input: unknown) { return this.tsAdmin.action(input); }

  getManagedInvite(token: string): { target: string; channel: string } | null {
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) return null;
    const record = this.database.getManagedInvite(hashInviteToken(token));
    if (!record) return null;
    return {
      target: record.targetText ?? legacyTarget(record.targetHost, record.targetPort),
      channel: record.channel,
    };
  }

  consumeManagedInvite(token: string): { target: string; serverPassword: string; channel: string } | null {
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) return null;
    const record = this.database.consumeManagedInvite(hashInviteToken(token));
    if (!record) return null;
    let serverPassword = "";
    try {
      serverPassword = decryptSecret(record.serverPasswordEncrypted, this.masterSecret);
    } catch (error: unknown) {
      this.logger.error({ err: error instanceof Error ? error.message : String(error), inviteId: record.id }, "Managed invite password could not be decrypted");
    }
    this.database.addAudit("INVITE_CONSUMED", { id: record.id });
    return { target: record.targetText ?? legacyTarget(record.targetHost, record.targetPort), serverPassword, channel: record.channel };
  }

  dismissLegacyImportNotice(): void {
    this.database.setMeta("legacy_import_notice_pending", "0");
  }

  private normalizeSettings(input: AdminSettingsInput, current: ReturnType<WebSpeakDatabase["getSettings"]>, relayNodes?: PersistedRelayNode[]): SettingsUpdate {
    let target: TeamSpeakConnectionTarget;
    try {
      target = parseTeamSpeakConnectionTarget(input.target);
    } catch {
      throw new AdminInputError("INVALID_TARGET", "TeamSpeak target is invalid");
    }
    const siteName = input.siteName.trim();
    const welcomeText = input.welcomeText.trim();
    const welcomeTextEn = typeof input.welcomeTextEn === "string" ? input.welcomeTextEn.trim() : current.welcomeTextEn;
    const welcomeTextDe = typeof input.welcomeTextDe === "string" ? input.welcomeTextDe.trim() : current.welcomeTextDe;
    const welcomeTextRu = typeof input.welcomeTextRu === "string" ? input.welcomeTextRu.trim() : current.welcomeTextRu;
    const welcomeTextJa = typeof input.welcomeTextJa === "string" ? input.welcomeTextJa.trim() : current.welcomeTextJa;
    if (!siteName || siteName.length > 80) throw new AdminInputError("INVALID_SITE_NAME", "Site name must contain 1 to 80 characters");
    if (welcomeText.length > 500) throw new AdminInputError("INVALID_WELCOME_TEXT", "Welcome text cannot exceed 500 characters");
    if (welcomeTextEn.length > 500) throw new AdminInputError("INVALID_WELCOME_TEXT_EN", "English welcome text cannot exceed 500 characters");
    if (welcomeTextDe.length > 500) throw new AdminInputError("INVALID_WELCOME_TEXT_DE", "German welcome text cannot exceed 500 characters");
    if (welcomeTextRu.length > 500) throw new AdminInputError("INVALID_WELCOME_TEXT_RU", "Russian welcome text cannot exceed 500 characters");
    if (welcomeTextJa.length > 500) throw new AdminInputError("INVALID_WELCOME_TEXT_JA", "Japanese welcome text cannot exceed 500 characters");
    if (input.accessMode !== "fixed" && input.accessMode !== "open") {
      throw new AdminInputError("INVALID_ACCESS_MODE", "Access mode is invalid");
    }
    if (typeof input.webRtcEnabled !== "boolean") {
      throw new AdminInputError("INVALID_WEBRTC_ENABLED", "WebRTC enabled value is invalid");
    }
    const webRtcPublicHost = normalizeVoiceMediaHost(input.webRtcPublicHost === undefined ? current.webRtcPublicHost : input.webRtcPublicHost);
    const webRtcStunServer = normalizeVoiceStunServer(input.webRtcStunServer === undefined ? current.webRtcStunServer : input.webRtcStunServer);
    const webRtcIpv6Enabled = input.webRtcIpv6Enabled === undefined ? current.webRtcIpv6Enabled : input.webRtcIpv6Enabled;
    if (webRtcPublicHost === null) throw new AdminInputError("INVALID_WEBRTC_PUBLIC_HOST", "Use an IP address or hostname without a scheme, path or port");
    if (webRtcStunServer === null) throw new AdminInputError("INVALID_WEBRTC_STUN_SERVER", "Use a UDP STUN URL: stun:host:port");
    if (typeof webRtcIpv6Enabled !== "boolean") throw new AdminInputError("INVALID_WEBRTC_IPV6", "WebRTC IPv6 value must be boolean");
    const webRtcUdpStart = input.webRtcUdpStart ?? current.webRtcUdpStart ?? DEFAULT_WEBRTC_UDP_PORT_RANGE[0];
    const webRtcUdpEnd = input.webRtcUdpEnd ?? current.webRtcUdpEnd ?? DEFAULT_WEBRTC_UDP_PORT_RANGE[1];
    if (!Number.isInteger(webRtcUdpStart) || webRtcUdpStart < WEBRTC_UDP_PORT_MIN || webRtcUdpStart > WEBRTC_UDP_PORT_MAX) {
      throw new AdminInputError("INVALID_WEBRTC_PORT_RANGE", "WebRTC UDP start port must be between 1024 and 65535");
    }
    if (!Number.isInteger(webRtcUdpEnd) || webRtcUdpEnd < WEBRTC_UDP_PORT_MIN || webRtcUdpEnd > WEBRTC_UDP_PORT_MAX) {
      throw new AdminInputError("INVALID_WEBRTC_PORT_RANGE", "WebRTC UDP end port must be between 1024 and 65535");
    }
    if (webRtcUdpStart > webRtcUdpEnd) {
      throw new AdminInputError("INVALID_WEBRTC_PORT_RANGE", "WebRTC UDP start port must not exceed the end port");
    }
    if (current.webRtcEnabled && (webRtcUdpStart !== current.webRtcUdpStart || webRtcUdpEnd !== current.webRtcUdpEnd)) {
      throw new AdminInputError("WEBRTC_PORT_LOCKED", "Disable WebRTC and save before changing its UDP port range");
    }

    const voiceProfile = input.voiceProfile === undefined ? current.voiceProfile : input.voiceProfile;
    if (voiceProfile !== null && !isVoiceProfileSetting(voiceProfile)) {
      throw new AdminInputError("INVALID_VOICE_PROFILE", "Voice profile must be auto, legacy or adaptive");
    }
    let voiceTurnUrls = current.voiceTurnUrls;
    let requestedTurnUrls = current.voiceTurnUrls === null
      ? this.voiceIceDefaults.turnRest?.urls ?? []
      : normalizeVoiceTurnRestUrls(current.voiceTurnUrls) ?? [];
    if (input.voiceTurnUrls !== undefined) {
      const normalized = normalizeVoiceTurnRestUrls(input.voiceTurnUrls);
      if (normalized === null) throw new AdminInputError("INVALID_VOICE_TURN_URLS", "Use one turn:/turns: URL per entry, at most eight");
      voiceTurnUrls = normalized.join("\n");
      requestedTurnUrls = normalized;
    }
    let voiceTurnSecretEncrypted = current.voiceTurnSecretEncrypted;
    const voiceTurnSecretAction = input.voiceTurnSecretAction ?? (input.voiceTurnSecret === undefined ? "keep" : "replace");
    if (voiceTurnSecretAction === "remove") {
      voiceTurnSecretEncrypted = "";
      voiceTurnUrls = "";
      requestedTurnUrls = [];
    }
    if (voiceTurnSecretAction === "replace") {
      const secret = input.voiceTurnSecret?.trim() ?? "";
      if (secret && secret.length < VOICE_TURN_MIN_SECRET_LENGTH) {
        throw new AdminInputError("INVALID_VOICE_TURN_SECRET", `The TURN shared secret must contain at least ${VOICE_TURN_MIN_SECRET_LENGTH} characters`);
      }
      voiceTurnSecretEncrypted = secret ? encryptSecret(secret, this.masterSecret, VOICE_TURN_SECRET_PURPOSE) : "";
    }
    const voiceTurnTtlSeconds = input.voiceTurnTtlSeconds === undefined ? current.voiceTurnTtlSeconds : input.voiceTurnTtlSeconds;
    if (voiceTurnTtlSeconds !== null && (!Number.isInteger(voiceTurnTtlSeconds) || voiceTurnTtlSeconds < VOICE_TURN_TTL_MIN_SECONDS || voiceTurnTtlSeconds > VOICE_TURN_TTL_MAX_SECONDS)) {
      throw new AdminInputError("INVALID_VOICE_TURN_TTL", `TURN credential lifetime must be between ${VOICE_TURN_TTL_MIN_SECONDS} and ${VOICE_TURN_TTL_MAX_SECONDS} seconds`);
    }
    const voiceOpusWs = input.voiceOpusWs === undefined ? current.voiceOpusWs : input.voiceOpusWs;
    if (voiceOpusWs !== null && typeof voiceOpusWs !== "boolean") {
      throw new AdminInputError("INVALID_VOICE_OPUS", "Opus over WebSocket must be a boolean");
    }
    const voiceJitterMaxMs = input.voiceJitterMaxMs === undefined ? current.voiceJitterMaxMs : input.voiceJitterMaxMs;
    if (voiceJitterMaxMs !== null && (!Number.isInteger(voiceJitterMaxMs) || voiceJitterMaxMs < VOICE_JITTER_MIN_MS || voiceJitterMaxMs > VOICE_JITTER_MAX_MS)) {
      throw new AdminInputError("INVALID_VOICE_JITTER_MAX", `Adaptive jitter limit must be between ${VOICE_JITTER_MIN_MS} and ${VOICE_JITTER_MAX_MS} ms`);
    }
    const voiceDownlinkFrameMs = input.voiceDownlinkFrameMs === undefined ? current.voiceDownlinkFrameMs : input.voiceDownlinkFrameMs;
    if (voiceDownlinkFrameMs !== null && voiceDownlinkFrameMs !== 20 && voiceDownlinkFrameMs !== 40) {
      throw new AdminInputError("INVALID_VOICE_FRAME_MS", "Compatibility frame must be 20 or 40 ms");
    }
    const hasVoiceIngressMode = input.voiceIngressMode !== undefined;
    const hasLegacyAssumeCloudflare = input.voiceAssumeCloudflare !== undefined;
    if (hasVoiceIngressMode && !isVoiceIngressMode(input.voiceIngressMode)) {
      throw new AdminInputError("INVALID_VOICE_INGRESS_MODE", "Voice ingress mode must be auto, direct-dns or cloudflare-tunnel");
    }
    if (hasLegacyAssumeCloudflare && input.voiceAssumeCloudflare !== null && typeof input.voiceAssumeCloudflare !== "boolean") {
      throw new AdminInputError("INVALID_VOICE_ASSUME_CLOUDFLARE", "Assume-Cloudflare must be a boolean");
    }
    const currentVoiceIngressMode = this.effectiveVoiceIngressMode(current);
    let voiceIngressMode: VoiceIngressMode | null;
    // A full GET/PUT round trip echoes false for both direct-dns and auto.
    // Only interpret a changed legacy flag when the new mode was left alone.
    const legacyChanged = hasLegacyAssumeCloudflare
      && input.voiceAssumeCloudflare !== ingressModeToAssumeCloudflare(currentVoiceIngressMode);
    if (hasVoiceIngressMode && (input.voiceIngressMode !== currentVoiceIngressMode || !legacyChanged)) {
      voiceIngressMode = input.voiceIngressMode!;
    } else if (hasLegacyAssumeCloudflare) {
      voiceIngressMode = input.voiceAssumeCloudflare === null
        ? null
        : legacyAssumeCloudflareToIngressMode(input.voiceAssumeCloudflare!);
    } else {
      voiceIngressMode = current.voiceIngressMode;
    }
    const voiceAssumeCloudflare = voiceIngressMode === null
      ? null
      : ingressModeToAssumeCloudflare(voiceIngressMode);
    const voiceAutoRelayRetry = input.voiceAutoRelayRetry === undefined ? current.voiceAutoRelayRetry : input.voiceAutoRelayRetry;
    if (voiceAutoRelayRetry !== null && typeof voiceAutoRelayRetry !== "boolean") {
      throw new AdminInputError("INVALID_VOICE_AUTO_RELAY_RETRY", "Automatic relay retry must be a boolean");
    }
    let turnSecret = "";
    if (voiceTurnSecretEncrypted === null) {
      turnSecret = this.voiceIceDefaults.turnRest?.secret ?? "";
    } else if (voiceTurnSecretEncrypted !== "") {
      try {
        turnSecret = decryptSecret(voiceTurnSecretEncrypted, this.masterSecret, VOICE_TURN_SECRET_PURPOSE);
      } catch {
        throw new AdminInputError("INVALID_VOICE_TURN_SECRET", "The stored TURN shared secret cannot be decrypted; enter it again");
      }
    }
    if (requestedTurnUrls.length > 0 && turnSecret.length < VOICE_TURN_MIN_SECRET_LENGTH) {
      throw new AdminInputError("INVALID_VOICE_TURN_SECRET", `Configure a TURN shared secret of at least ${VOICE_TURN_MIN_SECRET_LENGTH} characters for the TURN URLs`);
    }

    let encryptedPassword = current.tsPasswordEncrypted;
    const action = input.passwordAction ?? (input.serverPassword === undefined ? "keep" : "replace");
    if (action === "remove") encryptedPassword = null;
    if (action === "replace") encryptedPassword = input.serverPassword ? encryptSecret(input.serverPassword, this.masterSecret) : null;

    let relayConfigured = current.relayConfigured;
    let relayEnabled = current.relayEnabled;
    let relayName = current.relayName;
    let relayHost = current.relayHost;
    let relayPort = current.relayPort || DEFAULT_ACCELERATION_RELAY_PORT;
    let relayTokenEncrypted = current.relayTokenEncrypted;
    const relaySettingsAction = input.relaySettingsAction ?? "keep";
    if (relaySettingsAction === "remove") {
      relayConfigured = true;
      relayEnabled = false;
      relayName = "";
      relayHost = "";
      relayPort = DEFAULT_ACCELERATION_RELAY_PORT;
      relayTokenEncrypted = null;
    } else if (relaySettingsAction === "replace") {
      const relayTarget = (input.relayTarget ?? "").trim();
      relayEnabled = input.relayEnabled === true;
      relayName = (input.relayName ?? "").trim();
      if (relayName.length > 80) throw new AdminInputError("INVALID_RELAY_NAME", "Relay name must contain 80 characters or fewer");
      if (relayEnabled && !relayName) throw new AdminInputError("INVALID_RELAY_NAME", "Relay name is required when the relay is enabled");
      if (relayEnabled && !relayTarget) throw new AdminInputError("INVALID_RELAY_TARGET", "Relay target is required when the relay is enabled");
      if (relayTarget) {
        try {
          const relay = parseTeamSpeakTarget(relayTarget, DEFAULT_ACCELERATION_RELAY_PORT);
          relayHost = relay.host;
          relayPort = relay.port;
        } catch {
          throw new AdminInputError("INVALID_RELAY_TARGET", "Relay target is invalid");
        }
      } else {
        relayHost = "";
        relayPort = DEFAULT_ACCELERATION_RELAY_PORT;
      }
      const relayTokenAction = input.relayTokenAction ?? (input.relayToken === undefined ? "keep" : "replace");
      if (relayTokenAction === "remove") relayTokenEncrypted = null;
      if (relayTokenAction === "replace") relayTokenEncrypted = input.relayToken ? encryptSecret(input.relayToken, this.masterSecret) : null;
      if (relayEnabled && !relayTokenEncrypted) throw new AdminInputError("INVALID_RELAY_TOKEN", "Relay token is required when the relay is enabled");
      relayConfigured = true;
    }
    if (relayNodes) {
      const primary = relayNodes.find((node) => node.enabled) ?? relayNodes[0];
      relayConfigured = relayNodes.length > 0;
      relayEnabled = primary?.enabled === true;
      relayName = primary?.name ?? "";
      relayHost = primary?.host ?? "";
      relayPort = primary?.port ?? DEFAULT_ACCELERATION_RELAY_PORT;
      relayTokenEncrypted = primary?.tokenEncrypted ?? null;
    }
    return {
      siteName,
      welcomeText,
      welcomeTextEn,
      welcomeTextDe,
      welcomeTextRu,
      welcomeTextJa,
      accessMode: input.accessMode,
      tsHost: target.kind === "nickname" ? target.name : target.target.host,
      tsPort: target.kind === "nickname" ? target.port ?? DEFAULT_TEAM_SPEAK_PORT : target.target.port,
      tsTarget: target.kind === "nickname" || isTeamSpeakDnsHost(target.target.host) ? formatTeamSpeakConnectionTarget(target) : null,
      tsPasswordEncrypted: encryptedPassword,
      webRtcEnabled: input.webRtcEnabled,
      webRtcPublicHost, webRtcIpv6Enabled, webRtcStunServer,
      webRtcUdpStart,
      webRtcUdpEnd,
      voiceProfile,
      voiceTurnUrls,
      voiceTurnSecretEncrypted,
      voiceTurnTtlSeconds,
      voiceOpusWs,
      voiceJitterMaxMs,
      voiceDownlinkFrameMs,
      voiceIngressMode,
      voiceAssumeCloudflare,
      voiceAutoRelayRetry,
      relayConfigured,
      relayEnabled,
      relayName,
      relayHost,
      relayPort,
      relayTokenEncrypted,
    };
  }

  private normalizeRelayNodes(inputs: RelayNodeInput[]): PersistedRelayNode[] {
    if (!Array.isArray(inputs) || inputs.length > 16) throw new AdminInputError("INVALID_RELAY_NODES", "At most 16 relay nodes may be configured");
    const current = new Map(this.database.listRelayNodes().map((node) => [node.id, node]));
    const seen = new Set<string>();
    const now = new Date().toISOString();
    return inputs.map((input) => {
      const name = typeof input.name === "string" ? input.name.trim() : "";
      const targetText = typeof input.target === "string" ? input.target.trim() : "";
      if (!name || name.length > 80) throw new AdminInputError("INVALID_RELAY_NAME", "Relay name must contain 1 to 80 characters");
      if (!targetText || targetText.length > 300) throw new AdminInputError("INVALID_RELAY_TARGET", "Relay target is invalid");
      let target: TeamSpeakTarget;
      try { target = parseTeamSpeakTarget(targetText, DEFAULT_ACCELERATION_RELAY_PORT); }
      catch { throw new AdminInputError("INVALID_RELAY_TARGET", "Relay target is invalid"); }
      const id = typeof input.id === "string" && /^relay-[a-z0-9-]{1,100}$/i.test(input.id)
        ? input.id
        : `relay-${randomBytes(8).toString("hex")}`;
      if (seen.has(id)) throw new AdminInputError("INVALID_RELAY_ID", "Relay id must be unique");
      seen.add(id);
      const previous = current.get(id);
      const voiceEndpointInput = typeof input.voiceEndpoint === "string" ? input.voiceEndpoint.trim() : previous?.voiceEndpoint ?? "";
      const voiceEndpoint = normalizeRelayVoiceEndpoint(voiceEndpointInput, target.host);
      const tokenAction = input.tokenAction ?? (input.token === undefined ? "keep" : "replace");
      let tokenEncrypted = previous?.tokenEncrypted ?? null;
      if (tokenAction === "remove") tokenEncrypted = null;
      if (tokenAction === "replace") {
        const token = typeof input.token === "string" ? input.token.trim() : "";
        tokenEncrypted = token ? encryptSecret(token, this.masterSecret) : null;
      }
      if (input.enabled === true && (!tokenEncrypted || !this.canDecryptToken(tokenEncrypted))) {
        throw new AdminInputError("INVALID_RELAY_TOKEN", "A relay token of at least 16 characters is required when the relay is enabled");
      }
      return {
        id,
        name,
        enabled: input.enabled === true,
        host: target.host,
        port: target.port,
        voiceEndpoint,
        tokenEncrypted,
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
      };
    });
  }

  private canDecryptToken(encrypted: string): boolean {
    try {
      return decryptSecret(encrypted, this.masterSecret).length >= 16;
    } catch {
      return false;
    }
  }

  private getRelayNodeViews(): Array<{ id: string; name: string; enabled: boolean; target: string; voiceEndpoint: string; hasToken: boolean }> {
    return this.database.listRelayNodes().map((node) => ({
      id: node.id,
      name: node.name,
      enabled: node.enabled,
      target: formatRelayTarget(node.host, node.port),
      voiceEndpoint: node.voiceEndpoint || defaultRelayVoiceEndpoint(node.host),
      hasToken: Boolean(node.tokenEncrypted),
    }));
  }

  private legacyRelayNodesFromSettings(settings: SettingsUpdate): PersistedRelayNode[] {
    if (!settings.relayConfigured || !settings.relayHost || !settings.relayTokenEncrypted) return [];
    const previous = this.database.listRelayNodes()[0];
    const now = new Date().toISOString();
    return [{
      id: previous?.id ?? "relay-default",
      name: settings.relayName || "中继加速",
      enabled: settings.relayEnabled,
      host: settings.relayHost,
      port: settings.relayPort || DEFAULT_ACCELERATION_RELAY_PORT,
      voiceEndpoint: defaultRelayVoiceEndpoint(settings.relayHost),
      tokenEncrypted: settings.relayTokenEncrypted,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    }];
  }

  private toInviteView(record: ManagedInviteRecord): ManagedInviteView {
    const now = Date.now();
    const expired = Date.parse(record.expiresAt) <= now;
    const exhausted = record.maxUses > 0 && record.useCount >= record.maxUses;
    return {
      id: record.id,
      target: record.targetText ?? legacyTarget(record.targetHost, record.targetPort),
      channel: record.channel,
      expiresAt: record.expiresAt,
      maxUses: record.maxUses,
      useCount: record.useCount,
      createdAt: record.createdAt,
      revokedAt: record.revokedAt,
      status: record.revokedAt ? "revoked" : expired ? "expired" : exhausted ? "exhausted" : "active",
    };
  }

  private toSettingsUpdate(settings: ReturnType<WebSpeakDatabase["getSettings"]>): SettingsUpdate {
    return {
      siteName: settings.siteName,
      welcomeText: settings.welcomeText,
      welcomeTextEn: settings.welcomeTextEn,
      welcomeTextDe: settings.welcomeTextDe,
      welcomeTextRu: settings.welcomeTextRu,
      welcomeTextJa: settings.welcomeTextJa,
      accessMode: settings.accessMode,
      tsHost: settings.tsHost,
      tsPort: settings.tsPort,
      tsTarget: settings.tsTarget,
      tsPasswordEncrypted: settings.tsPasswordEncrypted,
      webRtcEnabled: settings.webRtcEnabled,
      webRtcPublicHost: settings.webRtcPublicHost,
      webRtcIpv6Enabled: settings.webRtcIpv6Enabled,
      webRtcStunServer: settings.webRtcStunServer,
      webRtcUdpStart: settings.webRtcUdpStart,
      webRtcUdpEnd: settings.webRtcUdpEnd,
      voiceProfile: settings.voiceProfile,
      voiceTurnUrls: settings.voiceTurnUrls,
      voiceTurnSecretEncrypted: settings.voiceTurnSecretEncrypted,
      voiceTurnTtlSeconds: settings.voiceTurnTtlSeconds,
      voiceOpusWs: settings.voiceOpusWs,
      voiceJitterMaxMs: settings.voiceJitterMaxMs,
      voiceDownlinkFrameMs: settings.voiceDownlinkFrameMs,
      voiceAssumeCloudflare: settings.voiceAssumeCloudflare,
      voiceAutoRelayRetry: settings.voiceAutoRelayRetry,
      relayConfigured: settings.relayConfigured,
      relayEnabled: settings.relayEnabled,
      relayName: settings.relayName,
      relayHost: settings.relayHost,
      relayPort: settings.relayPort,
      relayTokenEncrypted: settings.relayTokenEncrypted,
    };
  }

  private importLegacyConfigOnce(): void {
    if (this.database.getMeta("legacy_config_checked") === "1") return;
    if (existsSync(this.legacyConfigPath)) {
      const legacy = loadConfig(this.legacyConfigPath);
      const current = this.database.getSettings();
      this.database.updateSettings({
        siteName: current.siteName,
        welcomeText: current.welcomeText,
        welcomeTextEn: current.welcomeTextEn,
        welcomeTextDe: current.welcomeTextDe,
        welcomeTextRu: current.welcomeTextRu,
        welcomeTextJa: current.welcomeTextJa,
        accessMode: current.accessMode,
        tsHost: legacy.tsHost,
        tsPort: legacy.tsPort,
        tsTarget: legacy.tsTarget ?? null,
        tsPasswordEncrypted: legacy.tsServerPassword ? encryptSecret(legacy.tsServerPassword, this.masterSecret) : null,
        webRtcEnabled: current.webRtcEnabled,
        webRtcPublicHost: current.webRtcPublicHost,
        webRtcIpv6Enabled: current.webRtcIpv6Enabled,
        webRtcStunServer: current.webRtcStunServer,
        webRtcUdpStart: current.webRtcUdpStart,
        webRtcUdpEnd: current.webRtcUdpEnd,
        voiceProfile: current.voiceProfile,
        voiceTurnUrls: current.voiceTurnUrls,
        voiceTurnSecretEncrypted: current.voiceTurnSecretEncrypted,
        voiceTurnTtlSeconds: current.voiceTurnTtlSeconds,
        voiceOpusWs: current.voiceOpusWs,
        voiceJitterMaxMs: current.voiceJitterMaxMs,
        voiceDownlinkFrameMs: current.voiceDownlinkFrameMs,
        voiceAssumeCloudflare: current.voiceAssumeCloudflare,
        voiceAutoRelayRetry: current.voiceAutoRelayRetry,
        relayConfigured: current.relayConfigured,
        relayEnabled: current.relayEnabled,
        relayName: current.relayName,
        relayHost: current.relayHost,
        relayPort: current.relayPort,
        relayTokenEncrypted: current.relayTokenEncrypted,
      }, "LEGACY_CONFIG_IMPORTED");
      this.database.setMeta("legacy_config_imported", "1");
      this.database.setMeta("legacy_import_notice_pending", "1");
      this.logger.info("Legacy config imported; WebSpeak settings are now managed from /admin");
    }
    this.database.setMeta("legacy_config_checked", "1");
  }
}

function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function settingsTarget(settings: { tsHost: string; tsPort: number; tsTarget?: string | null }): string {
  return settings.tsTarget ?? legacyTarget(settings.tsHost, settings.tsPort);
}

// Old rows always stored 9987 for bare DNS names. Keep discovery on for them.
// New DNS entries store the exact intent in ts_target / target_text.
function legacyTarget(host: string, port: number): string {
  return port === DEFAULT_TEAM_SPEAK_PORT && isTeamSpeakDnsHost(host) ? host : formatTeamSpeakTarget({ host, port });
}

function defaultRelayVoiceEndpoint(host: string): string {
  const formattedHost = isIP(host) === 6 ? `[${host}]` : host;
  return `https://${formattedHost}`;
}

function normalizeRelayVoiceEndpoint(value: string, relayHost: string): string {
  const endpoint = value || defaultRelayVoiceEndpoint(relayHost);
  let parsed: URL;
  try { parsed = new URL(endpoint); }
  catch { throw new AdminInputError("INVALID_RELAY_VOICE_ENDPOINT", "Relay voice gateway address must be an HTTP(S) origin"); }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const local = hostname === "localhost" || hostname === "::1" || hostname === "127.0.0.1" || hostname.startsWith("127.");
  if ((parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local))
    || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new AdminInputError("INVALID_RELAY_VOICE_ENDPOINT", "Relay voice gateway must use HTTPS and contain only an origin");
  }
  return parsed.origin;
}

function formatRelayTarget(host: string, port: number): string {
  return `${host.includes(":") ? `[${host}]` : host}#${port}`;
}

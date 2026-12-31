import type { Ref } from "vue";
import type { SiteLanguage } from "../../../src/site-copy.js";
import type { AdminConnectionRecord, ManagedInvite } from "../../../src/shared/admin-responses.js";
import { copy, germanCopy, russianCopy, japaneseCopy, type AdminTranslationKey } from "../i18n/admin.js";

const translations: Record<SiteLanguage, Record<AdminTranslationKey, string>> = {
  zh: copy.zh, en: copy.en, de: germanCopy, ru: russianCopy, ja: japaneseCopy,
};
const locales: Record<SiteLanguage, string> = { zh: "zh-CN", en: "en-US", de: "de-DE", ru: "ru-RU", ja: "ja-JP" };
const sessionLabels: Record<string, AdminTranslationKey> = {
  connecting: "sessionConnecting", authenticating: "sessionAuthenticating", syncing: "sessionSyncing",
  connected: "sessionConnected", interrupted: "sessionInterrupted", reconnecting: "sessionReconnecting",
  disconnecting: "sessionDisconnecting", failed: "sessionFailed", idle: "sessionIdle",
};
const connectionLabels: Record<AdminConnectionRecord["status"], AdminTranslationKey> = {
  active: "connectionActive", connecting: "connectionConnecting", disconnected: "connectionDisconnected", failed: "connectionFailed",
};
const inviteLabels: Record<ManagedInvite["status"], AdminTranslationKey> = {
  active: "active", expired: "expired", exhausted: "exhausted", revoked: "revoked",
};
const eventLabels: Record<string, AdminTranslationKey> = {
  ADMIN_LOGIN_FAILED: "adminLoginFailedEvent", CONNECTION_TEST_SUCCEEDED: "connectionTestSucceededEvent", CONNECTION_TEST_FAILED: "connectionTestFailedEvent",
  ADMIN_LOGIN_SUCCEEDED: "loginEvent", ADMIN_LOGOUT: "logoutEvent", SETTINGS_CHANGED: "settingsEvent",
  ADMIN_INITIALIZED: "initializedEvent", LEGACY_CONFIG_IMPORTED: "importedEvent", CONNECTION_TEST: "testEvent",
  ADMIN_PASSWORD_CHANGED: "passwordChangedEvent", ADMIN_BACKUP_EXPORTED: "backupExportedEvent",
  ADMIN_SESSION_TERMINATED: "sessionTerminatedEvent",
  ADMIN_SKIN_INSTALLED: "skinInstalledEvent", ADMIN_SKIN_REMOVED: "skinRemovedEvent",
  ADMIN_SKIN_ENABLED: "skinEnabledEvent", ADMIN_SKIN_DISABLED: "skinDisabledEvent",
  ADMIN_CHANNEL_SOUND_UPDATED: "channelSoundUpdatedEvent", ADMIN_CHANNEL_SOUND_RESET: "channelSoundResetEvent",
  ADMIN_CHANNEL_SOUND_LANGUAGE_UPDATED: "channelSoundLanguageUpdatedEvent",
  INVITE_CREATED: "inviteCreatedEvent", INVITE_REVOKED: "inviteRevokedEvent", INVITE_CONSUMED: "inviteConsumedEvent",
  ADMIN_UPDATE_STARTED: "updateStartedEvent",
  TS_ADMIN_SETTINGS_UPDATED: "tsAdminSaved",
  TS_ADMIN_OVERVIEW_READ: "tsAdminReadEvent",
  TS_ADMIN_OVERVIEW_FAILED: "tsAdminReadFailedEvent",
  TS_ADMIN_ACTION_SUCCEEDED: "tsAdminActionSuccessEvent", TS_ADMIN_ACTION_FAILED: "tsAdminActionFailureEvent", TS_ADMIN_ACTION_PARTIAL: "tsAdminActionPartialEvent",
};
const errorLabels: Record<string, AdminTranslationKey> = {
  INVALID_PASSWORD: "invalidPassword", INVALID_ADMIN_PASSWORD: "setupPasswordShort", PASSWORD_CHANGE_REQUIRED: "changePasswordLead", RATE_LIMITED: "rateLimited",
  INVALID_WEBRTC_PUBLIC_HOST: "invalidWebRtcNetworkError", INVALID_WEBRTC_STUN_SERVER: "invalidWebRtcNetworkError", INVALID_WEBRTC_IPV6: "invalidWebRtcNetworkError",
  INVALID_WEBRTC_PORT_RANGE: "invalidWebRtcPortRangeError", WEBRTC_PORT_LOCKED: "webRtcPortLockedError",
  INVALID_VOICE_PROFILE: "invalidVoiceProfileError", INVALID_VOICE_INGRESS_MODE: "invalidVoiceIngressModeError", INVALID_VOICE_TURN_URLS: "invalidVoiceTurnUrlsError",
  INVALID_VOICE_TURN_SECRET: "invalidVoiceTurnSecretError", INVALID_VOICE_TURN_TTL: "invalidVoiceTurnTtlError",
  INVALID_VOICE_OPUS: "invalidVoiceSettingsError", INVALID_VOICE_JITTER_MAX: "invalidVoiceJitterError",
  INVALID_VOICE_FRAME_MS: "invalidVoiceFrameMsError", INVALID_VOICE_ASSUME_CLOUDFLARE: "invalidVoiceSettingsError",
  INVALID_VOICE_AUTO_RELAY_RETRY: "invalidVoiceSettingsError",
  INVALID_RELAY_NAME: "invalidRelayNameError", INVALID_RELAY_TARGET: "invalidRelayTargetError", INVALID_RELAY_VOICE_ENDPOINT: "invalidRelayVoiceEndpointError", INVALID_RELAY_TOKEN: "invalidRelayTokenError",
  INVALID_TARGET: "invalidTargetError", PING_UNAVAILABLE: "icmpUnavailableError", HOST_NOT_FOUND: "probeHostNotFoundError",
  UNREACHABLE: "probeUnreachableError", TIMEOUT: "probeTimeoutError", PROTOCOL_NEGOTIATION_FAILED: "probeProtocolError",
  SERVER_REJECTED: "probeRejectedError", TARGET_NOT_ALLOWED: "targetNotAllowedError",
  TS_ADMIN_FIXED_MODE_REQUIRED: "tsAdminFixedOnlyError", TS_ADMIN_NOT_CONFIGURED: "tsAdminNotConfiguredError",
  INVALID_TS_ADMIN_QUERY_PORT: "tsAdminInvalidPortError", INVALID_TS_ADMIN_USERNAME: "tsAdminInvalidUsernameError",
  INVALID_TS_ADMIN_HOST_KEY: "tsAdminInvalidHostKeyError", INVALID_TS_ADMIN_PASSWORD: "tsAdminInvalidPasswordError",
  TS_ADMIN_HOST_KEY_MISMATCH: "tsAdminHostKeyMismatchError", TS_ADMIN_TARGET_UNAVAILABLE: "tsAdminTargetError",
  TS_ADMIN_CONNECTION_FAILED: "tsAdminConnectionError", TS_ADMIN_CREDENTIALS_UNAVAILABLE: "tsAdminCredentialError",
  INVALID_TS_ADMIN_URL: "tsAdminUrlError", INVALID_TS_ADMIN_API_KEY: "tsAdminKeyError", INVALID_TS_ADMIN_HOST: "tsAdminHostError",
  INVALID_TS_ADMIN_SERVER_ID: "tsAdminServerIdError", INVALID_TS_ADMIN_SETTINGS: "tsAdminActionError", INVALID_TS_ADMIN_ACTION: "tsAdminActionError",
  TS_ADMIN_PERMISSION_DENIED: "tsAdminPermissionError", TS_ADMIN_AUTH_FAILED: "tsAdminAuthError", TS_ADMIN_OPERATION_FAILED: "tsAdminActionError",
  TS_ADMIN_FLOOD_CHANGED: "tsFloodChanged", TS_ADMIN_FLOOD_UNAVAILABLE: "tsFloodUnavailable",
  TS_ADMIN_CLIENT_CHANGED: "tsAdminClientChanged", TS_ADMIN_CONFIG_CHANGED: "tsAdminConfigChanged", TS_ADMIN_PARTIAL_SUCCESS: "tsAdminPartialError",
  TS_ADMIN_RATE_LIMITED: "tsAdminRateError", TS_ADMIN_TLS_FAILED: "tsAdminTlsError",
  TS_ADMIN_READ_FAILED: "tsAdminReadError", TS_ADMIN_TIMEOUT: "tsAdminTimeoutError",
  UPDATE_IN_PROGRESS: "updateErrorInProgress", UPDATE_CHECKSUM_MISSING: "updateErrorChecksum",
  UPDATE_CHECKSUM_MISMATCH: "updateErrorChecksum", UPDATE_DIGEST_MISMATCH: "updateErrorChecksum", UPDATE_DIGEST_UNSUPPORTED: "updateErrorChecksum",
  UPDATE_ARCHIVE_UNSAFE: "updateErrorArchive", UPDATE_ARCHIVE_INVALID: "updateErrorArchive", UPDATE_ARCHIVE_LIMIT: "updateErrorArchive", UPDATE_ARCHIVE_UNSUPPORTED: "updateErrorArchive",
  UPDATE_PACKAGE_INVALID: "updateErrorPackage", UPDATE_DOWNLOAD_FAILED: "updateErrorDownload", UPDATE_DOWNLOAD_TOO_LARGE: "updateErrorDownload",
  UPDATE_FAILED: "updateErrorApply", UPDATE_ROLLBACK_FAILED: "updateErrorRollbackFailed", UPDATE_INTERRUPTED: "updateErrorInterrupted",
  UPDATE_SWAP_FAILED: "updateErrorSwap", UPDATE_LOCK_FAILED: "updateErrorLockFailed",
  UPDATE_UNAVAILABLE: "updateErrorUnavailable", UPDATE_RESTART_UNAVAILABLE: "updateErrorUnavailable",
  UPDATE_HEALTH_CHECK_FAILED: "updateErrorApply", UPDATE_ROLLBACK_HEALTH_FAILED: "updateErrorGeneric",
  UPDATE_RESTART_FAILED: "updateErrorGeneric", UPDATE_RESTART_TIMEOUT: "updateErrorGeneric", UPDATE_PLAN_INVALID: "updateErrorGeneric",
  UPDATE_NOT_SUPPORTED: "updateErrorGeneric", UPDATE_RELEASE_UNAVAILABLE: "updateErrorGeneric", UPDATE_ASSET_UNAVAILABLE: "updateErrorGeneric",
  UPDATE_CONFIRMATION_REQUIRED: "updateErrorGeneric", UPDATE_VERSION_INVALID: "updateErrorGeneric", UPDATE_VERSION_NOT_NEWER: "updateErrorGeneric",
  UPDATE_VERSION_NOT_FOUND: "updateErrorGeneric", UPDATE_RUNNER_MISSING: "updateErrorGeneric", UPDATE_RUNNER_FAILED: "updateErrorGeneric",
  SOUND_SLOT_INVALID: "soundsSlotInvalid", SOUND_LANGUAGE_INVALID: "soundsLanguageInvalid",
  SOUND_EMPTY: "soundsEmptyFile", SOUND_TOO_LARGE: "soundsTooLarge",
  SOUND_TYPE_UNSUPPORTED: "soundsUnsupported", SOUND_TOO_LONG: "soundsTooLong",
  SOUND_STORAGE_UNAVAILABLE: "soundsStorageUnavailable", SOUND_NOT_FOUND: "soundsNotFound",
};
const connectionErrors: Record<string, AdminTranslationKey> = {
  PASSWORD_REQUIRED: "serverPasswordRequiredError", SERVER_PASSWORD_REQUIRED: "serverPasswordRequiredError",
  INVALID_PASSWORD: "invalidServerPasswordError", INVALID_SERVER_PASSWORD: "invalidServerPasswordError",
  INVALID_TARGET: "serverAddress", INVALID_NICKNAME: "invalidNicknameError", HOST_NOT_FOUND: "hostNotFoundError",
  UNREACHABLE: "networkUnreachableError", CONNECTION_REFUSED: "connectionRefusedError", CONNECTION_RESET: "connectionResetError",
  TIMEOUT: "networkTimeoutError", PROTOCOL_NEGOTIATION_FAILED: "protocolFailureError", SERVER_REJECTED: "serverRejectedError",
  PING_UNAVAILABLE: "pingUnavailableError", CONNECTION_FAILED: "connectionFailed",
};
const keyFor = (labels: Record<string, AdminTranslationKey>, code: string) => Object.hasOwn(labels, code) ? labels[code] : undefined;

export function useAdminI18n(language: Ref<SiteLanguage>) {
  function tr(key: AdminTranslationKey, vars: Record<string, string | number> = {}): string {
    let value = translations[language.value][key];
    for (const [name, replacement] of Object.entries(vars)) value = value.replaceAll(`{{${name}}}`, String(replacement));
    return value;
  }
  function formatDate(value: string | null) {
    return value ? new Intl.DateTimeFormat(locales[language.value], { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "—";
  }
  function formatUptime(seconds: number) {
    return tr("uptimeText", { hours: Math.floor(seconds / 3600), minutes: Math.floor((seconds % 3600) / 60) });
  }
  function formatAge(seconds: number | null) {
    if (seconds == null) return "—";
    if (seconds < 60) return tr("ageSeconds", { seconds });
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return tr("ageMinutes", { minutes });
    return tr("ageHoursMinutes", { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
  }
  function sessionStateLabel(state: string) { const key = keyFor(sessionLabels, state); return key ? tr(key) : state; }
  function connectionStatusLabel(status: AdminConnectionRecord["status"]) { return tr(connectionLabels[status]); }
  function inviteStatusLabel(status: ManagedInvite["status"]) { return tr(inviteLabels[status]); }
  function eventName(event: string) {
    const key = keyFor(eventLabels, event);
    return key ? tr(key) : language.value === "zh" ? tr("systemEvent") : event.replaceAll("_", " ");
  }
  function errorText(code?: string) { return tr(keyFor(errorLabels, code || "") ?? "requestFailed"); }
  function connectionFailureText(code?: string) { const key = keyFor(connectionErrors, code || ""); return key ? tr(key) : errorText(code); }
  return { tr, language, formatDate, formatUptime, formatAge, sessionStateLabel, connectionStatusLabel, inviteStatusLabel, eventName, errorText, connectionFailureText };
}

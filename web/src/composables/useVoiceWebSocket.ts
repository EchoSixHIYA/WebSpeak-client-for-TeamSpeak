import { preferenceStorage } from "../services/preference-storage.js";
import { createCompatPlayback } from "../voice/compat-playback.js";
import { createMicrophoneTest } from "../voice/microphone-test.js";
import { createMicrophoneCaptureFactory, type MicrophoneCapture, type MicrophoneProcessingSettings } from "../voice/microphone-capture.js";
export type { MicrophoneProcessingSettings } from "../voice/microphone-capture.js";
import {
  isNeuralDenoiseEngine,
  legacyNoiseSuppressionLevel,
  migrateStoredNoiseSuppression,
  resolveDenoisePlan,
  type DenoisePlan,
  type NoiseSuppressionMode,
  type StoredNoiseSuppressionLevel,
} from "../voice/noise-suppression.js";
import { createAudioSinkRouter } from "../voice/audio-sink.js";
import { createAccompaniment, type AccompanimentErrorCode } from "../voice/accompaniment.js";
import { createWebRtcTransport } from "../voice/webrtc-transport.js";
import { createCallMediaSession } from "../services/call-media-session.js";
import { createVoiceConnection } from "../voice/connection.js";
import { createVoiceCommands } from "../voice/commands.js";
import { createVoiceSessionState, sessionData } from "../voice/session-state.js";
import {
  CHANNEL_SOUND_SLOTS, DEFAULT_CHANNEL_SOUND_MANIFEST, channelSoundSlotFor, channelSoundUrlFor, loadChannelSoundManifest,
  type ChannelSoundSlot,
} from "../voice/notification-sounds.js";
import { applySavedMemberVolumes } from "../voice/member-volume-preferences.js";
import { createAudioDiagnostics, type AudioPermission, type VoiceAudioStatusSample } from "../voice/audio-diagnostics.js";
import { createVoiceSessionTrace } from "../voice/session-trace.js";
export type { AudioPermission, BrowserVoiceAudioStats, VoiceAudioStatusSample } from "../voice/audio-diagnostics.js";
import type { SinkAudioElement } from "../voice/webrtc-playback.js";
import { createScreenShareController } from "../voice/screen-share.js";
import type { VoiceIceServer, VoiceIceTransportPolicy } from "../../../src/shared/voice-ice.js";
import { hasVoiceTurnServer } from "../../../src/shared/voice-ice.js";
import { createOpusUplink } from "../voice/opus-uplink.js";
import { computeFrameRms, createVoiceActivation } from "../voice/voice-activation.js";
import { requestMediaBeforeAudioResume } from "../services/microphone-start.js";
import {
  classifyMicrophonePermissionFailure,
  detectMicrophoneGuidanceTarget,
  isMicrophonePermissionError,
  queryMicrophonePermission,
  requestMicrophonePermission,
  shouldRecoverMicrophoneWithWebRtc,
  watchMicrophonePermission,
  type MicrophoneGuidanceTarget,
  type MicrophonePermissionFailure,
  type MicrophonePermissionState,
} from "../voice/microphone-permission.js";
export type { MicrophoneGuidanceTarget, MicrophonePermissionFailure, MicrophonePermissionState } from "../voice/microphone-permission.js";
import { resolvePlatform, readPlatformSignals, type PlatformProfile } from "../services/platform-profile.js";
import { evaluateBackgroundHealth, summarizeStats, type MediaCounters } from "../voice/background-health.js";
import {
  GATEWAY_FOREGROUND_DEBOUNCE_MS,
  GATEWAY_HEARTBEAT_INTERVAL_MS,
  GATEWAY_IDENTITY_MAX_RETRIES,
  GATEWAY_PROBE_TIMEOUT_MS,
  GATEWAY_RECONNECT_MAX_ATTEMPTS,
  classifyGatewayClose,
  classifyJoinFailure,
  gatewayReconnectDelayMs,
  type GatewayCloseAction,
} from "../voice/gateway-reconnect.js";
export type { ScreenShareOutputSettings, ScreenShareCaptureStats, ScreenSharePeerStats, ScreenShareWebRtcStats } from "../voice/screen-share.js";
import { parseServerMessage } from "../../../src/shared/server-messages.js";
import { decodeVoiceBatch, decodeVoiceV5Frame, VOICE_BATCH_TAG, VOICE_V5_FRAME_TAG } from "../../../src/shared/voice-audio.js";
import { channelSoundDefaultUrl } from "../../../src/shared/channel-sounds.js";
import type { ChatMessage, ChannelEventCause } from "../../../src/shared/voice-models.js";
import { CHANNEL_SWITCH_REPLY_TIMEOUT_MS, type ClientCommandPayloads, type ClientCommandType } from "../../../src/shared/client-commands.js";
export type { ScreenShareStreamDescription as ScreenShareStream, ScreenShareViewerDescription as ScreenShareViewer, ScreenSharePeerSignal as ScreenShareSignal } from "../../../src/shared/screen-share.js";
export type { ChannelMember, ChannelInfo, ChatMessage, ServerEvent, VoiceAudioBridgeStats } from "../../../src/shared/voice-models.js";
import { computed, onScopeDispose, reactive, ref, shallowReactive, shallowRef, watch } from "vue";
import { loadLocalPreferences, saveLocalPreferences, type VoiceTransportPreference } from "../services/local-persistence.js";

export interface VoiceState {
  connected: boolean;
  connecting: boolean;
  reconnecting: boolean;
  reconnectAttempt: number;
  reconnectFailed: boolean;
  tsClientId: number;
  error: string;
  errorCode: string;
  /**
   * Non-fatal audio diagnostics. Unlike error/errorCode these never take over
   * the connect form: they explain a degraded microphone or playback path while
   * the voice room itself stays joined and usable.
   */
  microphoneError: string;
  microphoneErrorCode: string;
  audioNotice: string;
  audioNoticeCode: string;
  webrtcReconnecting: boolean;
  channelSwitchedChannelId: string;
}

export interface VoiceServerInfo {
  name: string;
  icon?: string | null;
  bannerUrl?: string | null;
  welcomeMessage?: string;
}

export interface AudioInputDevice {
  deviceId: string;
  label: string;
  groupId: string;
}

export interface AudioOutputDevice {
  deviceId: string;
  label: string;
  groupId: string;
}

type SinkAudioContext = AudioContext & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

const MAX_VISIBLE_ERROR_CODE_LENGTH = 64;
const CLIENT_ERROR_CODE_ALIASES: Record<string, string> = {
  PASSWORD_REQUIRED: "SERVER_PASSWORD_REQUIRED",
  INVALID_PASSWORD: "INVALID_SERVER_PASSWORD",
  AUTHENTICATION_FAILED: "INVALID_SERVER_PASSWORD",
  GATEWAY_FULL: "SERVER_REJECTED",
  TS_CONNECT_FAILED: "CONNECTION_FAILED",
  TEAM_SPEAK_CONNECT_FAILED: "CONNECTION_FAILED",
};

/** Keep codes useful to the user without allowing an unbounded server value into the UI. */
function safeClientErrorCode(value: unknown): string {
  const normalized = String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return normalized.slice(0, MAX_VISIBLE_ERROR_CODE_LENGTH);
}

function normalizedClientErrorCode(value: unknown, fallback = "CONNECTION_FAILED"): string {
  const safe = safeClientErrorCode(value);
  return CLIENT_ERROR_CODE_ALIASES[safe] ?? (safe || fallback);
}

function safeClientErrorDetail(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

// TeamSpeak 对非法昵称没有独立错误码：长度违规统一报 invalid parameter size
// （服务器错误 id 1541），该特征串是网关能转发的唯一机器可读线索，因此把匹配器
// 与解释文案放在一起，保证两者同步演进。
/**
 * TeamSpeak has no dedicated error for a nickname it refuses: a nickname outside
 * its length rules is answered with "invalid parameter size" and server error id
 * 1541. That signature is the only machine-readable hint the gateway can forward,
 * so keep the matcher next to the message builder that explains it to the user.
 */
const NICKNAME_LENGTH_SIGNATURE = /invalid[\s_-]*parameter[\s_-]*size|\bid[\s=:]*1541\b|nickname.{0,30}(?:length|size)/i;

/** Shown whenever TeamSpeak refuses the nickname because of its length. */
const NICKNAME_LENGTH_MESSAGE = "昵称长度不符合 TeamSpeak 服务器要求，至少 3 个字符，请修改后重试";

/**
 * Browsers only hand out a DOMException name for getUserMedia failures (and an
 * often-English message that used to reach the UI verbatim). Map every name the
 * browsers actually raise to a sentence the user can act on, and keep the
 * DOMException name as the stable failure code.
 */
const MICROPHONE_FAILURE_REASONS: Record<string, string> = {
  NOTALLOWEDERROR: "浏览器未授予麦克风权限",
  PERMISSIONDENIEDERROR: "浏览器未授予麦克风权限",
  PERMISSION_DISMISSED: "浏览器未授予麦克风权限",
  SECURITYERROR: "浏览器阻止了麦克风访问",
  NOTFOUNDERROR: "未找到可用的麦克风",
  DEVICESNOTFOUNDERROR: "未找到可用的麦克风",
  OVERCONSTRAINEDERROR: "所选麦克风当前不可用",
  NOTREADABLEERROR: "麦克风可能正被其他程序占用",
  TRACKSTARTERROR: "麦克风可能正被其他程序占用",
  ABORTERROR: "麦克风启动被中断，请重试",
  INVALIDSTATEERROR: "麦克风启动被中断，请重试",
  TYPEFERROR: "麦克风访问参数被系统拒绝",
};

const MICROPHONE_FAILURE_FALLBACK = "麦克风不可用，请检查浏览器权限与音频设备";

const MICROPHONE_FAILURE_CODE_PREFIX = "MIC_";

/** Turn a getUserMedia / DOMException failure into a stable code plus a readable sentence. */
export function normalizeMicrophoneFailure(error: unknown): { code: string; message: string } {
  const rawName = error instanceof Error ? String(error.name || "") : "";
  const name = safeClientErrorCode(rawName).slice(0, 40);
  const reason = MICROPHONE_FAILURE_REASONS[name] ?? MICROPHONE_FAILURE_FALLBACK;
  return { code: `${MICROPHONE_FAILURE_CODE_PREFIX}${name || "UNAVAILABLE"}`, message: `麦克风访问失败：${reason}` };
}

/**
 * Every code this client can render for a failed connection. A code is regarded
 * as "explainable" only when it appears here, which is also what keeps the
 * gateway close codes from being replaced by an unknown close reason.
 */
const CONNECTION_FAILURE_MESSAGES: Record<string, string> = {
  ORIGIN_REJECTED: "请求来源不受信任，请从正确的网站入口重新打开",
  NOT_INITIALIZED: "WebSpeak 尚未完成配置，请联系管理员",
  RATE_LIMITED: "请求过于频繁，请稍后重试",
  INVALID_TARGET: "TeamSpeak 服务器地址无效",
  INVALID_NICKNAME: NICKNAME_LENGTH_MESSAGE,
  HOST_NOT_FOUND: "找不到 TeamSpeak 服务器主机名，请检查地址",
  UNREACHABLE: "无法到达 TeamSpeak 服务器，请检查网络或地址",
  CONNECTION_REFUSED: "TeamSpeak 服务器拒绝了连接，请检查端口和服务状态",
  CONNECTION_RESET: "TeamSpeak 连接被服务器或网络重置，请稍后重试",
  TIMEOUT: "连接 TeamSpeak 超时，请检查网络或服务器状态",
  SERVER_PASSWORD_REQUIRED: "该服务器需要密码，请输入密码后重试",
  INVALID_SERVER_PASSWORD: "服务器密码错误，请重新输入",
  PROTOCOL_NEGOTIATION_FAILED: "TeamSpeak 协议协商失败",
  SERVER_REJECTED: "TeamSpeak 服务器拒绝了连接",
  CHANNEL_PASSWORD_REQUIRED: "该频道需要密码",
  NICKNAME_IN_USE: "该昵称已被服务器上的其他用户占用，请更换昵称",
  IDENTITY_SECURITY_LEVEL_TOO_LOW: "你的身份安全等级低于该服务器要求，请提升后重试",
  IDENTITY_LIMIT_REACHED: "该身份建立的连接数已达上限，请关闭其他连接后重试",
  CLIENT_VERSION_OUTDATED: "客户端版本过旧，服务器拒绝连接，请升级后重试",
  FLOOD_PROTECTION: "操作过于频繁，已被服务器洪水防护暂时拒绝，请稍后重试",
  BANNED: "你已被该服务器封禁，无法连接",
  KICKED: "你已被服务器移出",
  SERVER_SHUTTING_DOWN: "TeamSpeak 服务器正在关闭，暂时无法连接",
  CONNECTION_INITIALISATION_FAILED: "TeamSpeak 服务器未能完成连接初始化，请检查地址、端口或稍后重试",
  SERVER_FULL: "服务器当前已满，请稍后重试",
  INVALID_PARAMETER: "TeamSpeak 服务器拒绝了参数，通常是昵称长度或格式不合规",
  IDENTITY_IN_USE: "此 TeamSpeak 身份已在另一个浏览器页面使用，请关闭另一条连接或取消“保持身份”后重试",
  CONNECTION_FAILED: "TeamSpeak 连接失败，请检查地址、网络或服务器状态",
  // Gateway close codes: these replace the generic "connection failed" when the
  // gateway drops the socket itself (see GATEWAY_CLOSE_CODE_CODES).
  JOIN_TICKET_REQUIRED: "语音会话票据缺失或已过期，请返回列表重新进入语音空间",
  IDENTITY_INVALID: "语音网关拒绝了本次连接：身份无效，请取消“保持身份”后重新进入",
  IDENTITY_REJECTED: "语音网关拒绝了本次连接：身份无效或无法在此页面使用，请取消“保持身份”后重新进入",
  ACCELERATION_UNAVAILABLE: "当前中继加速不可用，请关闭加速后重试或联系管理员",
  GATEWAY_NETWORK_LOST: "与语音网关的网络连接异常中断（掉线或代理断开），并非 TeamSpeak 服务器拒绝连接，请检查网络后重新进入",
  GATEWAY_SESSION_ENDED: "语音网关会话意外结束，请重新进入语音空间",
  TEAM_SPEAK_CLIENT_UNAVAILABLE: "语音网关未能创建 TeamSpeak 客户端（服务器可能已关闭或地址不可达），请确认服务器地址或稍后重试",
};

class CancelledMediaOperation extends Error {
  constructor() { super("媒体操作已取消"); this.name = "AbortError"; }
}

/** Versions using the dedicated compatibility audio socket. */
function isCompatAudioDownlinkVersion(version: number): boolean {
  return version === 4 || version === 5;
}

export function useVoiceWebSocket(options?: {
  platform?: PlatformProfile | (() => PlatformProfile);
  /** Session-only browser processing, without neural models or notification sounds. */
  minimalAudio?: boolean;
  compactSession?: boolean;
}) {
  const sessionTrace = createVoiceSessionTrace(!options?.compactSession);
  // An explicit injection is kept for tests (see IMPLEMENTATION_CONTRACT §5) and, from
  // WebClient, for the shared platform profile: the settings UI and the voice path must
  // agree on desktop vs mobile/shell, while the server's `mobile` flag can only arrive
  // after this composable exists. An injected accessor therefore has to be read at each
  // use instead of being frozen here (external review I3). Without an injection the
  // browser signals decide, resolved once on first use.
  const injectedPlatform = options?.platform;
  let browserPlatform: PlatformProfile | null = null;
  const platform = (): PlatformProfile => {
    if (typeof injectedPlatform === "function") return injectedPlatform();
    if (injectedPlatform) return injectedPlatform;
    return browserPlatform ??= resolvePlatform(readPlatformSignals());
  };
  const ws = shallowRef<WebSocket | null>(null);
  const serverInfo = shallowRef<VoiceServerInfo | null>(null);
  const state = reactive<VoiceState>({ connected: false, connecting: false, reconnecting: false, reconnectAttempt: 0, reconnectFailed: false, tsClientId: 0, error: "", errorCode: "", microphoneError: "", microphoneErrorCode: "", audioNotice: "", audioNoticeCode: "", webrtcReconnecting: false, channelSwitchedChannelId: "" });
  const pluginSession = ref("");
  const data = reactive(sessionData());
  const sessionEpoch = ref(0);
  const sessionState = createVoiceSessionState({
    compact: options?.compactSession,
    selfId: () => state.tsClientId,
    onMemberRemoved(id) {
      clearSpeaking(id);
      remotePlayback.clear(id);
      delete volumes[id];
      whisperTargetIds.delete(id);
      if (!whisperTargetIds.size) whisperActive.value = false;
    },
    onMembersChanged: syncKnownMemberVolumes,
  }, {
    ...data, epoch: sessionEpoch,
    chatMessages: options?.compactSession ? shallowReactive<ChatMessage[]>([]) : data.chatMessages,
  });
  const { members, channels, chatMessages, serverEvents, channelActivity, pokeNotifications } = sessionState;
  let chatGeneration = 0;
  const voiceConnection = createVoiceConnection({
    onSocket: socket => { ws.value = socket; sessionTrace.record("gateway.socket", { state: socket ? "connecting" : "closed" }); },
    onSocketOpen: () => sessionTrace.record("gateway.socket", { state: "open" }),
    onMessage: handleMessage,
    onAudio: handleAudioFrame,
    onClose(event) {
      const visibility = typeof document !== "undefined" ? document.visibilityState : null;
      sessionTrace.record("gateway.socket.closed", { code: event.code, clean: event.wasClean, visibility });
      gatewayAttemptRunning = false;
      releaseSessionResources();
      state.connected = false;
      state.connecting = false;
      state.tsClientId = 0;
      if (!state.reconnectFailed) sessionState.reset();
      const action = classifyGatewayClose(event.code, event.reason);
      // A transport-level drop of a session that was live is restored automatically.
      // The reconnect attempt keeps state.reconnecting so the existing "connected"
      // branch still restarts the microphone or WebRTC transport.
      if (autoReconnectEnabled && sessionEstablished && action !== "terminal") {
        sessionTrace.record("gateway.close", { action, code: event.code, established: true });
        scheduleAutoReconnect("socket-close", action);
        return;
      }
      state.reconnecting = false;
      // A first attempt that never became a live session stays on the join
      // form; a later foreground event must not turn it into a hidden retry.
      if (!sessionEstablished) autoReconnectEnabled = false;
      if (event.code !== 1000 && !state.reconnectFailed && !state.errorCode) {
        state.errorCode = closeErrorCode(event.code, event.reason);
        state.error = closeReason(event.code, event.reason);
      }
      // A live session that the server ended on purpose (kick, ban, admin
      // removal) keeps its reason and offers the manual retry button. A first
      // connection that never settled stays on the join form.
      if (sessionEstablished) {
        autoReconnectEnabled = false;
        state.reconnectFailed = true;
        if (!state.errorCode) {
          state.errorCode = closeErrorCode(event.code, event.reason);
          state.error = closeReason(event.code, event.reason);
        }
      }
      clearMicrophoneError();
      clearAudioNotice();
    },
    onFailure({ code, detail, cause }) {
      state.connecting = false;
      gatewayAttemptRunning = false;
      const failureCode = normalizedClientErrorCode(code, "REQUEST_FAILED");
      if (autoReconnectEnabled && sessionEstablished) {
        if (classifyJoinFailure(failureCode) === "retry") {
          sessionTrace.record("gateway.connection.failed", { code: failureCode, reconnect: true });
          scheduleAutoReconnect("attempt-failure", "reconnect");
          return;
        }
        // A policy, invite or configuration rejection would be answered the
        // same way on every retry. Stop the budget here so the banner shows the
        // real reason instead of "reconnecting" for two minutes, and leave the
        // manual entry in place.
        sessionTrace.record("gateway.connection.failed", { code: failureCode, reconnect: false });
        autoReconnectEnabled = false;
        failAutoReconnect(failureCode, joinTicketReason(failureCode, detail));
        return;
      }
      state.errorCode = failureCode;
      sessionTrace.record("gateway.connection.failed", { code: state.errorCode });
      state.error = cause instanceof Error ? cause.message : joinTicketReason(state.errorCode, detail);
      // The initial attempt failed before a live session existed: keep the
      // join form and require an explicit retry.
      autoReconnectEnabled = false;
      cancelAutoReconnect();
    },
  });
  const commands = createVoiceCommands({ socket: () => ws.value, generation: () => voiceConnection.generation });
  let lastConnection: { invited: boolean; target: string; channel: string; nickname: string; serverPassword: string; identity?: string; rememberIdentity: boolean; accelerated: boolean; accelerationRelayId: string } | null = null;
  // Gateway socket reconnect state. The media layer already releases its
  // resources on close; these fields only decide whether — and when — the same
  // session is requested again. Pure memory, never persisted.
  let autoReconnectEnabled = false;
  let sessionEstablished = false;
  let reconnectAttempts = 0;
  let identityReconnects = 0;
  let reconnectTimer: number | null = null;
  // True between the moment a gateway attempt opens its ticket request and the
  // moment it resolves (connected, close or failure). Kept separate from
  // state.reconnecting because that flag is shared with TeamSpeak transport
  // recovery, which has no gateway attempt behind it.
  let gatewayAttemptRunning = false;
  let lastGatewayProbeAt = 0;
  let foregroundProbe = 0;
  let gatewayHeartbeatTimer: number | null = null;
  const identityMaterial = ref("");
  const storedVolumesByUid = reactive<Record<string, number>>({});
  let microphoneStartPromise: Promise<void> | null = null;
  let microphoneGeneration = 0;
  // Microphone permission recovery: one in-flight retry/recovery at a time so
  // double-clicks and permission-change events never start parallel prompts.
  let permissionRecoveryPromise: Promise<boolean> | null = null;
  let permissionPrimePromise: Promise<void> | null = null;
  // After the connect-click probe was dismissed, the automatic getUserMedia
  // that follows the WebSocket handshake must not pop a second prompt.
  let suppressAutoPrompt = false;
  let suppressedPermissionError: unknown = null;

  // WebRTC carries audio when the gateway advertises it. The bounded PCM
  // WebSocket path remains the compatibility fallback for older browsers and
  // for deployments where the gateway's built-in UDP media range is unavailable.
  let audioCtx: SinkAudioContext | null = null;
  let micStream: MediaStream | null = null;
  const microphoneCaptureFactory = createMicrophoneCaptureFactory();
  let microphoneCapture: MicrophoneCapture | null = null;
  const backgroundCallAvailable = ref(false);
  const backgroundCallActive = ref(false);
  const backgroundCallInterrupted = ref(false);
  let backgroundInputFailed = false;
  let callPageHidden = false;
  let callVisibilityGeneration = 0;
  // Session-level desktop background health state. Pure memory: never persisted
  // (IMPLEMENTATION_CONTRACT §1.3, §5).
  let forceLegacyInput = false;
  let backgroundBaseline: { rtp: MediaCounters; atMs: number } | null = null;
  let backgroundStallNoticeShown = false;
  // Set when a degraded desktop call heals on the foreground sample: the remainder of
  // that visible cycle must not re-degrade, or the input route would flap processed/raw
  // inside one foreground period. Cleared on the next hide.
  let backgroundDegradeSuppressed = false;
  // Exposed to partition C's settings dialog. Default false = stop sending
  // accompaniment while the page is hidden on desktop.
  const accompanimentWhileHidden = ref(false);
  let pendingMicrophoneCapture: AbortController | null = null;
  const accompanimentActive = ref(false);
  let sendingAccompaniment = false;
  const accompanimentSupported = ref(typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getDisplayMedia));
  const accompanimentErrorCode = ref<AccompanimentErrorCode>("");
  const accompaniment = createAccompaniment({
    isSupported: () => accompanimentSupported.value,
    getTarget: () => webrtc.active && webrtc.peer && micStream ? webrtc.input : null,
    onActive(active) {
      const changed = accompanimentActive.value !== active;
      accompanimentActive.value = active;
      if (changed || active) syncAccompanimentOutput();
    },
    onError: code => { accompanimentErrorCode.value = code; },
  });
  function syncAccompanimentOutput(): void {
    if (!webrtc.active) return;
    const desktop = platform() === "desktop";
    const shouldMix = !backgroundCallActive.value && (!desktop || !callPageHidden || accompanimentWhileHidden.value);
    let active = accompanimentActive.value && shouldMix;
    if (desktop && accompanimentActive.value) {
      const applied = accompaniment.setMixing(shouldMix);
      active = active && applied;
    }
    if (active === sendingAccompaniment) return;
    sendingAccompaniment = active;
    sendCmd("setAccompanimentActive", { active });
  }

  const screenShare = createScreenShareController({
    isOpen: () => ws.value?.readyState === WebSocket.OPEN,
    send: message => ws.value?.send(JSON.stringify(message)),
  });
  const inputDevices = reactive<AudioInputDevice[]>([]);
  const outputDevices = reactive<AudioOutputDevice[]>([]);
  const selectedInputDeviceId = ref(preferenceStorage.getItem("webspeak:input-device") ?? "");
  const selectedOutputDeviceId = ref(preferenceStorage.getItem("webspeak:output-device") ?? "");
  let committedInputDeviceId = selectedInputDeviceId.value;
  let committedOutputDeviceId = selectedOutputDeviceId.value;
  let inputDeviceTouched = false;
  let outputDeviceTouched = false;
  let inputDeviceGeneration = 0;
  let outputDeviceGeneration = 0;
  let deviceListGeneration = 0;
  const audioSinkRouter = createAudioSinkRouter();
  const outputDeviceSupported = ref(false);
  const audioPermission = ref<AudioPermission>("unknown");
  const microphonePermissionState = ref<MicrophonePermissionState>("unknown");
  const microphonePermissionFailure = ref<MicrophonePermissionFailure | null>(null);
  const microphonePermissionRetryPending = ref(false);
  const microphoneReady = ref(false);
  const microphoneGuidanceTarget = computed<MicrophoneGuidanceTarget>(() => detectMicrophoneGuidanceTarget());
  // True while the room is joined but speech is impossible because the
  // microphone was never acquired (permission dismissed/blocked or no device).
  const microphoneUnavailable = computed(() => state.connected && !microphoneReady.value && Boolean(state.microphoneError || microphonePermissionFailure.value));
  const microphoneProcessing = reactive<MicrophoneProcessingSettings>({
    echoCancellation: null,
    noiseSuppression: null,
    autoGainControl: null,
    agcActive: null,
    engine: "off",
    requestedEngine: "gtcrn",
    fallback: null,
    warning: null,
  });
  const audioContextState = ref<AudioContextState | "unknown">("unknown");
  const micLevel = ref(0);
  const microphoneTestActive = ref(false);
  const testAudioUrl = ref("");
  const testAudioDryUrl = ref("");
  const microphoneTest = createMicrophoneTest({
    prepare: async () => {
      await prepareInputDevices();
      if (!micStream) return null;
      return {
        dry: microphoneCapture?.dryStream ?? micStream,
        processed: microphoneCapture?.processedStream ?? micStream,
      };
    },
    onActive: active => { microphoneTestActive.value = active; },
    onUrl: url => { testAudioUrl.value = url; },
    onDryUrl: url => { testAudioDryUrl.value = url; },
    onStopped: () => { if (!state.connected) stopMicrophone(); },
    onError: error => { setMicrophoneError(error); },
  });
  const microphoneMuted = ref(false);
  const noiseSuppressionMode = ref<NoiseSuppressionMode>(options?.minimalAudio ? "browser" : "gtcrn");
  // Compatibility view for existing skins/tests: the old three-value field.
  const noiseSuppressionLevel = computed<StoredNoiseSuppressionLevel>(() => legacyNoiseSuppressionLevel(noiseSuppressionMode.value));
  const noiseSuppressionEnabled = computed(() => noiseSuppressionMode.value !== "off");
  let noiseSuppressionTouched = false;
  let microphoneAgcTouched = false;
  let committedNoiseSuppressionMode = noiseSuppressionMode.value;
  const inputVolume = ref(1);
  const microphoneAgc = ref(true);
  const outputVolume = ref(1);
  const outputMuted = ref(false);
  const notificationVolume = ref(0.5);
  // Master switch for non-voice prompts (channel enter/exit, connection, poke, private).
  // Voice, accompaniment and the microphone self-test never consult it.
  const notificationSoundsEnabled = ref(!options?.minimalAudio);
  const voxThreshold = ref(0.008);
  let voxAttack = 0;
  let voxRelease = 0;
  const VOX_HOLD = 15;
  const VOX_ATTACK_FRAMES = 1;
  const voxActivation = createVoiceActivation({ threshold: voxThreshold.value });
  let adaptiveGateOpen = false;
  watch(voxThreshold, value => voxActivation.setThreshold(value), { flush: "sync" });
  let convBuf = new Int16Array(1024);
  let accumBuf = new Int16Array(2048);
  let accumLen = 0;

  const volumes = reactive<Record<number, number>>({});
  const speakingIds = reactive(new Set<number>());
  const whisperTargetIds = reactive(new Set<number>());
  const whisperActive = ref(false);
  const speakingTimers = new Map<number, ReturnType<typeof setTimeout>>();
  const SPEAKING_HOLD_MS = 360;
  const AUDIO_FRAME_SAMPLES_20 = 960;
  const AUDIO_FRAME_BYTES_20 = AUDIO_FRAME_SAMPLES_20 * 2;
  let audioFrameSamples = AUDIO_FRAME_SAMPLES_20;
  let audioFrameBytes = AUDIO_FRAME_BYTES_20;
  const LEGACY_AUDIO_BUFFERED_FRAMES = 10;
  const ADAPTIVE_AUDIO_BUFFERED_FRAMES = 15;
  let maxAudioBufferedFrames = LEGACY_AUDIO_BUFFERED_FRAMES;
  let maxAudioBufferedBytes = audioFrameBytes * maxAudioBufferedFrames;
  const MAX_OPUS_BUFFERED_BYTES = 4_096;
  const OPUS_HINT_MAX_AGE_MS = 30_000;
  let lastOpusNetworkHintAt: number | null = null;
  let voiceProfile: "legacy" | "adaptive" = "legacy";
  let audioJitterMaxMs = 80;
  let audioFrameMs: 20 | 40 = 20;
  let audioUplinkCodecs: ("pcm" | "opus")[] = ["pcm"];
  // Compatibility mode with downlink v4 uses a dedicated, receive-only voice
  // WebSocket so control traffic and server-side batch timers never sit in the
  // audio path. WebRTC sessions never open this socket.
  let compatAudioSocket: WebSocket | null = null;
  let compatAudioTicketTimer: number | null = null;
  let compatAudioTicketPending = false;
  let compatAudioDownlinkVersion = 0;
  let compatAudioReconnectDelayMs = 1_000;
  let compatAudioHeartbeatTimer: number | null = null;
  let compatAudioPongTimer: number | null = null;
  let compatAudioMissedPongs = 0;
  const COMPAT_AUDIO_MIN_RECONNECT_MS = 1_000;
  const COMPAT_AUDIO_MAX_RECONNECT_MS = 10_000;
  const COMPAT_AUDIO_RECONNECT_JITTER = 0.2;
  const COMPAT_AUDIO_HEARTBEAT_MS = 25_000;
  const COMPAT_AUDIO_PONG_TIMEOUT_MS = 10_000;
  const remotePlayback = createCompatPlayback({
    getContext: getAudioCtx,
    getVolume: clientId => (volumes[clientId] ?? 1) * effectiveOutputVolume(),
    onDecodeError: () => audioDiagnostics.count("decodeErrors"),
    onDrop: () => audioDiagnostics.count("framesDropped"),
    mode: () => voiceProfile,
    maxBufferAheadMs: () => audioJitterMaxMs,
  });
  let webRtcStunServer = "";
  const voiceTransport = reactive({
    preference: "auto" as VoiceTransportPreference,
    webRtcAvailable: false,
    setPreference: setVoiceTransportPreference,
  });
  const webRtcEnabled = computed(() => voiceTransport.webRtcAvailable && voiceTransport.preference !== "websocket");
  let transportPreferenceTouched = false;
  let preferredRetryUsed = false;
  let webRtcFailed = false;
  let voiceIceServers: VoiceIceServer[] = [];
  let voiceIceTransportPolicy: VoiceIceTransportPolicy = "all";
  let voiceIceTransportPolicyBase: VoiceIceTransportPolicy = "all";
  let voiceAutoRelayRetry = true;
  let webRtcRetryCount = 0;
  let webRtcRetryTimer: number | null = null;
  function cancelWebRtcRetry(): void {
    if (webRtcRetryTimer !== null) window.clearTimeout(webRtcRetryTimer);
    webRtcRetryTimer = null;
  }

  function resumeCompatibilityAudio(): void {
    backgroundCallAvailable.value = false;
    backgroundCallActive.value = false;
    backgroundInputFailed = false;
    sendingAccompaniment = false;
    if (!webRtcFailed) remotePlayback.clearAll();
    resumeCompatibilityCapture();
    if (isCompatAudioDownlinkVersion(compatAudioDownlinkVersion) && !compatAudioSocket) requestCompatAudioTicket();
  }

  const webrtc = createWebRtcTransport({
    stunServer: () => webRtcStunServer,
    iceServers: () => voiceIceServers,
    iceTransportPolicy: () => voiceIceTransportPolicy,
    prepareMicrophone: async () => {
      await ensureMicrophone();
      return micStream ? { context: microphoneCapture ? getAudioCtx() : null, stream: micStream,
        processedStream: microphoneCapture?.processedStream ?? micStream } : null;
    },
    muted: () => microphoneMuted.value,
    inputVolume: () => inputVolume.value,
    accompanimentActive: () => accompanimentActive.value && !backgroundCallActive.value,
    backgrounded: () => (platform() === "desktop" ? false : document.visibilityState !== "visible"),
    onInputRoute(native) {
      const changed = backgroundCallActive.value !== native;
      backgroundCallActive.value = native;
      backgroundInputFailed = false;
      syncCallMediaSession();
      sessionTrace.record("call.input", { native, result: "applied" });
      recordBackgroundCapture("input-route");
      if (changed) syncAccompanimentOutput();
    },
    onInputRouteError() {
      backgroundInputFailed = true;
      syncCallMediaSession();
      sessionTrace.record("call.input", { result: "failed" });
    },
    releaseAccompaniment: () => accompaniment.stop(),
    onLevel(rms, track) {
      // The meter taps the microphone before manual gain and accompaniment.
      // Native background capture bypasses the software volume control.
      const level = rms === null || microphoneMuted.value || !track.enabled
        ? 0 : rms * (backgroundCallActive.value ? 1 : inputVolume.value);
      micLevel.value = Math.min(1, level * 6);
      if (level >= voxThreshold.value) markSpeaking(state.tsClientId);
      else if (state.tsClientId) clearSpeaking(state.tsClientId);
    },
    onReady() {
      // An automatic relay retry succeeds while `webRtcFailed` is still false;
      // compatibility playback may have been running during either the retry or
      // the initial negotiation and must always be stopped once WebRTC is ready.
      webRtcFailed = false;
      backgroundCallAvailable.value = true;
      state.webrtcReconnecting = false;
      webRtcRetryCount = 0;
      preferredRetryUsed = false;
      cancelWebRtcRetry();
      stopCaptureGraph();
      // WebRTC owns playback once ready, including when it wins during the
      // initial negotiation window. Drop any compatibility socket/audio opened
      // meanwhile so two downlinks cannot be mixed.
      closeCompatAudioSocket();
      remotePlayback.clearAll();
      clearAudioNotice("WEBRTC_FAILED");
      clearAudioNotice("WEBRTC_RETRYING");
      sessionTrace.record("webrtc.media", { state: "active" });
      syncWebRtcMemberVolumes();
      syncCallMediaSession();
      recordBackgroundCapture("webrtc-ready");
      syncAutomaticCallInput();
    },
    onConnectionState(stateName) { sessionTrace.record("webrtc.connection", { state: stateName }); },
    qualityStatsEnabled: () => voiceProfile === "adaptive",
    onQualityStats(snapshot) {
      const loss = snapshot.remoteInbound?.packetLossPercent ?? snapshot.inbound?.packetLossPercent ?? null;
      opusUplink.setNetworkHints({ packetLossPct: loss });
      lastOpusNetworkHintAt = loss === null ? null : performance.now();
    },
    onReconnecting() {
      state.webrtcReconnecting = true;
      resumeCompatibilityAudio();
      clearAudioNotice("WEBRTC_FAILED");
      setAudioNotice("WEBRTC_RETRYING", "实时语音连接中断，正在重新连接；兼容语音会继续工作");
      sessionTrace.record("webrtc.reconnect", { reason: "disconnected" });
    },
    onIceCandidateError(errorCode, url) {
      sessionTrace.record("webrtc.icecandidateerror", { errorCode, ...(url ? { url: url.slice(0, 300) } : {}) });
    },
    async onFailure(reason, isCurrent) {
      if (!isCurrent()) return;
      const code = safeClientErrorCode(reason) || "WEBRTC_UNAVAILABLE";
      const canRetry = code !== "WEBRTC_DISABLED" && code !== "WEBRTC_NO_RELAY";
      sessionTrace.record("webrtc.failed", { code });
      resumeCompatibilityAudio();
      // Direct UDP through a tunnel often fails without an ICE failure event
      // that names the cause. If a TURN server is configured, make one
      // automatic relay-only attempt while compatibility audio keeps playing.
      if (canRetry && !webRtcFailed && webRtcRetryCount < 1 && voiceAutoRelayRetry
        && voiceIceTransportPolicy !== "relay" && hasVoiceTurnServer(voiceIceServers)) {
        webRtcRetryCount++;
        voiceIceTransportPolicy = "relay";
        state.webrtcReconnecting = true;
        setAudioNotice("WEBRTC_RETRYING", "实时语音直连失败，正在通过 TURN 中继重试；兼容音频会继续播放");
        sessionTrace.record("webrtc.relay-retry", { code });
        cancelWebRtcRetry();
        webRtcRetryTimer = window.setTimeout(() => {
          if (!isCurrent()) return;
          webRtcRetryTimer = null;
          const socket = ws.value;
          if (!state.connected || !socket || socket.readyState !== WebSocket.OPEN) return;
          void startWebRtcTransport(voiceConnection.generation, socket).catch(error => {
            state.webrtcReconnecting = false;
            if (!state.connected) return;
            // `webrtc.start` can reject before it ever reports onFailure
            // (microphone permission, missing device, ICE setup). Without
            // settling the retry state here the banner would stay on
            // "retrying" forever while compatibility audio keeps playing.
            webRtcFailed = true;
            clearAudioNotice("WEBRTC_RETRYING");
            const retryCode = safeClientErrorCode(error) || "WEBRTC_UNAVAILABLE";
            setAudioNotice("WEBRTC_FAILED", webRtcFailureMessage(retryCode));
            setMicrophoneError(error);
          });
        }, 3_000);
        return;
      }
      webRtcFailed = true;
      state.webrtcReconnecting = false;
      cancelWebRtcRetry();
      clearAudioNotice("WEBRTC_RETRYING");
      setAudioNotice("WEBRTC_FAILED", webRtcFailureMessage(code));
      // Prefer WebRTC gives a transient network failure one more chance after
      // normal ICE/relay fallback. Keep both directions of WebSocket audio live.
      if (canRetry && voiceTransport.preference === "webrtc" && !preferredRetryUsed) {
        preferredRetryUsed = true;
        webRtcRetryTimer = window.setTimeout(() => {
          if (!isCurrent() || voiceTransport.preference !== "webrtc") return;
          webRtcRetryTimer = null;
          void reconnectWebRtc();
        }, 10_000);
      }
    },
    playback: {
      context: () => null,
      volume: effectiveOutputVolume,
      onEndpoint(output) {
        if (!selectedOutputDeviceId.value || !output.setSinkId) return;
        const deviceId = selectedOutputDeviceId.value;
        const generation = outputDeviceGeneration;
        void audioSinkRouter.set(output, deviceId, () => generation === outputDeviceGeneration
          && webrtc.output === output && selectedOutputDeviceId.value === deviceId).catch(() => undefined);
      },
      onBlocked(blocked) {
        if (blocked) setAudioNotice("PLAYBACK_BLOCKED", "浏览器阻止了音频自动播放，暂时听不到其他成员的声音：请点击页面任意位置，或在地址栏允许本站播放声音");
        else clearAudioNotice("PLAYBACK_BLOCKED");
      },
      onPlaying: syncAudioContextNotice,
    },
  });
  const callMediaSession = createCallMediaSession({
    resume() {
      // A media Play command resumes listening only. Unmuting needs an explicit
      // microphone action, never a page visibility or system playback event.
      outputMuted.value = false;
      applyOutputVolume();
      webrtc.resumePlayback();
    },
    pause() {
      setMicrophoneMuted(true);
      outputMuted.value = true;
      applyOutputVolume();
    },
    toggleMicrophone: () => setMicrophoneMuted(!microphoneMuted.value),
    hangup: () => disconnect(),
    onEvent: (event, data) => sessionTrace.record(event, data),
  });
  function syncCallMediaSession(): void {
    const track = micStream?.getAudioTracks()[0];
    backgroundCallInterrupted.value = Boolean(backgroundCallAvailable.value && track
      && !microphoneMuted.value && inputVolume.value > 0 && (track.muted || track.readyState !== "live" || backgroundInputFailed));
    callMediaSession.sync({ active: state.connected && backgroundCallAvailable.value,
      muted: microphoneMuted.value || inputVolume.value === 0,
      microphoneReady: track?.readyState === "live",
      outputMuted: outputMuted.value, title: serverInfo.value?.name || "WebSpeak" });
  }
  watch([() => state.connected, backgroundCallAvailable, microphoneMuted, inputVolume, outputMuted, serverInfo], syncCallMediaSession);
  function recordBackgroundCapture(reason: string): void {
    if (!state.connected || !backgroundCallAvailable.value) return;
    const track = micStream?.getAudioTracks()[0];
    const visibility = document.visibilityState ?? "unknown";
    const peer = webrtc.peer;
    const owner = voiceConnection.generation;
    const requestedAtMs = Date.now();
    sessionTrace.record("call.capture", { reason, visibility, userMuted: microphoneMuted.value,
      enabled: track?.enabled ?? false, muted: track?.muted ?? false, track: track?.readyState ?? "missing",
      native: backgroundCallActive.value, peer: peer?.connectionState ?? "missing" });
    if (!peer?.getStats) return;
    let sample: Promise<RTCStatsReport>;
    try { sample = peer.getStats(); } catch { return; }
    void sample.then(report => {
      if (owner !== voiceConnection.generation || webrtc.peer !== peer || !backgroundCallAvailable.value) return;
      report.forEach(raw => {
        const stat = raw as unknown as Record<string, unknown>;
        if ((stat.kind ?? stat.mediaType) !== "audio" || !["outbound-rtp", "media-source"].includes(String(stat.type))) return;
        const number = (key: string) => typeof stat[key] === "number" && Number.isFinite(stat[key]) ? stat[key] as number : null;
        sessionTrace.record("call.uplink", { reason, visibility, source: String(stat.type),
          requestedAtMs, sampleTimestampMs: number("timestamp"),
          packets: number("packetsSent"), bytes: number("bytesSent"),
          levelPermille: number("audioLevel") === null ? null : number("audioLevel")! * 1000,
          energyMicro: number("totalAudioEnergy") === null ? null : number("totalAudioEnergy")! * 1_000_000,
          samplesDuration: number("totalSamplesDuration") });
      });
    }).catch(() => undefined);
  }
  const EMPTY_COUNTERS: MediaCounters = {
    packetsSent: null, bytesSent: null, totalSamplesDuration: null, totalAudioEnergy: null,
  };

  async function captureBackgroundBaseline(visibilityGeneration: number): Promise<void> {
    const peer = webrtc.peer;
    if (!peer) return;
    let report: RTCStatsReport;
    try { report = await peer.getStats(); } catch { return; }
    if (visibilityGeneration !== callVisibilityGeneration || !state.connected || webrtc.peer !== peer) return;
    const entries: Record<string, unknown>[] = [];
    report.forEach(raw => { entries.push(raw as unknown as Record<string, unknown>); });
    backgroundBaseline = { rtp: summarizeStats(entries), atMs: Date.now() };
  }

  async function evaluateForegroundHealth(visibilityGeneration: number, allowDegrade = true): Promise<void> {
    if (platform() !== "desktop") return;
    const peer = webrtc.peer;
    if (!peer) return;
    let report: RTCStatsReport;
    try { report = await peer.getStats(); } catch { return; }
    if (visibilityGeneration !== callVisibilityGeneration || callPageHidden || document.visibilityState !== "visible"
      || platform() !== "desktop" || !state.connected || !backgroundCallAvailable.value || webrtc.peer !== peer) return;
    const entries: Record<string, unknown>[] = [];
    report.forEach(raw => { entries.push(raw as unknown as Record<string, unknown>); });
    const after = summarizeStats(entries);
    const track = micStream?.getAudioTracks()[0];
    const wallMs = backgroundBaseline ? Date.now() - backgroundBaseline.atMs : null;
    const health = evaluateBackgroundHealth({
      before: backgroundBaseline?.rtp ?? EMPTY_COUNTERS,
      after,
      contextState: audioCtx?.state ?? null,
      trackState: track?.readyState ?? null,
      trackMuted: track?.muted ?? null,
      wallMs,
    });
    sessionTrace.record("call.health", {
      reason: health.reason,
      degrade: health.degrade,
      networkSuspect: health.networkSuspect,
      packetsSent: health.delta.packetsSent,
      bytesSent: health.delta.bytesSent,
      samplesDuration: health.delta.totalSamplesDuration,
      audioEnergy: health.delta.totalAudioEnergy,
      wallMs: health.wallMs,
      contextState: audioCtx?.state ?? null,
    });
    if (health.degrade) {
      // Degrade only on the first stall of a visible cycle. The sender switches to the
      // raw microphone right now, so the notice below ("已切回系统原始输入") describes what
      // already happened instead of waiting for the next hide (external review I1).
      if (allowDegrade && !backgroundDegradeSuppressed && !forceLegacyInput) {
        forceLegacyInput = true;
        void webrtc.setBackgrounded(true);
        if (!backgroundStallNoticeShown) {
          backgroundStallNoticeShown = true;
          setAudioNotice("BACKGROUND_PROCESSING_STALLED", "后台音频处理未运行，已切回系统原始输入");
        }
      }
    } else if (health.reason === "healthy" && forceLegacyInput) {
      // Contract §5 self-heal, now reachable: a recovered chain returns to the processed
      // track on the foreground pass instead of staying raw until the call ends. One
      // healthy sample is enough to clear the override, and the rest of this visible
      // cycle will not degrade again (external review I2).
      forceLegacyInput = false;
      backgroundDegradeSuppressed = true;
      backgroundStallNoticeShown = false;
      clearAudioNotice("BACKGROUND_PROCESSING_STALLED");
      void webrtc.setBackgrounded(false);
    }
  }

  function syncAutomaticCallInput(hidden = document.visibilityState !== "visible"): void {
    // Pre-guard: unchanged from the original routing.
    if (!state.connected || !backgroundCallAvailable.value || !webrtc.peer) return;
    callPageHidden = hidden;
    const visibilityGeneration = ++callVisibilityGeneration;
    const currentPlatform = platform();
    if (currentPlatform === "desktop") {
      // Keep outgoing media in sync immediately. Stats may be late or unavailable.
      syncAccompanimentOutput();
      if (hidden) {
        backgroundDegradeSuppressed = false;
        backgroundBaseline = null;
        void captureBackgroundBaseline(visibilityGeneration);
      }
    }
    // Mobile/shell or an active legacy override: the original background-input
    // branch runs verbatim — calls, arguments and timing are untouched.
    if (currentPlatform !== "desktop" || forceLegacyInput) {
      if (hidden) {
        void webrtc.setBackgrounded(true);
        return;
      }
      if (currentPlatform === "desktop" && forceLegacyInput) {
        // Sample health here instead of trusting context.state alone: the legacy branch
        // used to skip the foreground check entirely, so a degraded call could never
        // reach the contract §5 self-heal (external review I2).
        void evaluateForegroundHealth(visibilityGeneration, false);
        return;
      }
      const peer = webrtc.peer, context = audioCtx, owner = voiceConnection.generation;
      const restore = () => {
        if (owner === voiceConnection.generation && webrtc.peer === peer && state.connected
          && backgroundCallAvailable.value && document.visibilityState === "visible"
          && context === audioCtx && context?.state === "running") void webrtc.setBackgrounded(false);
      };
      if (context?.state === "running") restore();
      else if (context && context.state !== "closed") {
        void webrtc.setBackgrounded(true);
        try { void context.resume().then(restore).catch(() => undefined); } catch { /* keep native audio until a later gesture */ }
      }
      return;
    }
    // Desktop keeps the processed input while hidden.
    if (!hidden) void evaluateForegroundHealth(visibilityGeneration);
  }
  const resumeVisibleCall = () => {
    if (!state.connected || !backgroundCallAvailable.value) return;
    recordBackgroundCapture("visibility");
    syncAutomaticCallInput();
    if (document.visibilityState === "visible") {
      syncCallMediaSession();
      callMediaSession.refresh();
      webrtc.resumePlayback();
    }
  };
  const backgroundPageHide = () => {
    syncAutomaticCallInput(true);
    // A page can be frozen or discarded without a visibilitychange event. This
    // best-effort ping is the last chance to tell the gateway the page was
    // hidden before the socket died.
    sendGatewayHeartbeat();
  };
  document.addEventListener("visibilitychange", resumeVisibleCall);
  window.addEventListener("pageshow", resumeVisibleCall);
  window.addEventListener("pagehide", backgroundPageHide);

  // Gateway liveness check on returning to the foreground. It is separate from
  // resumeVisibleCall because that path intentionally does nothing while the
  // page believes it is disconnected.
  const gatewayVisibilityCheck = () => {
    if (document.visibilityState !== "visible") {
      foregroundProbe++;
      lastGatewayProbeAt = 0;
      // Best effort: tell the gateway the page is hidden so its logs can
      // distinguish a backgrounded socket from a desktop focus switch.
      sendGatewayHeartbeat();
      return;
    }
    if (!autoReconnectEnabled || !lastConnection || state.connecting) return;
    // visibilitychange and pageshow both fire on the same return to the
    // foreground. A running attempt already owns the socket.
    if (gatewayAttemptRunning) return;
    const socket = ws.value;
    // During TeamSpeak recovery the gateway still owns the live socket and
    // identity lease. A foreground event must not start a competing ticket.
    if (!state.connected && socket?.readyState !== WebSocket.OPEN) {
      if (reconnectTimer !== null) scheduleAutoReconnect("visibility", "reconnect", { immediate: true });
      else if (sessionEstablished) forceGatewayReconnect("visibility-socket");
      return;
    }
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      forceGatewayReconnect("visibility-socket");
      return;
    }
    const now = Date.now();
    if (now - lastGatewayProbeAt < GATEWAY_FOREGROUND_DEBOUNCE_MS) return;
    lastGatewayProbeAt = now;
    const probe = ++foregroundProbe;
    const generation = voiceConnection.generation;
    sessionTrace.record("gateway.probe", { state: "sent", visibility: document.visibilityState });
    void commands.sendAndWait("clientPing", { visibility: document.visibilityState }, GATEWAY_PROBE_TIMEOUT_MS).then(() => {
      if (generation === voiceConnection.generation && probe === foregroundProbe) sessionTrace.record("gateway.probe", { state: "ok" });
    }).catch(() => {
      if (generation !== voiceConnection.generation || probe !== foregroundProbe || !autoReconnectEnabled
        || document.visibilityState !== "visible" || (!state.connected && !state.reconnecting)) return;
      sessionTrace.record("gateway.probe", { state: "timeout" });
      forceGatewayReconnect("probe-timeout");
    });
  };
  document.addEventListener("visibilitychange", gatewayVisibilityCheck);
  window.addEventListener("pageshow", gatewayVisibilityCheck);

  onScopeDispose(() => {
    cancelAutoReconnect();
    stopGatewayHeartbeat();
    callMediaSession.dispose();
    document.removeEventListener("visibilitychange", resumeVisibleCall);
    window.removeEventListener("pageshow", resumeVisibleCall);
    window.removeEventListener("pagehide", backgroundPageHide);
    document.removeEventListener("visibilitychange", gatewayVisibilityCheck);
    window.removeEventListener("pageshow", gatewayVisibilityCheck);
  });

  function webRtcCarriesAudio(): boolean {
    return webrtc.active && !webRtcFailed;
  }

  const audioDiagnostics = createAudioDiagnostics({
    source() {
      const socket = ws.value;
      if (!socket || socket.readyState !== WebSocket.OPEN || !state.connected) return null;
      const peer = webrtc.peer;
      return { socket, connection: voiceConnection.generation, transportGeneration: webrtc.generation, peer,
        transport: webRtcFailed ? "websocket" : webrtc.active ? "webrtc" : peer ? "negotiating" : "websocket" };
    },
    presentation({ peer }) {
      return {
        microphoneMuted: microphoneMuted.value,
        microphoneReady: Boolean(micStream?.getAudioTracks().some(track => track.readyState === "live" && !track.muted)),
        microphonePermission: audioPermission.value,
        playbackState: peer && !webRtcFailed
          ? webrtc.output ? webrtc.output.paused ? "paused" : "playing" : "unavailable"
          : audioCtx ? audioCtx.state === "running" ? "playing" : "paused" : null,
      };
    },
    send: (source, sequence) => source.socket.send(JSON.stringify({ type: "audioStatsProbe", payload: { sequence } })),
    bufferStats: () => remotePlayback.getStats(),
  });
  let opusStreamOpen = false;
  const opusUplink = createOpusUplink({
    availableBytes: () => MAX_OPUS_BUFFERED_BYTES - (ws.value?.bufferedAmount ?? MAX_OPUS_BUFFERED_BYTES),
    send(frame) {
      const socket = ws.value;
      if (!socket || socket.readyState !== WebSocket.OPEN || socket.bufferedAmount + frame.byteLength > MAX_OPUS_BUFFERED_BYTES
        || microphoneMuted.value || microphoneTestActive.value || inputVolume.value === 0 || webRtcCarriesAudio()) return false;
      try { socket.send(frame); return true; } catch { return false; }
    },
    onDrop: () => audioDiagnostics.count("framesDropped"),
    onFallback: reason => sessionTrace.record("audio.opus.fallback", { reason: reason.slice(0, 120) }),
  });

  function initOpusUplink(): void {
    const connection = voiceConnection.generation;
    void opusUplink.init().then(active => {
      if (connection === voiceConnection.generation && voiceProfile === "adaptive" && audioUplinkCodecs.includes("opus")) {
        sessionTrace.record("audio.opus", { state: active ? "active" : "pcm-fallback" });
      }
    });
  }

  function resetAdaptiveUplink(): void {
    if (voiceProfile !== "adaptive") return;
    voxActivation.reset();
    adaptiveGateOpen = false;
    accumLen = 0;
    if (opusStreamOpen) {
      opusStreamOpen = false;
      opusUplink.resetStream();
    }
  }

  // Mute/self-test and routing changes retire locally queued audio before any
  // command can change its destination at the gateway.
  watch([
    microphoneMuted,
    microphoneTestActive,
    () => inputVolume.value === 0,
    () => whisperActive.value ? [...whisperTargetIds].sort((a, b) => a - b).join(",") : "",
  ], resetAdaptiveUplink, { flush: "sync" });
  watch(() => channels.find(channel => channel.members?.some(member => member.id === state.tsClientId))?.id ?? null,
    (channel, previous) => { if (channel && previous && channel !== previous) resetAdaptiveUplink(); });

  async function saveAudioPreferences(): Promise<void> {
    // The lightweight controls must not overwrite the full client's audio choices.
    if (options?.minimalAudio) {
      await saveLocalPreferences({
        schemaVersion: 1, microphoneMuted: microphoneMuted.value, outputVolume: outputVolume.value,
      });
      return;
    }
    await saveLocalPreferences({
      schemaVersion: 1,
      preferredInputDeviceId: committedInputDeviceId,
      inputDeviceId: committedInputDeviceId,
      microphoneMuted: microphoneMuted.value,
      noiseSuppressionEnabled: committedNoiseSuppressionMode !== "off",
      noiseSuppressionMode: committedNoiseSuppressionMode,
      noiseSuppressionLevel: legacyNoiseSuppressionLevel(committedNoiseSuppressionMode),
      voxThreshold: voxThreshold.value,
      inputGain: inputVolume.value,
      microphoneAgc: microphoneAgc.value,
      outputVolume: outputVolume.value,
      notificationVolume: notificationVolume.value,
      notificationSoundsEnabled: notificationSoundsEnabled.value,
      preferredOutputDeviceId: committedOutputDeviceId,
      volumesByUid: { ...storedVolumesByUid },
      accompanimentWhileHidden: accompanimentWhileHidden.value,
    });
  }

  function syncKnownMemberVolumes(): void {
    const updatedIds = applySavedMemberVolumes(members, storedVolumesByUid, volumes);
    if (!updatedIds.length) return;
    for (const clientId of updatedIds) remotePlayback.updateVolume(clientId);
    syncWebRtcMemberVolumes();
  }

  const audioPreferencesReady = loadLocalPreferences().then((preferences) => {
    if (!transportPreferenceTouched && (preferences.voiceTransport === "webrtc" || preferences.voiceTransport === "websocket")) {
      voiceTransport.preference = preferences.voiceTransport;
    }
    if (!inputDeviceTouched) {
      if (!selectedInputDeviceId.value) selectedInputDeviceId.value = preferences.preferredInputDeviceId ?? preferences.inputDeviceId ?? "";
      committedInputDeviceId = selectedInputDeviceId.value;
    }
    if (typeof preferences.microphoneMuted === "boolean") microphoneMuted.value = preferences.microphoneMuted;
    if (!noiseSuppressionTouched) {
      const storedMode = migrateStoredNoiseSuppression({
        mode: preferences.noiseSuppressionMode,
        level: preferences.noiseSuppressionLevel,
        enabled: preferences.noiseSuppressionEnabled,
      });
      noiseSuppressionMode.value = options?.minimalAudio && storedMode !== "off" ? "browser" : storedMode;
      committedNoiseSuppressionMode = noiseSuppressionMode.value;
    }
    if (typeof preferences.voxThreshold === "number") voxThreshold.value = clamp(preferences.voxThreshold, 0.001, 0.08);
    if (typeof preferences.inputGain === "number") inputVolume.value = Math.max(0, Math.min(1, preferences.inputGain));
    if (typeof preferences.microphoneAgc === "boolean" && !microphoneAgcTouched) microphoneAgc.value = preferences.microphoneAgc;
    if (typeof preferences.outputVolume === "number") outputVolume.value = Math.max(0, Math.min(1, preferences.outputVolume));
    if (!outputDeviceTouched) {
      if (!selectedOutputDeviceId.value) selectedOutputDeviceId.value = preferences.preferredOutputDeviceId ?? "";
      committedOutputDeviceId = selectedOutputDeviceId.value;
    }
    if (typeof preferences.notificationVolume === "number") notificationVolume.value = clamp(preferences.notificationVolume, 0, 1);
    // Absent key (older profiles) means "on": nobody loses their prompts after upgrading.
    if (!options?.minimalAudio && typeof preferences.notificationSoundsEnabled === "boolean") {
      notificationSoundsEnabled.value = preferences.notificationSoundsEnabled;
    }
    Object.assign(storedVolumesByUid, preferences.volumesByUid ?? {});
    if (typeof preferences.accompanimentWhileHidden === "boolean") {
      accompanimentWhileHidden.value = preferences.accompanimentWhileHidden;
    }
    syncKnownMemberVolumes();
  });

  function markSpeaking(clientId: number): void {
    if (!clientId) return;
    speakingIds.add(clientId);
    const previous = speakingTimers.get(clientId);
    if (previous) clearTimeout(previous);
    const timer = setTimeout(() => {
      speakingIds.delete(clientId);
      speakingTimers.delete(clientId);
    }, SPEAKING_HOLD_MS);
    speakingTimers.set(clientId, timer);
  }

  function clearSpeaking(clientId: number): void {
    const timer = speakingTimers.get(clientId);
    if (timer) clearTimeout(timer);
    speakingTimers.delete(clientId);
    speakingIds.delete(clientId);
  }

  function clearSpeakingState(): void {
    for (const timer of speakingTimers.values()) clearTimeout(timer);
    speakingTimers.clear();
    speakingIds.clear();
  }

  function effectiveOutputVolume(): number {
    return outputMuted.value ? 0 : outputVolume.value;
  }

  function applyOutputVolume(): void {
    const level = effectiveOutputVolume();
    remotePlayback.updateVolumes();
    webrtc.setOutputVolume(level);
    if (level <= 0) cancelChannelPrompt();
  }

  function getAudioCtx(): SinkAudioContext {
    if (!audioCtx) {
      audioCtx = new AudioContext({ sampleRate: 48000, latencyHint: "interactive" }) as SinkAudioContext;
      audioContextState.value = audioCtx.state;
      audioCtx.addEventListener("statechange", () => {
        if (audioCtx) {
          audioContextState.value = audioCtx.state;
          sessionTrace.record("audio.context", { state: audioCtx.state });
        }
      });
      outputDeviceSupported.value = typeof audioCtx.setSinkId === "function"
        || typeof (HTMLMediaElement.prototype as SinkAudioElement).setSinkId === "function";
      if (selectedOutputDeviceId.value && outputDeviceSupported.value) {
        void setAudioSink(audioCtx, selectedOutputDeviceId.value).catch(() => undefined);
      }
    }
    return audioCtx;
  }

  function clamp(value: number, minimum: number, maximum: number): number {
    return Math.max(minimum, Math.min(maximum, value));
  }

  /**
   * Microphone failures are a degraded state, not a connection failure: the room
   * stays joined, so they get their own slot instead of taking over `error`.
   */
  function setMicrophoneError(error: unknown): string {
    if (error instanceof CancelledMediaOperation) return "";
    const failure = normalizeMicrophoneFailure(error);
    state.microphoneErrorCode = failure.code;
    state.microphoneError = failure.message;
    return failure.message;
  }

  function clearMicrophoneError(): void {
    state.microphoneError = "";
    state.microphoneErrorCode = "";
  }

  /** Non-fatal audio notice (WebRTC failure, blocked autoplay, device list failure...). */
  function webRtcFailureMessage(reason: string): string {
    return `实时语音（WebRTC）不可用（错误代码：${reason}）。已自动切换到兼容传输（PCM/Opus over WebSocket）保通话；你仍在当前语音会话中，可点击“重新连接 WebRTC”重试`;
  }

  function setAudioNotice(code: string, message: string): void {
    state.audioNoticeCode = safeClientErrorCode(code) || "AUDIO_NOTICE";
    state.audioNotice = message;
  }

  function clearAudioNotice(code?: string): void {
    if (code && state.audioNoticeCode !== safeClientErrorCode(code)) return;
    state.audioNotice = "";
    state.audioNoticeCode = "";
  }

  /** A suspended AudioContext silently swallows capture: say so instead of pretending. */
  function syncAudioContextNotice(): void {
    if (!backgroundCallActive.value && audioCtx && audioCtx.state === "suspended") {
      setAudioNotice("AUDIO_CONTEXT_SUSPENDED", "浏览器的音频处理被暂停（需要一次页面交互），麦克风与扬声器可能无声：请点击页面任意位置后重试");
    } else {
      clearAudioNotice("AUDIO_CONTEXT_SUSPENDED");
    }
  }

  function audioNoticeMessage(code: string, detail?: unknown): string {
    const detailText = safeClientErrorDetail(detail);
    if (code === "AUDIO_ENCODER_UNAVAILABLE") {
      return `麦克风声音未能发送：语音网关的音频编码器不可用（错误代码：${code}）${detailText ? `：${detailText}` : ""}，请联系管理员`;
    }
    return `音频链路异常（错误代码：${code}）${detailText ? `：${detailText}` : ""}，麦克风声音可能没有发送给其他成员`;
  }

  async function setAudioSink(ctx: SinkAudioContext, deviceId: string): Promise<void> {
    const generation = outputDeviceGeneration;
    const output = webrtc.output;
    const isCurrent = () => generation === outputDeviceGeneration && audioCtx === ctx
      && selectedOutputDeviceId.value === deviceId;
    const mediaSinkSupported = typeof (HTMLMediaElement.prototype as SinkAudioElement).setSinkId === "function";
    if (!ctx.setSinkId && !mediaSinkSupported) {
      outputDeviceSupported.value = false;
      if (deviceId) throw new Error("当前浏览器不支持扬声器设备选择，将使用默认输出设备");
      return;
    }
    outputDeviceSupported.value = true;
    if (ctx.setSinkId) await audioSinkRouter.set(ctx, deviceId, isCurrent);
    if (output?.setSinkId) await audioSinkRouter.set(output, deviceId, () => isCurrent() && output === webrtc.output);
  }

  function checkSupport(): string | null {
    if (typeof window === "undefined") return null;
    if (!window.isSecureContext) return "语音功能需要 HTTPS 安全连接";
    if (!navigator.mediaDevices?.getUserMedia) return "当前浏览器不支持麦克风访问";
    if (typeof AudioContext === "undefined") return "当前浏览器不支持 Web Audio 音频处理";
    if (typeof AudioDecoder === "undefined") return "当前浏览器不支持音频解码，请使用最新版 Chrome 或 Edge";
    return null;
  }

  function audioWorkletSupported(ctx: AudioContext): boolean {
    return typeof AudioWorkletNode !== "undefined" && Boolean(ctx.audioWorklet);
  }

  function microphoneConstraints(plan: DenoisePlan): MediaTrackConstraints {
    const constraints: MediaTrackConstraints = {
      sampleRate: { ideal: 48000 },
      channelCount: { ideal: 1 },
      echoCancellation: true,
      // Model-based denoise and the browser suppressor are mutually exclusive:
      // Chrome's NS smears speech before GTCRN/RNNoise sees it.
      noiseSuppression: plan.requestBrowserNs,
      // Keep the microphone's natural dynamics. Browser AGC can make speech
      // pump in volume, especially while background noise changes.
      autoGainControl: false,
    };
    if (selectedInputDeviceId.value) constraints.deviceId = { exact: selectedInputDeviceId.value };
    return constraints;
  }

  async function refreshAudioDevices(): Promise<void> {
    const generation = ++deviceListGeneration;
    const sequence = voiceConnection.generation;
    const isCurrent = () => generation === deviceListGeneration && sequence === voiceConnection.generation;
    if (!navigator.mediaDevices?.enumerateDevices) {
      inputDevices.length = 0;
      outputDevices.length = 0;
      setAudioNotice("DEVICE_LIST_UNAVAILABLE", "无法读取音频设备列表，将使用浏览器默认音频设备：请在系统或浏览器隐私设置中允许读取设备信息");
      return;
    }
    let devices: MediaDeviceInfo[];
    try {
      devices = await navigator.mediaDevices.enumerateDevices();
      if (!isCurrent()) return;
      clearAudioNotice("DEVICE_LIST_UNAVAILABLE");
    } catch {
      if (!isCurrent()) return;
      // enumerateDevices rejects when the device list is blocked (for example in a
      // locked-down iframe). Use the browser defaults and explain the limitation.
      inputDevices.length = 0;
      outputDevices.length = 0;
      setAudioNotice("DEVICE_LIST_UNAVAILABLE", "无法读取音频设备列表，将使用浏览器默认音频设备：请在系统或浏览器隐私设置中允许读取设备信息");
      return;
    }
    const microphones = devices
      .filter((device) => device.kind === "audioinput")
      .map((device) => ({ deviceId: device.deviceId, label: device.label, groupId: device.groupId }));
    const speakers = devices
      .filter((device) => device.kind === "audiooutput")
      .map((device) => ({ deviceId: device.deviceId, label: device.label, groupId: device.groupId }));
    inputDevices.splice(0, inputDevices.length, ...microphones);
    outputDevices.splice(0, outputDevices.length, ...speakers);
    const missingInput = selectedInputDeviceId.value && !microphones.some(device => device.deviceId === selectedInputDeviceId.value);
    const missingOutput = selectedOutputDeviceId.value && !speakers.some(device => device.deviceId === selectedOutputDeviceId.value);
    // Use the normal configuration transactions: a replacement input must also
    // restart WebRTC, and rejected fallbacks must not be saved as successful.
    const fallbackOperations: Promise<void>[] = [];
    if (missingInput) fallbackOperations.push(setInputDevice(""));
    if (missingOutput) fallbackOperations.push(setOutputDevice(""));
    await Promise.allSettled(fallbackOperations);
  }

  async function refreshInputDevices(): Promise<void> {
    await refreshAudioDevices();
  }

  function handleCaptureChunk(input: Float32Array, rms?: number): void {
    if (!input.length) return;
    const measuredRms = typeof rms === "number" && Number.isFinite(rms) && rms >= 0 ? rms : computeFrameRms(input);
    micLevel.value = Math.min(1, measuredRms * 6);
    const socket = ws.value;
    const canSend = !microphoneMuted.value && !microphoneTestActive.value
      && !webRtcCarriesAudio() && socket?.readyState === WebSocket.OPEN;

    if (voiceProfile === "adaptive") {
      if (!canSend || !socket || inputVolume.value === 0) {
        resetAdaptiveUplink();
        return;
      }
      handleAdaptiveCaptureChunk(socket, input, measuredRms);
      return;
    }

    if (!canSend || !socket || !voxGate(input)) {
      accumLen = 0;
      if (opusStreamOpen) {
        opusStreamOpen = false;
        opusUplink.resetStream();
      }
      if (microphoneMuted.value) {
        voxAttack = 0;
        voxRelease = 0;
      }
      return;
    }
    sendCompatibilitySamples(socket, input);
  }

  function handleAdaptiveCaptureChunk(socket: WebSocket, input: Float32Array, rms: number): void {
    const result = voxActivation.push(input, undefined, rms);
    const opening = result.active && !adaptiveGateOpen;
    adaptiveGateOpen = result.active;
    if (opening) {
      accumLen = 0;
      if (lastOpusNetworkHintAt !== null && performance.now() - lastOpusNetworkHintAt > OPUS_HINT_MAX_AGE_MS) {
        lastOpusNetworkHintAt = null;
        opusUplink.setNetworkHints(null);
      }
      startAdaptiveUtterance(socket, result.preRollFrames, input.length);
    }
    if (result.send) {
      sendCompatibilitySamples(socket, input);
      return;
    }
    accumLen = 0;
    // Let the encoder finish already-submitted tail frames after normal silence.
    // A new talk spurt, a mute or an audience change retires the old stream.
  }

  function startAdaptiveUtterance(socket: WebSocket, frames: Float32Array[], currentSamples: number): void {
    const historySamples = frames.reduce((sum, frame) => sum + frame.length, 0);
    // Apply the pending profile once and retire any previous delayed output.
    opusUplink.resetStream(historySamples);
    opusStreamOpen = false;
    if (opusUplink.active) {
      for (const frame of frames) sendCompatibilitySamples(socket, frame);
      return;
    }

    // Preserve the current speech frame and as much recent history as fits
    // within the negotiated WebSocket budget, without adding a larger burst cap.
    const availableFrames = Math.max(0, Math.floor((maxAudioBufferedBytes - socket.bufferedAmount) / audioFrameBytes));
    const historyBudget = Math.max(0, availableFrames * audioFrameSamples - currentSamples);
    let skip = Math.max(0, historySamples - historyBudget);
    for (const frame of frames) {
      const offset = Math.min(skip, frame.length);
      skip -= offset;
      if (offset < frame.length) sendCompatibilitySamples(socket, frame.subarray(offset));
    }
  }

  function sendCompatibilitySamples(socket: WebSocket, input: Float32Array): void {
    if (!input.length || socket.readyState !== WebSocket.OPEN) return;
    if (opusUplink.active) {
      opusStreamOpen = true;
      accumLen = 0;
      if (opusUplink.push(input)) markSpeaking(state.tsClientId);
      return;
    }
    if (socket.bufferedAmount > maxAudioBufferedBytes) {
      accumLen = 0;
      return;
    }

    if (convBuf.length < input.length) convBuf = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const sample = Math.max(-1, Math.min(1, input[i]!));
      convBuf[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    }

    const need = accumLen + input.length;
    if (accumBuf.length < need) accumBuf = new Int16Array(Math.max(need, accumBuf.length * 2));
    accumBuf.set(convBuf.subarray(0, input.length), accumLen);
    accumLen = need;

    let offset = 0;
    const reserve = voiceProfile === "adaptive" ? audioFrameBytes : 0;
    while (offset + audioFrameSamples <= accumLen && socket.readyState === WebSocket.OPEN
      && socket.bufferedAmount + reserve <= maxAudioBufferedBytes) {
      try { socket.send(accumBuf.slice(offset, offset + audioFrameSamples).buffer); }
      catch { accumLen = 0; return; }
      offset += audioFrameSamples;
    }
    if (offset > 0) markSpeaking(state.tsClientId);
    accumLen -= offset;
    if (offset > 0) accumBuf.copyWithin(0, offset, offset + accumLen);
    if (voiceProfile === "adaptive" && accumLen >= audioFrameSamples) {
      // Complete frames that miss the real-time socket budget are stale;
      // retain only the partial tail for the next callback.
      const partial = accumLen % audioFrameSamples;
      accumBuf.copyWithin(0, accumLen - partial, accumLen);
      accumLen = partial;
    }
  }

  async function startMicrophone(): Promise<void> {
    const generation = ++microphoneGeneration;
    pendingMicrophoneCapture?.abort();
    const controller = new AbortController();
    pendingMicrophoneCapture = controller;
    syncCallMediaSession();
    // PC Lite can send the browser's own track. Keep Web Audio out of the
    // steady-state path and build a PCM graph only on transport fallback.
    const direct = options?.minimalAudio && platform() === "desktop" && webRtcEnabled.value
      && !webRtcFailed && !isNeuralDenoiseEngine(noiseSuppressionMode.value);
    const ctx = direct ? null : getAudioCtx();
    const assertCurrent = (): void => {
      if (generation !== microphoneGeneration || (ctx && audioCtx !== ctx) || controller.signal.aborted) throw new CancelledMediaOperation();
    };
    let nextStream: MediaStream | null = null;
    let nextCapture: MicrophoneCapture | null = null;
    let factoryOwnsStream = false;
    const requestedMode = noiseSuppressionMode.value;
    let plan = resolveDenoisePlan({
      mode: requestedMode,
      sampleRate: ctx?.sampleRate ?? 48_000,
      workletSupported: !!ctx && audioWorkletSupported(ctx),
    });
    try {
      if (permissionPrimePromise) {
        // The connect-click probe may still be waiting for the user's answer;
        // let it settle so a dismissal can arm the suppression guard below
        // instead of issuing a second automatic prompt mid-handshake.
        await permissionPrimePromise;
        assertCurrent();
      }
      if (suppressAutoPrompt && microphonePermissionFailure.value) {
        // The user dismissed the connect-click prompt; wait for an explicit
        // retry instead of popping a second browser prompt automatically.
        throw suppressedPermissionError ?? new DOMException("Permission dismissed", "NotAllowedError");
      }
      if (isNeuralDenoiseEngine(plan.engine)) {
        try {
          // Probe the model before asking for the microphone: if it loads, the
          // constraint below keeps browser NS off; if it fails, we still get
          // browser denoising without a second permission prompt.
          await microphoneCaptureFactory.preload(ctx!, plan.engine);
          assertCurrent();
        } catch {
          assertCurrent();
          plan = {
            mode: requestedMode,
            engine: "browser",
            requestBrowserNs: true,
            fallback: "load-failed",
          };
        }
      }
      nextStream = await requestMediaBeforeAudioResume(
        () => navigator.mediaDevices.getUserMedia({ audio: microphoneConstraints(plan) }),
        () => ctx?.state === "suspended" ? ctx.resume() : Promise.resolve(),
      );
      assertCurrent();
      audioPermission.value = "granted";
      microphonePermissionState.value = "granted";
      microphonePermissionFailure.value = null;
      suppressAutoPrompt = false;
      suppressedPermissionError = null;
      if (ctx) {
        factoryOwnsStream = true;
        nextCapture = await microphoneCaptureFactory.prepare({
          context: ctx, stream: nextStream, signal: controller.signal, assertCurrent,
          plan, volume: inputVolume.value, agc: microphoneAgc.value, onSamples: handleCaptureChunk,
          onAgcUnavailable() {
            if (nextCapture && microphoneCapture === nextCapture) microphoneProcessing.agcActive = false;
          },
        });
      }
      assertCurrent();
      // Commit only a complete graph. Permission and node failures leave the
      // previous stream, PCM route and WebRTC peer untouched.
      stopMicrophone(false);
      micStream = nextStream;
      microphoneReady.value = true;
      microphoneCapture = nextCapture;
      backgroundCallInterrupted.value = false;
      sessionTrace.record("microphone.route", { native: !ctx });
      const microphoneTrack = nextStream.getAudioTracks()[0];
      if (microphoneTrack) {
        const recordTrack = (stateName: string) => {
          if (micStream !== nextStream) return;
          sessionTrace.record("microphone.track", { state: stateName, muted: microphoneTrack.muted, enabled: microphoneTrack.enabled });
          if (backgroundCallAvailable.value) {
            syncCallMediaSession();
            recordBackgroundCapture(stateName);
          }
        };
        recordTrack(microphoneTrack.readyState);
        microphoneTrack.addEventListener("mute", () => recordTrack("mute"));
        microphoneTrack.addEventListener("unmute", () => recordTrack("unmute"));
        microphoneTrack.addEventListener("ended", () => {
          recordTrack("ended");
          if (micStream !== nextStream || !state.connected) return;
          // The same AudioContext drives the downlink worklet and accompaniment.
          // Losing the input must not interrupt remote playback or a replacement input.
          stopMicrophone(false);
          const endedGeneration = microphoneGeneration;
          void queryMicrophonePermission().then(permission => {
            if (endedGeneration !== microphoneGeneration || micStream || !state.connected) return;
            microphonePermissionState.value = permission;
            if (permission === "denied" || permission === "prompt") {
              audioPermission.value = "denied";
              microphonePermissionFailure.value = permission === "denied" ? "blocked" : "dismissed";
              sessionTrace.record("microphone.permission", { state: "track-ended", permission });
            } else {
              setMicrophoneError(new DOMException("Microphone track ended", "NotReadableError"));
            }
          });
        });
      }
      if (nextCapture) {
        Object.assign(microphoneProcessing, nextCapture.processing);
        sessionTrace.record("microphone.denoise", {
          requested: nextCapture.processing.requestedEngine,
          active: nextCapture.processing.engine,
          fallback: nextCapture.processing.fallback ?? "",
          sampleRate: ctx?.sampleRate ?? 48_000,
        });
        nextCapture.setVolume(inputVolume.value);
        nextCapture.setAgcEnabled(microphoneAgc.value);
        nextCapture.activate();
      } else if (microphoneTrack) {
        microphoneTrack.enabled = !microphoneMuted.value && inputVolume.value > 0;
        const settings = microphoneTrack.getSettings();
        Object.assign(microphoneProcessing, { echoCancellation: settings.echoCancellation ?? null,
          noiseSuppression: settings.noiseSuppression ?? null, autoGainControl: settings.autoGainControl ?? null,
          engine: plan.engine, requestedEngine: plan.mode, agcActive: false, fallback: plan.fallback });
      }
      // The fallback for a later failed change is this actual live graph, even
      // if device enumeration or WebRTC negotiation is still in progress.
      committedInputDeviceId = selectedInputDeviceId.value;
      committedNoiseSuppressionMode = requestedMode;
      syncCallMediaSession();
      clearMicrophoneError();
    } catch (error) {
      nextCapture?.dispose();
      if (!factoryOwnsStream) nextStream?.getTracks().forEach(track => track.stop());
      if (generation === microphoneGeneration && !(error instanceof CancelledMediaOperation)) {
        if (isMicrophonePermissionError(error)) {
          audioPermission.value = "denied";
          const failure = classifyMicrophonePermissionFailure(error, microphonePermissionState.value);
          microphonePermissionFailure.value = failure;
          sessionTrace.record("microphone.permission", { state: failure ?? "blocked", name: error instanceof Error ? error.name : "" });
          setMicrophoneError(error);
          refreshPermissionStateAfterFailure();
        } else {
          microphonePermissionFailure.value = null;
          setMicrophoneError(error);
        }
      }
      throw error;
    } finally {
      if (pendingMicrophoneCapture === controller) pendingMicrophoneCapture = null;
    }
    syncAudioContextNotice();
  }

  // 导出给 WebClient：开麦前先 await 此函数完成真实采集，避免出现“假成功”
  async function ensureMicrophone(): Promise<void> {
    if (microphoneStartPromise) await microphoneStartPromise;
    if (micStream) return;
    if (!microphoneStartPromise) {
      const generation = microphoneGeneration + 1;
      const pending = startMicrophone().then(async () => {
        await refreshAudioDevices();
        if (generation !== microphoneGeneration || !micStream) throw new CancelledMediaOperation();
      }).finally(() => {
        if (microphoneStartPromise === pending) microphoneStartPromise = null;
      });
      microphoneStartPromise = pending;
    }
    await microphoneStartPromise;
  }

  // ---- Microphone permission recovery (dismissed / blocked / system / policy) ----

  function isMicrophoneRetryCurrent(sequence: number): boolean {
    return sequence === voiceConnection.generation && state.connected;
  }

  function refreshPermissionStateAfterFailure(): void {
    const generation = microphoneGeneration;
    void queryMicrophonePermission().then(queried => {
      if (generation !== microphoneGeneration || queried === "unknown" || !microphonePermissionFailure.value) return;
      microphonePermissionState.value = queried;
      if (queried === "denied" && microphonePermissionFailure.value === "dismissed") {
        microphonePermissionFailure.value = "blocked";
      }
    });
  }

  function recordMicrophonePermissionFailure(error: unknown, sequence: number): void {
    if (!isMicrophoneRetryCurrent(sequence)) return;
    const failure = classifyMicrophonePermissionFailure(error, microphonePermissionState.value);
    if (!failure) return;
    audioPermission.value = "denied";
    microphonePermissionFailure.value = failure;
    sessionTrace.record("microphone.permission", { state: failure, name: error instanceof Error ? error.name : "" });
    setMicrophoneError(error);
    refreshPermissionStateAfterFailure();
  }

  function handleMicrophoneRetryFailure(error: unknown, sequence: number): void {
    if (error instanceof CancelledMediaOperation) return;
    if (!isMicrophoneRetryCurrent(sequence)) return;
    if (isMicrophonePermissionError(error)) {
      recordMicrophonePermissionFailure(error, sequence);
      return;
    }
    microphonePermissionFailure.value = null;
    setMicrophoneError(error);
  }

  async function acquireMicrophoneForRetry(sequence: number): Promise<boolean> {
    if (!isMicrophoneRetryCurrent(sequence)) return false;
    const socket = ws.value;
    const useWebRtc = shouldRecoverMicrophoneWithWebRtc({
      webRtcAvailable: webRtcEnabled.value,
      webRtcFailed,
      peerConnectionSupported: typeof RTCPeerConnection !== "undefined",
      socketOpen: socket !== null && socket.readyState === WebSocket.OPEN,
    });
    if (useWebRtc && socket) {
      await startWebRtcTransport(sequence, socket);
    } else {
      await ensureMicrophone();
    }
    if (!isMicrophoneRetryCurrent(sequence)) return false;
    return microphoneReady.value;
  }

  /**
   * User-gesture retry: probes the permission with a transient getUserMedia
   * synchronously (so the browser can show the prompt again), then acquires the
   * microphone and rebuilds the WebRTC transport or compatibility capture.
   * Never throws; resolves true when a live microphone is back.
   */
  function retryMicrophonePermission(): Promise<boolean> {
    if (state.connected && microphoneReady.value && micStream?.getAudioTracks().some(track => track.readyState === "live")) {
      microphonePermissionFailure.value = null;
      return Promise.resolve(true);
    }
    if (!state.connected) return Promise.resolve(false);
    if (permissionRecoveryPromise) return permissionRecoveryPromise;
    if (microphoneStartPromise) {
      // An acquisition (maybe the browser prompt from session start) is already
      // in flight: observe it under the same single-flight/pending guard
      // instead of opening a second request.
      const pendingStart = microphoneStartPromise;
      let promise!: Promise<boolean>;
      promise = (async (): Promise<boolean> => {
        microphonePermissionRetryPending.value = true;
        try {
          try {
            await pendingStart;
          } catch {
            return false;
          }
          return state.connected && microphoneReady.value;
        } finally {
          if (permissionRecoveryPromise === promise) {
            permissionRecoveryPromise = null;
            microphonePermissionRetryPending.value = false;
          }
        }
      })();
      permissionRecoveryPromise = promise;
      return promise;
    }
    const sequence = voiceConnection.generation;
    suppressAutoPrompt = false;
    suppressedPermissionError = null;
    // Must stay the first asynchronous operation: browsers only show the
    // permission prompt while the click's transient activation is alive.
    const probe = requestMicrophonePermission();
    let promise!: Promise<boolean>;
    promise = (async (): Promise<boolean> => {
      microphonePermissionRetryPending.value = true;
      try {
        try {
          await probe;
        } catch (error) {
          handleMicrophoneRetryFailure(error, sequence);
          return false;
        }
        if (!isMicrophoneRetryCurrent(sequence)) return false;
        audioPermission.value = "granted";
        microphonePermissionState.value = "granted";
        microphonePermissionFailure.value = null;
        suppressAutoPrompt = false;
        suppressedPermissionError = null;
        try {
          const recovered = await acquireMicrophoneForRetry(sequence);
          if (!recovered || !isMicrophoneRetryCurrent(sequence)) {
            if (!recovered && isMicrophoneRetryCurrent(sequence) && !state.microphoneError) {
              setMicrophoneError(new DOMException("Microphone is unavailable", "NotReadableError"));
            }
            return false;
          }
        } catch (error) {
          handleMicrophoneRetryFailure(error, sequence);
          return false;
        }
        microphonePermissionFailure.value = null;
        sessionTrace.record("microphone.permission", { state: "recovered" });
        return true;
      } finally {
        if (permissionRecoveryPromise === promise) {
          permissionRecoveryPromise = null;
          microphonePermissionRetryPending.value = false;
        }
      }
    })();
    permissionRecoveryPromise = promise;
    return promise;
  }

  /** The user allowed the microphone in site settings: recover without another prompt. */
  function recoverMicrophoneAfterGrant(): Promise<boolean> {
    if (!state.connected || microphoneReady.value) return Promise.resolve(false);
    if (permissionRecoveryPromise) return permissionRecoveryPromise;
    const sequence = voiceConnection.generation;
    // Permission is already granted in site settings, so any earlier
    // connect-click dismissal must no longer suppress automatic acquisition.
    suppressAutoPrompt = false;
    suppressedPermissionError = null;
    let promise!: Promise<boolean>;
    promise = (async (): Promise<boolean> => {
      microphonePermissionRetryPending.value = true;
      try {
        try {
          const recovered = await acquireMicrophoneForRetry(sequence);
          if (!recovered || !isMicrophoneRetryCurrent(sequence)) return false;
        } catch (error) {
          handleMicrophoneRetryFailure(error, sequence);
          return false;
        }
        microphonePermissionFailure.value = null;
        sessionTrace.record("microphone.permission", { state: "auto-recovered" });
        return true;
      } finally {
        if (permissionRecoveryPromise === promise) {
          permissionRecoveryPromise = null;
          microphonePermissionRetryPending.value = false;
        }
      }
    })();
    permissionRecoveryPromise = promise;
    return promise;
  }

  /**
   * Probe the permission synchronously from the connect click. A successful
   * probe lets the later getUserMedia after the handshake run without a prompt;
   * a dismissed prompt suppresses that automatic request until an explicit retry.
   */
  function primeMicrophonePermission(): void {
    if (audioPermission.value === "granted" || microphonePermissionState.value === "granted") {
      microphonePermissionFailure.value = null;
      suppressAutoPrompt = false;
      suppressedPermissionError = null;
      return;
    }
    if (permissionPrimePromise || permissionRecoveryPromise) return;
    suppressAutoPrompt = false;
    suppressedPermissionError = null;
    const probe = requestMicrophonePermission();
    let promise!: Promise<void>;
    promise = (async () => {
      try {
        await probe;
        if (permissionPrimePromise !== promise) return;
        audioPermission.value = "granted";
        microphonePermissionState.value = "granted";
        microphonePermissionFailure.value = null;
        suppressAutoPrompt = false;
        suppressedPermissionError = null;
        sessionTrace.record("microphone.permission", { state: "primed-granted" });
      } catch (error) {
        if (permissionPrimePromise !== promise || error instanceof CancelledMediaOperation) return;
        const failure = classifyMicrophonePermissionFailure(error, microphonePermissionState.value);
        if (!failure) return;
        audioPermission.value = "denied";
        microphonePermissionFailure.value = failure;
        suppressedPermissionError = error;
        suppressAutoPrompt = true;
        sessionTrace.record("microphone.permission", { state: `primed-${failure}`, name: error instanceof Error ? error.name : "" });
        refreshPermissionStateAfterFailure();
      } finally {
        if (permissionPrimePromise === promise) permissionPrimePromise = null;
      }
    })();
    permissionPrimePromise = promise;
  }

  function voxGate(samples: Float32Array): boolean {
    let sum = 0;
    const count = Math.min(256, samples.length);
    for (let i = 0; i < count; i++) sum += samples[i] * samples[i];
    const rms = Math.sqrt(sum / count);
    if (rms >= voxThreshold.value) {
      voxAttack = Math.min(VOX_ATTACK_FRAMES, voxAttack + 1);
      voxRelease = VOX_HOLD;
      return voxAttack >= VOX_ATTACK_FRAMES;
    }
    voxAttack = 0;
    if (voxRelease > 0) {
      voxRelease--;
      return true;
    }
    return false;
  }

  async function startAccompaniment(): Promise<void> {
    if (backgroundCallActive.value) {
      accompanimentErrorCode.value = "backgroundMode";
      throw new DOMException("Accompaniment is unavailable in native call mode", "NotSupportedError");
    }
    await accompaniment.start();
  }

  async function stopAccompaniment(): Promise<void> {
    accompaniment.stop();
  }

  async function startWebRtcTransport(sequence: number, socket: WebSocket): Promise<void> {
    if (!webRtcEnabled.value) return;
    const starting = webrtc.start({
      isCurrent: () => sequence === voiceConnection.generation && ws.value === socket
        && socket.readyState === WebSocket.OPEN && state.connected,
      send: message => socket.send(JSON.stringify(message)),
    });
    const attempt = webrtc.generation;
    try {
      await starting;
    } catch (error) {
      // The previous gateway peer may still exist when microphone preparation
      // fails before a replacement offer. Release it and restore both directions.
      if (attempt !== webrtc.generation || sequence !== voiceConnection.generation
        || ws.value !== socket || socket.readyState !== WebSocket.OPEN || !state.connected) return;
      if (!webrtc.active && !webrtc.peer) {
        webrtc.stop(true);
        resumeCompatibilityAudio();
      }
      throw error;
    }
  }

  function stopCaptureGraph(): void {
    borrowedCapture?.abort();
    borrowedCapture = null;
    accumLen = 0;
    opusStreamOpen = false;
    opusUplink.resetStream();
    voxAttack = 0;
    voxRelease = 0;
    voxActivation.reset();
    adaptiveGateOpen = false;
    micLevel.value = 0;
    microphoneCapture?.stopCapture();
  }

  let borrowedCapture: AbortController | null = null;
  async function startCompatibilityGraph(stream: MediaStream, signal: AbortSignal) {
    const context = getAudioCtx();
    const assertCurrent = () => {
      if (signal.aborted || stream !== micStream || context !== audioCtx) throw new CancelledMediaOperation();
    };
    if (context.state === "suspended") await context.resume();
    assertCurrent();
    const capture = await microphoneCaptureFactory.prepare({
      context, stream, borrowedStream: true, signal, assertCurrent,
      plan: resolveDenoisePlan({ mode: noiseSuppressionMode.value,
        sampleRate: context.sampleRate, workletSupported: audioWorkletSupported(context) }),
      volume: inputVolume.value, agc: false, onSamples: handleCaptureChunk,
    });
    if (signal.aborted || stream !== micStream) { capture.dispose(); return; }
    microphoneCapture = capture;
    capture.activate();
  }

  function resumeCompatibilityCapture(): void {
    if (!microphoneCapture && micStream && options?.minimalAudio && !borrowedCapture) {
      const controller = borrowedCapture = new AbortController();
      void startCompatibilityGraph(micStream, controller.signal).catch(error => {
        if (!controller.signal.aborted) setMicrophoneError(error);
      }).finally(() => { if (borrowedCapture === controller) borrowedCapture = null; });
      return;
    }
    try { microphoneCapture?.activate(); }
    catch (error) { setMicrophoneError(error); }
  }

  function stopMicrophone(closeContext = true): void {
    if (closeContext) {
      microphoneGeneration++;
      microphoneStartPromise = null;
      pendingMicrophoneCapture?.abort();
      pendingMicrophoneCapture = null;
    }
    stopCaptureGraph();
    if (micStream) sessionTrace.record("microphone.track", { state: "released" });
    microphoneCapture?.dispose();
    // Direct tracks do not belong to a Web Audio graph.
    if (options?.minimalAudio) micStream?.getTracks().forEach(track => { if (track.readyState === "live") track.stop(); });
    microphoneCapture = null;
    microphoneProcessing.agcActive = null;
    backgroundCallInterrupted.value = false;
    webrtc.releaseInput();
    micStream = null;
    microphoneReady.value = false;
    if (closeContext) {
      void audioCtx?.close().catch(() => undefined);
      audioCtx = null;
    }
  }

  async function prepareInputDevices(): Promise<void> {
    if (!micStream) await startMicrophone();
    const generation = microphoneGeneration;
    await refreshAudioDevices();
    if (generation !== microphoneGeneration || !micStream) throw new CancelledMediaOperation();
  }

  async function setInputDevice(deviceId: string): Promise<void> {
    inputDeviceTouched = true;
    selectedInputDeviceId.value = deviceId;
    await reconfigureMicrophone();
  }

  async function reconfigureMicrophone(): Promise<void> {
    const generation = ++inputDeviceGeneration;
    deviceListGeneration++;
    const sequence = voiceConnection.generation;
    const socket = ws.value;
    const isCurrent = () => generation === inputDeviceGeneration && sequence === voiceConnection.generation;
    try {
      // Keep the current peer alive until the replacement microphone is ready.
      if (micStream) await startMicrophone();
      if (!isCurrent()) return;
      // The transport can change while getUserMedia is pending. Rebind the peer
      // that was using the retired capture, even if it started during the switch.
      if (webrtc.peer && socket) await startWebRtcTransport(sequence, socket);
      if (!isCurrent()) return;
      await refreshAudioDevices();
      if (!isCurrent()) return;
      committedInputDeviceId = selectedInputDeviceId.value;
      committedNoiseSuppressionMode = noiseSuppressionMode.value;
      preferenceStorage.setItem("webspeak:input-device", committedInputDeviceId);
      await saveAudioPreferences();
    } catch (error) {
      if (!isCurrent() || error instanceof CancelledMediaOperation) return;
      selectedInputDeviceId.value = committedInputDeviceId;
      noiseSuppressionMode.value = committedNoiseSuppressionMode;
      preferenceStorage.setItem("webspeak:input-device", committedInputDeviceId);
      throw error;
    }
  }

  async function startMicrophoneTest(): Promise<void> {
    await microphoneTest.start();
  }

  function stopMicrophoneTest(): void {
    microphoneTest.stop();
    // Closing settings also releases device-preview capture when no recorder
    // was started. Room capture remains owned by the connected session.
    if (!state.connected) stopMicrophone();
  }

  async function setOutputDevice(deviceId: string): Promise<void> {
    if (deviceId && !outputDevices.some((device) => device.deviceId === deviceId)) {
      throw new Error("所选扬声器当前不可用");
    }
    outputDeviceTouched = true;
    const generation = ++outputDeviceGeneration;
    deviceListGeneration++;
    const sequence = voiceConnection.generation;
    const isCurrent = () => generation === outputDeviceGeneration && sequence === voiceConnection.generation;
    const previousDeviceId = committedOutputDeviceId;
    selectedOutputDeviceId.value = deviceId;
    try {
      if (audioCtx || deviceId) await setAudioSink(audioCtx ?? getAudioCtx(), deviceId);
      if (!isCurrent()) return;
      committedOutputDeviceId = deviceId;
      preferenceStorage.setItem("webspeak:output-device", deviceId);
      clearAudioNotice("OUTPUT_DEVICE_UNAVAILABLE");
      await saveAudioPreferences();
    } catch (error) {
      if (!isCurrent()) return;
      selectedOutputDeviceId.value = previousDeviceId;
      preferenceStorage.setItem("webspeak:output-device", previousDeviceId);
      // One endpoint may have changed before the other rejected the request.
      if (audioCtx) await setAudioSink(audioCtx, previousDeviceId).catch(() => undefined);
      if (!isCurrent()) return;
      setAudioNotice("OUTPUT_DEVICE_UNAVAILABLE", "无法切换到所选音频输出设备，请检查设备连接或选择其他扬声器");
      throw error;
    }
  }

  type NotificationKind = "connected" | "disconnected" | "poke" | "private" | "reconnectFailed" | "channelEnter" | "channelExit";
  const channelPromptBuffers = new Map<string, Promise<AudioBuffer | null>>();
  let channelSoundManifest = DEFAULT_CHANNEL_SOUND_MANIFEST;
  let channelPromptSource: AudioBufferSourceNode | null = null;
  let channelPromptGeneration = 0;
  let channelManifestGeneration = 0;

  // Single door for every non-voice prompt: the master switch, the notification volume and
  // the output state all have to agree. Voice, accompaniment and the mic self-test do not
  // come through here.
  function notificationAudible(): boolean {
    return notificationSoundsEnabled.value && notificationVolume.value > 0 && !outputMuted.value && effectiveOutputVolume() > 0;
  }

  function loadChannelPrompt(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
    let pending = channelPromptBuffers.get(url);
    if (!pending) {
      pending = fetch(url)
        .then(response => {
          if (!response.ok) throw new Error(`Notification sound ${response.status}`);
          return response.arrayBuffer();
        })
        .then(data => ctx.decodeAudioData(data))
        .catch(() => null);
      channelPromptBuffers.set(url, pending);
    }
    return pending;
  }

  function stopChannelPrompt(): void {
    const source = channelPromptSource;
    channelPromptSource = null;
    try { source?.stop(); }
    catch { /* an ended source cannot be stopped twice */ }
  }

  function cancelChannelPrompt(): void {
    channelPromptGeneration++;
    stopChannelPrompt();
  }

  /**
   * Warm the decoders after connecting. The manifest is fetched on every
   * connection, so an administrator replacement applies without a reload while
   * an in-flight old fetch can never overwrite the newer manifest.
   */
  function preloadChannelSounds(): void {
    if (typeof window === "undefined") return;
    // Nothing to warm while prompts are switched off: no manifest, no wav downloads.
    if (!notificationSoundsEnabled.value) return;
    const ctx = getAudioCtx();
    const generation = ++channelManifestGeneration;
    channelSoundManifest = DEFAULT_CHANNEL_SOUND_MANIFEST;
    void loadChannelSoundManifest().then(manifest => {
      if (generation !== channelManifestGeneration) return;
      channelPromptBuffers.clear();
      channelSoundManifest = manifest;
      for (const slot of CHANNEL_SOUND_SLOTS) {
        void loadChannelPrompt(ctx, channelSoundUrlFor(slot, channelSoundManifest));
      }
    });
  }

  async function loadSlotPrompt(ctx: AudioContext, slot: ChannelSoundSlot): Promise<AudioBuffer | null> {
    const manifest = channelSoundManifest;
    const primary = channelSoundUrlFor(slot, manifest);
    const fallback = channelSoundDefaultUrl(manifest.defaultLanguage, slot);
    const buffer = await loadChannelPrompt(ctx, primary);
    return buffer || primary === fallback ? buffer : loadChannelPrompt(ctx, fallback);
  }

  function playChannelPrompt(kind: "channelEnter" | "channelExit", cause?: ChannelEventCause): void {
    // Checked before the context and before any load: a client with prompts switched off
    // must not fetch a buffer it will never play, let alone allocate a source node.
    if (!notificationSoundsEnabled.value) return;
    const ctx = getAudioCtx();
    const slot = channelSoundSlotFor(kind, cause);
    const generation = ++channelPromptGeneration;
    void loadSlotPrompt(ctx, slot).then(buffer => {
      // A newer prompt owns the output; do not let an older decode overtake it.
      if (generation !== channelPromptGeneration) return;
      if (!notificationAudible() || ctx.state !== "running") return;
      if (!buffer) {
        playNotificationBeep(kind);
        return;
      }
      stopChannelPrompt();
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      gain.gain.value = Math.min(1, notificationVolume.value * effectiveOutputVolume());
      source.connect(gain);
      gain.connect(ctx.destination);
      source.onended = () => { if (channelPromptSource === source) channelPromptSource = null; };
      channelPromptSource = source;
      source.start();
    });
  }

  function playNotificationBeep(kind: NotificationKind): void {
    try {
      const ctx = getAudioCtx();
      if (ctx.state === "suspended") return;
      const frequencies: Record<NotificationKind, number[]> = {
        connected: [660, 880],
        disconnected: [440, 330],
        poke: [740, 980],
        private: [600, 760],
        reconnectFailed: [300, 220],
        channelEnter: [520, 700],
        channelExit: [700, 520],
      };
      // Channel traffic is ambient information: keep it below poke/private cues.
      const gainScale = kind === "channelEnter" || kind === "channelExit" ? 0.09 : 0.12;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const now = ctx.currentTime;
      oscillator.frequency.setValueAtTime(frequencies[kind][0], now);
      oscillator.frequency.setValueAtTime(frequencies[kind][1], now + 0.08);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, notificationVolume.value * effectiveOutputVolume() * gainScale), now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(now);
      oscillator.stop(now + 0.2);
    } catch {
      // Notification sounds are best effort and must never affect the session.
    }
  }

  function playNotification(kind: NotificationKind, cause?: ChannelEventCause): void {
    if (!notificationAudible() || typeof window === "undefined") return;
    if (kind === "channelEnter" || kind === "channelExit") {
      playChannelPrompt(kind, cause);
      return;
    }
    playNotificationBeep(kind);
  }

  function connect(target: string, channel: string, nickname: string, serverPassword = "", identity = "", rememberIdentity = false, inviteToken = "", accelerated = false, accelerationRelayId = ""): void {
    disconnect(true);
    lastConnection = { invited: Boolean(inviteToken), target, channel, nickname, serverPassword, ...(identity ? { identity } : {}), rememberIdentity, accelerated, accelerationRelayId };
    identityMaterial.value = identity;
    autoReconnectEnabled = true;
    sessionEstablished = false;
    reconnectAttempts = 0;
    identityReconnects = 0;
    state.error = "";
    state.errorCode = "";
    // Audio diagnostics belong to the previous session, never to the new one.
    clearMicrophoneError();
    clearAudioNotice();
    permissionRecoveryPromise = null;
    microphonePermissionRetryPending.value = false;
    state.connecting = true;
    state.reconnecting = false;
    state.reconnectAttempt = 0;
    state.reconnectFailed = false;
    startSessionAttempt(inviteToken);
  }

  /** Request the gateway socket for the saved connection. Reconnects never replay the one-shot invite. */
  function startSessionAttempt(inviteToken = ""): void {
    const connection = lastConnection;
    if (!connection) return;
    const identity = connection.rememberIdentity ? identityMaterial.value || connection.identity || "" : "";
    voiceConnection.start(JSON.stringify({
      target: connection.target,
      nickname: connection.nickname,
      channel: connection.channel,
      serverPassword: connection.serverPassword,
      ...(inviteToken ? { invite: inviteToken } : {}),
      ...(connection.accelerated ? { accelerated: true, ...(connection.accelerationRelayId ? { accelerationRelayId: connection.accelerationRelayId } : {}) } : {}),
      ...(connection.rememberIdentity && identity ? { identity } : {}),
      ...(connection.rememberIdentity ? { rememberIdentity: true } : {}),
    }), audioPreferencesReady);
  }

  function cancelAutoReconnect(): void {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    gatewayAttemptRunning = false;
  }

  /**
   * Schedule the next gateway attempt. Identity conflicts use a short fixed
   * retry because the previous lease is usually released moments after an
   * abnormal close; ordinary transport drops back off exponentially.
   */
  function scheduleAutoReconnect(
    reason: string,
    action: GatewayCloseAction = "reconnect",
    options: { immediate?: boolean } = {},
  ): void {
    if (!autoReconnectEnabled || !lastConnection) return;
    // The invitation can point to a different server/channel than the visible
    // form. Only a deliberate retry may consume another invitation use.
    if (lastConnection.invited) {
      failAutoReconnect("GATEWAY_NETWORK_LOST", connectionFailureMessage("GATEWAY_NETWORK_LOST"));
      return;
    }
    if (action === "identity-in-use" && identityReconnects >= GATEWAY_IDENTITY_MAX_RETRIES) {
      failAutoReconnect("IDENTITY_IN_USE", connectionFailureMessage("IDENTITY_IN_USE"));
      return;
    }
    if (reconnectTimer !== null) {
      if (!options.immediate) return;
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
      runAutoReconnectAttempt(reconnectAttempts, action);
      return;
    }
    if (reconnectAttempts >= GATEWAY_RECONNECT_MAX_ATTEMPTS) {
      failAutoReconnect("GATEWAY_NETWORK_LOST", connectionFailureMessage("GATEWAY_NETWORK_LOST"));
      return;
    }
    reconnectAttempts += 1;
    if (action === "identity-in-use") identityReconnects += 1;
    state.connecting = false;
    state.reconnecting = true;
    state.reconnectFailed = false;
    state.reconnectAttempt = reconnectAttempts;
    state.error = "";
    state.errorCode = "";
    if (options.immediate) {
      runAutoReconnectAttempt(reconnectAttempts, action);
      return;
    }
    const delay = gatewayReconnectDelayMs(action === "identity-in-use" ? identityReconnects : reconnectAttempts, action);
    sessionTrace.record("gateway.reconnect", { state: "scheduled", attempt: reconnectAttempts, delayMs: delay, reason });
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      runAutoReconnectAttempt(reconnectAttempts, action);
    }, delay);
  }

  function runAutoReconnectAttempt(attempt: number, action: GatewayCloseAction): void {
    if (!autoReconnectEnabled || !lastConnection || state.connecting) return;
    state.reconnecting = true;
    state.connecting = false;
    state.reconnectAttempt = Math.max(1, attempt);
    sessionTrace.record("gateway.reconnect", { state: "attempting", attempt: Math.max(1, attempt), action });
    gatewayAttemptRunning = true;
    startSessionAttempt();
  }

  function failAutoReconnect(code: string, message: string): void {
    autoReconnectEnabled = false;
    cancelAutoReconnect();
    state.connecting = false;
    state.reconnecting = false;
    state.reconnectFailed = true;
    state.errorCode = normalizedClientErrorCode(code, "GATEWAY_NETWORK_LOST");
    state.error = message;
    sessionTrace.record("gateway.reconnect", { state: "failed", code: state.errorCode });
  }

  /** The socket is unusable (closed, or an acknowledged probe timed out): rebuild the same session. */
  function forceGatewayReconnect(reason: string): void {
    if (!autoReconnectEnabled || !lastConnection || gatewayAttemptRunning) return;
    sessionTrace.record("gateway.reconnect", { state: "forced", reason });
    voiceConnection.stop(() => releaseSessionResources(false));
    state.connected = false;
    state.connecting = false;
    state.tsClientId = 0;
    sessionState.reset();
    scheduleAutoReconnect(reason, "reconnect", { immediate: true });
  }

  function sendGatewayHeartbeat(): void {
    if (!state.connected) return;
    const socket = ws.value;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    sendCmd("clientPing", { visibility: typeof document !== "undefined" ? document.visibilityState : "visible" });
  }

  function stopGatewayHeartbeat(): void {
    if (gatewayHeartbeatTimer !== null) {
      window.clearTimeout(gatewayHeartbeatTimer);
      gatewayHeartbeatTimer = null;
    }
  }

  function scheduleNextGatewayHeartbeat(): void {
    gatewayHeartbeatTimer = window.setTimeout(() => {
      gatewayHeartbeatTimer = null;
      if (!state.connected) return;
      sendGatewayHeartbeat();
      scheduleNextGatewayHeartbeat();
    }, GATEWAY_HEARTBEAT_INTERVAL_MS);
  }

  // Application-level liveness: a control-frame pong can be swallowed by an
  // intermediary while data frames still pass. This keeps that second signal
  // present, and its visibility payload tells the server what the page was
  // doing when the socket later dies. A recursive timeout keeps the timer in
  // the page's own window timer set, like every other session deadline.
  function startGatewayHeartbeat(): void {
    stopGatewayHeartbeat();
    sendGatewayHeartbeat();
    scheduleNextGatewayHeartbeat();
  }

  function joinTicketReason(code: string, detail?: unknown): string {
    const messages: Record<string, string> = {
      ORIGIN_REJECTED: "请求来源不受信任，请从正确的网站入口重新打开",
      NOT_INITIALIZED: "WebSpeak 尚未完成配置，请联系管理员",
      RATE_LIMITED: "请求过于频繁，请稍后重试",
      TARGET_NOT_ALLOWED: "此 TeamSpeak 服务器地址不允许连接",
      ACCELERATION_UNAVAILABLE: "当前中继加速不可用，请关闭加速或联系管理员",
      VOICE_GATEWAY_UNAVAILABLE: "中继语音网关暂不可连接，请检查管理员配置与 HTTPS 证书",
      INVALID_NICKNAME: "请输入有效的昵称",
      INVITE_INVALID: "邀请链接已失效或已被撤销",
      REQUEST_TIMEOUT: "等待 WebSpeak 网关响应超时，请检查网络后重试",
    };
    const normalized = normalizedClientErrorCode(code);
    return messages[normalized] ?? connectionFailureMessage(normalized, detail);
  }

  // 网关关闭码 → 前端可解释错误码的映射：4000-4003 是网关/会话级，4004/4005 是
  // TeamSpeak 拒绝与身份冲突，4006 是中继加速，1006/1011 是传输级掉线，绝不能
  // 被误当成 TeamSpeak 服务器拒绝。
  /**
   * Gateway close codes. 4000-4003 are gateway/session level, 4004/4005 are a
   * TeamSpeak rejection and an identity conflict, 4006 is the acceleration relay,
   * and 1006 is a transport-level drop that must not be blamed on TeamSpeak.
   */
  const GATEWAY_CLOSE_CODE_CODES: Record<number, string> = {
    4000: "CONNECTION_FAILED",
    4001: "JOIN_TICKET_REQUIRED",
    4002: "INVALID_TARGET",
    4003: "IDENTITY_REJECTED",
    4004: "SERVER_REJECTED",
    4005: "IDENTITY_IN_USE",
    4006: "ACCELERATION_UNAVAILABLE",
    1006: "GATEWAY_NETWORK_LOST",
    1011: "GATEWAY_SESSION_ENDED",
  };

  function closeErrorCode(code: number, reason = ""): string {
    const normalizedReason = typeof reason === "string" ? reason.trim() : "";
    // The gateway closes with 1000 for deliberate server decisions. Their reason
    // string is the only actionable signal, so map it before the numeric code.
    if (normalizedReason === "teamSpeak-kicked") return "KICKED";
    if (normalizedReason === "admin-terminated") return "GATEWAY_SESSION_ENDED";
    const closeCode = normalizedClientErrorCode(reason, "");
    // The gateway repeats the failure code in the close reason. Trust it when the
    // browser can explain that code, otherwise fall back to the numeric close code
    // so even a silent close maps to an actionable message.
    if (closeCode && CONNECTION_FAILURE_MESSAGES[closeCode]) return closeCode;
    return GATEWAY_CLOSE_CODE_CODES[code] ?? "CONNECTION_FAILED";
  }

  function connectionFailureMessage(code: string, detail?: unknown): string {
    const messages = CONNECTION_FAILURE_MESSAGES;
    const normalized = normalizedClientErrorCode(code);
    if (messages[normalized]) return messages[normalized];
    const safeCode = safeClientErrorCode(normalized);
    const safeDetail = safeClientErrorDetail(detail);
    // The gateway classifies a refused nickname before it reaches the browser,
    // but translate the raw TeamSpeak signature too: a nickname problem must
    // never end up as the generic "check your network" fallback.
    if (safeDetail && NICKNAME_LENGTH_SIGNATURE.test(safeDetail)) return NICKNAME_LENGTH_MESSAGE;
    return `TeamSpeak 连接失败（错误代码：${safeCode}）${safeDetail ? `：${safeDetail}` : ""}，请检查输入、网络或服务器状态`;
  }

  function closeReason(code: number, reason = ""): string {
    const failureCode = closeErrorCode(code, reason);
    if (code === 4004 && failureCode === "SERVER_REJECTED") return "服务器当前已满或拒绝了连接，请稍后重试";
    return connectionFailureMessage(failureCode);
  }

  function disconnect(preserveConnection = false): void {
    cancelAutoReconnect();
    gatewayAttemptRunning = false;
    autoReconnectEnabled = false;
    sessionEstablished = false;
    reconnectAttempts = 0;
    identityReconnects = 0;
    serverInfo.value = null;
    const keepRememberedIdentity = lastConnection?.rememberIdentity === true;
    if (!preserveConnection) lastConnection = null;
    voiceConnection.stop(() => releaseSessionResources(!preserveConnection));
    clearMicrophoneError();
    clearAudioNotice();
    permissionRecoveryPromise = null;
    microphonePermissionRetryPending.value = false;
    if (!preserveConnection) {
      // Leaving the room ends the previous session's permission conclusion;
      // connect()/reconnect keep it so a just-shown prompt result survives.
      permissionPrimePromise = null;
      microphonePermissionFailure.value = null;
      suppressAutoPrompt = false;
      suppressedPermissionError = null;
    }
    state.connected = false;
    state.connecting = false;
    state.reconnecting = false;
    state.reconnectAttempt = 0;
    state.reconnectFailed = false;
    state.tsClientId = 0;
    state.errorCode = "";
    state.channelSwitchedChannelId = "";
    if (!keepRememberedIdentity) identityMaterial.value = "";
    sessionState.reset();
    for (const key of Object.keys(volumes)) delete volumes[Number(key)];
  }

  /** All ways a session ends release the same owned media and pending work. */
  function releaseSessionResources(sendScreenStop = false): void {
    stopGatewayHeartbeat();
    foregroundProbe++;
    lastGatewayProbeAt = 0;
    pluginSession.value = "";
    chatGeneration++;
    channelManifestGeneration++;
    cancelChannelPrompt();
    channelPromptBuffers.clear();
    channelSoundManifest = DEFAULT_CHANNEL_SOUND_MANIFEST;
    inputDeviceGeneration++;
    outputDeviceGeneration++;
    deviceListGeneration++;
    selectedInputDeviceId.value = committedInputDeviceId;
    selectedOutputDeviceId.value = committedOutputDeviceId;
    noiseSuppressionMode.value = committedNoiseSuppressionMode;
    microphoneTest.dispose();
    audioDiagnostics.reset();
    commands.clear(new Error("语音连接已关闭"));
    cancelWebRtcRetry();
    preferredRetryUsed = false;
    webRtcRetryCount = 0;
    voiceAutoRelayRetry = true;
    voiceIceTransportPolicyBase = "all";
    screenShare.stopTransport(sendScreenStop);
    webrtc.stop();
    backgroundCallAvailable.value = false;
    backgroundCallActive.value = false;
    backgroundInputFailed = false;
    forceLegacyInput = false;
    backgroundBaseline = null;
    backgroundStallNoticeShown = false;
    backgroundDegradeSuppressed = false;
    callPageHidden = false;
    callVisibilityGeneration++;
    sendingAccompaniment = false;
    callMediaSession.dispose();
    closeCompatAudioSocket();
    compatAudioDownlinkVersion = 0;
    remotePlayback.dispose();
    voiceTransport.webRtcAvailable = false;
    webRtcFailed = false;
    state.webrtcReconnecting = false;
    voiceIceServers = [];
    voiceIceTransportPolicy = "all";
    voiceProfile = "legacy";
    maxAudioBufferedFrames = LEGACY_AUDIO_BUFFERED_FRAMES;
    audioFrameSamples = AUDIO_FRAME_SAMPLES_20;
    audioFrameBytes = AUDIO_FRAME_BYTES_20;
    maxAudioBufferedBytes = audioFrameBytes * maxAudioBufferedFrames;
    audioJitterMaxMs = 80;
    audioFrameMs = 20;
    audioUplinkCodecs = ["pcm"];
    opusUplink.disable();
    opusUplink.setNetworkHints(null);
    lastOpusNetworkHintAt = null;
    opusStreamOpen = false;
    stopMicrophone();
    clearSpeakingState();
    whisperTargetIds.clear();
    whisperActive.value = false;
  }

  function handleMessage(raw: unknown): void {
    const msg = parseServerMessage(raw);
    if (!msg || screenShare.handleMessage(msg) || sessionState.receive(msg)) return;
    switch (msg.type) {
      case "serverInfo":
        serverInfo.value = options?.compactSession ? { name: msg.name } : {
          name: msg.name,
          icon: msg.icon ?? null,
          bannerUrl: msg.bannerUrl ?? null,
          welcomeMessage: msg.welcomeMessage ?? "",
        };
        break;
      case "connected":
        sessionTrace.record("teamspeak.session", { state: "connected" });
        const wasReconnecting = state.reconnecting;
        const restoredAttempt = state.reconnectAttempt;
        cancelAutoReconnect();
        gatewayAttemptRunning = false;
        sessionEstablished = true;
        reconnectAttempts = 0;
        identityReconnects = 0;
        if (wasReconnecting) sessionTrace.record("gateway.reconnect", { state: "restored", attempt: restoredAttempt });
        state.connected = true;
        state.connecting = false;
        state.reconnecting = false;
        state.reconnectAttempt = 0;
        state.reconnectFailed = false;
        state.error = "";
        state.errorCode = "";
        state.channelSwitchedChannelId = "";
        state.tsClientId = Number(msg.tsClientId) || 0;
        voiceTransport.webRtcAvailable = msg.webrtcAvailable === true && typeof RTCPeerConnection !== "undefined";
        state.webrtcReconnecting = false;
        clearAudioNotice("WEBRTC_FAILED");
        pluginSession.value = msg.pluginSession ?? "";
        // The mute preference is local to the browser, while TeamSpeak shows
        // the gateway's own client_input_muted flag to other clients. Send it
        // as soon as the session is ready so a muted reconnect is visible to
        // native TeamSpeak users even before WebRTC negotiation completes.
        sendCmd("setMicrophoneMuted", { muted: microphoneMuted.value });
        screenShare.setIceServers(msg.screenShareIceServers, msg.screenShareGateway === true);
        webRtcStunServer = msg.webRtcStunServer ?? "";
        backgroundCallAvailable.value = webRtcEnabled.value;
        sessionTrace.record("call.background", { automatic: true, available: backgroundCallAvailable.value });
        syncCallMediaSession();
        voiceIceServers = msg.voiceIceServers ?? [];
        voiceIceTransportPolicy = msg.voiceIceTransportPolicy ?? "all";
        voiceIceTransportPolicyBase = voiceIceTransportPolicy;
        voiceAutoRelayRetry = msg.voiceRelayAutoRetry !== false;
        webRtcRetryCount = 0;
        cancelWebRtcRetry();
        preferredRetryUsed = false;
        clearAudioNotice("WEBRTC_RETRYING");
        resetAdaptiveUplink();
        voiceProfile = msg.voiceProfile ?? "legacy";
        opusUplink.setNetworkHints(null);
        lastOpusNetworkHintAt = null;
        const adaptiveProfile = voiceProfile === "adaptive";
        maxAudioBufferedFrames = adaptiveProfile ? ADAPTIVE_AUDIO_BUFFERED_FRAMES : LEGACY_AUDIO_BUFFERED_FRAMES;
        audioFrameSamples = AUDIO_FRAME_SAMPLES_20;
        audioFrameBytes = AUDIO_FRAME_BYTES_20;
        maxAudioBufferedBytes = audioFrameBytes * maxAudioBufferedFrames;
        audioJitterMaxMs = adaptiveProfile ? (msg.audioJitterMaxMs ?? 300) : 80;
        audioFrameMs = 20;
        audioUplinkCodecs = adaptiveProfile ? (msg.audioUplinkCodecs ?? ["pcm"]) : ["pcm"];
        compatAudioDownlinkVersion = 0;
        compatAudioTicketPending = false;
        closeCompatAudioSocket();
        // The separate capability keeps the connected message readable by
        // older clients whose downlink version list accepts only 2, 3 and 4.
        if (adaptiveProfile && (msg.audioMaxDownlinkVersion ?? 0) >= 5) {
          sendCmd("audioCaps", {
            downlinkVersion: 5,
            maxFrameMs: 20,
            codecs: audioUplinkCodecs.includes("opus") ? ["pcm", "opus"] : ["pcm"],
          });
        } else if (adaptiveProfile && msg.audioDownlinkVersions?.includes(4)) {
          sendCmd("audioCaps", {
            downlinkVersion: 4,
            maxFrameMs: 20,
            codecs: audioUplinkCodecs.includes("opus") ? ["pcm", "opus"] : ["pcm"],
          });
        } else if (adaptiveProfile && msg.audioDownlinkVersions?.includes(3)) {
          sendCmd("audioCaps", {
            downlinkVersion: 3,
            maxFrameMs: 40,
            codecs: audioUplinkCodecs.includes("opus") ? ["pcm", "opus"] : ["pcm"],
          });
        }
        if (adaptiveProfile && audioUplinkCodecs.includes("opus")) {
          initOpusUplink();
        } else {
          opusUplink.disable();
          opusStreamOpen = false;
        }
        if (msg.webrtcUnavailableReason) sessionTrace.record("webrtc.unavailable", { reason: msg.webrtcUnavailableReason });
        sessionState.connected(msg);
        applyWhisperState(msg.whisperTargetIds, msg.whisperActive);
        if (typeof msg.identity === "string" && msg.identity.length <= 8192) {
          identityMaterial.value = msg.identity;
          if (lastConnection) lastConnection.identity = msg.identity;
        }
        if (webRtcEnabled.value && ws.value) {
          void startWebRtcTransport(voiceConnection.generation, ws.value).catch((error: unknown) => { setMicrophoneError(error); });
        } else {
          void ensureMicrophone().catch((error: unknown) => { setMicrophoneError(error); });
        }
        screenShare.refreshStreams();
        startGatewayHeartbeat();
        break;
      case "channelSwitched": {
        const channelId = String(msg.channelId);
        if (commands.settle(msg.requestId ?? "", undefined, channelId)) {
          resetAdaptiveUplink();
          state.channelSwitchedChannelId = channelId;
        }
        break;
      }
      case "audioConfig": {
        const nextFrameMs = msg.frameMs === 40 ? 40 : 20;
        if (audioFrameMs !== nextFrameMs) resetAdaptiveUplink();
        audioFrameMs = nextFrameMs;
        audioFrameSamples = audioFrameMs * 48;
        audioFrameBytes = audioFrameSamples * 2;
        maxAudioBufferedBytes = audioFrameBytes * maxAudioBufferedFrames;
        audioJitterMaxMs = msg.jitterMaxMs;
        const wasOpusAllowed = voiceProfile === "adaptive" && audioUplinkCodecs.includes("opus");
        audioUplinkCodecs = msg.uplinkCodecs;
        const opusAllowed = voiceProfile === "adaptive" && audioUplinkCodecs.includes("opus");
        if (wasOpusAllowed !== opusAllowed) {
          resetAdaptiveUplink();
          if (opusAllowed) initOpusUplink();
          else opusUplink.disable();
        }
        const wasCompatDownlink = isCompatAudioDownlinkVersion(compatAudioDownlinkVersion);
        compatAudioDownlinkVersion = msg.downlinkVersion;
        const usesCompatDownlink = isCompatAudioDownlinkVersion(compatAudioDownlinkVersion);
        // The batch and dedicated socket families have independent sequence
        // and clock baselines. Clear playback when changing between them.
        if (wasCompatDownlink !== usesCompatDownlink) remotePlayback.clearAll();
        if (!usesCompatDownlink) closeCompatAudioSocket();
        else if (!compatAudioSocket) requestCompatAudioTicket();
        break;
      }
      case "compatDownlinkTicket": {
        // A response may arrive after a timeout, downgrade or WebRTC takeover.
        if (!compatAudioTicketPending) break;
        clearCompatAudioTicket();
        if (isCompatAudioDownlinkVersion(compatAudioDownlinkVersion) && !webRtcCarriesAudio() && !compatAudioSocket) {
          openCompatAudioSocket(msg.ticket);
        }
        break;
      }
      case "audioStats": {
        const sequence = typeof msg.sequence === "string" ? msg.sequence : "";
        audioDiagnostics.receive(sequence, msg.stats);
        break;
      }
      case "disconnected":
        sessionTrace.record("teamspeak.session", { state: "disconnected", recoverable: msg.recoverable !== false });
        state.connected = false;
        state.connecting = false;
        state.reconnecting = Boolean(msg.recoverable !== false);
        state.reconnectFailed = false;
        if (!state.reconnecting) {
          autoReconnectEnabled = false;
          cancelAutoReconnect();
          state.error = "TeamSpeak 连接已断开";
        }
        releaseSessionResources();
        break;
      case "reconnecting":
        sessionTrace.record("teamspeak.reconnect", { state: "retrying", attempt: Number(msg.attempt) || 0 });
        state.connected = false;
        state.connecting = false;
        state.reconnecting = true;
        state.reconnectFailed = false;
        state.reconnectAttempt = Number(msg.attempt) || state.reconnectAttempt + 1;
        releaseSessionResources();
        break;
      case "reconnected":
        sessionTrace.record("teamspeak.reconnect", { state: "restored" });
        state.reconnecting = false;
        state.reconnectFailed = false;
        break;
      case "reconnectFailed":
        autoReconnectEnabled = false;
        cancelAutoReconnect();
        sessionTrace.record("teamspeak.reconnect", { state: "failed", code: normalizedClientErrorCode(msg.code) });
        state.connected = false;
        state.connecting = false;
        state.reconnecting = false;
        state.reconnectFailed = true;
        state.errorCode = normalizedClientErrorCode(msg.code);
        state.error = connectionFailureMessage(state.errorCode, msg.detail);
        releaseSessionResources();
        break;
      case "connectionFailed":
        sessionTrace.record("teamspeak.session", { state: "connection-failed", code: normalizedClientErrorCode(msg.code) });
        state.connected = false;
        state.connecting = false;
        state.reconnecting = false;
        // This is the first connection attempt, not a failed reconnect. Keep
        // the user on the welcome form instead of showing an empty voice room.
        // A rejection that ends an already established session is terminal and
        // keeps the banner plus the manual retry entry.
        autoReconnectEnabled = false;
        cancelAutoReconnect();
        state.reconnectFailed = sessionEstablished;
        state.errorCode = normalizedClientErrorCode(msg.code);
        state.error = connectionFailureMessage(state.errorCode, msg.detail);
        releaseSessionResources();
        break;
      case "whisperTargets":
        applyWhisperState(msg.targetIds, msg.active);
        break;
      case "webrtcAnswer":
        void webrtc.applyAnswer(msg.payload?.sdp, msg.requestId);
        break;
      case "webrtcError":
        if (ws.value) void webrtc.fail(safeClientErrorCode(msg.code) || "WEBRTC_NEGOTIATION_FAILED", msg.requestId);
        break;
      case "audioError": {
        // The gateway could not encode our microphone audio (for example its Opus
        // encoder is unavailable): say it instead of dropping frames silently.
        const audioCode = safeClientErrorCode(msg.code) || "AUDIO_ERROR";
        setAudioNotice(audioCode, audioNoticeMessage(audioCode, msg.detail));
        break;
      }
      case "voiceActivity":
        if (Array.isArray(msg.clientIds)) {
          for (const clientId of msg.clientIds) {
            if (typeof clientId === "number" && Number.isInteger(clientId) && clientId > 0) markSpeaking(clientId);
          }
        }
        break;
      case "inviteCreated": {
        createdInvite = { token: msg.token, expiresAt: msg.expiresAt };
        commands.settle(msg.requestId ?? "");
        break;
      }
      case "commandCompleted": {
        const requestId = typeof msg.requestId === "string" ? msg.requestId : "";
        commands.settle(requestId);
        break;
      }
      case "error":
        state.errorCode = normalizedClientErrorCode(msg.error?.code, "OPERATION_FAILED");
        sessionTrace.record("teamspeak.session.error", { code: state.errorCode });
        state.error = protocolErrorMessage(state.errorCode, String(msg.error?.message || msg.message || "操作失败"));
        {
          const requestId = typeof msg.requestId === "string" ? msg.requestId : "";
          const error = Object.assign(new Error(state.error), { code: state.errorCode });
          commands.settle(requestId, error);
        }
        break;
    }
  }

  function handleAudioFrame(data: Uint8Array): void {
    // Ignore in-flight fallback packets only while WebRTC actually carries
    // audio; a failed or reconnecting attempt must keep the WebSocket downlink.
    if (webRtcCarriesAudio()) return;
    if (data.length < 4) {
      audioDiagnostics.count("framesDropped");
      return;
    }
    if (data[0] === VOICE_BATCH_TAG) {
      const batch = decodeVoiceBatch(data);
      if (!batch) {
        audioDiagnostics.count("framesDropped");
        return;
      }
      for (const entry of batch.entries) {
        if (entry.clientId === state.tsClientId) continue;
        if (entry.codec !== 4 && entry.codec !== 5) {
          audioDiagnostics.count("framesDropped");
          continue;
        }
        audioDiagnostics.count("framesReceived");
        markSpeaking(entry.clientId);
        remotePlayback.play(entry.clientId, entry.codec, entry.data, {
          audioStartMs: batch.audioStartMs,
          seq: entry.seq,
        });
      }
      return;
    }
    if (data[0] === VOICE_V5_FRAME_TAG) {
      const frame = decodeVoiceV5Frame(data);
      if (!frame) {
        audioDiagnostics.count("framesDropped");
        return;
      }
      if (frame.clientId === state.tsClientId) return;
      audioDiagnostics.count("framesReceived");
      markSpeaking(frame.clientId);
      remotePlayback.play(frame.clientId, frame.codec, frame.payload.slice(), {
        audioStartMs: frame.audioMs,
        seq: frame.seq,
      });
      return;
    }
    const clientId = (data[1] << 8) | data[2];
    const codec = data[0];
    if (clientId === state.tsClientId) return;
    if (codec !== 4 && codec !== 5) {
      audioDiagnostics.count("framesDropped");
      return;
    }
    audioDiagnostics.count("framesReceived");
    markSpeaking(clientId);
    remotePlayback.play(clientId, codec, data.slice(3));
  }

  function clearCompatAudioHeartbeat(): void {
    if (compatAudioHeartbeatTimer !== null) {
      window.clearTimeout(compatAudioHeartbeatTimer);
      compatAudioHeartbeatTimer = null;
    }
    if (compatAudioPongTimer !== null) {
      window.clearTimeout(compatAudioPongTimer);
      compatAudioPongTimer = null;
    }
    compatAudioMissedPongs = 0;
  }

  function startCompatAudioHeartbeat(socket: WebSocket): void {
    clearCompatAudioHeartbeat();
    const schedule = () => {
      compatAudioHeartbeatTimer = window.setTimeout(() => {
        compatAudioHeartbeatTimer = null;
        if (compatAudioSocket !== socket || socket.readyState !== WebSocket.OPEN) return;
        try {
          socket.send(JSON.stringify({ type: "ping" }));
        } catch {
          // A failed send means the socket is no longer usable; closing lets
          // onclose drive reconnect instead of silently stopping the heartbeat.
          try { socket.close(4000, "compat heartbeat send failed"); } catch { /* close drives recovery */ }
          return;
        }
        if (compatAudioPongTimer !== null) window.clearTimeout(compatAudioPongTimer);
        compatAudioPongTimer = window.setTimeout(() => {
          compatAudioPongTimer = null;
          if (compatAudioSocket !== socket) return;
          compatAudioMissedPongs += 1;
          // A single lost pong can be tunnel or event-loop jitter; only two
          // consecutive unanswered heartbeat cycles justify rebuilding.
          if (compatAudioMissedPongs < 2) return;
          compatAudioMissedPongs = 0;
          try { socket.close(4000, "compat heartbeat timeout"); } catch { /* close drives recovery */ }
        }, COMPAT_AUDIO_PONG_TIMEOUT_MS);
        schedule();
      }, COMPAT_AUDIO_HEARTBEAT_MS);
    };
    schedule();
  }

  function clearCompatAudioTicket(): void {
    if (compatAudioTicketTimer !== null) {
      window.clearTimeout(compatAudioTicketTimer);
      compatAudioTicketTimer = null;
    }
    compatAudioTicketPending = false;
  }

  function closeCompatAudioSocket(): void {
    clearCompatAudioTicket();
    clearCompatAudioHeartbeat();
    compatAudioReconnectDelayMs = COMPAT_AUDIO_MIN_RECONNECT_MS;
    const socket = compatAudioSocket;
    compatAudioSocket = null;
    if (socket) {
      try { socket.close(1000, "compat downlink closed"); } catch { /* already closed */ }
    }
  }

  function requestCompatAudioTicket(): void {
    const socket = ws.value;
    if (compatAudioTicketPending || compatAudioSocket || webRtcCarriesAudio() || !state.connected || voiceProfile !== "adaptive"
      || !isCompatAudioDownlinkVersion(compatAudioDownlinkVersion) || !socket || socket.readyState !== WebSocket.OPEN) return;
    compatAudioTicketPending = true;
    sendCmd("compatDownlinkTicket", {});
    // Do not wedge the retry if the ticket response never arrives.
    if (compatAudioTicketTimer !== null) window.clearTimeout(compatAudioTicketTimer);
    compatAudioTicketTimer = window.setTimeout(() => {
      compatAudioTicketTimer = null;
      compatAudioTicketPending = false;
      if (state.connected && voiceProfile === "adaptive" && isCompatAudioDownlinkVersion(compatAudioDownlinkVersion) && !compatAudioSocket) {
        requestCompatAudioTicket();
      }
    }, 2_000);
  }

  function scheduleCompatAudioReconnect(): void {
    if (compatAudioTicketTimer !== null) return;
    const delay = Math.min(COMPAT_AUDIO_MAX_RECONNECT_MS, Math.round(compatAudioReconnectDelayMs * (1 + Math.random() * COMPAT_AUDIO_RECONNECT_JITTER)));
    compatAudioReconnectDelayMs = Math.min(COMPAT_AUDIO_MAX_RECONNECT_MS, compatAudioReconnectDelayMs * 2);
    compatAudioTicketTimer = window.setTimeout(() => {
      compatAudioTicketTimer = null;
      if (state.connected && voiceProfile === "adaptive" && isCompatAudioDownlinkVersion(compatAudioDownlinkVersion) && !compatAudioSocket) {
        requestCompatAudioTicket();
      }
    }, delay);
  }

  function openCompatAudioSocket(ticket: string): void {
    const base = ws.value?.url;
    if (!base) return;
    let endpoint: URL;
    try {
      endpoint = new URL(base);
      endpoint.pathname = "/ws/compat-audio";
      endpoint.search = "";
      endpoint.hash = "";
      endpoint.searchParams.set("ticket", ticket);
    } catch {
      return;
    }
    let socket: WebSocket;
    try {
      socket = new WebSocket(endpoint.toString());
    } catch {
      scheduleCompatAudioReconnect();
      return;
    }
    socket.binaryType = "arraybuffer";
    compatAudioSocket = socket;
    socket.onopen = () => {
      if (compatAudioSocket !== socket) return;
      compatAudioReconnectDelayMs = COMPAT_AUDIO_MIN_RECONNECT_MS;
      startCompatAudioHeartbeat(socket);
    };
    socket.onmessage = event => {
      if (compatAudioSocket !== socket) return;
      const payload = event.data;
      if (payload instanceof ArrayBuffer) handleAudioFrame(new Uint8Array(payload));
      else if (ArrayBuffer.isView(payload)) {
        handleAudioFrame(new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength));
      } else if (typeof payload === "string") {
        try {
          const message = JSON.parse(payload) as { type?: unknown };
          if (message?.type === "pong") {
            if (compatAudioPongTimer !== null) {
              window.clearTimeout(compatAudioPongTimer);
              compatAudioPongTimer = null;
            }
            compatAudioMissedPongs = 0;
          }
        } catch { /* ignore non-control messages */ }
      }
    };
    socket.onclose = event => {
      if (compatAudioSocket !== socket) return;
      compatAudioSocket = null;
      clearCompatAudioHeartbeat();
      // During the initial WebRTC handshake the gateway may establish media
      // first. Avoid reissuing tickets until that peer connects or fails.
      // During explicit retries the fallback stays available for the new attempt.
      if (event.code === 4009 && (webRtcCarriesAudio() ||
        (webRtcEnabled.value && !webRtcFailed && !state.webrtcReconnecting && webrtc.peer))) return;
      if (event.code === 4003 || event.code === 4004) return;
      if (state.connected && voiceProfile === "adaptive" && isCompatAudioDownlinkVersion(compatAudioDownlinkVersion)) {
        scheduleCompatAudioReconnect();
      }
    };
    socket.onerror = () => { /* close drives recovery */ };
  }

  function sendCmd<K extends ClientCommandType>(type: K, payload: ClientCommandPayloads[K]): void {
    commands.send(type, payload);
  }

  let createdInvite: { token: string; expiresAt: number } | null = null;
  async function createInvite(expiresInMinutes: number, channelPassword = "", serverPassword = ""): Promise<{ token: string; expiresAt: number }> {
    createdInvite = null;
    await sendCommandAndWait("createInvite", { expiresInMinutes, ...(channelPassword ? { channelPassword } : {}), ...(serverPassword ? { serverPassword } : {}) });
    if (!createdInvite) throw new Error("Invitation was not created");
    return createdInvite;
  }

  function sendCommandAndWait<K extends ClientCommandType>(type: K, payload: ClientCommandPayloads[K], timeoutMs = 8_000): Promise<void> {
    return commands.sendAndWait(type, payload, timeoutMs);
  }

  function switchChannel(channelId: string, password = ""): Promise<void> {
    if (!state.connected || ws.value?.readyState !== WebSocket.OPEN) {
      return Promise.reject(Object.assign(new Error(protocolErrorMessage("SESSION_NOT_READY", "")), { code: "SESSION_NOT_READY" }));
    }
    state.error = "";
    state.errorCode = "";
    state.channelSwitchedChannelId = "";
    resetAdaptiveUplink();
    return sendCommandAndWait("switchChannel", { channelId, ...(password ? { password } : {}) }, CHANNEL_SWITCH_REPLY_TIMEOUT_MS);
  }

  function moveClient(clientId: number, channelId: string, password = ""): Promise<void> {
    if (clientId === state.tsClientId) resetAdaptiveUplink();
    return sendCommandAndWait("moveClient", { clientId, channelId, ...(password ? { password } : {}) });
  }

  function measureVoiceAudioStatus(timeoutMs = 1_800): Promise<VoiceAudioStatusSample | null> {
    return audioDiagnostics.measure(timeoutMs);
  }

  function chatText(message: string): string {
    if (!state.connected || ws.value?.readyState !== WebSocket.OPEN) {
      throw Object.assign(new Error("TeamSpeak 会话尚未就绪"), { code: "SESSION_NOT_READY" });
    }
    const text = message.trim();
    if (!text || text.length > 500) throw Object.assign(new Error("文字消息无效"), { code: "INVALID_TEXT_MESSAGE" });
    return text;
  }

  async function sendChat<K extends "sendTextMessage" | "sendServerMessage" | "sendPrivateMessage">(
    type: K, payload: ClientCommandPayloads[K], local: Pick<ChatMessage, "scope" | "targetId" | "conversationId" | "conversationKey" | "conversationName">,
  ): Promise<void> {
    const generation = chatGeneration;
    const senderId = state.tsClientId;
    await sendCommandAndWait(type, payload);
    if (generation !== chatGeneration || !state.connected) throw new Error("语音连接已关闭");
    sessionState.appendLocal({ ...local, senderId, invokerName: "你", message: payload.message });
  }

  async function sendTextMessage(message: string, targetId = ""): Promise<void> {
    const text = chatText(message);
    await sendChat("sendTextMessage", { message: text, ...(targetId ? { channelId: targetId } : {}) },
      { scope: "channel", ...(targetId ? { targetId } : {}) });
  }

  async function sendServerMessage(message: string): Promise<void> {
    await sendChat("sendServerMessage", { message: chatText(message) }, { scope: "server" });
  }

  async function sendPrivateMessage(clientId: number, message: string, targetId = "", expectedKey?: string): Promise<void> {
    const text = chatText(message);
    const member = members.find(candidate => candidate.id === clientId);
    const key = sessionState.memberConversationKey(clientId);
    if (!member || clientId === state.tsClientId || (expectedKey !== undefined && key !== expectedKey)) {
      throw Object.assign(new Error("成员已离线或当前不可见"), { code: "CLIENT_NOT_FOUND" });
    }
    await sendChat("sendPrivateMessage", { clientId, message: text, ...(member.uid ? { clientUid: member.uid } : {}) },
      { scope: "private", targetId, conversationId: String(clientId), conversationKey: key, conversationName: member.nickname });
  }

  function sendPoke(clientId: number, message = ""): void {
    sendCmd("poke", { clientId, message: message.trim().slice(0, 200) });
  }

  function setAway(away: boolean, message = ""): void {
    sessionTrace.record("teamspeak.away.request", { away });
    sendCmd("setAway", { away, message: message.trim().slice(0, 200) });
  }

  function replaceWhisperTargets(targets: readonly number[]): void {
    const next = new Set(targets);
    for (const id of whisperTargetIds) {
      if (!next.has(id)) whisperTargetIds.delete(id);
    }
    for (const id of next) whisperTargetIds.add(id);
  }

  function setWhisperTargets(clientIds: number[]): void {
    const targets = [...new Set(clientIds)].filter((clientId) => Number.isInteger(clientId) && clientId > 0 && clientId <= 65535 && clientId !== state.tsClientId).slice(0, 8);
    replaceWhisperTargets(targets);
    if (!targets.length) whisperActive.value = false;
    sendCmd("setWhisperTargets", { targetIds: targets });
  }

  function setWhisperActive(active: boolean): void {
    if (active && !whisperTargetIds.size) return;
    whisperActive.value = active;
    sendCmd("setWhisperActive", { active });
  }

  function applyWhisperState(targetIds: unknown, active: unknown): void {
    const targets = Array.isArray(targetIds) ? targetIds.filter((clientId): clientId is number =>
      typeof clientId === "number" && Number.isInteger(clientId) && clientId > 0 && clientId <= 65535 && clientId !== state.tsClientId) : [];
    replaceWhisperTargets(targets);
    whisperActive.value = active === true && whisperTargetIds.size > 0;
  }

  function reconnectNow(inviteToken = ""): void {
    if (!lastConnection || state.connecting || (lastConnection.invited && !inviteToken)) return;
    connect(lastConnection.target, lastConnection.channel, lastConnection.nickname, lastConnection.serverPassword, lastConnection.rememberIdentity ? identityMaterial.value || lastConnection.identity : "", lastConnection.rememberIdentity, lastConnection.invited ? inviteToken : "", lastConnection.accelerated, lastConnection.accelerationRelayId);
  }

  function setVoiceTransportPreference(preference: VoiceTransportPreference): void {
    if (preference !== "auto" && preference !== "webrtc" && preference !== "websocket") return;
    if (voiceTransport.preference === preference) return;
    transportPreferenceTouched = true;
    const previous = voiceTransport.preference;
    voiceTransport.preference = preference;
    void saveLocalPreferences({ schemaVersion: 1, voiceTransport: preference });
    preferredRetryUsed = false;
    sessionTrace.record("audio.transport.preference", { preference });
    if (!state.connected || !voiceTransport.webRtcAvailable) return;
    if (preference === "websocket") {
      cancelWebRtcRetry();
      webrtc.stop(true);
      state.webrtcReconnecting = false;
      clearAudioNotice("WEBRTC_FAILED");
      clearAudioNotice("WEBRTC_RETRYING");
      resumeCompatibilityAudio();
      webRtcFailed = false;
      return;
    }
    if (preference === "auto" && webRtcFailed) cancelWebRtcRetry();
    if (previous === "websocket" || (preference === "webrtc" && webRtcFailed)) void reconnectWebRtc();
  }

  async function reconnectWebRtc(): Promise<void> {
    const socket = ws.value;
    if (voiceTransport.preference === "websocket") return;
    if (state.webrtcReconnecting || !state.connected || !socket || socket.readyState !== WebSocket.OPEN) return;
    if (!voiceTransport.webRtcAvailable || typeof RTCPeerConnection === "undefined") {
      webRtcFailed = true;
      resumeCompatibilityCapture();
      setAudioNotice("WEBRTC_FAILED", webRtcFailureMessage("WEBRTC_UNAVAILABLE"));
      return;
    }
    const sequence = voiceConnection.generation;
    state.webrtcReconnecting = true;
    // A manual retry starts from the configured policy (direct first) instead
    // of inheriting the previous automatic relay attempt.
    voiceIceTransportPolicy = voiceIceTransportPolicyBase;
    webRtcRetryCount = 0;
    cancelWebRtcRetry();
    clearMicrophoneError();
    if (webRtcFailed) resumeCompatibilityCapture();
    try {
      await startWebRtcTransport(sequence, socket);
    } catch (error) {
      if (sequence !== voiceConnection.generation || ws.value !== socket || !state.connected) return;
      state.webrtcReconnecting = false;
      setMicrophoneError(error);
    }
  }

  function syncMicrophoneGain(): void {
    const gain = microphoneMuted.value ? 0 : inputVolume.value;
    // A track disabled by the native WebRTC route can outlive its peer.
    micStream?.getAudioTracks().forEach(track => { track.enabled = gain > 0; });
    webrtc.input?.setVolume(gain);
  }

  function setMicrophoneMuted(muted: boolean): void {
    microphoneMuted.value = muted;
    voxAttack = 0;
    voxRelease = 0;
    accumLen = 0;
    syncMicrophoneGain();
    sendCmd("setMicrophoneMuted", { muted });
    if (muted && state.tsClientId) clearSpeaking(state.tsClientId);
    void saveAudioPreferences();
  }

  function clearError(): void {
    state.error = "";
    state.errorCode = "";
  }

  function protocolErrorMessage(code: string, fallback: string): string {
    const messages: Record<string, string> = {
      INVALID_JSON: "消息格式无效",
      INVALID_MESSAGE: "消息格式无效",
      INVALID_REQUEST_ID: "请求标识无效",
      UNKNOWN_MESSAGE_TYPE: "不支持的操作",
      INVALID_PAYLOAD: "操作参数无效",
      INVALID_CHANNEL_ID: "频道标识无效",
      INVALID_CHANNEL_PASSWORD: "频道密码无效",
      INVALID_CLIENT_ID: "成员标识无效",
      INVALID_TEXT_MESSAGE: "文字消息无效",
      INVALID_POKE_MESSAGE: "戳一戳消息无效",
      INVALID_AWAY_STATUS: "离开状态无效",
      INVALID_AUDIO_FRAME: "音频帧格式无效",
      INVALID_MEMBER_VOLUME: "成员音量无效",
      INVALID_WHISPER_TARGETS: "私语目标无效",
      INVALID_WHISPER_STATE: "私语状态无效",
      NO_WHISPER_TARGETS: "请先选择私语目标",
      SESSION_NOT_READY: "TeamSpeak 会话尚未就绪",
      CHANNEL_SWITCH_FAILED: "频道切换失败",
      CHANNEL_PASSWORD_REQUIRED: "该频道需要密码",
      CHANNEL_FULL: "该频道已满",
      CANNOT_MOVE_SELF: "不能移动自己的客户端",
      CHANNEL_NOT_FOUND: "目标频道不可用",
      NICKNAME_IN_USE: "该昵称已被占用，请更换昵称",
      CLIENT_VERSION_OUTDATED: "客户端版本过旧，服务器拒绝了该操作",
      FLOOD_PROTECTION: "操作过于频繁，请稍后重试",
      BANNED: "你已被该服务器封禁",
      KICKED: "你已被服务器移出",
      PERMISSION_DENIED: "你没有执行此操作的权限",
      CLIENT_NOT_FOUND: "成员已离线",
      OPERATION_FAILED: "操作失败",
    };
    const normalized = normalizedClientErrorCode(code, "OPERATION_FAILED");
    if (messages[normalized]) return messages[normalized];
    const safeCode = safeClientErrorCode(normalized);
    const safeFallback = safeClientErrorDetail(fallback);
    return `操作失败（错误代码：${safeCode}）${safeFallback ? `：${safeFallback}` : ""}`;
  }

  function setVolume(clientId: number, volume: number): void {
    const normalized = Math.max(0, Math.min(4, volume));
    volumes[clientId] = normalized;
    const member = members.find((candidate) => candidate.id === clientId);
    if (member?.uid) {
      storedVolumesByUid[member.uid] = normalized;
      void saveAudioPreferences();
    }
    remotePlayback.updateVolume(clientId);
    if (webrtc.peer || webrtc.active) sendCmd("setMemberVolume", { clientId, volume: normalized });
  }

  function syncWebRtcMemberVolumes(): void {
    if (!webrtc.active || ws.value?.readyState !== WebSocket.OPEN) return;
    for (const [rawClientId, volume] of Object.entries(volumes)) {
      const clientId = Number(rawClientId);
      if (!Number.isInteger(clientId) || clientId <= 0) continue;
      sendCmd("setMemberVolume", { clientId, volume });
    }
  }

  function setInputVolume(volume: number): void {
    inputVolume.value = Math.max(0, Math.min(1, volume));
    microphoneCapture?.setVolume(inputVolume.value);
    syncMicrophoneGain();
    void saveAudioPreferences();
  }

  function setMicrophoneAgc(enabled: boolean): void {
    microphoneAgcTouched = true;
    microphoneAgc.value = enabled;
    microphoneCapture?.setAgcEnabled(enabled);
    void saveAudioPreferences();
  }

  async function setNoiseSuppressionMode(mode: NoiseSuppressionMode): Promise<void> {
    if (noiseSuppressionMode.value === mode) return;
    noiseSuppressionTouched = true;
    const previousMode = noiseSuppressionMode.value;
    noiseSuppressionMode.value = mode;
    try {
      await reconfigureMicrophone();
    } catch (error) {
      noiseSuppressionMode.value = previousMode;
      setMicrophoneError(error);
    }
  }

  /** Legacy three-value entry point; kept for external callers and skins. */
  async function setNoiseSuppressionLevel(level: StoredNoiseSuppressionLevel): Promise<void> {
    await setNoiseSuppressionMode(level === "off" ? "off" : level === "standard" ? "browser" : "gtcrn");
  }

  function setNoiseSuppressionEnabled(enabled: boolean): Promise<void> {
    return setNoiseSuppressionMode(enabled
      ? (noiseSuppressionMode.value === "off" ? "gtcrn" : noiseSuppressionMode.value)
      : "off");
  }

  function setOutputVolume(volume: number): void {
    outputVolume.value = Math.max(0, Math.min(1, volume));
    applyOutputVolume();
    void saveAudioPreferences();
  }

  function toggleOutputMute(): void {
    outputMuted.value = !outputMuted.value;
    applyOutputVolume();
  }

  function setVoxThreshold(threshold: number): void {
    voxThreshold.value = clamp(threshold, 0.001, 0.08);
    void saveAudioPreferences();
  }

  function setAccompanimentWhileHidden(enabled: boolean): void {
    if (accompanimentWhileHidden.value === enabled) return;
    accompanimentWhileHidden.value = enabled;
    if (platform() === "desktop" && callPageHidden) syncAccompanimentOutput();
    void saveAudioPreferences();
  }

  function setNotificationVolume(volume: number): void {
    notificationVolume.value = clamp(volume, 0, 1);
    if (notificationVolume.value <= 0) cancelChannelPrompt();
    void saveAudioPreferences();
  }

  /**
   * Master switch for non-voice prompts. The volume is deliberately untouched, so turning
   * the switch back on restores exactly the level the user had before.
   */
  function setNotificationSoundsEnabled(enabled: boolean): void {
    if (notificationSoundsEnabled.value === enabled) return;
    notificationSoundsEnabled.value = enabled;
    if (enabled) preloadChannelSounds();
    else {
      channelManifestGeneration++;
      cancelChannelPrompt();
    }
    void saveAudioPreferences();
  }

  const stopMicrophonePermissionWatch = watchMicrophonePermission(permission => {
    microphonePermissionState.value = permission;
    if (permission === "denied" && microphonePermissionFailure.value === "dismissed") {
      microphonePermissionFailure.value = "blocked";
    }
    // Permission can change while a join ticket or the handshake is pending.
    // Let normal session startup acquire the mic in that case.
    if (permission === "granted" && microphonePermissionFailure.value !== "policy") {
      suppressAutoPrompt = false;
      suppressedPermissionError = null;
    }
    if (permission === "granted" && state.connected && !microphoneReady.value
      && microphonePermissionFailure.value && microphonePermissionFailure.value !== "policy"
      && !permissionRecoveryPromise && !permissionPrimePromise && !microphoneStartPromise) {
      void recoverMicrophoneAfterGrant();
    }
  });

  onScopeDispose(() => { stopMicrophonePermissionWatch(); disconnect(); sessionTrace.dispose(); });

  return {
    pluginSession,
    voiceTransport,
    ...screenShare.api,
    ws,
    state,
    serverInfo,
    sessionEpoch,
    memberConversationKey: sessionState.memberConversationKey,
    members,
    channels,
    chatMessages,
    serverEvents,
    channelActivity,
    pokeNotifications,
    microphoneMuted,
    backgroundCallAvailable,
    backgroundCallActive,
    backgroundCallInterrupted,
    noiseSuppressionEnabled,
    noiseSuppressionMode,
    noiseSuppressionLevel,
    inputVolume,
    microphoneAgc,
    outputVolume,
    outputMuted,
    notificationVolume,
    notificationSoundsEnabled,
    voxThreshold,
    inputDevices,
    outputDevices,
    selectedInputDeviceId,
    selectedOutputDeviceId,
    outputDeviceSupported,
    audioPermission,
    microphonePermissionState,
    microphonePermissionFailure,
    microphonePermissionRetryPending,
    microphoneReady,
    microphoneUnavailable,
    microphoneGuidanceTarget,
    microphoneProcessing,
    audioContextState,
    identityMaterial,
    micLevel,
    microphoneTestActive,
    testAudioUrl,
    testAudioDryUrl,
    speakingIds,
    whisperTargetIds,
    whisperActive,
    volumes,
    accompanimentActive,
    accompanimentSupported,
    accompanimentErrorCode,
    accompanimentWhileHidden,
    setAccompanimentWhileHidden,
    setVolume,
    setInputVolume,
    setMicrophoneAgc,
    setNoiseSuppressionMode,
    setNoiseSuppressionLevel,
    setNoiseSuppressionEnabled,
    setOutputVolume,
    toggleOutputMute,
    setVoxThreshold,
    setNotificationVolume,
    setNotificationSoundsEnabled,
    prepareInputDevices,
    refreshAudioDevices,
    setInputDevice,
    setOutputDevice,
    startMicrophoneTest,
    stopMicrophoneTest,
    playNotification,
    preloadChannelSounds,
    connect,
    reconnectNow,
    reconnectWebRtc,
    createInvite,
    disconnect,
    switchChannel,
    moveClient,
    sendTextMessage,
    sendServerMessage,
    sendPrivateMessage,
    sendPoke,
    setAway,
    setWhisperTargets,
    setWhisperActive,
    setMicrophoneMuted,
    ensureMicrophone,
    retryMicrophonePermission,
    primeMicrophonePermission,
    startAccompaniment,
    stopAccompaniment,
    checkSupport,
    clearError,
    measureVoiceAudioStatus,
    sessionTrace,
  };
}

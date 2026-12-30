import { computed, nextTick, onScopeDispose, ref, watch, type Ref } from "vue";
import type { WebClientChatTab } from "./useWebClientChat.js";
import type { TreeChannel } from "./useWebClientChannels.js";
import { combineTeamSpeakTarget, isValidTeamSpeakPort, suggestedTeamSpeakPort } from "../services/teamspeak-target.js";
import {
  loadStoredChannelPassword,
  loadStoredServerPassword,
  removeStoredChannelPassword,
  removeStoredServerPassword,
  saveStoredChannelPassword,
  saveStoredServerPassword,
} from "../services/local-persistence.js";

interface ChannelPasswordDialogState {
  open: boolean;
  channelId: string;
  password: string;
  error: string;
  submitting: boolean;
}

interface ServerPasswordDialogState {
  open: boolean;
  password: string;
  errorCode: string;
}

interface UseWebClientConnectionOptions {
  initialized: Readonly<Ref<boolean>>;
  accessMode: Readonly<Ref<string>>;
  isConnecting: Readonly<Ref<boolean>>;
  isConnected: Readonly<Ref<boolean>>;
  errorCode: Readonly<Ref<string>>;
  nickname: Ref<string>;
  channelName: Ref<string>;
  serverHost: Ref<string>;
  serverPort: Ref<string>;
  serverPassword: Ref<string>;
  rememberIdentity: Readonly<Ref<boolean>>;
  identityMaterial: Ref<string>;
  accelerationRelayId: Ref<string>;
  inviteToken: Ref<string>;
  selectedChannelId: Ref<string>;
  channels: Readonly<Ref<TreeChannel[]>>;
  clientId: Readonly<Ref<number>>;
  channelPasswordDialog: ChannelPasswordDialogState;
  serverPasswordDialog: ServerPasswordDialogState;
  chatTab: Ref<WebClientChatTab>;
  connect: (target: string, channel: string, nickname: string, password: string, identity: string, remember: boolean, invite: string, useRelay: boolean, relayId: string) => void;
  disconnect: () => void;
  switchChannel: (channelId: string, password?: string) => Promise<void>;
  clearError: () => void;
  saveNickname: (nickname: string) => void;
  showToast: (message: string, kind?: "error") => void;
  localizedMessage: (message: string) => string;
  t: (key: string) => string;
  beforeConnect?: () => void;
}

export function useWebClientConnection({
  initialized,
  accessMode,
  isConnecting,
  isConnected,
  errorCode,
  nickname,
  channelName,
  serverHost,
  serverPort,
  serverPassword,
  rememberIdentity,
  identityMaterial,
  accelerationRelayId,
  inviteToken,
  selectedChannelId,
  channels,
  clientId,
  channelPasswordDialog,
  serverPasswordDialog,
  chatTab,
  connect,
  disconnect,
  switchChannel,
  clearError,
  saveNickname,
  showToast,
  localizedMessage,
  t,
  beforeConnect,
}: UseWebClientConnectionOptions) {
  const canJoin = computed(() => Boolean(
    initialized.value
    && nickname.value.trim()
    && (inviteToken.value || accessMode.value === "fixed" || (serverHost.value.trim() && isValidTeamSpeakPort(serverPort.value))),
  ));

  watch(serverHost, (address, previousAddress) => {
    serverPort.value = suggestedTeamSpeakPort(previousAddress, address, serverPort.value);
  }, { flush: "sync" });

  let serverPasswordLookupAttempt = 0;
  let resolvingServerPassword = false;
  let attemptedServerCredential: { target: string; password: string } | null = null;
  let channelSelectionAttempt = 0;
  const switchingChannelId = ref("");
  const unconfirmedChannelId = ref("");

  function reconcileChannel(): boolean {
    const own = channels.value.find(item => item.members.some(member => member.id === clientId.value));
    if (!own) return false;
    selectedChannelId.value = own.id;
    channelName.value = own.name;
    if (own.id !== unconfirmedChannelId.value) return false;
    unconfirmedChannelId.value = "";
    if (channelPasswordDialog.channelId === own.id) closeChannelPasswordDialog();
    return true;
  }

  // A self-move notification can arrive after the request deadline. Only the
  // latest timed-out attempt in this session may reconcile the password dialog.
  watch(() => unconfirmedChannelId.value && channels.value.find(item =>
    item.id === unconfirmedChannelId.value && item.members.some(member => member.id === clientId.value)),
  channel => { if (channel) reconcileChannel(); });

  function currentServerTarget(): string {
    return combineTeamSpeakTarget(serverHost.value, serverPort.value);
  }

  watch(() => currentServerTarget(), (target, previousTarget) => {
    if (!previousTarget || target === previousTarget) return;
    serverPassword.value = "";
    resolvingServerPassword = false;
    serverPasswordLookupAttempt += 1;
    attemptedServerCredential = null;
    retireChannelSwitch();
  }, { flush: "sync" });

  function doConnect(): void {
    if (!canJoin.value || isConnecting.value || resolvingServerPassword) return;
    beforeConnect?.();
    clearError();
    nickname.value = nickname.value.trim();
    saveNickname(nickname.value);
    if (accessMode.value === "open") {
      serverHost.value = serverHost.value.trim();
      serverPort.value = serverPort.value.trim();
    }
    selectedChannelId.value = "";
    retireChannelSwitch();
    const target = currentServerTarget();
    const attempt = ++serverPasswordLookupAttempt;
    resolvingServerPassword = true;
    void (async () => {
      try {
        const savedPassword = inviteToken.value || serverPassword.value ? "" : await loadStoredServerPassword(target);
        if (attempt !== serverPasswordLookupAttempt || target !== currentServerTarget()) return;
        // A password entered while IndexedDB was being read takes precedence.
        const password = inviteToken.value ? "" : serverPassword.value || savedPassword;
        attemptedServerCredential = inviteToken.value ? null : { target, password };
        // Keep the in-memory value available for the existing reconnect flow.
        serverPassword.value = password;
        connect(
          target,
          channelName.value.trim(),
          nickname.value,
          password,
          rememberIdentity.value ? identityMaterial.value : "",
          rememberIdentity.value,
          inviteToken.value,
          Boolean(accelerationRelayId.value),
          accelerationRelayId.value,
        );
      } finally {
        if (attempt === serverPasswordLookupAttempt) resolvingServerPassword = false;
      }
    })();
  }

  function doDisconnect(notify = true): void {
    serverPasswordLookupAttempt += 1;
    resolvingServerPassword = false;
    attemptedServerCredential = null;
    retireChannelSwitch();
    disconnect();
    selectedChannelId.value = "";
    if (notify) showToast(t("leftToast"));
  }

  function submitServerPassword(): void {
    if (!serverPasswordDialog.open || !serverPasswordDialog.password) return;
    serverPassword.value = serverPasswordDialog.password;
    serverPasswordDialog.open = false;
    serverPasswordDialog.password = "";
    serverPasswordDialog.errorCode = "";
    doConnect();
  }

  function cancelServerPassword(): void {
    serverPasswordDialog.open = false;
    serverPasswordDialog.password = "";
    serverPasswordDialog.errorCode = "";
    clearError();
  }

  function closeChannelPasswordDialog(): void {
    channelPasswordDialog.open = false;
    channelPasswordDialog.channelId = "";
    channelPasswordDialog.password = "";
    channelPasswordDialog.error = "";
    channelPasswordDialog.submitting = false;
  }

  function retireChannelSwitch(): void {
    channelSelectionAttempt += 1;
    unconfirmedChannelId.value = "";
    switchingChannelId.value = "";
    closeChannelPasswordDialog();
  }

  async function storedChannelPassword(target: string, channelId: string): Promise<string> {
    // A slow or blocked IndexedDB transaction must not stall a channel tap.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const password = await Promise.race([
        loadStoredChannelPassword(target, channelId),
        new Promise<string>(resolve => { timer = setTimeout(() => resolve(""), 1_200); }),
      ]);
      return password.length <= 512 ? password : "";
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  async function requestChannelSwitch(channelId: string, password: string | Promise<string>, name?: string): Promise<void> {
    const target = currentServerTarget();
    const attempt = ++channelSelectionAttempt;
    const previousTab = chatTab.value;
    unconfirmedChannelId.value = "";
    switchingChannelId.value = channelId;
    const isCurrent = () => attempt === channelSelectionAttempt && target === currentServerTarget() && isConnected.value;
    let usedPassword = "";
    let waitingNotice: ReturnType<typeof setTimeout> | undefined;
    try {
      usedPassword = typeof password === "string" ? password : await password;
      if (!isCurrent()) return;
      waitingNotice = setTimeout(() => {
        if (isCurrent()) showToast(t("channelSwitchWaiting"));
      }, 3_000);
      await switchChannel(channelId, usedPassword);
      if (!isCurrent()) return;
      selectedChannelId.value = channelId;
      // Keep the current conversation on rejection or if the user navigated while waiting.
      if (chatTab.value === previousTab) chatTab.value = "channel";
      const confirmedName = channels.value.find(item => item.id === channelId)?.name ?? name;
      if (confirmedName !== undefined) channelName.value = confirmedName;
      if (usedPassword) void saveStoredChannelPassword(target, channelId, usedPassword);
      if (channelPasswordDialog.open && channelPasswordDialog.channelId === channelId) closeChannelPasswordDialog();
    } catch (error: unknown) {
      if (!isCurrent()) return;
      const code = error instanceof Error && "code" in error ? String(error.code ?? "") : "";
      if (code === "CHANNEL_PASSWORD_REQUIRED" || code === "INVALID_CHANNEL_PASSWORD") {
        if (usedPassword) void removeStoredChannelPassword(target, channelId);
        channelPasswordDialog.open = true;
        channelPasswordDialog.channelId = channelId;
        channelPasswordDialog.password = "";
        channelPasswordDialog.error = usedPassword || code === "INVALID_CHANNEL_PASSWORD" ? t("channelPasswordRetry") : "";
        channelPasswordDialog.submitting = false;
        void nextTick(() => {
          if (isCurrent() && channelPasswordDialog.open && typeof document !== "undefined") document.getElementById("channel-password-input")?.focus();
        });
      } else {
        const raw = error instanceof Error ? error.message : "";
        const timedOut = code === "CHANNEL_SWITCH_TIMEOUT" || raw === "操作超时，请稍后重试";
        if (timedOut) {
          unconfirmedChannelId.value = channelId;
          if (reconcileChannel()) {
            if (code && errorCode.value === code) clearError();
            return;
          }
        }
        const message = timedOut ? t("channelSwitchTimeout")
          : code === "SESSION_NOT_READY" || raw === "语音连接尚未就绪" || raw === "语音连接已关闭" ? t("channelSwitchNotReady")
            : raw ? localizedMessage(raw) : t("channelSwitchFailed");
        if (channelPasswordDialog.open && channelPasswordDialog.channelId === channelId) {
          channelPasswordDialog.error = message;
          channelPasswordDialog.submitting = false;
        } else showToast(message, "error");
      }
      if (code && errorCode.value === code) clearError();
    } finally {
      if (waitingNotice !== undefined) clearTimeout(waitingNotice);
      if (attempt === channelSelectionAttempt) switchingChannelId.value = "";
    }
  }

  function selectChannel(channel: TreeChannel): void {
    if (channel.id === "__current__" || switchingChannelId.value || channelPasswordDialog.open) return;
    if (!isConnected.value) { showToast(t("channelSwitchNotReady"), "error"); return; }
    const ownChannel = channels.value.find((item) => item.members.some((member) => member.id === clientId.value));
    if (ownChannel?.id === channel.id) return;
    // Only protected channels and legacy directories with an unknown lock
    // state need to wait for a saved password lookup.
    const password = channel.passwordProtected === false ? "" : storedChannelPassword(currentServerTarget(), channel.id);
    void requestChannelSwitch(channel.id, password, channel.name);
  }

  function submitChannelPassword(): void {
    if (!channelPasswordDialog.open || channelPasswordDialog.submitting || switchingChannelId.value || !channelPasswordDialog.channelId || !channelPasswordDialog.password) return;
    if (!isConnected.value) { channelPasswordDialog.error = t("channelSwitchNotReady"); return; }
    if (channelPasswordDialog.password.length > 512) { channelPasswordDialog.error = t("channelPasswordRetry"); return; }
    channelPasswordDialog.error = "";
    channelPasswordDialog.submitting = true;
    const channel = channels.value.find(item => item.id === channelPasswordDialog.channelId);
    void requestChannelSwitch(channelPasswordDialog.channelId, channelPasswordDialog.password, channel?.name);
  }

  function cancelChannelPassword(): void {
    if (channelPasswordDialog.submitting) return;
    const ownChannel = channels.value.find((item) => item.members.some((member) => member.id === clientId.value));
    if (ownChannel) selectedChannelId.value = ownChannel.id;
    retireChannelSwitch();
    clearError();
  }

  function selectChannelById(): void {
    const channel = channels.value.find((item) => item.id === selectedChannelId.value);
    if (channel) selectChannel(channel);
  }

  watch(errorCode, (code) => {
    if (code !== "SERVER_PASSWORD_REQUIRED" && code !== "INVALID_SERVER_PASSWORD") return;
    if (inviteToken.value) {
      clearError();
      showToast(t("inviteCredentialFailure"));
      return;
    }
    if (attemptedServerCredential) void removeStoredServerPassword(attemptedServerCredential.target);
    attemptedServerCredential = null;
    serverPassword.value = "";
    serverPasswordDialog.open = true;
    serverPasswordDialog.password = "";
    serverPasswordDialog.errorCode = code;
    clearError();
    void nextTick(() => document.getElementById("retry-server-password-input")?.focus());
  });
  watch(isConnected, (connected) => {
    if (!connected || !attemptedServerCredential) return;
    const credential = attemptedServerCredential;
    attemptedServerCredential = null;
    if (credential.password) void saveStoredServerPassword(credential.target, credential.password);
  });
  watch(isConnected, connected => { if (!connected) retireChannelSwitch(); }, { flush: "sync" });
  onScopeDispose(retireChannelSwitch);

  return {
    canJoin,
    currentServerTarget,
    doConnect,
    doDisconnect,
    submitServerPassword,
    cancelServerPassword,
    selectChannel,
    switchingChannelId,
    submitChannelPassword,
    cancelChannelPassword,
    selectChannelById,
  };
}

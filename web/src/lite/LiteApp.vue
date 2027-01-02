<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { releaseShareVideo } from "../voice/screen-share-video.js";
import { getInitialLanguage } from "../i18n/web-client.js";
import { useVoiceWebSocket } from "../composables/useVoiceWebSocket.js";
import { useWebClientChannels } from "../composables/useWebClientChannels.js";
import { useWebClientChat } from "../composables/useWebClientChat.js";
import { useWebClientConnection } from "../composables/useWebClientConnection.js";
import { useWebClientI18n } from "../composables/useWebClientI18n.js";
import { clientModePath } from "../services/client-mode.js";
import { preferenceStorage } from "../services/preference-storage.js";
import { fetchPublicConfig } from "../services/public-config.js";
import { loadLocalPreferences, saveLocalPreferences, loadStoredIdentity, saveStoredIdentity, listRecentServers, recordRecentServer } from "../services/local-persistence.js";
import { quickServerId } from "../services/quick-servers.js";
import { readPlatformSignals, resolvePlatform } from "../services/platform-profile.js";
import { combineTeamSpeakTarget, inlineTeamSpeakTarget, splitTeamSpeakTarget } from "../services/teamspeak-target.js";
import { channelDisplayName } from "../../../src/shared/channel-spacer.js";
import { createShareControls } from "./share-controls.js";
import LiteMember from "./LiteMember.vue";

const language = ref(getInitialLanguage());
const { t, localizedMessage } = useWebClientI18n(language);
watch(language, code => { document.documentElement.lang = code; }, { immediate: true });
const query = new URLSearchParams(location.search);
const plainUrl = ref(clientModePath("/lite/plain/", query, true));
const fullUrl = ref(clientModePath("/", query, true));
const inviteToken = ref(query.get("invite") ?? "");
const initialized = ref(false);
const loading = ref(true);
const accessMode = ref<"open" | "fixed">("fixed");
const open = computed(() => accessMode.value === "open" && !inviteToken.value);
const site = ref("WebSpeak");
const nickname = ref(preferenceStorage.getItem("webspeak:nickname") ?? "");
const rememberIdentity = ref(preferenceStorage.getItem("webspeak:remember-identity") !== "0");
const serverHost = ref("");
const serverPort = ref("");
const serverPassword = ref("");
const channel = ref(query.get("channel") ?? "");
const selectedChannelId = ref("");
const notice = ref("");
const showToast = (message: string) => { notice.value = message; };
const platform = ref(resolvePlatform(readPlatformSignals()));
const desktop = computed(() => platform.value === "desktop");
const canCapture = computed(() => desktop.value && typeof navigator.mediaDevices?.getDisplayMedia === "function");

const voice = useVoiceWebSocket({ minimalAudio: true, compactSession: true, platform: () => platform.value });
const {
  state, serverInfo, identityMaterial, microphoneMuted, microphoneUnavailable, outputMuted, outputVolume,
  screenShareStreams, screenShareActive, screenShareStarting, screenShareViewing, screenShareRemoteStream,
  screenShareError, screenShareViewingStreamId,
} = voice;
const connected = computed(() => state.connected);
const inRoom = computed(() => state.connected || state.reconnecting || state.reconnectFailed);
const clientId = computed(() => state.tsClientId);
// Retain only text while connected. Icons and large favorite collections belong to the full UI.
const quickServers = ref<string[]>([]);
async function loadSavedServers() {
  quickServers.value = (await listRecentServers()).map(s => s.address);
}
async function recordCurrentServer() {
  const address = combineTeamSpeakTarget(serverHost.value, serverPort.value);
  if (!address) return;
  const id = quickServerId(address);
  const name = nickname.value;
  const previous = (await listRecentServers()).find(s => s.id === id);
  await recordRecentServer({ ...previous, id, address, nickname: name, lastConnectedAt: Date.now() });
  await loadSavedServers();
}
const { channelTree, currentChannel, currentChannelName, memberChannels } = useWebClientChannels({
  channels: voice.channels, members: voice.members, clientId, selectedChannelId, channelName: channel,
  memberQuery: ref(""), whisperTargetIds: voice.whisperTargetIds, t,
});
const chat = useWebClientChat({
  ephemeral: true, memberConversationKey: voice.memberConversationKey,
  messages: voice.chatMessages, members: voice.members, currentChannel, currentChannelName, selectedChannelId,
  clientId, connected, sessionEpoch: voice.sessionEpoch,
  serverKey: computed(() => inviteToken.value ? "" : combineTeamSpeakTarget(serverHost.value, serverPort.value)),
  isMobileViewport: ref(false), mobileSection: ref("chat"),
  closeMemberMenu() {}, notifyPrivateMessage() {},
  sendTextMessage: voice.sendTextMessage, sendServerMessage: voice.sendServerMessage,
  sendPrivateMessage: voice.sendPrivateMessage, t,
});
const { tab, conversations, privateConversationKey, messageDraft, canSend, listElement, visibleMessages, status, placeholder } = chat;
const channelPrompt = reactive({ open: false, channelId: "", password: "", error: "", submitting: false });
const serverPrompt = reactive({ open: false, password: "", errorCode: "" });
const {
  canJoin, doConnect, doDisconnect, switchingChannelId, selectChannel, submitChannelPassword,
  cancelChannelPassword, submitServerPassword, cancelServerPassword,
} = useWebClientConnection({
  initialized, accessMode, isConnecting: computed(() => state.connecting || inRoom.value),
  isConnected: connected, errorCode: computed(() => state.errorCode),
  nickname, serverHost, serverPort, serverPassword, channelName: channel, rememberIdentity, identityMaterial,
  accelerationRelayId: ref(""), inviteToken, selectedChannelId, channels: channelTree, clientId,
  channelPasswordDialog: channelPrompt, serverPasswordDialog: serverPrompt, chatTab: tab,
  connect: voice.connect, disconnect: voice.disconnect, switchChannel: voice.switchChannel, clearError: voice.clearError,
  beforeConnect() { notice.value = ""; voice.primeMicrophonePermission(); },
  saveNickname(value) {
    preferenceStorage.setItem("webspeak:nickname", value);
    void saveLocalPreferences({ schemaVersion: 1, lastNickname: value });
  },
  t, showToast, localizedMessage,
});

function setTarget(address: string, port?: string) {
  const target = splitTeamSpeakTarget(address, port);
  serverHost.value = target.address;
  serverPort.value = target.port;
}
function splitInlinePort() {
  const target = inlineTeamSpeakTarget(serverHost.value);
  if (target) {
    serverHost.value = target.address;
    serverPort.value = target.port;
  }
}
function selectServer(address: string) {
  serverPassword.value = "";
  channel.value = "";
  setTarget(address);
}
const switchDialog = ref<HTMLDialogElement>();
const nextServer = ref("");
function pickServer() {
  nextServer.value = "";
  switchDialog.value?.showModal();
}
function switchServer() {
  if (!nextServer.value.trim() || !open.value) return;
  const address = nextServer.value.trim();
  switchDialog.value?.close();
  leave();
  selectServer(address);
  nextServer.value = "";
  doConnect();
}
function leave() {
  if (inRoom.value || state.connecting) doDisconnect(false);
  voice.clearError();
  screenShareError.value = "";
  notice.value = "";
  serverPassword.value = "";
  channel.value = "";
  inviteToken.value = "";
  fullUrl.value = "/";
  plainUrl.value = "/lite/plain/";
  if (location.search) window.history.replaceState(null, "", location.pathname);
}
function switchMode(event: MouseEvent) {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || (!inRoom.value && !state.connecting)) return;
  if (!window.confirm(t("modeChangeConfirm"))) {
    event.preventDefault();
    return;
  }
  doDisconnect(false);
}
watch(connected, joined => {
  if (joined) {
    fullUrl.value = clientModePath("/", query, false);
    plainUrl.value = clientModePath("/lite/plain/", query, false);
  }
  if (joined && open.value) void recordCurrentServer();
  if (!joined) {
    nextServer.value = "";
    share.close();
  }
});
watch(identityMaterial, value => {
  if (connected.value && rememberIdentity.value && value) void saveStoredIdentity(value);
});
watch(() => currentChannel.value?.id, () => { notice.value = ""; });
const share = createShareControls(t, voice.startScreenShare, () => voice.screenShareGateway.value,
  () => screenShareActive.value, voice.updateScreenShareQuality);
watch(screenShareActive, share.close);
const streams = computed(() => desktop.value ? screenShareStreams.filter(stream =>
  stream.source === "browser" && stream.ownerClientId !== clientId.value &&
  stream.streamId !== voice.screenShareActiveStreamId.value) : []);
const error = computed(() => localizedMessage(
  state.error || notice.value || (inRoom.value && (screenShareError.value || state.microphoneError || state.audioNotice)) || "",
));
function clock(timestamp: number) {
  const date = new Date(timestamp);
  return String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
}
const player = ref<HTMLVideoElement>();
watch(screenShareRemoteStream, () => releaseShareVideo(player.value), { flush: "sync" });
onBeforeUnmount(() => releaseShareVideo(player.value));
function resetSession() {
  share.close();
  if (state.connecting || inRoom.value) doDisconnect(false);
  channelPrompt.password = "";
  serverPrompt.password = "";
  serverPassword.value = "";
  nextServer.value = "";
}

async function initialize() {
  loading.value = true;
  notice.value = "";
  try {
    const [config, prefs, identity] = await Promise.all([
      fetchPublicConfig(), loadLocalPreferences(), rememberIdentity.value ? loadStoredIdentity() : null,
    ]);
    if (!config) throw new Error();
    if (!nickname.value) nickname.value = prefs.lastNickname ?? "";
    if (identity) identityMaterial.value = identity.privateMaterial;
    if (typeof config.siteName === "string" && config.siteName.trim()) site.value = config.siteName;
    platform.value = resolvePlatform(readPlatformSignals({ publicConfigMobile: config.mobile === true }));
    accessMode.value = config.accessMode === "open" ? "open" : "fixed";
    const explicit = query.get("server") || query.get("target") || query.get("tsHost");
    if (open.value && explicit) setTarget(explicit, query.get("tsPort") || undefined);
    else if (typeof config.target === "string" && !(open.value && config.targetPrefillBlocked)) setTarget(config.target);
    if (accessMode.value === "open") void loadSavedServers();
    initialized.value = config.initialized === true;
    if (!initialized.value) notice.value = t("notConfigured");
    else notice.value = voice.checkSupport() || "";
  } catch {
    notice.value = t("quickConnectFailed");
  } finally {
    loading.value = false;
  }
}
onMounted(() => {
  window.addEventListener("pagehide", resetSession);
  void initialize();
});
onUnmounted(() => {
  share.close();
  window.removeEventListener("pagehide", resetSession);
});
</script>

<template>
  <div class="shell" :class="{ room: inRoom }">
    <header>
      <strong class="brand">
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 10v4m4-8v12m5-16v20m5-16v12m4-8v4" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2.5"/>
        </svg>
        WebSpeak <span>{{ t("compatibilityMode") }}</span>
      </strong>
      <strong v-if="inRoom" class="server">{{ serverInfo?.name || serverHost || site }}</strong>
      <a v-if="!inRoom && desktop" :href="plainUrl" @click="switchMode">{{ t("liteMode") }}</a>
      <a :href="fullUrl" @click="switchMode">{{ t("backToNormalMode") }}</a>
      <template v-if="inRoom">
        <button v-if="open" id="switch" @click="pickServer">{{ t("mobileSwitchServer") }}</button>
        <button class="danger" @click="leave">{{ t("exitVoice") }}</button>
      </template>
    </header>

    <div v-if="error" class="notice" role="alert">
      {{ error }}
      <button v-if="inRoom && microphoneUnavailable" @click="voice.retryMicrophonePermission()">{{ t("microphonePermissionRetry") }}</button>
      <button v-if="!loading && !initialized" @click="initialize">{{ t("reconnectNow") }}</button>
    </div>

    <main v-if="!inRoom" class="join">
      <form v-if="serverPrompt.open" @submit.prevent="submitServerPassword">
        <h1>{{ t("serverPasswordTitle") }}</h1>
        <label>{{ t(serverPrompt.errorCode === "INVALID_SERVER_PASSWORD" ? "serverPasswordInvalidLead" : "serverPassword") }}
          <input id="retry-server-password-input" v-model="serverPrompt.password" type="password" required>
        </label>
        <button class="primary">{{ t("passwordDialogConfirm") }}</button>
        <button type="button" @click="cancelServerPassword">{{ t("cancel") }}</button>
      </form>
      <form v-else @submit.prevent="doConnect">
        <h1>{{ site }}</h1>
        <fieldset :disabled="loading || state.connecting || !initialized">
          <template v-if="open">
            <div class="target">
              <label>{{ t("serverAddress") }}
                <input id="server" v-model="serverHost" required spellcheck="false" autocomplete="off"
                  :placeholder="t('serverAddressPlaceholder')" @change="splitInlinePort">
              </label>
              <label>{{ t("serverPort") }}
                <input id="port" v-model="serverPort" inputmode="numeric" placeholder="Auto" maxlength="5">
              </label>
            </div>
            <select v-if="quickServers.length" :aria-label="t('recentServers')" value=""
              @change="selectServer(($event.target as HTMLSelectElement).value)">
              <option disabled value="">{{ t("recentServers") }}</option>
              <option v-for="address in quickServers" :key="address" :value="address">{{ address }}</option>
            </select>
            <label>{{ t("serverPassword") }}<input v-model="serverPassword" type="password" autocomplete="current-password"></label>
          </template>
          <label>{{ t("nickname") }}
            <input id="nickname" v-model="nickname" required autocomplete="nickname" spellcheck="false">
          </label>
          <label v-if="!inviteToken">{{ t("targetChannel") }}
            <input id="channel" v-model="channel" autocomplete="off">
          </label>
          <button id="connect" class="primary" :disabled="!canJoin">
            {{ loading ? "…" : state.connecting ? t("connecting") : t("enterVoice") }}
          </button>
        </fieldset>
        <button v-if="state.connecting" type="button" @click="doDisconnect(false)">{{ t("cancel") }}</button>
        <button v-if="inviteToken" type="button" @click="leave">{{ t("back") }}</button>
      </form>
    </main>

    <template v-else>
      <div v-if="state.reconnecting || state.reconnectFailed || state.webrtcReconnecting" class="notice" role="status">
        {{ state.reconnectFailed ? t("reconnectFailed") : state.webrtcReconnecting ? t("reconnectingWebRtc") : t("reconnectingAttempt", { attempt: state.reconnectAttempt }) }}
        <button v-if="state.reconnectFailed" @click="voice.reconnectNow(inviteToken)">{{ t("reconnectNow") }}</button>
      </div>
      <dialog v-if="open" ref="switchDialog" aria-labelledby="switch-title">
        <form @submit.prevent="switchServer">
          <h2 id="switch-title">{{ t("mobileSwitchServer") }}</h2>
          <label>{{ t("serverAddress") }}
            <input v-model="nextServer" required list="servers" :placeholder="t('serverAddressPlaceholder')" autocomplete="off" autofocus>
          </label>
          <datalist id="servers">
            <option v-for="address in quickServers" :key="address" :value="address"></option>
          </datalist>
          <button class="primary" :disabled="!nextServer.trim()">{{ t("mobileSwitchServer") }}</button>
          <button type="button" @click="switchDialog?.close()">{{ t("cancel") }}</button>
        </form>
      </dialog>
      <main class="workspace">
        <aside :aria-label="t('voiceChannels')">
          <h2>{{ t("voiceChannels") }}</h2>
          <form v-if="channelPrompt.open" class="prompt" @submit.prevent="submitChannelPassword">
            <label>{{ t("channelPasswordTitle") }}
              <input id="channel-password-input" v-model="channelPrompt.password" type="password" required>
            </label>
            <div v-if="channelPrompt.error" role="alert">{{ channelPrompt.error }}</div>
            <button class="primary" :disabled="channelPrompt.submitting">{{ t("channelPasswordSubmit") }}</button>
            <button type="button" :disabled="channelPrompt.submitting" @click="cancelChannelPassword">{{ t("cancel") }}</button>
          </form>
          <section v-for="item in memberChannels" :key="item.id" :style="{ paddingInlineStart: Math.min(item.depth, 5) * 10 + 'px' }">
            <button class="channel" :aria-current="item.id === currentChannel?.id"
              :disabled="!!switchingChannelId || !connected || channelPrompt.open" @click="selectChannel(item)">
              <span aria-hidden="true">#</span>
              <span>{{ channelDisplayName(item) }}{{ item.passwordProtected ? " 🔒" : "" }}</span>
              <small>{{ switchingChannelId === item.id ? "…" : item.members.length }}</small>
            </button>
            <LiteMember v-for="member in item.members" :key="member.id" :member="member"
              :speaking="voice.speakingIds" :can-chat="!member.isSelf"
              :t="t" @chat="chat.openPrivateChat(member.id)" />
          </section>
        </aside>

        <article>
          <nav :aria-label="t('chatTabs')">
            <button :aria-pressed="tab === 'channel'" @click="tab = 'channel'"># {{ currentChannelName }}</button>
            <button :aria-pressed="tab === 'server'" @click="tab = 'server'">{{ t("serverChat") }}</button>
            <button v-for="person in conversations" :key="person.key"
              :aria-pressed="tab === 'private' && person.key === privateConversationKey"
              @click="chat.openConversation(person)">@ {{ person.name }}</button>
          </nav>
          <div v-if="streams.length || screenShareViewing" class="streams">
            <button v-for="stream in streams" :key="stream.streamId" :disabled="stream.streamId === screenShareViewingStreamId"
              @click="voice.joinScreenShare(stream.streamId)">{{ t("watchScreenShare") }} · {{ stream.ownerNickname }}</button>
            <button v-if="screenShareViewing" @click="voice.leaveScreenShare()">{{ t("leaveScreenShare") }}</button>
          </div>
          <video v-if="screenShareRemoteStream" ref="player" :srcObject="screenShareRemoteStream" controls autoplay playsinline></video>
          <div ref="listElement" role="log" class="messages" @scroll="chat.onScroll">
            <p v-if="!visibleMessages.length" class="empty">{{ t("chatStart") }}</p>
            <p v-for="(msg, row) in visibleMessages" :key="row">
              <time>{{ clock(msg.timestamp) }}</time>
              <strong>{{ msg.isSelf ? t("you") : msg.invokerName }}</strong>
              <span>{{ msg.message }}</span>
            </p>
          </div>
          <small v-if="status" role="status">{{ status }}</small>
          <form class="composer" @submit.prevent="chat.submitMessage">
            <input v-model="messageDraft" maxlength="500" :aria-label="placeholder" :placeholder="placeholder" autocomplete="off">
            <button class="primary" :disabled="!canSend || !messageDraft.trim()">{{ t("send") }}</button>
          </form>
        </article>
      </main>
      <footer>
        <button id="mic" :aria-pressed="microphoneMuted" @click="voice.setMicrophoneMuted(!microphoneMuted)">{{ t(microphoneMuted ? "unmuteMic" : "muteMic") }}</button>
        <button id="sound" :aria-pressed="outputMuted" @click="voice.toggleOutputMute">{{ t(outputMuted ? "unmuteOutput" : "muteOutput") }}</button>
        <input type="range" min="0" max="1" step=".01" :value="outputVolume" :aria-label="t('outputVolume')" :disabled="outputMuted"
          @change="voice.setOutputVolume(($event.target as HTMLInputElement).valueAsNumber)">
        <button v-if="screenShareActive || screenShareStarting" id="stop-share" class="danger" @click="voice.stopScreenShare">{{ t("stopScreenShare") }}</button>
        <template v-if="canCapture && !screenShareStarting">
          <button v-if="!screenShareActive" id="share" :disabled="!connected" @click="share.start">{{ t("startScreenShare") }}</button>
          <button id="share-settings" :disabled="!connected" aria-haspopup="dialog" :title="t('screenShareSettings')"
            :aria-label="t('screenShareSettings')" @click="share.open">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
              <path d="M3 7h3m6 0h9M3 17h9m6 0h3"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>
            </svg>
          </button>
        </template>
      </footer>
    </template>
  </div>
</template>

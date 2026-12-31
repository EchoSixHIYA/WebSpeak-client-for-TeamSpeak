<template>
  <form
    class="join-form compact-join-form"
    data-ws-part="home.form"
    @submit.prevent="onSubmit"
  >
    <div
      v-if="accessMode === 'fixed' && serverLabel"
      class="bound-server-pill"
      role="status"
    >
      <span class="bound-dot" aria-hidden="true"></span>
      <span class="bound-copy">
        <small>{{ t("boundServer") }}</small>
        <strong :title="serverLabel">{{ serverLabel }}</strong>
      </span>
    </div>

    <div
      class="compact-field-group"
      :class="{ 'is-open-mode': accessMode === 'open' }"
    >
      <div
        v-if="accessMode === 'open'"
        class="compact-field"
        data-ws-part="home.server-target"
      >
        <div class="compact-field-body">
          <div class="compact-field-label-row">
            <label
              class="compact-micro-label field-label"
              data-ws-part="home.field-label"
              for="server-address"
            >{{ t("serverAddress") }}</label>
            <span
              class="port-split-pill"
              :class="{ visible: Boolean(splitPortNotice) }"
              aria-live="polite"
            >{{ splitPortNotice }}</span>
          </div>
          <div
            class="compact-input-wrap field-wrap"
            data-ws-part="home.field"
          >
            <input
              id="server-address"
              v-model="serverHost"
              autocomplete="url"
              inputmode="url"
              autocapitalize="none"
              autocorrect="off"
              :spellcheck="false"
              enterkeyhint="next"
              :placeholder="t('serverAddressPlaceholder')"
              @change="splitInlinePort"
              @blur="splitInlinePort"
            />
          </div>
        </div>
        <button
          v-if="serverHost.trim()"
          type="button"
          class="field-icon-btn favorite-toggle"
          :class="{ 'is-active': isFavorite }"
          data-ws-part="home.favorite-toggle"
          :title="isFavorite ? t('removeFavorite') : t('saveFavorite')"
          :aria-label="isFavorite ? t('removeFavorite') : t('saveFavorite')"
          :aria-pressed="isFavorite"
          @click="emit('toggleFavorite')"
        >
          <Icon name="star" :size="15" />
        </button>
      </div>

      <div class="compact-field">
        <div class="compact-field-body">
          <label
            class="compact-micro-label field-label"
            data-ws-part="home.field-label"
            for="nickname"
          >{{ t("nickname") }}</label>
          <div
            class="compact-input-wrap field-wrap"
            data-ws-part="home.field"
          >
            <input
              id="nickname"
              v-model="nickname"
              autocomplete="nickname"
              maxlength="30"
              enterkeyhint="go"
              :placeholder="t('nicknamePlaceholder')"
              :autofocus="autofocusNickname"
            />
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="openTargetPrefillBlocked"
      class="notice warning-notice"
      data-ws-part="home.notice"
      data-ws-state="target-prefill-blocked"
    ><span class="notice-symbol">i</span
    ><span>{{ t("openTargetDefaultNotPrefilled") }}</span></div>

    <div
      v-if="accessMode === 'open' && quickServers.length"
      class="quick-pills-wrap local-servers"
      data-ws-part="home.server-history"
    >
      <span class="quick-pills-label">{{ t("quickServers") }}</span>
      <div
        class="quick-pills local-server-group"
        data-ws-part="home.server-history.group"
      >
        <div
          v-for="server in quickServers"
          :key="server.id"
          class="quick-pill local-server-item"
          :class="{ 'is-selected': isSelectedQuickServer(server.address) }"
          data-ws-part="home.server-history.item"
          :data-ws-state="server.isFavorite ? 'favorite' : 'recent'"
        >
          <button
            type="button"
            class="quick-pill-main local-server-select"
            data-ws-part="home.server-history.select"
            :title="server.label + '\n' + server.address"
            :aria-label="t('switchToServer', { server: server.label })"
            @click="emit('selectServer', server.address, server.nickname, server.lastChannelHint?.name)"
          >{{ server.label }}</button>
          <button
            type="button"
            class="quick-pill-star local-server-favorite"
            :class="{ 'is-saved': server.isFavorite, active: server.isFavorite }"
            data-ws-part="home.server-history.favorite-toggle"
            :data-ws-state="server.isFavorite ? 'saved' : 'unsaved'"
            :aria-label="server.isFavorite ? t('removeFavoriteForServer', { server: server.label }) : t('saveFavoriteForServer', { server: server.label })"
            :aria-pressed="server.isFavorite"
            @click.stop="emit('toggleQuickFavorite', server)"
          >
            <Icon name="star" :size="12" />
          </button>
        </div>
      </div>
    </div>

    <div class="disclosure-wrap">
      <button
        type="button"
        class="disclosure-trigger"
        :aria-expanded="optionsOpen"
        aria-controls="join-more-options"
        @click="optionsOpen = !optionsOpen"
      >
        <span class="disclosure-left">{{ t("moreConnectionOptions") }}</span>
        <span class="disclosure-right">
          <span v-if="summaryChips.length" class="summary-chips">
            <span
              v-for="chip in summaryChips"
              :key="chip"
              class="summary-chip"
            >{{ chip }}</span>
          </span>
          <Icon class="disclosure-chevron" name="chevron-down" :size="14" />
        </span>
      </button>

      <div
        id="join-more-options"
        class="disclosure-body"
        :class="{ 'is-open': optionsOpen }"
        :aria-hidden="!optionsOpen"
        :inert="!optionsOpen"
      >
        <div class="disclosure-inner">
          <div class="inset-stack">
            <div class="inset-group">
              <div v-if="accessMode === 'open'" class="inset-row" data-ws-part="home.field">
                <label class="row-title" data-ws-part="home.field-label" for="server-port">{{ t("serverPort") }}</label>
                <input
                  id="server-port"
                  v-model="serverPort"
                  class="inset-input mono"
                  :title="t('serverAddressHint')"
                  inputmode="numeric"
                  enterkeyhint="next"
                  type="text"
                  maxlength="5"
                  :placeholder="t('serverPortPlaceholder')"
                />
              </div>

              <div class="inset-row" data-ws-part="home.field">
                <label class="row-title" data-ws-part="home.field-label" for="channel">{{ t("targetChannel") }}</label>
                <input
                  id="channel"
                  v-model="channel"
                  class="inset-input"
                  :placeholder="t('emptyDefault')"
                  @keyup.enter="onSubmit"
                />
              </div>

              <div v-if="accessMode === 'open'" class="inset-row" data-ws-part="home.field">
                <label class="row-title" data-ws-part="home.field-label" for="server-password">{{ t("serverPassword") }}</label>
                <div class="inset-pwd-wrap">
                  <input
                    id="server-password"
                    v-model="serverPassword"
                    class="inset-input"
                    :type="showPassword ? 'text' : 'password'"
                    autocomplete="off"
                    :placeholder="t('optional')"
                  />
                  <button
                    type="button"
                    class="inset-eye-btn"
                    :title="showPassword ? t('hidePassword') : t('showPassword')"
                    :aria-label="showPassword ? t('hidePassword') : t('showPassword')"
                    :aria-pressed="showPassword"
                    @click="showPassword = !showPassword"
                  >
                    <svg v-if="!showPassword" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                    <svg v-else width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                  </button>
                </div>
              </div>

              <div
                v-if="accelerationRelays.length"
                class="inset-row"
                data-ws-part="home.relay-choice"
              >
                <label class="row-title" data-ws-part="home.relay-choice.copy" for="relay-select">{{ t("relayAcceleration") }}</label>
                <div class="compact-select-wrap">
                  <select
                    id="relay-select"
                    v-model="accelerationRelayId"
                    class="compact-select"
                    :aria-label="t('relayAcceleration')"
                    :title="t('relayAccelerationHint')"
                  >
                    <option value="">{{ t("directConnection") }}</option>
                    <option
                      v-for="relay in accelerationRelays"
                      :key="relay.id"
                      :value="relay.id"
                    >{{ relay.name }}</option>
                  </select>
                  <svg class="compact-select-arrows" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="m7 15 5 5 5-5M7 9l5-5 5 5" />
                  </svg>
                </div>
              </div>
            </div>

            <div
              class="inset-group"
              data-ws-part="home.identity"
            >
              <label class="inset-row identity-switch-row">
                <span class="identity-copy">
                  <strong>{{ t("rememberIdentity") }}</strong>
                  <small>{{ t("rememberIdentityHint") }}</small>
                </span>
                <span class="compact-switch">
                  <input
                    v-model="rememberIdentity"
                    type="checkbox"
                  />
                  <span class="compact-switch-track" aria-hidden="true"></span>
                </span>
              </label>

              <p
                v-if="rememberIdentity"
                class="inset-row identity-warning-row identity-warning"
              >{{ t("rememberIdentityConcurrentWarning") }}</p>

              <div
                class="inset-row split-actions-row identity-actions"
                data-ws-part="home.identity-actions"
              >
                <button
                  type="button"
                  class="split-action-btn identity-action-button"
                  data-ws-part="home.identity-import.open"
                  @click="emit('importIdentity')"
                >{{ t("identityImport") }}</button>
                <button
                  type="button"
                  class="split-action-btn identity-action-button"
                  data-ws-part="home.identity-export.button"
                  :disabled="identityExportBusy || !rememberIdentity || !hasIdentity"
                  @click="emit('exportIdentity')"
                >{{ t("identityExport") }}</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="action-stack">
      <button
        class="primary-button connect-button compact-primary-btn"
        data-ws-part="home.connect"
        :disabled="joinDisabled"
        type="submit"
      >
        <span
          v-if="connecting"
          class="button-spinner"
        ></span>
        <span>{{ connecting ? t("connecting") : t("enterVoice") }}</span>
      </button>
      <button
        v-if="connecting"
        type="button"
        class="cancel-connect-button compact-cancel-link"
        @click="emit('disconnect')"
      >{{ t("cancel") }}</button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import Icon from "../Icon.vue";
import { combineTeamSpeakTarget, inlineTeamSpeakTarget } from "../../services/teamspeak-target.js";
import { quickServerTargetsEqual, type QuickServer } from "../../services/quick-servers.js";

const serverHost = defineModel<string>("serverHost", { required: true });
const serverPort = defineModel<string>("serverPort", { required: true });
const serverPassword = defineModel<string>("serverPassword", { required: true });
const nickname = defineModel<string>("nickname", { required: true });
const channel = defineModel<string>("channel", { required: true });
const rememberIdentity = defineModel<boolean>("rememberIdentity", { required: true });
const accelerationRelayId = defineModel<string>("accelerationRelayId", { required: true });

const props = defineProps<{
  autofocusNickname?: boolean;
  accessMode: "fixed" | "open";
  serverLabel?: string;
  openTargetPrefillBlocked?: boolean;
  accelerationRelays: ReadonlyArray<{ id: string; name: string }>;
  quickServers: readonly QuickServer[];
  isFavorite: boolean;
  identityExportBusy: boolean;
  hasIdentity: boolean;
  connecting: boolean;
  joinDisabled: boolean;
  t: (key: string, variables?: Record<string, string | number>) => string;
}>();

const emit = defineEmits<{
  connect: [];
  disconnect: [];
  importIdentity: [];
  exportIdentity: [];
  toggleFavorite: [];
  toggleQuickFavorite: [server: QuickServer];
  selectServer: [address: string, nickname?: string, channel?: string];
}>();

const optionsOpen = ref(false);
const showPassword = ref(false);
const splitPortNotice = ref("");
let splitTimer: number | null = null;

function splitInlinePort(): void {
  const fields = inlineTeamSpeakTarget(serverHost.value);
  if (!fields) return;
  serverHost.value = fields.address;
  serverPort.value = fields.port;
  splitPortNotice.value = props.t("portSplitNotice", { port: fields.port });
  if (splitTimer !== null) window.clearTimeout(splitTimer);
  splitTimer = window.setTimeout(() => {
    splitPortNotice.value = "";
    splitTimer = null;
  }, 2600);
}

function onSubmit(): void {
  if (props.accessMode === "open") splitInlinePort();
  emit("connect");
}

function isSelectedQuickServer(address: string): boolean {
  const current = combineTeamSpeakTarget(serverHost.value, serverPort.value);
  return Boolean(current) && quickServerTargetsEqual(current, address);
}

const summaryChips = computed<string[]>(() => {
  const chips: string[] = [];
  const port = serverPort.value.trim();
  const targetChannel = channel.value.trim();
  if (props.accessMode === "open" && port) {
    chips.push(props.t("portSummary", { port }));
  }
  if (props.accessMode === "open" && serverPassword.value) {
    chips.push(props.t("passwordSetSummary"));
  }
  if (targetChannel) {
    chips.push(`#${targetChannel}`);
  }
  if (accelerationRelayId.value) {
    const relay = props.accelerationRelays.find((item) => item.id === accelerationRelayId.value);
    if (relay) chips.push(relay.name);
  }
  if (rememberIdentity.value) {
    chips.push(props.t("rememberIdentitySummary"));
  }
  return chips;
});

onBeforeUnmount(() => {
  if (splitTimer !== null) {
    window.clearTimeout(splitTimer);
    splitTimer = null;
  }
});
</script>

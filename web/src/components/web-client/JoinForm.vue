<template>
  <form
    class="join-form apple-join-form"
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
      class="apple-field-group"
      :class="{ 'is-open-mode': accessMode === 'open' }"
    >
      <div
        v-if="accessMode === 'open'"
        class="apple-field"
        data-ws-part="home.server-target"
      >
        <div class="apple-field-body">
          <div class="apple-field-label-row">
            <label
              class="apple-micro-label field-label"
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
            class="apple-input-wrap field-wrap"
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

      <div class="apple-field">
        <div class="apple-field-body">
          <label
            class="apple-micro-label field-label"
            data-ws-part="home.field-label"
            for="nickname"
          >{{ t("nickname") }}</label>
          <div
            class="apple-input-wrap field-wrap"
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
      >
        <div class="disclosure-inner">
          <div class="inset-stack">
            <div class="inset-group">
              <div v-if="accessMode === 'open'" class="inset-row">
                <label class="row-title" for="server-port">{{ t("serverPort") }}</label>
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

              <div class="inset-row">
                <label class="row-title" for="channel">{{ t("targetChannel") }}</label>
                <input
                  id="channel"
                  v-model="channel"
                  class="inset-input"
                  :placeholder="t('emptyDefault')"
                  @keyup.enter="onSubmit"
                />
              </div>

              <div v-if="accessMode === 'open'" class="inset-row">
                <label class="row-title" for="server-password">{{ t("serverPassword") }}</label>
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
                <label class="row-title" for="relay-select">{{ t("relayAcceleration") }}</label>
                <div class="mac-select-wrap">
                  <select
                    id="relay-select"
                    v-model="accelerationRelayId"
                    class="mac-select"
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
                  <svg class="mac-select-arrows" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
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
                <span class="apple-switch">
                  <input
                    v-model="rememberIdentity"
                    type="checkbox"
                  />
                  <span class="apple-switch-track" aria-hidden="true"></span>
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
        class="primary-button connect-button apple-primary-btn"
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
        class="cancel-connect-button apple-cancel-link"
        @click="emit('disconnect')"
      >{{ t("cancel") }}</button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import Icon from "../Icon.vue";
import { inlineTeamSpeakTarget } from "../../services/teamspeak-target.js";
import type { QuickServer } from "../../services/quick-servers.js";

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
  const current = serverHost.value.trim().toLowerCase();
  return Boolean(current) && current === address.trim().toLowerCase();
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

<style scoped>
.apple-join-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.bound-server-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: fit-content;
  max-width: 100%;
  height: 28px;
  margin: -4px auto 2px;
  padding: 0 12px;
  gap: 7px;
  border-radius: 999px;
  background: var(--ws-color-field, var(--surface-2, #f1f4f5));
  border: 1px solid var(--ws-color-border-subtle, var(--border, #e3e8ea));
}

.bound-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: 0 0 auto;
  background: var(--ws-color-success, var(--success, #13733e));
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ws-color-success, var(--success, #13733e)) 16%, transparent);
}

.bound-copy {
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 6px;
  overflow: hidden;
}

.bound-copy small {
  font-size: 12px;
  color: var(--ws-color-text-secondary, var(--text-muted, #5e6b70));
  white-space: nowrap;
}

.bound-copy strong {
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  color: var(--ws-color-text-primary, var(--text-primary, #172024));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.apple-field-group {
  position: relative;
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  border: 1px solid var(--ws-color-border, var(--border, #e3e8ea));
  background: color-mix(in srgb, var(--ws-color-field, var(--surface-2, #f1f4f5)) 58%, var(--ws-color-surface, var(--surface-1, #ffffff)));
}

.apple-field {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 54px;
  margin: -1px;
  padding: 7px 12px 7px 15px;
  border: 1px solid transparent;
  border-radius: 12px;
  transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
}

.apple-field + .apple-field {
  margin-top: 0;
}

.apple-field + .apple-field::before {
  content: "";
  position: absolute;
  top: 0;
  left: 14px;
  right: 14px;
  height: 1px;
  background: var(--ws-color-border, var(--border, #e3e8ea));
  pointer-events: none;
  transition: opacity 140ms ease;
}

.apple-field-group.is-open-mode .apple-field:first-child {
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
}

.apple-field-group.is-open-mode .apple-field:last-child {
  border-top-left-radius: 0;
  border-top-right-radius: 0;
}

.apple-field-group.is-open-mode .apple-field:first-child:focus-within,
.apple-field-group.is-open-mode .apple-field:last-child:focus-within {
  border-radius: 12px;
}

.apple-field:focus-within {
  z-index: 2;
  background: var(--ws-color-surface, var(--surface-1, #ffffff));
  border-color: var(--ws-color-accent, var(--accent, #0c766e));
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ws-color-accent, var(--accent, #0c766e)) 16%, transparent);
}

.apple-field:focus-within::before,
.apple-field:focus-within + .apple-field::before {
  opacity: 0;
}

.apple-field-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.apple-field-label-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.apple-micro-label {
  display: block;
  margin: 0;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.2;
  color: var(--ws-color-text-tertiary, var(--text-muted, #647178));
  transition: color 140ms ease;
}

.apple-field:focus-within .apple-micro-label {
  color: var(--ws-color-accent, var(--accent, #0c766e));
}

.port-split-pill {
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  height: 16px;
  border-radius: 999px;
  background: var(--ws-color-accent-soft, color-mix(in srgb, var(--accent, #0c766e) 12%, transparent));
  color: var(--ws-color-accent, var(--accent, #0c766e));
  font-family: var(--ws-font-mono, ui-monospace, "Noto Sans Mono", "Liberation Mono", monospace);
  font-size: 10px;
  font-weight: 600;
  opacity: 0;
  transform: scale(0.94);
  pointer-events: none;
  transition: opacity 140ms ease, transform 140ms cubic-bezier(0.32, 0.72, 0, 1);
}

.port-split-pill.visible {
  opacity: 1;
  transform: scale(1);
}

.apple-input-wrap {
  display: flex;
  align-items: center;
  min-height: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

.apple-input-wrap:focus-within {
  background: transparent;
  box-shadow: none;
}

.apple-input-wrap input {
  width: 100%;
  min-width: 0;
  padding: 0;
  border: 0;
  outline: none;
  outline-offset: 0;
  box-shadow: none;
  background: transparent;
  font-size: 15px;
  line-height: 1.35;
  color: var(--ws-color-text-primary, var(--text-primary, #172024));
  letter-spacing: -0.005em;
}

.apple-input-wrap input:is(:focus, :focus-visible),
.inset-input:is(:focus, :focus-visible),
.mac-select:is(:focus, :focus-visible) {
  outline: none;
  outline-offset: 0;
  box-shadow: none;
}

.apple-input-wrap input::placeholder {
  color: color-mix(in srgb, var(--ws-color-text-tertiary, var(--text-muted, #647178)) 72%, transparent);
}

.field-icon-btn {
  width: 30px;
  height: 30px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: var(--ws-color-text-tertiary, var(--text-muted, #647178));
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}

.field-icon-btn:hover {
  background: var(--ws-color-field, var(--surface-2, #f1f4f5));
  color: var(--ws-color-text-primary, var(--text-primary, #172024));
}

.field-icon-btn.is-active {
  color: var(--ws-color-warning, #a96500);
}

.field-icon-btn.is-active :deep(.ui-icon) {
  fill: currentColor;
}

.quick-pills-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: -2px 0 0;
}

.quick-pills-label {
  padding-left: 4px;
  font-size: 11px;
  font-weight: 500;
  color: var(--ws-color-text-tertiary, var(--text-muted, #647178));
}

.quick-pills {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 2px;
  scrollbar-width: none;
}

.quick-pills::-webkit-scrollbar {
  display: none;
}

.quick-pill {
  display: inline-flex;
  align-items: center;
  gap: 0;
  border-radius: 999px;
  border: 1px solid var(--ws-color-border, var(--border, #e3e8ea));
  background: var(--ws-color-field, var(--surface-2, #f1f4f5));
  flex: 0 0 auto;
  overflow: hidden;
  transition: background-color 140ms ease, border-color 140ms ease;
}

.quick-pill:hover {
  background: var(--ws-color-field-hover, var(--surface-2, #e8edef));
  border-color: var(--ws-color-border-strong, var(--border, #d2dadd));
}

.quick-pill.is-selected {
  background: var(--ws-color-accent-soft, color-mix(in srgb, var(--accent, #0c766e) 12%, transparent));
  border-color: color-mix(in srgb, var(--ws-color-accent, var(--accent, #0c766e)) 40%, var(--ws-color-border, var(--border, #e3e8ea)));
}

.quick-pill-main {
  height: 26px;
  padding: 0 4px 0 11px;
  border: 0;
  background: transparent;
  font-size: 12px;
  font-weight: 500;
  color: var(--ws-color-text-primary, var(--text-primary, #172024));
  white-space: nowrap;
  cursor: pointer;
}

.quick-pill.is-selected .quick-pill-main {
  color: var(--ws-color-accent, var(--accent, #0c766e));
}

.quick-pill-star {
  width: 24px;
  height: 26px;
  flex: 0 0 24px;
  padding: 0 4px 0 0;
  border: 0;
  background: transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ws-color-text-tertiary, var(--text-muted, #647178));
  opacity: 0.72;
  cursor: pointer;
}

.quick-pill-star:hover {
  opacity: 1;
}

.quick-pill-star.is-saved {
  color: var(--ws-color-warning, #a96500);
  opacity: 1;
}

.quick-pill-star.is-saved :deep(.ui-icon) {
  fill: currentColor;
}

.disclosure-wrap {
  display: flex;
  flex-direction: column;
  margin-top: -2px;
}

.disclosure-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 34px;
  padding: 4px 6px;
  margin: 0 -6px;
  width: calc(100% + 12px);
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--ws-color-text-secondary, var(--text-muted, #5e6b70));
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}

.disclosure-trigger:hover {
  background: var(--ws-color-field, var(--surface-2, #f1f4f5));
  color: var(--ws-color-text-primary, var(--text-primary, #172024));
}

.disclosure-trigger:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ws-color-accent, var(--accent, #0c766e));
}

.disclosure-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  flex: 0 0 auto;
}

.disclosure-right {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

.summary-chips {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  justify-content: flex-end;
}

.summary-chip {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--ws-color-accent-soft, color-mix(in srgb, var(--accent, #0c766e) 12%, transparent));
  color: var(--ws-color-accent, var(--accent, #0c766e));
  font-size: 11px;
  font-weight: 500;
  max-width: 118px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.disclosure-chevron {
  color: var(--ws-color-text-tertiary, var(--text-muted, #647178));
  flex: 0 0 auto;
  transition: transform 260ms cubic-bezier(0.32, 0.72, 0, 1);
}

.disclosure-trigger[aria-expanded="true"] .disclosure-chevron {
  transform: rotate(180deg);
}

.disclosure-body {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 260ms cubic-bezier(0.32, 0.72, 0, 1), opacity 180ms ease;
}

.disclosure-body.is-open {
  grid-template-rows: 1fr;
  opacity: 1;
}

.disclosure-inner {
  overflow: hidden;
}

.inset-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 8px 0 4px;
}

.inset-group {
  border-radius: 12px;
  background: var(--ws-color-field, var(--surface-2, #f1f4f5));
  border: 1px solid var(--ws-color-border-subtle, var(--border, #e3e8ea));
  overflow: hidden;
}

.inset-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 42px;
  padding: 0 14px;
  transition: background-color 140ms ease;
}

.inset-row:focus-within {
  background: color-mix(in srgb, var(--ws-color-accent, var(--accent, #0c766e)) 5%, transparent);
}

.inset-row + .inset-row::before {
  content: "";
  position: absolute;
  top: 0;
  left: 14px;
  right: 0;
  height: 1px;
  background: var(--ws-color-border, var(--border, #e3e8ea));
}

.inset-row label.row-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--ws-color-text-primary, var(--text-primary, #172024));
  white-space: nowrap;
  flex: 0 0 auto;
}

.inset-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  text-align: right;
  font-size: 13px;
  color: var(--ws-color-text-primary, var(--text-primary, #172024));
  padding: 6px 0;
}

.inset-input.mono {
  font-family: var(--ws-font-mono, ui-monospace, "Noto Sans Mono", "Liberation Mono", monospace);
}

.inset-input::placeholder {
  color: var(--ws-color-text-tertiary, var(--text-muted, #647178));
  opacity: 0.78;
}

.inset-input:focus-visible {
  color: var(--ws-color-accent, var(--accent, #0c766e));
}

.inset-pwd-wrap {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
}

.inset-eye-btn {
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ws-color-text-tertiary, var(--text-muted, #647178));
  flex: 0 0 auto;
  cursor: pointer;
}

.inset-eye-btn:hover {
  color: var(--ws-color-text-primary, var(--text-primary, #172024));
  background: var(--ws-color-field-hover, #e8edef);
}

.mac-select-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-width: 0;
  flex: 1;
  justify-content: flex-end;
}

.mac-select {
  appearance: none;
  border: 0;
  outline: none;
  background: transparent;
  padding: 6px 18px 6px 4px;
  font-size: 13px;
  color: var(--ws-color-text-secondary, var(--text-muted, #5e6b70));
  text-align: right;
  text-align-last: right;
  cursor: pointer;
  max-width: 100%;
}

.mac-select:hover,
.mac-select:focus-visible {
  color: var(--ws-color-text-primary, var(--text-primary, #172024));
}

.mac-select-arrows {
  position: absolute;
  right: 0;
  pointer-events: none;
  color: var(--ws-color-text-tertiary, var(--text-muted, #647178));
}

.identity-switch-row {
  padding: 11px 14px;
  cursor: pointer;
}

.identity-copy {
  min-width: 0;
}

.identity-copy strong {
  display: block;
  font-size: 13px;
  font-weight: 500;
  color: var(--ws-color-text-primary, var(--text-primary, #172024));
  line-height: 1.3;
}

.identity-copy small {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: var(--ws-color-text-secondary, var(--text-muted, #5e6b70));
  line-height: 1.35;
}

.apple-switch {
  position: relative;
  display: inline-flex;
  flex: 0 0 auto;
  width: 42px;
  height: 24px;
}

.apple-switch input {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
}

.apple-switch-track {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ws-color-text-tertiary, var(--text-muted, #647178)) 32%, transparent);
  transition: background-color 200ms cubic-bezier(0.32, 0.72, 0, 1);
}

.apple-switch-track::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.18), 0 0.5px 1px rgba(0, 0, 0, 0.1);
  transition: transform 240ms cubic-bezier(0.32, 0.72, 0, 1);
}

.apple-switch input:checked + .apple-switch-track {
  background: var(--ws-color-accent, var(--accent, #0c766e));
}

.apple-switch input:checked + .apple-switch-track::after {
  transform: translateX(18px);
}

.apple-switch input:focus-visible + .apple-switch-track {
  box-shadow: 0 0 0 3.5px color-mix(in srgb, var(--ws-color-accent, var(--accent, #0c766e)) 22%, transparent);
}

.identity-warning-row {
  margin: 0;
  padding: 9px 14px;
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--ws-color-warning, var(--warning, #a96500));
  background: color-mix(in srgb, var(--ws-color-warning, var(--warning, #a96500)) 7%, transparent);
}

.split-actions-row {
  padding: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  min-height: 40px;
}

.split-action-btn {
  height: 40px;
  border: 0;
  background: transparent;
  font-size: 13px;
  font-weight: 500;
  color: var(--ws-color-accent, var(--accent, #0c766e));
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 140ms ease, opacity 140ms ease;
}

.split-action-btn + .split-action-btn {
  border-left: 1px solid var(--ws-color-border, var(--border, #e3e8ea));
}

.split-action-btn:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ws-color-accent, var(--accent, #0c766e)) 7%, transparent);
}

.split-action-btn:disabled {
  color: var(--ws-color-text-disabled, var(--text-muted, #647178));
  opacity: 0.5;
  cursor: not-allowed;
}

.action-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 4px;
}

.apple-primary-btn {
  width: 100%;
  height: 46px;
  margin: 0;
  border: 0;
  border-radius: 12px;
  background: var(--ws-color-accent, var(--accent, #0c766e));
  color: var(--ws-color-on-accent, #ffffff);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  transition: background-color 140ms ease, transform 120ms cubic-bezier(0.32, 0.72, 0, 1), opacity 140ms ease;
}

.apple-primary-btn:hover:not(:disabled) {
  background: var(--ws-color-accent-hover, var(--accent, #0a6a62));
  transform: none;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
}

.apple-primary-btn:active:not(:disabled) {
  background: var(--ws-color-accent-pressed, var(--accent, #095c55));
  transform: scale(0.988);
}

.apple-primary-btn:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3.5px color-mix(in srgb, var(--ws-color-accent, var(--accent, #0c766e)) 22%, transparent);
}

.apple-cancel-link {
  align-self: center;
  height: 30px;
  min-height: 30px;
  padding: 0 12px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  font-size: 13px;
  font-weight: 500;
  color: var(--ws-color-accent, var(--accent, #0c766e));
  cursor: pointer;
  transition: background-color 140ms ease;
}

.apple-cancel-link:hover {
  background: var(--ws-color-accent-soft, color-mix(in srgb, var(--accent, #0c766e) 12%, transparent));
  text-decoration: none;
}

@media (max-width: 740px) {
  .apple-input-wrap input,
  .inset-input,
  .mac-select {
    font-size: 16px;
  }
}
</style>

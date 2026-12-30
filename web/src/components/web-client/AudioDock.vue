<template>
  <div
    ref="rootEl"
    class="desktop-audio-dock"
    :class="{ 'ws-control-card-dock': macosLayout }"
    data-ws-part="voice.audio-dock"
    role="toolbar"
    :aria-label="t('desktopAudioControls')"
  >
    <div v-if="!macosLayout" class="desktop-audio-dock-copy">
      <strong>{{ t("desktopAudioControls") }}</strong>
      <span>{{ accompanimentActive ? t("accompanimentActive") : t("desktopAudioHint") }}</span>
    </div>
    <div class="desktop-audio-dock-actions" :class="{ 'ws-dock-actions': macosLayout }">
      <div
        class="dock-hover-control"
        data-ws-part="voice.audio-dock.microphone"
      >
        <button
          type="button"
          class="dock-audio-button microphone-header-toggle"
          :class="{ 'ws-dock-button': macosLayout, muted: microphoneMuted || microphoneUnavailable, 'ws-muted': macosLayout && (microphoneMuted || microphoneUnavailable) }"
          :title="microphoneUnavailable ? t('microphonePermissionRetryHint') : microphoneMuted ? t('unmuteMic') : t('muteMic')"
          :aria-label="microphoneUnavailable ? t('microphonePermissionRetryHint') : microphoneMuted ? t('microphoneMuted') : t('microphoneActive')"
          :aria-pressed="microphoneUnavailable ? undefined : !microphoneMuted"
          :aria-haspopup="macosLayout ? undefined : 'dialog'"
          @click="toggleMicrophone"
        ><Icon :name="microphoneMuted || microphoneUnavailable ? 'mic-off' : 'mic'" :size="macosLayout ? 16 : 18" /></button>
        <div
          v-if="!macosLayout"
          class="dock-hover-panel dock-microphone-panel"
          data-ws-part="voice.audio-dock.microphone-panel"
          role="dialog"
          :aria-label="t('microphone')"
        >
          <div class="dock-slider-heading">
            <span>{{ t("inputVolume") }}</span>
            <strong>{{ Math.round(inputVolume * 100) }}%</strong>
          </div>
          <input
            class="dock-slider"
            type="range"
            min="0"
            max="100"
            :value="inputVolume * 100"
            :style="rangeStyle(inputVolume, 1)"
            :aria-label="t('inputVolume')"
            :disabled="backgroundCallActive"
            @input="onInputVolume"
          />
          <div class="dock-panel-divider"></div>
          <label class="dock-switch-row">
            <span><strong>{{ t("noiseSuppression") }}</strong></span>
            <select class="noise-suppression-level" :value="backgroundCallActive && noiseSuppressionMode !== 'off' ? 'browser' : noiseSuppressionMode" :aria-label="t('noiseSuppression')" @change="onNoiseSuppressionChange">
              <option value="off">{{ t("noiseSuppressionOff") }}</option>
              <option value="browser">{{ t("noiseSuppressionStandardShort") }}</option>
              <option value="rnnoise" :disabled="backgroundCallActive">{{ t("noiseSuppressionLightShort") }}</option>
              <option value="gtcrn" :disabled="backgroundCallActive">{{ t("noiseSuppressionStrongShort") }}</option>
            </select>
          </label>
        </div>
      </div>
      <div
        class="dock-hover-control"
        data-ws-part="voice.audio-dock.output"
      >
        <button
          type="button"
          class="dock-audio-button"
          :class="{ 'ws-dock-button': macosLayout, muted: outputMuted, 'ws-muted': macosLayout && outputMuted }"
          :title="outputMuted ? t('unmuteOutput') : t('muteOutput')"
          :aria-label="outputMuted ? t('unmuteOutput') : t('muteOutput')"
          :aria-pressed="!outputMuted"
          :aria-haspopup="macosLayout ? undefined : 'dialog'"
          @click="emit('outputMute')"
        ><Icon :name="outputMuted ? 'volume-off' : 'volume'" :size="macosLayout ? 16 : 18" /></button>
        <div
          v-if="!macosLayout"
          class="dock-hover-panel dock-output-panel"
          data-ws-part="voice.audio-dock.output-panel"
          role="dialog"
          :aria-label="t('overallVolume')"
        >
          <div class="dock-slider-heading">
            <span>{{ t("overallVolume") }}</span>
            <strong>{{ Math.round(outputVolume * 100) }}%</strong>
          </div>
          <input
            class="dock-slider"
            type="range"
            min="0"
            max="100"
            :value="outputVolume * 100"
            :style="rangeStyle(outputVolume, 1)"
            :aria-label="t('overallVolume')"
            @input="onOutputVolume"
          />
        </div>
      </div>
      <button
        ref="settingsTrigger"
        type="button"
        class="dock-audio-button"
        :class="{ 'ws-dock-button': macosLayout }"
        :title="t('audioSettings')"
        :aria-label="t('audioSettings')"
        :aria-haspopup="macosLayout ? 'dialog' : undefined"
        :aria-expanded="macosLayout ? quickSettingsOpen : undefined"
        @click.stop="onSettingsClick"
      ><Icon name="settings" :size="macosLayout ? 16 : 18" /></button>
      <button
        type="button"
        class="dock-audio-button accompaniment-toggle"
        :class="{ 'ws-dock-button': macosLayout, active: accompanimentActive }"
        :title="accompanimentActive ? t('stopAccompaniment') : t('startAccompaniment')"
        :aria-label="accompanimentActive ? t('stopAccompaniment') : t('startAccompaniment')"
        :aria-pressed="accompanimentActive"
        @click="toggleAccompaniment"
      ><Icon name="music" :size="macosLayout ? 16 : 18" /></button>
      <button
        v-if="macosLayout"
        type="button"
        class="dock-audio-button ws-dock-button ws-leave"
        :title="t('exitVoice')"
        :aria-label="t('exitVoice')"
        @click="emit('leave')"
      ><Icon name="door" :size="16" /></button>
    </div>

    <div
      v-if="macosLayout && quickSettingsOpen && isMobileViewport"
      class="ws-popover-backdrop"
      @click="closeQuickSettings(true)"
    ></div>
    <div
      v-if="macosLayout && quickSettingsOpen"
      ref="popoverEl"
      class="ws-popover ws-audio-popover"
      :class="{ 'is-sheet': isMobileViewport }"
      data-placement="above"
      :style="popoverStyle"
      role="dialog"
      :aria-label="t('audioSettings')"
      @click.stop
      @keydown.esc.stop.prevent="closeQuickSettings(true)"
    >
      <div class="ws-popover-heading">
        <strong>{{ t("audioSettings") }}</strong>
        <button
          type="button"
          class="ws-menu-close"
          :aria-label="t('close')"
          @click="closeQuickSettings(true)"
        ><Icon name="close" :size="14" /></button>
      </div>
      <label class="ws-setting-control">
        <span class="control-line">
          <span>{{ t("inputVolume") }}</span>
          <output>{{ Math.round(inputVolume * 100) }}%</output>
        </span>
        <input
          class="ws-range"
          type="range"
          min="0"
          max="100"
          :value="inputVolume * 100"
          :style="rangeStyle(inputVolume, 1)"
          :aria-label="t('inputVolume')"
          :disabled="backgroundCallActive"
          @input="onInputVolume"
        />
      </label>
      <label class="ws-setting-control">
        <span class="control-line">
          <span>{{ t("overallVolume") }}</span>
          <output>{{ Math.round(outputVolume * 100) }}%</output>
        </span>
        <input
          class="ws-range"
          type="range"
          min="0"
          max="100"
          :value="outputVolume * 100"
          :style="rangeStyle(outputVolume, 1)"
          :aria-label="t('overallVolume')"
          @input="onOutputVolume"
        />
      </label>
      <div class="ws-menu-separator" role="separator"></div>
      <label class="ws-setting-select-row">
        <span>{{ t("noiseSuppression") }}</span>
        <select
          class="ws-setting-select noise-suppression-level"
          :value="backgroundCallActive && noiseSuppressionMode !== 'off' ? 'browser' : noiseSuppressionMode"
          :aria-label="t('noiseSuppression')"
          @change="onNoiseSuppressionChange"
        >
          <option value="off">{{ t("noiseSuppressionOff") }}</option>
          <option value="browser">{{ t("noiseSuppressionStandardShort") }}</option>
          <option value="rnnoise" :disabled="backgroundCallActive">{{ t("noiseSuppressionLightShort") }}</option>
          <option value="gtcrn" :disabled="backgroundCallActive">{{ t("noiseSuppressionStrongShort") }}</option>
        </select>
      </label>
      <div class="ws-menu-separator" role="separator"></div>
      <button
        type="button"
        class="ws-popover-action-row"
        @click="openFullSettings"
      >
        <Icon name="sliders" :size="15" />
        <span>{{ t("moreAudioSettings") }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, shallowRef, watch, type CSSProperties } from "vue";
import Icon from "../Icon.vue";
import type { useVoiceWebSocket } from "../../composables/useVoiceWebSocket.js";
import type { useWebClientAudioControls } from "../../composables/useWebClientAudioControls.js";

const props = defineProps<{
  model: Pick<ReturnType<typeof useVoiceWebSocket>, "microphoneMuted" | "microphoneUnavailable" | "inputVolume" | "outputVolume" | "outputMuted" | "noiseSuppressionMode" | "accompanimentActive" | "backgroundCallActive">;
  controls: Pick<ReturnType<typeof useWebClientAudioControls>, "toggleMicrophone" | "toggleNoiseSuppression" | "onInputVolume" | "onOutputVolume" | "onNoiseSuppressionChange" | "toggleAccompaniment">;
  t: (key: string) => string;
  rangeStyle: (value: number, max: number) => Record<string, string>;
  macosLayout?: boolean;
  isMobileViewport?: boolean;
}>();

const { microphoneMuted, microphoneUnavailable, inputVolume, outputVolume, outputMuted, noiseSuppressionMode, accompanimentActive, backgroundCallActive } = props.model;
const { toggleMicrophone, onInputVolume, onOutputVolume, onNoiseSuppressionChange, toggleAccompaniment } = props.controls;
const emit = defineEmits<{ settings: []; outputMute: []; leave: [] }>();

const rootEl = ref<HTMLElement | null>(null);
const settingsTrigger = ref<HTMLButtonElement | null>(null);
const popoverEl = ref<HTMLElement | null>(null);
const quickSettingsOpen = ref(false);
const popoverStyle = shallowRef<CSSProperties>({});

function onSettingsClick(): void {
  if (!props.macosLayout) {
    emit("settings");
    return;
  }
  quickSettingsOpen.value = !quickSettingsOpen.value;
  if (quickSettingsOpen.value) {
    void nextTick(() => positionPopover());
  }
}

function closeQuickSettings(returnFocus = false): void {
  quickSettingsOpen.value = false;
  if (returnFocus) settingsTrigger.value?.focus({ preventScroll: true });
}

function openFullSettings(): void {
  closeQuickSettings(false);
  emit("settings");
}

function positionPopover(): void {
  const trigger = settingsTrigger.value;
  const anchor = rootEl.value;
  const popover = popoverEl.value;
  if (!trigger || !anchor || !popover || props.isMobileViewport) {
    popoverStyle.value = {};
    return;
  }
  const scale = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-scale")) || 1;
  const anchorRect = anchor.getBoundingClientRect();
  const triggerRect = trigger.getBoundingClientRect();
  const width = popover.getBoundingClientRect().width || 254;
  const targetCenter = triggerRect.left + triggerRect.width / 2;
  const preferredLeft = targetCenter - width / 2;
  const clampedLeft = Math.max(8, Math.min(window.innerWidth - width - 8, preferredLeft));
  const arrowX = Math.max(12, Math.min(width - 12, targetCenter - clampedLeft));
  popoverStyle.value = {
    left: `${(clampedLeft - anchorRect.left - anchor.clientLeft) / scale}px`,
    right: "auto",
    "--arrow-x": `${arrowX / scale}px`,
  };
}

function onOutsidePointerDown(event: PointerEvent): void {
  if (!quickSettingsOpen.value) return;
  const target = event.target as Node | null;
  if (target && (rootEl.value?.contains(target) || popoverEl.value?.contains(target))) return;
  closeQuickSettings(false);
}

function onDocumentKeyDown(event: KeyboardEvent): void {
  if (event.defaultPrevented || !quickSettingsOpen.value || event.key !== "Escape") return;
  event.preventDefault();
  closeQuickSettings(true);
}

watch(() => props.isMobileViewport, () => {
  if (quickSettingsOpen.value) void nextTick(() => positionPopover());
});

onMounted(() => {
  document.addEventListener("pointerdown", onOutsidePointerDown);
  document.addEventListener("keydown", onDocumentKeyDown);
  window.addEventListener("resize", positionPopover);
});

onUnmounted(() => {
  document.removeEventListener("pointerdown", onOutsidePointerDown);
  document.removeEventListener("keydown", onDocumentKeyDown);
  window.removeEventListener("resize", positionPopover);
});
</script>

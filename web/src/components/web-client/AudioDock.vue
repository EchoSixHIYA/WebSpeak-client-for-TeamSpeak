<template>
  <div
    ref="rootEl"
    class="desktop-audio-dock"
    :class="{ 'ws-control-card-dock': splitLayout }"
    data-ws-part="voice.audio-dock"
    role="toolbar"
    :aria-label="t('desktopAudioControls')"
  >
    <div v-if="splitLayout && isMobileViewport && mobileMode === 'mini'" class="ws-mobile-mini-bar">
      <button
        type="button"
        class="ws-mini-left"
        :aria-label="t('mobileJumpVoice')"
        @click="emit('openVoice')"
      >
        <span class="ws-mini-eq-wrap" :class="{ 'is-muted': microphoneMuted || microphoneUnavailable || !connected }" aria-hidden="true">
          <span class="ws-mini-eq" :class="{ 'is-paused': microphoneMuted || microphoneUnavailable || !connected, 'is-speaking': speaking && !microphoneMuted && !microphoneUnavailable && connected }">
            <i></i><i></i><i></i><i></i>
          </span>
        </span>
        <span class="ws-mini-copy">
          <strong>{{ channelName }}</strong>
          <small :class="{ 'is-muted': microphoneMuted || microphoneUnavailable || !connected }">{{ statusText }}</small>
        </span>
      </button>
      <div class="ws-mini-actions">
        <button
          type="button"
          class="dock-audio-button ws-mini-btn microphone-header-toggle"
          :class="{ muted: microphoneMuted || microphoneUnavailable, 'ws-muted': microphoneMuted || microphoneUnavailable }"
          :title="microphoneUnavailable ? t('microphonePermissionRetryHint') : microphoneMuted ? t('unmuteMic') : t('muteMic')"
          :aria-label="microphoneUnavailable ? t('microphonePermissionRetryHint') : microphoneMuted ? t('microphoneMuted') : t('microphoneActive')"
          :aria-pressed="microphoneUnavailable ? undefined : !microphoneMuted"
          @click="toggleMicrophone"
        ><Icon :name="microphoneMuted || microphoneUnavailable ? 'mic-off' : 'mic'" :size="18" /></button>
        <button
          type="button"
          class="dock-audio-button ws-mini-btn"
          :class="{ muted: outputMuted, 'ws-muted': outputMuted }"
          :title="outputMuted ? t('unmuteOutput') : t('muteOutput')"
          :aria-label="outputMuted ? t('unmuteOutput') : t('muteOutput')"
          :aria-pressed="!outputMuted"
          @click="emit('outputMute')"
        ><Icon :name="outputMuted ? 'volume-off' : 'volume'" :size="18" /></button>
        <button
          ref="settingsTrigger"
          type="button"
          class="dock-audio-button ws-mini-btn"
          :title="t('audioSettings')"
          :aria-label="t('audioSettings')"
          aria-haspopup="dialog"
          :aria-expanded="quickSettingsOpen"
          @click.stop="onSettingsClick"
        ><Icon name="sliders" :size="18" /></button>
        <button
          type="button"
          class="dock-audio-button ws-mini-btn ws-leave"
          :title="t('exitVoice')"
          :aria-label="t('exitVoice')"
          @click="emit('leave')"
        ><Icon name="door" :size="18" /></button>
      </div>
    </div>
    <div v-else-if="splitLayout && isMobileViewport && mobileMode === 'dock'" class="ws-mobile-call-dock">
      <button
        type="button"
        class="ws-call-dock-btn microphone-header-toggle"
        :class="{ muted: microphoneMuted || microphoneUnavailable, 'is-muted': microphoneMuted || microphoneUnavailable }"
        :title="microphoneUnavailable ? t('microphonePermissionRetryHint') : microphoneMuted ? t('unmuteMic') : t('muteMic')"
        :aria-label="microphoneUnavailable ? t('microphonePermissionRetryHint') : microphoneMuted ? t('microphoneMuted') : t('microphoneActive')"
        :aria-pressed="microphoneUnavailable ? undefined : !microphoneMuted"
        @click="toggleMicrophone"
      >
        <span class="ws-call-dock-circle"><Icon :name="microphoneMuted || microphoneUnavailable ? 'mic-off' : 'mic'" :size="18" /></span>
        <span>{{ microphoneMuted || microphoneUnavailable ? t("mobileDockMuted") : t("mobileDockMute") }}</span>
      </button>
      <button
        type="button"
        class="ws-call-dock-btn"
        :class="{ muted: outputMuted, 'is-muted': outputMuted }"
        :title="outputMuted ? t('unmuteOutput') : t('muteOutput')"
        :aria-label="outputMuted ? t('unmuteOutput') : t('muteOutput')"
        :aria-pressed="!outputMuted"
        @click="emit('outputMute')"
      >
        <span class="ws-call-dock-circle"><Icon :name="outputMuted ? 'volume-off' : 'volume'" :size="18" /></span>
        <span>{{ outputMuted ? t("mobileDockMuted") : t("mobileDockSpeaker") }}</span>
      </button>
      <button
        type="button"
        class="ws-call-dock-btn accompaniment-toggle"
        :class="{ active: accompanimentActive, 'is-active': accompanimentActive }"
        :title="accompanimentActive ? t('stopAccompaniment') : t('startAccompaniment')"
        :aria-label="accompanimentActive ? t('stopAccompaniment') : t('startAccompaniment')"
        :aria-pressed="accompanimentActive"
        @click="toggleAccompaniment"
      >
        <span class="ws-call-dock-circle"><Icon name="music" :size="18" /></span>
        <span>{{ t("mobileDockMusic") }}</span>
      </button>
      <button
        ref="settingsTrigger"
        type="button"
        class="ws-call-dock-btn"
        :title="t('audioSettings')"
        :aria-label="t('audioSettings')"
        aria-haspopup="dialog"
        :aria-expanded="quickSettingsOpen"
        @click.stop="onSettingsClick"
      >
        <span class="ws-call-dock-circle"><Icon name="sliders" :size="18" /></span>
        <span>{{ t("mobileDockAudio") }}</span>
      </button>
      <button
        type="button"
        class="ws-call-dock-btn ws-leave is-danger"
        :title="t('exitVoice')"
        :aria-label="t('exitVoice')"
        @click="emit('leave')"
      >
        <span class="ws-call-dock-circle"><Icon name="door" :size="18" /></span>
        <span>{{ t("mobileDockLeave") }}</span>
      </button>
    </div>
    <template v-else>
    <div v-if="!splitLayout" class="desktop-audio-dock-copy">
      <strong>{{ t("desktopAudioControls") }}</strong>
      <span>{{ accompanimentActive ? t("accompanimentActive") : t("desktopAudioHint") }}</span>
    </div>
    <div class="desktop-audio-dock-actions" :class="{ 'ws-dock-actions': splitLayout }">
      <div
        class="dock-hover-control"
        data-ws-part="voice.audio-dock.microphone"
      >
        <button
          type="button"
          class="dock-audio-button microphone-header-toggle"
          :class="{ 'ws-dock-button': splitLayout, muted: microphoneMuted || microphoneUnavailable, 'ws-muted': splitLayout && (microphoneMuted || microphoneUnavailable) }"
          :title="microphoneUnavailable ? t('microphonePermissionRetryHint') : microphoneMuted ? t('unmuteMic') : t('muteMic')"
          :aria-label="microphoneUnavailable ? t('microphonePermissionRetryHint') : microphoneMuted ? t('microphoneMuted') : t('microphoneActive')"
          :aria-pressed="microphoneUnavailable ? undefined : !microphoneMuted"
          :aria-haspopup="splitLayout ? undefined : 'dialog'"
          @click="toggleMicrophone"
        ><Icon :name="microphoneMuted || microphoneUnavailable ? 'mic-off' : 'mic'" :size="splitLayout ? 16 : 18" /></button>
        <div
          v-if="!splitLayout"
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
          :class="{ 'ws-dock-button': splitLayout, muted: outputMuted, 'ws-muted': splitLayout && outputMuted }"
          :title="outputMuted ? t('unmuteOutput') : t('muteOutput')"
          :aria-label="outputMuted ? t('unmuteOutput') : t('muteOutput')"
          :aria-pressed="!outputMuted"
          :aria-haspopup="splitLayout ? undefined : 'dialog'"
          @click="emit('outputMute')"
        ><Icon :name="outputMuted ? 'volume-off' : 'volume'" :size="splitLayout ? 16 : 18" /></button>
        <div
          v-if="!splitLayout"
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
        :class="{ 'ws-dock-button': splitLayout }"
        :title="t('audioSettings')"
        :aria-label="t('audioSettings')"
        :aria-haspopup="splitLayout ? 'dialog' : undefined"
        :aria-expanded="splitLayout ? quickSettingsOpen : undefined"
        @click.stop="onSettingsClick"
      ><Icon name="settings" :size="splitLayout ? 16 : 18" /></button>
      <button
        type="button"
        class="dock-audio-button accompaniment-toggle"
        :class="{ 'ws-dock-button': splitLayout, active: accompanimentActive }"
        :title="accompanimentActive ? t('stopAccompaniment') : t('startAccompaniment')"
        :aria-label="accompanimentActive ? t('stopAccompaniment') : t('startAccompaniment')"
        :aria-pressed="accompanimentActive"
        @click="toggleAccompaniment"
      ><Icon name="music" :size="splitLayout ? 16 : 18" /></button>
      <button
        v-if="splitLayout"
        type="button"
        class="dock-audio-button ws-dock-button ws-leave"
        :title="t('exitVoice')"
        :aria-label="t('exitVoice')"
        @click="emit('leave')"
      ><Icon name="door" :size="16" /></button>
    </div>
    </template>

    <div
      v-if="splitLayout && quickSettingsOpen && isMobileViewport"
      class="ws-popover-backdrop"
      @click="closeQuickSettings(true)"
    ></div>
    <div
      v-if="splitLayout && quickSettingsOpen"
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
      <div v-if="isMobileViewport" class="ws-sheet-grabber" aria-hidden="true"></div>
      <div class="ws-popover-heading">
        <strong>{{ t("audioSettings") }}</strong>
        <button
          type="button"
          class="ws-menu-close"
          :aria-label="t('close')"
          @click="closeQuickSettings(true)"
        ><Icon name="close" :size="14" /></button>
      </div>
      <template v-if="isMobileViewport">
        <div class="ws-sheet-meter-box">
          <div class="control-line">
            <span>{{ t("mobileMicLevel") }}</span>
            <output>{{ microphoneMuted || microphoneUnavailable ? t("mobileDockMuted") : t("available") }}</output>
          </div>
          <div class="ws-sheet-meter-bars" aria-hidden="true">
            <i v-for="bar in 22" :key="bar" :class="sheetMeterClass(bar)"></i>
          </div>
        </div>
        <div class="ws-sheet-card">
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
        </div>
        <div class="ws-sheet-card">
          <div class="control-line"><span>{{ t("noiseSuppression") }}</span></div>
          <div class="ws-ns-seg" role="group" :aria-label="t('noiseSuppression')">
            <button
              type="button"
              :aria-pressed="effectiveNoiseMode === 'off'"
              @click="selectNoiseMode('off')"
            >{{ t("noiseSuppressionOff") }}</button>
            <button
              type="button"
              :aria-pressed="effectiveNoiseMode === 'browser'"
              @click="selectNoiseMode('browser')"
            >{{ t("noiseSuppressionStandardShort") }}</button>
            <button
              type="button"
              :disabled="backgroundCallActive"
              :aria-pressed="effectiveNoiseMode === 'rnnoise'"
              @click="selectNoiseMode('rnnoise')"
            >{{ t("noiseSuppressionLightShort") }}</button>
            <button
              type="button"
              :disabled="backgroundCallActive"
              :aria-pressed="effectiveNoiseMode === 'gtcrn'"
              @click="selectNoiseMode('gtcrn')"
            >{{ t("noiseSuppressionStrongShort") }}</button>
          </div>
        </div>
        <div class="ws-sheet-group">
          <div class="ws-sheet-switch-row">
            <Icon name="music" :size="18" />
            <span>{{ accompanimentActive ? t("stopAccompaniment") : t("startAccompaniment") }}</span>
            <button
              type="button"
              class="ws-sheet-switch"
              role="switch"
              :aria-checked="accompanimentActive"
              :aria-label="accompanimentActive ? t('stopAccompaniment') : t('startAccompaniment')"
              @click="toggleAccompaniment"
            ></button>
          </div>
          <button
            type="button"
            class="ws-popover-action-row"
            @click="openFullSettings"
          >
            <Icon name="sliders" :size="16" />
            <span>{{ t("moreAudioSettings") }}</span>
            <Icon name="chevron-right" :size="15" />
          </button>
        </div>
      </template>
      <template v-else>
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
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch, type CSSProperties } from "vue";
import Icon from "../Icon.vue";
import type { useVoiceWebSocket } from "../../composables/useVoiceWebSocket.js";
import type { useWebClientAudioControls } from "../../composables/useWebClientAudioControls.js";

const props = defineProps<{
  model: Pick<ReturnType<typeof useVoiceWebSocket>, "microphoneMuted" | "microphoneUnavailable" | "inputVolume" | "outputVolume" | "outputMuted" | "noiseSuppressionMode" | "accompanimentActive" | "backgroundCallActive">;
  controls: Pick<ReturnType<typeof useWebClientAudioControls>, "toggleMicrophone" | "toggleNoiseSuppression" | "onInputVolume" | "onOutputVolume" | "onNoiseSuppressionChange" | "toggleAccompaniment">;
  t: (key: string) => string;
  rangeStyle: (value: number, max: number) => Record<string, string>;
  splitLayout?: boolean;
  isMobileViewport?: boolean;
  mobileMode?: "mini" | "dock";
  channelName?: string;
  statusText?: string;
  speaking?: boolean;
  connected?: boolean;
  micLevel?: number;
}>();

const { microphoneMuted, microphoneUnavailable, inputVolume, outputVolume, outputMuted, noiseSuppressionMode, accompanimentActive, backgroundCallActive } = props.model;
const { toggleMicrophone, onInputVolume, onOutputVolume, onNoiseSuppressionChange, toggleAccompaniment } = props.controls;
const emit = defineEmits<{ settings: []; outputMute: []; leave: []; openVoice: [] }>();

const effectiveNoiseMode = computed(() =>
  backgroundCallActive.value && noiseSuppressionMode.value !== "off" ? "browser" : noiseSuppressionMode.value,
);

function selectNoiseMode(mode: "off" | "browser" | "rnnoise" | "gtcrn"): void {
  if (backgroundCallActive.value && (mode === "rnnoise" || mode === "gtcrn")) return;
  onNoiseSuppressionChange({ target: { value: mode } } as unknown as Event);
}

function sheetMeterClass(bar: number): string {
  if (microphoneMuted.value || microphoneUnavailable.value) return "";
  const level = Math.max(0, Math.min(1, props.micLevel ?? 0));
  const active = Math.round(level * 22);
  if (bar > active) return "";
  return bar > 17 ? "is-warn" : "is-on";
}

const rootEl = ref<HTMLElement | null>(null);
const settingsTrigger = ref<HTMLButtonElement | null>(null);
const popoverEl = ref<HTMLElement | null>(null);
const quickSettingsOpen = ref(false);
const popoverStyle = shallowRef<CSSProperties>({});

function onSettingsClick(): void {
  if (!props.splitLayout) {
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
  if (!props.splitLayout) return;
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

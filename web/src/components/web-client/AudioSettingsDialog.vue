<template>
  <div
    class="modal-backdrop"
    @click.self="emit('close')"
  >
    <section
      class="settings-modal"
      data-ws-part="voice.audio-settings"
      ref="dialog"
      tabindex="-1"
      @keydown="onDialogKeydown"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="'settings-title'"
    >
      <div class="settings-main"
        ><header class="settings-header"
          ><h2 id="settings-title">{{ t("audioConfiguration") }}</h2
          ><button
            class="round-icon"
            :title="t('close')"
            @click="emit('close')"
            ><Icon
              name="close"
              :size="19" /></button></header
        ><div class="settings-content">
          <div class="settings-audio-card">
          <section class="settings-section">
            <div class="settings-form-row background-call-setting">
              <span><strong>{{ t("backgroundCallTitle") }}</strong><small>{{ t("backgroundCallHint") }}</small></span>
            </div>
            <p v-if="backgroundCallActive" class="settings-hint background-call-note">{{ t("backgroundCallProcessingHint") }}</p>
            <p v-if="backgroundCallInterrupted" class="settings-error background-call-note">{{ t("backgroundCallInterrupted") }}</p>
          </section>
          <section v-if="platform === 'desktop'" class="settings-section">
            <div class="settings-form-row background-call-setting">
              <span><strong>{{ t("accompanimentWhileHidden") }}</strong><small>{{ t("accompanimentWhileHiddenHint") }}</small></span>
              <label class="settings-toggle">
                <input
                  type="checkbox"
                  :checked="accompanimentWhileHidden"
                  :aria-label="t('accompanimentWhileHidden')"
                  @change="onAccompanimentWhileHiddenChange"
                />
              </label>
            </div>
          </section>
          <section class="settings-section"
            ><h3
              ><Icon
                name="mic"
                :size="20"
              />
              {{ t("inputDevice") }}</h3
            ><div class="settings-form-row"
              ><label
                class="settings-label"
                for="input-device"
                >{{ t("microphone") }}</label
              ><AudioDeviceSelect
                id="input-device"
                :model-value="selectedInputDeviceId"
                :options="inputDeviceOptions"
                :label="t('microphone')"
                :disabled="!inputDevices.length"
                @change="onInputDeviceChange"
              /></div
            ><p
              v-if="audioSettingsError"
              class="settings-error"
              >{{ localizedMessage(audioSettingsError) }}</p
            ><p class="audio-diagnostic"
              ><span>{{ t("permission") }}</span
              ><strong :class="`permission-${audioPermission}`">{{ permissionText }}</strong></p
            ><MicrophonePermissionNotice
              v-if="microphonePermissionFailure || (!microphoneReady && microphoneError)"
              compact
              :failure="microphonePermissionFailure"
              :target="microphoneGuidanceTarget"
              :retrying="microphonePermissionRetryPending"
              :error-message="microphoneError ? localizedMessage(microphoneError) : ''"
              :t="t"
              @retry="emit('retry-microphone')"
            /><div class="microphone-control"
              ><div
                ><label class="settings-label">{{ t("microphoneState") }}</label
                ><p class="settings-hint">{{
                  microphoneUnavailable ? t("microphoneUnavailable") : microphoneMuted ? t("microphoneMutedHint") : t("microphoneActiveHint")
                }}</p></div
              ><button
                type="button"
                class="microphone-toggle"
                :class="{ muted: microphoneMuted || microphoneUnavailable }"
                :title="microphoneUnavailable ? t('microphonePermissionRetryHint') : undefined"
                :aria-label="microphoneUnavailable ? t('microphonePermissionRetryHint') : undefined"
                :aria-pressed="microphoneUnavailable ? undefined : !microphoneMuted"
                @click="toggleMicrophone"
                ><Icon
                  :name="microphoneMuted || microphoneUnavailable ? 'mic-off' : 'mic'"
                  :size="16"
                />
                {{ microphoneUnavailable ? t("microphonePermissionRetry") : microphoneMuted ? t("unmuteMic") : t("muteMic") }}</button
              ></div
            ><label class="settings-form-row">
              <span><strong>{{ t("noiseSuppression") }}</strong><small>{{ t("noiseSuppressionHint") }}</small></span>
              <select class="noise-suppression-level" :value="backgroundCallActive && noiseSuppressionMode !== 'off' ? 'browser' : noiseSuppressionMode" :aria-label="t('noiseSuppression')" @change="onNoiseSuppressionChange">
                <option value="off">{{ t("noiseSuppressionOff") }}</option>
                <option value="browser">{{ t("noiseSuppressionStandard") }}</option>
                <option value="rnnoise" :disabled="backgroundCallActive">{{ t("noiseSuppressionLight") }}</option>
                <option value="gtcrn" :disabled="backgroundCallActive">{{ t("noiseSuppressionStrong") }}</option>
              </select>
            </label
              ><p class="settings-hint noise-suppression-status" :class="{ 'settings-error': Boolean(processingFallback) || Boolean(processingWarning) }">{{ processingStatus }}</p
              ><label class="settings-form-row noise-suppression-toggle"
                ><span><strong>{{ t("microphoneAgc") }}</strong><small>{{ t("microphoneAgcHint") }}</small></span
                ><input
                  type="checkbox"
                  :checked="microphoneAgc"
                  :disabled="backgroundCallActive"
                  :aria-label="t('microphoneAgc')"
                  @change="onMicrophoneAgc"
              /></label
              ><template v-if="microphoneAgc && !backgroundCallActive">
                <p v-if="microphoneProcessing.agcActive === false" class="settings-hint">{{ t("microphoneAgcUnavailable") }}</p>
                <p v-else-if="microphoneProcessing.agcActive && microphoneProcessing.autoGainControl" class="settings-hint">{{ t("microphoneAgcSystemWarning") }}</p>
              </template
              ><div class="settings-form-row settings-range-form-row"
                ><label class="settings-label">{{ t("inputVolume") }}</label
                ><div class="settings-form-control"
                  ><div class="settings-range-row"
                    ><strong>{{ Math.round(inputVolume * 100) }}%</strong></div
                  ><input
                    class="settings-range"
                    type="range"
                    min="0"
                    max="100"
                    :value="inputVolume * 100"
                    :style="rangeStyle(inputVolume, 1)"
                    :aria-label="t('inputVolume')"
                    :disabled="backgroundCallActive"
                    @input="onInputVolume"
                  /></div
              ></div
            ><div class="settings-form-row settings-range-form-row"
              ><label class="settings-label">{{ t("voxThreshold") }}</label
              ><div class="settings-form-control"
                ><div class="settings-range-row"
                  ><strong>{{ (voxThreshold * 100).toFixed(1) }}%</strong></div
                ><input
                  class="settings-range"
                  type="range"
                  min="1"
                  max="80"
                  :value="voxThreshold * 1000"
                  :style="rangeStyle(voxThreshold, 0.08)"
                  :aria-label="t('voxThreshold')"
                  :disabled="backgroundCallActive"
                  @input="onVoxThreshold"
                /></div
            ></div
            ><div class="audio-level-row"
              ><span>{{ t("micLevel") }}</span
              ><strong>{{ backgroundCallActive ? t('backgroundCallNative') : `${Math.round(micLevel * 100)}%` }}</strong></div
            ><div class="audio-level-track"
              ><i :style="{ width: `${Math.round(micLevel * 100)}%` }"></i></div
            ><div class="mic-test"
              ><div class="mic-test-header"
                ><strong>{{ t("microphoneTest") }}</strong
                ><button
                  type="button"
                  @click="toggleMicTest"
                  >{{ microphoneTestActive ? t("stopTest") : t("startTest") }}</button
                ></div
              ><div class="meter"
                ><i
                  v-for="index in 24"
                  :key="index"
                  :class="{ active: microphoneTestActive && index <= micMeterBars }"
                  :style="{ height: `${meterBarHeight(index)}px` }"
                ></i></div
              ><div class="meter-labels"
                ><span>{{ t("silence") }}</span
                ><span>{{ t("optimal") }}</span
                ><span>{{ t("loud") }}</span></div
              ><p class="settings-hint">{{ t("localMicTestHint") }}</p
              ><div v-if="testAudioUrl || testAudioDryUrl" class="mic-test-compare">
                <div class="mic-test-tabs" role="group" :aria-label="t('micTestCompareHint')">
                  <button type="button" :class="{ active: testVariant === 'processed' }" :aria-pressed="testVariant === 'processed'" @click="testVariant = 'processed'">{{ t("micTestDenoised") }}</button>
                  <button type="button" :class="{ active: testVariant === 'dry' }" :aria-pressed="testVariant === 'dry'" @click="testVariant = 'dry'">{{ t("micTestOriginal") }}</button>
                </div>
                <audio
                  v-if="testAudioSrc"
                  class="test-audio"
                  :src="testAudioSrc"
                  controls
                  :aria-label="t('microphoneTest')"
                ></audio>
                <p
                  v-else
                  class="settings-hint mic-test-missing"
                  role="status"
                >{{ t(testAudioMissingKey) }}</p>
                <p class="settings-hint">{{ t("micTestCompareHint") }}</p>
              </div></div
          ></section>
          <div class="settings-separator"></div
          ><section class="settings-section"
            ><h3
              ><Icon
                name="volume"
                :size="20"
              />
              {{ t("outputVolume") }}</h3
              ><div
              v-if="outputDeviceSupported"
              class="settings-form-row"
              ><label
                class="settings-label"
                for="output-device"
                >{{ t("outputDevice") }}</label
              ><AudioDeviceSelect
                id="output-device"
                :model-value="selectedOutputDeviceId"
                :options="outputDeviceOptions"
                :label="t('outputDevice')"
                :disabled="!outputDevices.length"
                @change="onOutputDeviceChange"
              /></div
            ><p
              v-else
              class="mode-note"
              ><Icon
                name="info"
                :size="16"
              /><span>{{ t("outputDeviceUnsupported") }}</span></p
            ><div class="settings-form-row settings-range-form-row"
              ><label class="settings-label">{{ t("speakers") }}</label
              ><div class="settings-form-control"
                ><div class="settings-range-row"
                  ><strong>{{ Math.round(outputVolume * 100) }}%</strong></div
                ><input
                  class="settings-range"
                  type="range"
                  min="0"
                  max="100"
                  :value="outputVolume * 100"
                  :style="rangeStyle(outputVolume, 1)"
                  :aria-label="t('outputVolume')"
                  @input="onOutputVolume"
                /></div
            ></div
          ><div class="settings-form-row background-call-setting">
            <span><strong>{{ t("notificationSounds") }}</strong><small>{{ t("notificationSoundsHint") }}</small></span>
            <label class="settings-toggle">
              <input
                type="checkbox"
                :checked="notificationSoundsEnabled"
                :aria-label="t('notificationSounds')"
                @change="onNotificationSoundsChange"
              />
            </label>
          </div
          ><div class="settings-form-row settings-range-form-row"
            ><label class="settings-label">{{ t("notificationVolume") }}</label
            ><div class="settings-form-control"
              ><div class="settings-range-row"
                ><strong>{{ Math.round(notificationVolume * 100) }}%</strong></div
              ><input
                class="settings-range"
                type="range"
                min="0"
                max="100"
                :value="notificationVolume * 100"
                :style="rangeStyle(notificationVolume, 1)"
                :aria-label="t('notificationVolume')"
                :disabled="!notificationSoundsEnabled"
                @input="onNotificationVolume"
              /></div
          ></div
            ><div class="audio-diagnostic"
              ><span>{{ t("audioStatus") }}</span
              ><strong>{{
                backgroundCallActive && backgroundCallInterrupted
                  ? t("audioSuspended")
                  : backgroundCallActive || audioContextState === "running"
                  ? microphoneError
                    ? t("audioUnavailable")
                    : t("audioReady")
                  : audioContextState === "suspended"
                    ? t("audioSuspended")
                    : t("audioUnknown")
              }}</strong></div
            ><p
              v-if="microphoneError && (microphonePermissionFailure || microphoneReady)"
              class="settings-error"
              >{{ localizedMessage(microphoneError) }}</p
            ><div class="mode-note"
              ><Icon
                name="shield"
                :size="16"
              /><span>{{ t("audioPrivacy") }}</span></div
            ></section
          ></div
        ></div
        ><footer class="settings-footer"
          ><button
            class="primary-button save-button"
            @click="emit('close')"
            >{{ t("done") }}</button
          ></footer
        ></div
      >
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, type CSSProperties } from "vue";
import { micTestPlaybackSource } from "../../voice/microphone-test.js";
import Icon from "../Icon.vue";
import AudioDeviceSelect from "./AudioDeviceSelect.vue";
import MicrophonePermissionNotice from "./MicrophonePermissionNotice.vue";
import { useDialogFocus } from "../../composables/useDialogFocus.js";
import type { useVoiceWebSocket } from "../../composables/useVoiceWebSocket.js";
import type { useWebClientAudioControls } from "../../composables/useWebClientAudioControls.js";
import type { PlatformProfile } from "../../services/platform-profile.js";

type AudioSettingsState = Pick<ReturnType<typeof useVoiceWebSocket>,
  | "backgroundCallActive"
  | "backgroundCallInterrupted"
  | "inputDevices"
  | "outputDevices"
  | "selectedInputDeviceId"
  | "selectedOutputDeviceId"
  | "outputDeviceSupported"
  | "audioPermission"
  | "microphonePermissionState"
  | "microphonePermissionFailure"
  | "microphonePermissionRetryPending"
  | "microphoneGuidanceTarget"
  | "microphoneReady"
  | "microphoneUnavailable"
  | "audioContextState"
  | "microphoneMuted"
  | "noiseSuppressionMode"
  | "microphoneProcessing"
  | "inputVolume"
  | "microphoneAgc"
  | "outputVolume"
  | "voxThreshold"
  | "notificationVolume"
  | "notificationSoundsEnabled"
  | "micLevel"
  | "microphoneTestActive"
  | "testAudioUrl"
  | "testAudioDryUrl"
  | "accompanimentWhileHidden"
>;
type AudioSettingsControls = Pick<ReturnType<typeof useWebClientAudioControls>,
  | "settingsError"
  | "onInputVolume"
  | "onMicrophoneAgc"
  | "onNoiseSuppressionChange"
  | "onOutputVolume"
  | "onVoxThreshold"
  | "onNotificationVolume"
  | "onNotificationSoundsChange"
  | "onInputDeviceChange"
  | "onOutputDeviceChange"
  | "toggleMicTest"
  | "micMeterBars"
  | "meterBarHeight"
  | "toggleMicrophone"
>;
const props = withDefaults(defineProps<{
  model: AudioSettingsState;
  controls: AudioSettingsControls;
  microphoneError: string;
  platform?: PlatformProfile;
  t: (key: string, variables?: Record<string, string | number>) => string;
  localizedMessage: (message: string) => string;
  rangeStyle: (value: number, max: number) => CSSProperties;
}>(), { platform: "mobile" });
const emit = defineEmits<{ close: []; "update:accompanimentWhileHidden": [enabled: boolean]; "retry-microphone": [] }>();
const dialog = ref<HTMLElement | null>(null);
const { onDialogKeydown } = useDialogFocus(dialog, () => emit("close"));

// The page owns the stable voice refs and audio controller; this dialog only presents them.
const {
  backgroundCallActive,
  backgroundCallInterrupted,
  inputDevices,
  outputDevices,
  selectedInputDeviceId,
  selectedOutputDeviceId,
  outputDeviceSupported,
  audioPermission,
  microphonePermissionState,
  microphonePermissionFailure,
  microphonePermissionRetryPending,
  microphoneGuidanceTarget,
  microphoneReady,
  microphoneUnavailable,
  audioContextState,
  microphoneMuted,
  noiseSuppressionMode,
  microphoneProcessing,
  inputVolume,
  microphoneAgc,
  outputVolume,
  voxThreshold,
  notificationVolume,
  notificationSoundsEnabled,
  micLevel,
  microphoneTestActive,
  testAudioUrl,
  testAudioDryUrl,
  accompanimentWhileHidden,
} = props.model;
const {
  settingsError: audioSettingsError,
  onInputVolume,
  onMicrophoneAgc,
  onNoiseSuppressionChange,
  onOutputVolume,
  onVoxThreshold,
  onNotificationVolume,
  onNotificationSoundsChange,
  onInputDeviceChange,
  onOutputDeviceChange,
  toggleMicTest,
  micMeterBars,
  meterBarHeight,
  toggleMicrophone,
} = props.controls;

function onAccompanimentWhileHiddenChange(event: Event): void {
  emit("update:accompanimentWhileHidden", (event.target as HTMLInputElement).checked);
}

const permissionText = computed(() => {
  if (microphonePermissionFailure.value === "dismissed") return props.t("permissionDismissed");
  if (microphonePermissionFailure.value || audioPermission.value === "denied") return props.t("permissionDenied");
  if (audioPermission.value === "granted" || microphonePermissionState.value === "granted") return props.t("permissionGranted");
  return props.t("permissionUnknown");
});

const inputDeviceOptions = computed(() => [
  { value: "", label: props.t("defaultMicrophone") },
  ...inputDevices.map((device, index) => ({
    value: device.deviceId,
    label: device.label || props.t("microphoneNumber", { index: index + 1 }),
  })),
]);
const outputDeviceOptions = computed(() => [
  { value: "", label: props.t("defaultOutput") },
  ...outputDevices.map((device, index) => ({
    value: device.deviceId,
    label: device.label || props.t("speakerNumber", { index: index + 1 }),
  })),
]);

const testVariant = ref<"processed" | "dry">("processed");
const testPlayback = computed(() => micTestPlaybackSource(testVariant.value, {
  processed: testAudioUrl.value,
  dry: testAudioDryUrl.value,
}));
const testAudioSrc = computed(() => testPlayback.value.src);
const testAudioMissingKey = computed(() => testPlayback.value.missingKey);
const processingFallback = computed(() => microphoneProcessing.fallback);
const processingWarning = computed(() => microphoneProcessing.warning);
// Reflect the engine that really ran, not the stored preference.
const processingStatus = computed(() => {
  const fallback = microphoneProcessing.fallback;
  if (fallback === "no-worklet") return props.t("noiseSuppressionFallbackNoWorklet");
  if (fallback === "sample-rate") return props.t("noiseSuppressionFallbackSampleRate");
  // A model that died after the browser suppressor was already disabled leaves
  // no denoising at all: say so instead of promising a browser fallback.
  if (fallback === "load-failed") {
    return microphoneProcessing.engine === "off"
      ? props.t("noiseSuppressionModelInactive")
      : props.t("noiseSuppressionFallbackLoad");
  }
  if (microphoneProcessing.warning === "browser-ns-active") return props.t("noiseSuppressionBrowserStacking");
  if (microphoneProcessing.engine === "gtcrn") return `${props.t("noiseSuppressionActive")}：${props.t("noiseSuppressionEngineGtcrn")}`;
  if (microphoneProcessing.engine === "rnnoise") return `${props.t("noiseSuppressionActive")}：${props.t("noiseSuppressionEngineRnnoise")}`;
  if (microphoneProcessing.engine === "browser") return `${props.t("noiseSuppressionActive")}：${props.t("noiseSuppressionEngineBrowser")}`;
  if (microphoneProcessing.requestedEngine !== "off") return props.t("noiseSuppressionPreparing");
  return props.t("noiseSuppressionEngineOff");
});
</script>

<style scoped>
.background-call-setting { display: flex; align-items: flex-start; gap: 16px; }
.background-call-setting span { flex: 1; min-width: 0; }
.background-call-setting strong, .background-call-setting small { display: block; }
.background-call-setting small { margin-top: 6px; font-size: 12px; line-height: 1.65; color: var(--text-muted); }
.background-call-note { font-size: 12px; line-height: 1.65; }
.settings-toggle { display: inline-flex; align-items: center; }
.settings-toggle input[type="checkbox"] { width: 18px; height: 18px; cursor: pointer; }
/* Prompts off: the level stays where it was, only the slider greys out. */
.settings-range:disabled { opacity: .45; cursor: default; }
</style>

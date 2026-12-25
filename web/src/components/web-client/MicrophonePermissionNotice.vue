<template>
  <div
    class="microphone-recovery"
    :class="{ compact, 'microphone-recovery-floating': floating }"
    data-ws-part="voice.microphone-recovery"
    role="alert"
  >
    <div class="microphone-recovery-header">
      <span class="microphone-recovery-icon">
        <Icon name="mic-off" :size="20" />
      </span>
      <div class="microphone-recovery-copy">
        <strong>{{ title }}</strong>
        <p v-if="hint">{{ hint }}</p>
        <p
          v-else-if="errorMessage"
          class="microphone-recovery-error"
        >
          {{ errorMessage }}
        </p>
      </div>
      <button
        v-if="dismissible"
        type="button"
        class="microphone-recovery-dismiss"
        :aria-label="t('close')"
        :title="t('close')"
        @click="emit('dismiss')"
      >
        <Icon name="close" :size="17" />
      </button>
    </div>
    <div class="microphone-recovery-actions">
      <button
        type="button"
        class="microphone-recovery-retry"
        data-ws-part="voice.microphone-recovery.retry"
        :disabled="retrying"
        :aria-busy="retrying"
        @click="emit('retry')"
      >
        <Icon
          :name="retrying ? 'refresh' : 'mic'"
          :size="16"
          :class="{ 'microphone-recovery-spinning': retrying }"
        />
        {{ retrying ? t("microphonePermissionRetrying") : t("microphonePermissionRetry") }}
      </button>
      <details
        v-if="showBrowserSteps"
        class="microphone-recovery-steps"
        :open="showSteps"
        @toggle="onToggle"
      >
        <summary>
          {{ t("microphonePermissionStepsToggle") }}
          <Icon name="chevron-down" :size="14" />
        </summary>
        <p>{{ steps }}</p>
      </details>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import Icon from "../Icon.vue";
import type { MicrophoneGuidanceTarget, MicrophonePermissionFailure } from "../../voice/microphone-permission.js";

const props = withDefaults(defineProps<{
  failure: MicrophonePermissionFailure | null;
  target: MicrophoneGuidanceTarget;
  retrying: boolean;
  errorMessage: string;
  t: (key: string) => string;
  compact?: boolean;
  floating?: boolean;
  dismissible?: boolean;
}>(), { compact: false, floating: false, dismissible: false });
const emit = defineEmits<{ retry: []; dismiss: [] }>();

const title = computed(() => {
  switch (props.failure) {
    case "dismissed": return props.t("microphonePermissionTitle");
    case "blocked": return props.t("microphonePermissionBlockedTitle");
    case "system": return props.t("microphonePermissionSystemTitle");
    case "policy": return props.t("microphonePermissionPolicyTitle");
    default: return props.t("microphoneUnavailable");
  }
});

const hint = computed(() => {
  switch (props.failure) {
    case "dismissed": return props.t("microphonePermissionDismissedHint");
    case "blocked": return props.t("microphonePermissionBlockedHint");
    case "system": return props.t("microphonePermissionSystemHint");
    case "policy": return props.t("microphonePermissionPolicyHint");
    default: return "";
  }
});

const showBrowserSteps = computed(() => props.failure === "dismissed" || props.failure === "blocked");

const steps = computed(() => {
  switch (props.target) {
    case "chromium": return props.t("microphonePermissionStepsChromium");
    case "firefox": return props.t("microphonePermissionStepsFirefox");
    case "safari": return props.t("microphonePermissionStepsSafari");
    case "ios": return props.t("microphonePermissionStepsIos");
    default: return props.t("microphonePermissionStepsOther");
  }
});

// In the inline settings dialog, surface browser instructions after a failed
// retry. The floating corner notice stays collapsed so it never covers the
// voice workspace; users can open the steps on demand.
const showSteps = ref(false);
watch(() => props.retrying, (retrying, previous) => {
  if (!props.floating && previous && !retrying && props.failure) showSteps.value = true;
});

function onToggle(event: Event): void {
  const open = (event.currentTarget as HTMLDetailsElement | null)?.open ?? false;
  if (open !== showSteps.value) showSteps.value = open;
}
</script>

<style scoped>
.microphone-recovery {
  display: grid;
  gap: 14px;
  box-sizing: border-box;
  min-width: 0;
  padding: 16px;
  color: var(--ws-color-text-primary, #1d1d1f);
  background: var(--ws-color-surface-raised, #fff);
  border: 1px solid var(--ws-color-border, #e7e8eb);
  border-radius: 12px;
  text-align: start;
}

.microphone-recovery-header {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-width: 0;
}

.microphone-recovery-icon {
  display: grid;
  flex: 0 0 36px;
  width: 36px;
  height: 36px;
  place-items: center;
  color: var(--ws-color-warning, #a96500);
  background: color-mix(in srgb, var(--ws-color-warning, #a96500) 12%, var(--ws-color-surface, #fff));
  border-radius: 10px;
}

.microphone-recovery-copy {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.microphone-recovery-copy strong {
  display: block;
  font-size: 15px;
  font-weight: 650;
  line-height: 1.4;
}

.microphone-recovery-copy p {
  margin: 5px 0 0;
  color: var(--ws-color-text-secondary, #5c636a);
  font-size: 13px;
  line-height: 1.55;
}

.microphone-recovery-copy .microphone-recovery-error {
  color: var(--ws-color-danger, #d63838);
}

.microphone-recovery-dismiss {
  display: grid;
  flex: 0 0 30px;
  width: 30px;
  height: 30px;
  margin: -4px -4px 0 0;
  padding: 0;
  place-items: center;
  color: var(--ws-color-text-secondary, #5c636a);
  background: transparent;
  border: 0;
  border-radius: 7px;
  cursor: pointer;
}

.microphone-recovery-dismiss:hover {
  color: var(--ws-color-text-primary, #1d1d1f);
  background: var(--ws-color-field-hover, #e7e9ec);
}

.microphone-recovery-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 8px 12px;
  min-width: 0;
}

.microphone-recovery-retry {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  max-width: 100%;
  min-height: 36px;
  padding: 8px 12px;
  color: var(--ws-color-on-accent, #fff);
  background: var(--ws-color-accent, #0c766e);
  border: 1px solid transparent;
  border-radius: 8px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.4;
  cursor: pointer;
}

.microphone-recovery-retry:not(:disabled):hover {
  background: var(--ws-color-accent-hover, #0a6a62);
}

.microphone-recovery-retry:disabled {
  opacity: .7;
  cursor: wait;
}

.microphone-recovery-steps {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 12px;
  line-height: 1.55;
}

.microphone-recovery-steps[open] {
  flex-basis: 100%;
}

.microphone-recovery-steps summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 36px;
  color: var(--ws-color-text-secondary, #5c636a);
  font-weight: 550;
  list-style: none;
  cursor: pointer;
}

.microphone-recovery-steps summary::-webkit-details-marker {
  display: none;
}

.microphone-recovery-steps summary:hover {
  color: var(--ws-color-text-primary, #1d1d1f);
}

.microphone-recovery-steps[open] summary > .ui-icon {
  transform: rotate(180deg);
}

.microphone-recovery-steps p {
  margin: 0;
  padding: 10px 12px;
  color: var(--ws-color-text-secondary, #5c636a);
  background: var(--ws-color-field, #f2f3f5);
  border-radius: 8px;
  overflow-wrap: anywhere;
}

.microphone-recovery :is(button, summary):focus-visible {
  outline: 2px solid var(--ws-color-accent, #0c766e);
  outline-offset: 2px;
}

.microphone-recovery.compact {
  width: 100%;
  margin: 8px 0 0;
  padding: 12px;
  gap: 12px;
  background: var(--ws-color-surface, #fff);
}

.microphone-recovery-floating {
  width: 100%;
  max-height: calc((100dvh - 102px) / var(--ui-scale, 1));
  margin: 0;
  overflow: auto;
  box-shadow: var(--ws-shadow-overlay, 0 12px 32px rgba(16, 24, 40, .14));
  animation: microphone-recovery-enter .18s ease-out;
}

.microphone-recovery-spinning {
  animation: microphone-recovery-spin 1s linear infinite;
}

@keyframes microphone-recovery-enter {
  from { opacity: 0; transform: translateY(-6px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes microphone-recovery-spin {
  to { transform: rotate(360deg); }
}

@media (max-width: 740px) {
  .microphone-recovery-floating {
    padding: 14px;
  }

  .microphone-recovery-retry, .microphone-recovery-steps summary {
    min-height: 44px;
  }

  .microphone-recovery-dismiss {
    flex-basis: 36px;
    width: 36px;
    height: 36px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .microphone-recovery-floating, .microphone-recovery-spinning {
    animation: none;
  }
}
</style>

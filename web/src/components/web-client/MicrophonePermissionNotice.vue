<template>
  <div
    class="reconnect-banner degraded microphone-recovery"
    :class="{ compact }"
    data-ws-part="voice.microphone-recovery"
    role="alert"
  >
    <div class="microphone-recovery-copy">
      <strong>{{ title }}</strong>
      <span>{{ hint }}</span>
      <p
        v-if="!failure && errorMessage"
        class="microphone-recovery-error"
      >
        {{ errorMessage }}
      </p>
    </div>
    <div class="microphone-recovery-actions">
      <button
        type="button"
        class="primary-button microphone-recovery-retry"
        data-ws-part="voice.microphone-recovery.retry"
        :disabled="retrying"
        :aria-busy="retrying"
        @click="emit('retry')"
      >
        <Icon
          :name="retrying ? 'refresh' : 'mic'"
          :size="16"
        />
        {{ retrying ? t("microphonePermissionRetrying") : t("microphonePermissionRetry") }}
      </button>
      <details
        v-if="showBrowserSteps"
        class="microphone-recovery-steps"
        :open="showSteps"
        @toggle="onToggle"
      >
        <summary>{{ t("microphonePermissionStepsToggle") }}</summary>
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
}>(), { compact: false });
const emit = defineEmits<{ retry: [] }>();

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

// If a manual retry still fails, surface the browser instructions right away
// instead of leaving the user behind a collapsed disclosure.
const showSteps = ref(false);
watch(() => props.retrying, (retrying, previous) => {
  if (previous && !retrying && props.failure) showSteps.value = true;
});

function onToggle(event: Event): void {
  const open = (event.currentTarget as HTMLDetailsElement | null)?.open ?? false;
  if (open !== showSteps.value) showSteps.value = open;
}
</script>

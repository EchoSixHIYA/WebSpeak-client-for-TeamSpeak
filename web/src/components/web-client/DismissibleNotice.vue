<template>
  <div v-if="!dismissed" class="dismissible-notice" role="status">
    <slot />
    <button type="button" class="notice-dismiss" :aria-label="closeLabel" @click="dismissed = true">
      <Icon name="close" :size="16" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import Icon from "../Icon.vue";

// Only dismiss this presentation. Connection state and diagnostics stay intact.
defineProps<{ closeLabel: string }>();
const dismissed = ref(false);
</script>

<style scoped>
.dismissible-notice.notice,
.dismissible-notice.reconnect-banner {
  position: relative;
  padding-inline-end: 44px;
  overflow-wrap: anywhere;
}
.notice-dismiss {
  position: absolute;
  inset-block-start: 0;
  inset-inline-end: 0;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.notice-dismiss:hover,
.notice-dismiss:focus-visible {
  background: color-mix(in srgb, currentColor 10%, transparent);
}
@media (max-width: 740px) {
  .notice-dismiss { width: 44px; height: 44px; }
  .dismissible-notice { min-height: 44px; }
}
</style>

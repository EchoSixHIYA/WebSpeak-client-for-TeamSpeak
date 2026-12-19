<template>
  <span data-ws-part="voice.plugin-icon" aria-hidden="true">
    <img v-if="src && !failed" :src="src" alt="" draggable="false" @error="failed = true" />
    <template v-else>{{ Array.from(name)[0]?.toUpperCase() || "?" }}</template>
  </span>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
const props = defineProps<{ name: string; src?: string }>();
const failed = ref(false);
watch(() => props.src, () => { failed.value = false; });
</script>

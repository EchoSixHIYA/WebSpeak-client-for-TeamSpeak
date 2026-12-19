<template>
  <template v-if="nativeAvatars">
    <img
      v-if="avatar && failedAvatar !== avatar"
      :key="avatar"
      :src="avatar"
      class="ws-member-avatar-image"
      :style="{ display: loadedAvatar === avatar ? undefined : 'none' }"
      alt=""
      aria-hidden="true"
      draggable="false"
      decoding="async"
      referrerpolicy="no-referrer"
      @load="onLoad"
      @error="onError"
    />
    <template v-if="!avatar || loadedAvatar !== avatar">{{ initial }}</template>
  </template>
  <template v-else>{{ avatar ? "" : initial }}</template>
</template>

<script setup lang="ts">
import { inject, ref, watch } from "vue";
import { nativeMemberAvatars } from "../../services/member-avatar-presentation.js";

const props = defineProps<{ avatar?: string; initial: string }>();
const nativeAvatars = inject(nativeMemberAvatars, ref(false));
const loadedAvatar = ref<string>();
const failedAvatar = ref<string>();

watch([() => props.avatar, nativeAvatars], () => {
  loadedAvatar.value = undefined;
  failedAvatar.value = undefined;
});

function onLoad(event: Event): void {
  const source = (event.currentTarget as HTMLImageElement).getAttribute("src");
  if (source && source === props.avatar) loadedAvatar.value = source;
}

function onError(event: Event): void {
  const source = (event.currentTarget as HTMLImageElement).getAttribute("src");
  if (source && source === props.avatar) {
    loadedAvatar.value = undefined;
    failedAvatar.value = source;
  }
}
</script>

<style>
.ws-member-avatar-image {
  display: block;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  max-width: 100%;
  max-height: 100%;
  object-fit: cover;
  border-radius: inherit;
  pointer-events: none;
  user-select: none;
}
</style>

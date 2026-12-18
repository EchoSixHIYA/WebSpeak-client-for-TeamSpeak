<template>
  <div class="ws-voice-stage" data-ws-part="voice.stage" :data-ws-stage="active">
    <div v-if="active !== 'plugin' && screenShareError && (!screenShareViewing || screenShareRemoteStream)"
      class="screen-share-inline-error" data-ws-part="voice.screen-share-error" role="alert">
      <Icon name="info" :size="15" /> {{ screenShareErrorText }}
    </div>
    <div v-show="active === 'voice'" :id="prefix + '-voice'" :aria-labelledby="prefix + '-tab-voice'"
      class="stage-panel stage-panel-voice" data-ws-part="voice.stage-panel" data-ws-stage="voice" role="tabpanel">
      <slot />
    </div>
    <div v-show="active === 'preview'" :id="prefix + '-preview'" :aria-labelledby="prefix + '-tab-preview'"
      class="stage-panel stage-panel-preview" data-ws-part="voice.stage-panel" data-ws-stage="preview" role="tabpanel">
      <video v-if="screenSharePreview" :srcObject.prop="screenSharePreview" autoplay muted playsinline />
      <button v-if="screenSharePreview" type="button" @click="emit('stopShare')">
        <Icon name="close" :size="16" />{{ t("stopScreenShare") }}
      </button>
    </div>
    <div v-show="active === 'screen'" :id="prefix + '-screen'" :aria-labelledby="prefix + '-tab-screen'"
      class="stage-panel stage-panel-screen" data-ws-part="voice.stage-panel" data-ws-stage="screen" role="tabpanel">
      <ScreenSharePlayer v-if="screenShareViewing" :model="screenShareControls"
        :screen-share-remote-stream="screenShareRemoteStream" :screen-share-remote-volume="screenShareRemoteVolume"
        :screen-share-error="screenShareError" :leave-screen-share="leaveScreenShare" :avatar-initial="avatarInitial" :t="t" />
    </div>
    <div v-show="active === 'plugin'" :id="prefix + '-plugin'" :aria-labelledby="prefix + '-tab-plugin'"
      :aria-owns="pluginOpen ? 'ws-plugin-window' : undefined"
      class="stage-panel stage-panel-plugin" data-ws-part="voice.stage-panel" data-ws-stage="plugin" role="tabpanel">
      <div ref="pluginTarget" class="stage-plugin-host" data-ws-part="host.plugins.stage" />
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref, watch, onBeforeUnmount } from "vue";
import Icon from "../Icon.vue";
import ScreenSharePlayer from "./ScreenSharePlayer.vue";
import type { StageWindowId } from "../../composables/useVoiceStage.js";
import type { useWebClientScreenShare } from "../../composables/useWebClientScreenShare.js";
withDefaults(defineProps<{
  active: StageWindowId; prefix?: string; pluginOpen: boolean;
  screenSharePreview: MediaStream | null; screenShareViewing: boolean;
  screenShareRemoteStream: MediaStream | null; screenShareRemoteVolume: number;
  screenShareError: string; screenShareErrorText: string;
  screenShareControls: ReturnType<typeof useWebClientScreenShare>;
  leaveScreenShare: () => void; avatarInitial: (name: string) => string; t: (key: string) => string;
}>(), { prefix: "stage" });
const emit = defineEmits<{ pluginTarget: [target: HTMLElement | null]; stopShare: [] }>();
const pluginTarget = ref<HTMLElement | null>(null);
watch(pluginTarget, value => emit("pluginTarget", value), { flush: "post" });
onBeforeUnmount(() => emit("pluginTarget", null));
</script>
<style src="../../styles/voice-stage.css"></style>

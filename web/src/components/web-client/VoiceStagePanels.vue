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
      ref="previewPanel" class="stage-panel stage-panel-preview" :data-ws-fullscreen="previewFullscreen ? 'true' : undefined"
      data-ws-part="voice.stage-panel" data-ws-stage="preview" role="tabpanel">
      <video v-if="screenSharePreview" ref="previewVideo" :srcObject.prop="screenSharePreview" autoplay muted playsinline />
      <div v-if="screenSharePreview" class="stage-panel-preview-actions">
        <button type="button" class="stage-panel-preview-settings" data-ws-part="voice.screen-preview.settings"
          :aria-label="t('screenShareSettings')" :title="t('screenShareSettings')" aria-haspopup="dialog"
          @click="openShareSettings">
          <Icon name="settings" :size="18" />
        </button>
        <button type="button" class="stage-panel-preview-fullscreen" data-ws-part="voice.screen-preview.fullscreen"
          :aria-label="previewFullscreen ? t('screenShareExitFullscreen') : t('screenShareFullscreen')"
          :title="previewFullscreen ? t('screenShareExitFullscreen') : t('screenShareFullscreen')"
          :aria-pressed="previewFullscreen" @click="togglePreviewFullscreen">
          <Icon :name="previewFullscreen ? 'fullscreen-exit' : 'fullscreen'" :size="18" />
        </button>
        <button type="button" class="stage-panel-preview-stop" data-ws-part="voice.screen-preview.stop" @click="emit('stopShare')">
          <Icon name="close" :size="16" />{{ t("stopScreenShare") }}
        </button>
      </div>
    </div>
    <div v-show="active === 'screen'" :id="prefix + '-screen'" :aria-labelledby="prefix + '-tab-screen'"
      class="stage-panel stage-panel-screen" data-ws-part="voice.stage-panel" data-ws-stage="screen" role="tabpanel">
      <ScreenSharePlayer v-if="screenShareViewing" :active="active === 'screen'" :model="screenShareControls"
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
import { ref, watch, onMounted, onBeforeUnmount } from "vue";
import Icon from "../Icon.vue";
import ScreenSharePlayer from "./ScreenSharePlayer.vue";
import { releaseShareVideo } from "../../voice/screen-share-video.js";
import type { StageWindowId } from "../../composables/useVoiceStage.js";
import type { useWebClientScreenShare } from "../../composables/useWebClientScreenShare.js";
const props = withDefaults(defineProps<{
  active: StageWindowId; prefix?: string; pluginOpen: boolean;
  screenSharePreview: MediaStream | null; screenShareViewing: boolean;
  screenShareRemoteStream: MediaStream | null; screenShareRemoteVolume: number;
  screenShareError: string; screenShareErrorText: string;
  screenShareControls: ReturnType<typeof useWebClientScreenShare>;
  leaveScreenShare: () => void; avatarInitial: (name: string) => string; t: (key: string) => string;
}>(), { prefix: "stage" });
const emit = defineEmits<{ pluginTarget: [target: HTMLElement | null]; stopShare: [] }>();
const pluginTarget = ref<HTMLElement | null>(null);
const previewPanel = ref<HTMLElement | null>(null);
const previewVideo = ref<HTMLVideoElement | null>(null);
watch(() => props.screenSharePreview, () => releaseShareVideo(previewVideo.value), { flush: "sync" });
const previewFullscreen = ref(false);
let previewFullscreenPending = false;
watch(pluginTarget, value => emit("pluginTarget", value), { flush: "post" });
onBeforeUnmount(() => emit("pluginTarget", null));

function isPreviewFullscreen(): boolean {
  return typeof document !== "undefined" && Boolean(previewPanel.value && document.fullscreenElement === previewPanel.value);
}
function syncPreviewFullscreen(): void {
  previewFullscreen.value = isPreviewFullscreen();
}
function exitPreviewFullscreen(): void {
  if (isPreviewFullscreen()) void document.exitFullscreen().catch(() => undefined);
}
async function openShareSettings() {
  const preview = props.screenSharePreview;
  if (isPreviewFullscreen()) {
    try { await document.exitFullscreen(); } catch { return; }
  }
  if (preview && props.screenSharePreview === preview) props.screenShareControls.settingsOpen.value = true;
}
async function togglePreviewFullscreen(): Promise<void> {
  const panel = previewPanel.value;
  if (!panel || typeof document === "undefined" || previewFullscreenPending) return;
  previewFullscreenPending = true;
  try {
    if (document.fullscreenElement === panel) await document.exitFullscreen();
    else if (props.active === "preview" && props.screenSharePreview) {
      await panel.requestFullscreen?.();
      if ((previewPanel.value !== panel || props.active !== "preview" || !props.screenSharePreview) && document.fullscreenElement === panel) {
        await document.exitFullscreen();
      }
    }
  } catch {
    // Fullscreen can be rejected outside a trusted user gesture.
  } finally {
    previewFullscreenPending = false;
    syncPreviewFullscreen();
  }
}
watch([() => props.screenSharePreview, () => props.active], ([stream, active]) => {
  if (!stream || active !== "preview") exitPreviewFullscreen();
  syncPreviewFullscreen();
});
onMounted(() => document.addEventListener("fullscreenchange", syncPreviewFullscreen));
onBeforeUnmount(() => {
  releaseShareVideo(previewVideo.value);
  document.removeEventListener("fullscreenchange", syncPreviewFullscreen);
  exitPreviewFullscreen();
});
</script>
<style src="../../styles/voice-stage.css"></style>

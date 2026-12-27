<template>
  <section
    :ref="setPlayerElement"
    class="screen-share-player"
    data-ws-part="voice.screen-player"
    role="region"
    :aria-label="t('screenShare')"
  >
    <div
      class="screen-share-player-stage"
      data-ws-part="voice.screen-player.stage"
    >
      <video
        v-if="screenShareRemoteStream"
        :ref="setScreenVideoElement"
        class="screen-share-player-video"
        data-ws-part="voice.screen-player.video"
        autoplay
        playsinline
        :muted="screenShareRemoteVolume === 0"
      ></video>
      <div
        v-else
        class="screen-share-player-placeholder"
        data-ws-part="voice.screen-player.placeholder"
        ><span class="screen-share-player-placeholder-icon"
          ><Icon
            name="monitor"
            :size="28" /></span
        ><strong>{{ t("screenShareConnecting") }}</strong
        ><span>{{ screenShareError ? screenShareErrorText : routeLabel }}</span></div
      >
      <button
        type="button"
        class="screen-share-player-exit"
        data-ws-part="voice.screen-player.exit"
        :aria-label="t('screenShareExit')"
        :title="t('screenShareExit')"
        @click="leaveScreenShare"
        ><Icon
          name="close"
          :size="22"
      /></button>
      <div
        class="screen-share-player-viewers"
        data-ws-part="voice.screen-player.viewers"
        :aria-label="t('screenShareViewers')"
      >
        <span class="screen-share-player-viewer-label"
          ><Icon
            name="users"
            :size="14"
          />
          {{ screenSharePlayerViewerCount }}</span
        >
        <span class="screen-share-player-viewer-avatars"
          ><span
            v-for="viewer in screenSharePlayerViewers"
            :key="viewer.peerId"
            class="screen-share-player-viewer-avatar"
            data-ws-part="voice.screen-player.viewer-avatar"
            :style="screenShareViewerStyle(viewer)"
            :title="viewer.nickname"
            ><MemberAvatarContent :avatar="viewer.avatar" :initial="avatarInitial(viewer.nickname)" /></span
          ></span
        >
      </div>
      <span
        class="screen-share-player-live"
        data-ws-part="voice.screen-player.live"
        ><i></i>{{ t("watchingScreenShare") }}</span
      >
      <span
        class="screen-share-player-source"
        data-ws-part="voice.screen-player.source"
        :title="routeLabel">{{ screenSharePlayerOwnerName }} · {{ routeLabel }}</span
      >
      <div
        class="screen-share-player-controls"
        data-ws-part="voice.screen-player.controls"
      >
        <button
          v-if="delivery?.screenShareCanAssist.value"
          type="button"
          class="screen-share-assist"
          data-ws-part="voice.screen-player.assist"
          :aria-label="t('screenShareAssist')"
          :title="t('screenShareAssist')"
          :aria-pressed="delivery.screenShareAssisting.value"
          @click="toggleAssist"
        ><Icon name="users" :size="18" /></button>
        <label
          data-ws-part="voice.screen-player.volume"
          :title="t('screenShareVolume')"
          ><Icon
            :name="screenShareRemoteVolume === 0 ? 'volume-off' : 'volume'"
            :size="18" /><input
            type="range"
            min="0"
            max="100"
            :value="screenShareRemoteVolume * 100"
            :aria-label="t('screenShareVolume')"
            @input="onScreenShareVolume"
        /></label>
        <button
          type="button"
          data-ws-part="voice.screen-player.fullscreen"
          :aria-label="
            screenShareFullscreen ? t('screenShareExitFullscreen') : t('screenShareFullscreen')
          "
          :title="
            screenShareFullscreen ? t('screenShareExitFullscreen') : t('screenShareFullscreen')
          "
          @click="toggleScreenShareFullscreen"
          ><Icon
            :name="screenShareFullscreen ? 'fullscreen-exit' : 'fullscreen'"
            :size="19"
        /></button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import Icon from "../Icon.vue";
import MemberAvatarContent from "./MemberAvatarContent.vue";
import type { useWebClientScreenShare } from "../../composables/useWebClientScreenShare.js";
const props = withDefaults(defineProps<{
  active?: boolean;
  model: Pick<ReturnType<typeof useWebClientScreenShare>, "fullscreen" | "viewers" | "viewerCount" | "ownerName" | "errorText" | "setPlayerElement" | "setVideoElement" | "viewerStyle" | "setVolume" | "toggleFullscreen" | "routeLabel" | "delivery">;
  screenShareRemoteStream: MediaStream | null; screenShareRemoteVolume: number; screenShareError: string;
  leaveScreenShare: () => void; avatarInitial: (name: string) => string; t: (key: string) => string;
}>(), { active: true });
function toggleAssist(): void {
  const enabled = props.model.delivery.screenShareAssisting.value;
  if (enabled || window.confirm(props.t("screenShareAssist"))) props.model.delivery.setScreenShareAssist(!enabled);
}
// v-show keeps the stream playing. Only a visible player can own fullscreen.
function setPlayerElement(element: unknown) {
  props.model.setPlayerElement(props.active ? element : null);
}
const { delivery, routeLabel, fullscreen: screenShareFullscreen, viewers: screenSharePlayerViewers, viewerCount: screenSharePlayerViewerCount, ownerName: screenSharePlayerOwnerName, errorText: screenShareErrorText, setVideoElement: setScreenVideoElement, viewerStyle: screenShareViewerStyle, setVolume: onScreenShareVolume, toggleFullscreen: toggleScreenShareFullscreen } = props.model;
</script>
<style src="../../styles/screen-share-fullscreen.css"></style>

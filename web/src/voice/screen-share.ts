import { computed, reactive, toRefs } from "vue";
import { createScreenShareEngine, screenShareState, type ScreenShareTransport } from "./screen-share-engine.js";
export type { ScreenShareOutputSettings, ScreenShareCaptureStats, ScreenSharePeerStats, ScreenShareWebRtcStats } from "./screen-share-engine.js";

/** Expose the shared browser transport through the existing Vue client API. */
export function createScreenShareController(transport: ScreenShareTransport) {
  const state = reactive(screenShareState());
  const { screenShareStreams, screenShareWebRtcStats, ...fields } = toRefs(state);
  const engine = createScreenShareEngine(transport, state);
  const { setScreenShareAssist, startScreenShare, stopScreenShare, joinScreenShare, leaveScreenShare } = engine.api;
  return {
    ...engine,
    api: {
      ...fields,
      screenShareStreams: screenShareStreams.value,
      screenShareWebRtcStats: screenShareWebRtcStats.value,
      screenShareViewing: computed(() => Boolean(state.screenShareViewingStreamId)),
      screenSharePreview: computed(() => engine.api.preview),
      setScreenShareAssist, startScreenShare, stopScreenShare, joinScreenShare, leaveScreenShare,
      updateScreenShareQuality: engine.api.updateScreenShareQuality,
    },
  };
}

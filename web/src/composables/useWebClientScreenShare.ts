import {
  adaptiveOptions, audioOptions, bitrateOptions, codecOptions, frameRateOptions, preferenceOptions, resolutionOptions,
  loadSharePreferences, saveSharePreferences, shareRequest,
} from "../voice/screen-share-preferences.js";
import { computed, onMounted, onBeforeUnmount, reactive, ref, toRefs, watch, type Ref } from "vue";
import { releaseShareVideo } from "../voice/screen-share-video.js";
import type { ChannelMember, ScreenShareOutputSettings, ScreenShareStream, useVoiceWebSocket } from "./useVoiceWebSocket.js";

export type { ScreenShareResolutionPreset, ScreenShareBitratePreset } from "../voice/screen-share-preferences.js";

interface UseWebClientScreenShareOptions {
  delivery: Pick<ReturnType<typeof useVoiceWebSocket>, "screenShareGateway" | "screenShareRoute" | "screenShareWebRtcStats"
    | "screenShareCanAssist" | "screenShareAssisting" | "setScreenShareAssist"
    | "screenShareActive" | "updateScreenShareQuality">;
  streams: ScreenShareStream[];
  viewing: Ref<boolean>;
  viewingStreamId: Ref<string>;
  remoteStream: Ref<MediaStream | null>;
  remoteVolume: Ref<number>;
  error: Ref<string>;
  errorCode: Ref<string>;
  startScreenShare: (audio?: boolean, settings?: ScreenShareOutputSettings) => Promise<void>;
  joinScreenShare: (streamId: string) => void;
  leaveScreenShare: () => void;
  nickname: Ref<string>;
  avatarStyle: (name: string, isSelf?: boolean, avatar?: string) => Record<string, string>;
  /** Resolves a member's avatar from the local directory by TeamSpeak client id. */
  memberAvatar: (clientId: number) => string;
  t: (key: string) => string;
}

export function useWebClientScreenShare({
  streams,
  delivery,
  viewing,
  viewingStreamId,
  remoteStream,
  remoteVolume,
  error,
  errorCode,
  startScreenShare,
  joinScreenShare,
  leaveScreenShare,
  nickname,
  avatarStyle,
  memberAvatar,
  t,
}: UseWebClientScreenShareOptions) {
  const videoElement = ref<HTMLVideoElement | null>(null);
  const playerElement = ref<HTMLElement | null>(null);
  const fullscreen = ref(false);
  let fullscreenPending = false;
  let saved = loadSharePreferences();
  const settings = reactive({ ...saved });
  const { resolutionPreset, frameRate, bitratePreset, codec, preference, audioKbps, adaptive } = toRefs(settings);
  const routeLabel = computed(() => {
    const route = delivery.screenShareRoute.value;
    const inbound = delivery.screenShareWebRtcStats.peers.find(p => p.direction === "inbound");
    const path = route === "teamspeak" ? "TeamSpeak" : route === "helper" ? t("screenShareViaHelper")
      : route === "gateway" ? "SFU" : route === "direct" ? (inbound?.candidateType === "relay" ? "TURN" : "P2P") : "";
    return [path, inbound?.height && inbound.height + "p", inbound?.frameRate != null && Math.round(inbound.frameRate) + " FPS",
      inbound?.codec?.split("/")[1]].filter(Boolean).join(" · ");
  });
  const settingsOpen = ref(false);
  watch(delivery.screenShareActive, () => { settingsOpen.value = false; });
  watch(settingsOpen, open => {
    if (!open) Object.assign(settings, saved);
  });
  const activeStream = computed<ScreenShareStream | null>(() => streams.find((stream) => stream.streamId === viewingStreamId.value) ?? null);
  const viewers = computed(() =>
    (activeStream.value?.viewers.slice(-5) ?? []).map(viewer => ({
      ...viewer,
      // The gateway sends a client id; resolve the avatar from the directory the
      // client already holds instead of shipping the image in every roster
      // update. An older gateway may still include the avatar inline.
      avatar: viewer.avatar ?? (typeof viewer.clientId === "number" ? memberAvatar(viewer.clientId) : ""),
    })),
  );
  const viewerCount = computed(() => activeStream.value?.viewerCount ?? activeStream.value?.viewers.length ?? 0);
  const ownerName = computed(() => activeStream.value?.ownerNickname ?? t("screenShare"));
  const errorText = computed(() => {
    if (errorCode.value === "SCREEN_SHARE_NATIVE_BRIDGE_REQUIRED") return t("screenShareNativeUnavailable");
    if (errorCode.value === "SCREEN_SHARE_ROUTE_FAILED") return t("screenShareRouteFailed");
    return error.value;
  });

  function setVideoElement(element: unknown): void {
    const next = element instanceof HTMLVideoElement ? element : null;
    if (videoElement.value === next) return;
    releaseShareVideo(videoElement.value);
    videoElement.value = next;
  }

  function setPlayerElement(element: unknown): void {
    const next = element instanceof HTMLElement ? element : null;
    const previous = playerElement.value;
    if (previous === next) return;
    if (previous && document.fullscreenElement === previous) {
      void document.exitFullscreen().catch(() => undefined);
    }
    playerElement.value = next;
    syncFullscreen();
  }

  function streamForMember(member: ChannelMember): ScreenShareStream | null {
    return streams.find((stream) => {
      if (typeof stream.ownerClientId === "number") return stream.ownerClientId === member.id;
      if (stream.source === "teamspeak" && /^ts-\d+$/.test(stream.ownerPeerId)) return stream.ownerPeerId === `ts-${member.id}`;
      return stream.ownerNickname === member.nickname;
    }) ?? null;
  }

  function toggleForMember(member: ChannelMember): void {
    const stream = streamForMember(member);
    if (!stream) return;
    if (viewingStreamId.value === stream.streamId) leaveScreenShare();
    else joinScreenShare(stream.streamId);
  }

  function viewerStyle(viewer: { nickname: string; avatar?: string }) {
    return avatarStyle(viewer.nickname, viewer.nickname === nickname.value, viewer.avatar ?? "");
  }

  function setVolume(event: Event): void {
    remoteVolume.value = Math.max(0, Math.min(1, Number((event.target as HTMLInputElement).value) / 100));
  }

  function syncFullscreen(): void {
    fullscreen.value = Boolean(playerElement.value && document.fullscreenElement === playerElement.value);
  }

  async function toggleFullscreen(): Promise<void> {
    const player = playerElement.value;
    if (!player || fullscreenPending) return;
    fullscreenPending = true;
    try {
      if (document.fullscreenElement === player) await document.exitFullscreen();
      else if (player.requestFullscreen && viewing.value) {
        await player.requestFullscreen();
        // The share can be closed while the browser is entering fullscreen.
        if ((!viewing.value || playerElement.value !== player) && document.fullscreenElement === player) {
          await document.exitFullscreen();
        }
      }
    } catch {
      // The user or browser can cancel a native fullscreen request.
    } finally {
      fullscreenPending = false;
      syncFullscreen();
    }
  }

  async function startWithSettings(): Promise<void> {
    saved = { ...settings };
    saveSharePreferences(saved);
    settingsOpen.value = false;
    await startScreenShare(...shareRequest(saved));
  }

  async function applyLiveSettings(): Promise<boolean> {
    const next = { ...settings };
    if (!await delivery.updateScreenShareQuality(shareRequest(next)[1])) return false;
    saved = next;
    saveSharePreferences(saved);
    Object.assign(settings, saved);
    settingsOpen.value = false;
    return true;
  }

  // Volume and fullscreen updates must leave ongoing playback alone. A
  // paused video can still retry on a volume change after autoplay fails.
  watch(remoteStream, () => releaseShareVideo(videoElement.value), { flush: "sync" });
  watch([videoElement, remoteStream, remoteVolume], ([video, stream, volume]) => {
    if (!video || !stream) return;
    const streamChanged = video.srcObject !== stream;
    if (streamChanged) video.srcObject = stream;
    video.volume = Math.max(0, Math.min(1, volume ?? 1));
    if (streamChanged || video.paused) void video.play().catch(() => undefined);
  }, { flush: "post", immediate: true });
  watch(viewing, (isViewing) => {
    if (!isViewing && playerElement.value && document.fullscreenElement === playerElement.value) void document.exitFullscreen().catch(() => undefined);
  });

  onMounted(() => document.addEventListener("fullscreenchange", syncFullscreen));
  onBeforeUnmount(() => {
    document.removeEventListener("fullscreenchange", syncFullscreen);
    setVideoElement(null);
    setPlayerElement(null);
  });

  return {
    videoElement,
    playerElement,
    fullscreen,
    resolutionOptions,
    frameRateOptions,
    bitrateOptions,
    resolutionPreset,
    frameRate,
    bitratePreset,
    settingsOpen,
    codec, codecOptions, preference, preferenceOptions, audioKbps, audioOptions, adaptive, adaptiveOptions, applyLiveSettings,
    delivery, routeLabel,
    activeStream,
    viewers,
    viewerCount,
    ownerName,
    errorText,
    setVideoElement,
    setPlayerElement,
    streamForMember,
    toggleForMember,
    viewerStyle,
    setVolume,
    syncFullscreen,
    toggleFullscreen,
    startWithSettings,
  };
}

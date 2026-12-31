import { computed, ref, watch, type Ref } from "vue";

export type StageWindowId = "chat" | "voice" | "screen" | "preview" | "plugin";
export interface VoiceStageTab { id: StageWindowId; label: string; icon: string }
type PluginWindow = { reveal(): void; hideStage(): void };

interface VoiceStageOptions {
  screenSharePreview: Readonly<Ref<MediaStream | null>>;
  screenShareViewingStreamId: Readonly<Ref<string>>;
  pluginPanelRef: Readonly<Ref<PluginWindow | null>>;
  chatFirst?: Readonly<Ref<boolean>>;
  pluginIcon?: () => string;
  t: (key: string) => string;
  pluginLabel: () => string;
  showVoicePage: () => void;
}

export function useVoiceStage({
  screenSharePreview, screenShareViewingStreamId, pluginPanelRef, chatFirst, pluginIcon, t, pluginLabel, showVoicePage,
}: VoiceStageOptions) {
  const primaryId = (): StageWindowId => (chatFirst?.value ? "chat" : "voice");
  const activeStage = ref<StageWindowId>(primaryId());
  const pluginStage = ref<{ open: boolean; title: string }>({ open: false, title: "" });
  const stageTabs = computed(() => {
    const primary: VoiceStageTab = chatFirst?.value
      ? { id: "chat", label: t("workspaceTabChat"), icon: "message" }
      : { id: "voice", label: t("stageVoice"), icon: "activity" };
    const tabs: VoiceStageTab[] = [primary];
    if (screenSharePreview.value) tabs.push({ id: "preview", label: t("sharingScreen"), icon: "monitor" });
    if (screenShareViewingStreamId.value) tabs.push({ id: "screen", label: t("screenShare"), icon: "monitor" });
    if (pluginStage.value.open) tabs.push({ id: "plugin", label: pluginStage.value.title || pluginLabel(), icon: pluginIcon ? pluginIcon() : (chatFirst?.value ? "folder" : "grid") });
    return tabs;
  });
  function selectStage(id: StageWindowId) {
    if (!stageTabs.value.some(tab => tab.id === id)) return;
    activeStage.value = id;
    if (id === "plugin") pluginPanelRef.value?.reveal();
    else pluginPanelRef.value?.hideStage();
    showVoicePage();
  }
  function onPluginStage(state: { open: boolean; title: string; visible: boolean }) {
    pluginStage.value = { open: state.open, title: state.title };
    if (state.visible && activeStage.value !== "plugin") {
      activeStage.value = "plugin";
      showVoicePage();
    } else if (!state.visible && activeStage.value === "plugin") activeStage.value = primaryId();
  }
  if (chatFirst) {
    watch(chatFirst, (isChatFirst) => {
      if (isChatFirst && activeStage.value === "voice") activeStage.value = "chat";
      else if (!isChatFirst && activeStage.value === "chat") activeStage.value = "voice";
    });
  }
  watch(screenShareViewingStreamId, id => {
    if (id) selectStage("screen");
    else if (activeStage.value === "screen") activeStage.value = primaryId();
  });
  watch(screenSharePreview, stream => {
    if (stream) selectStage("preview");
    else if (activeStage.value === "preview") activeStage.value = primaryId();
  });

  return { activeStage, stageTabs, pluginStage, selectStage, onPluginStage };
}

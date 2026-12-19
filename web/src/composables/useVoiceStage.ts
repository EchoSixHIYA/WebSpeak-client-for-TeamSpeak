import { computed, ref, watch, type Ref } from "vue";

export type StageWindowId = "voice" | "screen" | "preview" | "plugin";
export interface VoiceStageTab { id: StageWindowId; label: string; icon: string }
type PluginWindow = { reveal(): void; hideStage(): void };

interface VoiceStageOptions {
  screenSharePreview: Readonly<Ref<MediaStream | null>>;
  screenShareViewingStreamId: Readonly<Ref<string>>;
  pluginPanelRef: Readonly<Ref<PluginWindow | null>>;
  t: (key: string) => string;
  pluginLabel: () => string;
  showVoicePage: () => void;
}

export function useVoiceStage({
  screenSharePreview, screenShareViewingStreamId, pluginPanelRef, t, pluginLabel, showVoicePage,
}: VoiceStageOptions) {
  const activeStage = ref<StageWindowId>("voice");
  const pluginStage = ref<{ open: boolean; title: string }>({ open: false, title: "" });
  const stageTabs = computed(() => {
    const tabs: VoiceStageTab[] = [{ id: "voice", label: t("stageVoice"), icon: "activity" }];
    if (screenSharePreview.value) tabs.push({ id: "preview", label: t("sharingScreen"), icon: "monitor" });
    if (screenShareViewingStreamId.value) tabs.push({ id: "screen", label: t("screenShare"), icon: "monitor" });
    if (pluginStage.value.open) tabs.push({ id: "plugin", label: pluginStage.value.title || pluginLabel(), icon: "grid" });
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
    } else if (!state.visible && activeStage.value === "plugin") activeStage.value = "voice";
  }
  watch(screenShareViewingStreamId, id => {
    if (id) selectStage("screen");
    else if (activeStage.value === "screen") activeStage.value = "voice";
  });
  watch(screenSharePreview, stream => {
    if (stream) selectStage("preview");
    else if (activeStage.value === "preview") activeStage.value = "voice";
  });

  return { activeStage, stageTabs, pluginStage, selectStage, onPluginStage };
}

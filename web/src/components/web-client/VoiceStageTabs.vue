<template>
  <div class="stage-header" data-ws-part="voice.stage-header">
    <div ref="tabList" class="stage-tabs" role="tablist" :aria-label="label" data-ws-part="voice.stage-tabs" @keydown="onKey">
      <template v-for="tab in tabs" :key="tab.id">
        <button type="button" role="tab"
          :id="prefix + '-tab-' + tab.id"
          :aria-controls="prefix + '-' + tab.id"
          :title="tabTitle ? tabTitle(tab) : tab.label" :tabindex="active === tab.id ? 0 : -1"
          :aria-selected="active === tab.id"
          :class="['stage-tab', { active: active === tab.id, 'stage-tab-closable': tab.id === 'plugin' && pluginOpen }]"
          data-ws-part="voice.stage-tab" :data-ws-state="active === tab.id ? 'active' : 'idle'"
          :data-ws-stage="tab.id" @click="emit('select', tab.id)" @dblclick="emit('dblclickTab', tab.id)">
          <Icon :name="tab.icon" :size="15" /><span>{{ tab.label }}</span>
        </button>
        <button v-if="tab.id === 'plugin' && pluginOpen" type="button"
          class="stage-close" data-ws-part="voice.stage-close"
          :title="closeLabel" :aria-label="closeLabel + ': ' + tab.label"
          :tabindex="active === 'plugin' ? 0 : -1" @click.stop="closePlugin">
          <Icon name="close" :size="15" />
        </button>
      </template>
    </div>
  </div>
</template>
<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import Icon from "../Icon.vue";
import type { StageWindowId, VoiceStageTab } from "../../composables/useVoiceStage.js";

const props = withDefaults(defineProps<{
  tabs: readonly VoiceStageTab[];
  active: StageWindowId;
  pluginOpen: boolean;
  label: string;
  closeLabel: string;
  prefix?: string;
  tabTitle?: (tab: VoiceStageTab) => string;
}>(), { prefix: "stage" });
const emit = defineEmits<{ select: [id: StageWindowId]; close: []; dblclickTab: [id: StageWindowId] }>();
const tabList = ref<HTMLElement | null>(null);
function selectedTab() { return tabList.value?.querySelector<HTMLElement>('[data-ws-stage="' + props.active + '"]'); }
function revealTab() {
  const list = tabList.value, tab = selectedTab();
  if (!list || !tab) return;
  const bounds = list.getBoundingClientRect(), box = tab.getBoundingClientRect();
  if (box.left < bounds.left) list.scrollLeft += box.left - bounds.left;
  else if (box.right > bounds.right) list.scrollLeft += box.right - bounds.right;
}
watch([() => props.active, () => props.tabs, tabList], revealTab, { flush: "post" });
function onKey(event: KeyboardEvent) {
  const tab = (event.target as HTMLElement | null)?.closest('[role="tab"]');
  if (!tab) return;
  if (event.key === "Delete" && props.active === "plugin" && props.pluginOpen) {
    event.preventDefault();
    closePlugin();
    return;
  }
  const tabs = props.tabs;
  if (!tabs.length) return;
  const index = tabs.findIndex(tab => tab.id === props.active);
  const target = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
    : event.key === "ArrowRight" ? (index + 1) % tabs.length
    : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length : -1;
  if (target < 0) return;
  event.preventDefault();
  emit("select", tabs[target].id);
  void nextTick(() => selectedTab()?.focus());
}
function closePlugin() {
  emit("close");
  void nextTick(() => selectedTab()?.focus());
}
</script>
<style src="../../styles/voice-stage.css"></style>

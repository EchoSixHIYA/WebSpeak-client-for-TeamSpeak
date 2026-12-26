<template>
  <ul
    v-if="visibleTree.length"
    class="ws-voice-channel-tree"
    data-ws-part="voice.channel-tree.list"
    :data-layout="layout"
    role="tree"
    aria-label="语音频道 / Voice channels"
  >
    <VoiceChannelTreeItem
      v-for="node in visibleTree"
      :key="node.channel.id"
      :node="node"
      :depth="0"
      :layout="layout"
      :current-channel-id="currentChannelId"
      :selected-channel-id="selectedChannelId"
      :is-mobile-viewport="isMobileViewport"
      :switching-channel-id="switchingChannelId"
      :expanded-ids="effectiveExpandedIds"
      :avatar-style="avatarStyle"
      :avatar-initial="avatarInitial"
      :is-speaking="isSpeaking"
      :is-screen-sharing="isScreenSharing"
      :show-member-actions="showMemberActions"
      :member-drag-drop="memberDragDrop"
      :dragged-member-id="draggedMemberId"
      :drag-over-channel-id="dragOverChannelId"
      :t="t"
      @toggle="toggleExpanded"
      @select="selectedChannelId = $event"
      @join="joinChannel"
      @member-context-menu="emit('memberContextMenu', $event)"
      @member-drag-start="emit('memberDragStart', $event)"
      @member-drag-end="emit('memberDragEnd')"
      @channel-drag-over="emit('channelDragOver', $event)"
      @channel-drag-leave="emit('channelDragLeave', $event)"
      @channel-drop="emit('channelDrop', $event)"
    />
  </ul>
  <div
    v-else
    class="ws-voice-channel-tree-empty"
    data-ws-part="voice.channel-tree.empty"
    role="status"
  >{{ query.trim() ? "没有匹配的频道 / No matching channels" : "无可用语音频道 / No voice channels" }}</div>
</template>

<script setup lang="ts">
import { computed, ref, watch, type CSSProperties } from "vue";
import type { ChannelMember } from "../../composables/useVoiceWebSocket.js";
import type { TreeChannel } from "../../composables/useWebClientChannels.js";
import { buildVoiceChannelTree, filterVoiceChannelTree } from "../../services/voice-channel-tree.js";
import VoiceChannelTreeItem from "./VoiceChannelTreeItem.vue";

const props = defineProps<{
  channels: readonly TreeChannel[];
  currentChannelId?: string;
  isMobileViewport?: boolean;
  switchingChannelId?: string;
  query?: string;
  layout?: "default" | "server-sidebar";
  avatarStyle: (name: string, isSelf?: boolean, avatar?: string) => CSSProperties;
  avatarInitial: (name: string) => string;
  isSpeaking: (member: ChannelMember) => boolean;
  isScreenSharing?: (member: ChannelMember) => boolean;
  showMemberActions?: boolean;
  memberDragDrop?: boolean;
  draggedMemberId?: number | null;
  dragOverChannelId?: string;
  t: (key: string) => string;
}>();

const tree = computed(() => buildVoiceChannelTree(props.channels));
const layout = computed(() => props.layout ?? "default");
const query = computed(() => props.query ?? "");
const visibleTree = computed(() => filterVoiceChannelTree(tree.value, query.value));
const selectedChannelId = ref(props.currentChannelId ?? "");
const collapsedIds = ref(new Set<string>());
const effectiveExpandedIds = computed(() => {
  const result = new Set<string>();
  const filtering = Boolean(query.value.trim());
  const pending = [...visibleTree.value];
  while (pending.length) {
    const node = pending.pop()!;
    if (!collapsedIds.value.has(node.channel.id) || (filtering && node.children.length)) result.add(node.channel.id);
    pending.push(...node.children);
  }
  return result;
});

watch(() => props.currentChannelId, (channelId) => {
  if (channelId) selectedChannelId.value = channelId;
}, { immediate: true });

watch(() => props.switchingChannelId, (channelId, previousId) => {
  if (channelId) selectedChannelId.value = channelId;
  else if (previousId && props.currentChannelId) selectedChannelId.value = props.currentChannelId;
});

// Directory updates replace channel objects, but should preserve the user's folds.
watch(() => props.channels, channels => {
  if (!collapsedIds.value.size) return;
  const available = new Set(channels.map(channel => channel.id));
  for (const id of collapsedIds.value) if (!available.has(id)) collapsedIds.value.delete(id);
});

function toggleExpanded(channelId: string): void {
  if (collapsedIds.value.has(channelId)) collapsedIds.value.delete(channelId);
  else collapsedIds.value.add(channelId);
}

function joinChannel(channel: TreeChannel): void {
  if (props.switchingChannelId || channel.id === props.currentChannelId) return;
  selectedChannelId.value = channel.id;
  emit("join", channel);
}

const emit = defineEmits<{
  join: [channel: TreeChannel];
  memberContextMenu: [payload: { member: ChannelMember; event: MouseEvent }];
  memberDragStart: [payload: { member: ChannelMember; event: DragEvent }];
  memberDragEnd: [];
  channelDragOver: [payload: { channel: TreeChannel; event: DragEvent }];
  channelDragLeave: [payload: { channel: TreeChannel; event: DragEvent }];
  channelDrop: [payload: { channel: TreeChannel; event: DragEvent }];
}>();

</script>

<template>
  <aside
    :class="['member-panel', { 'mobile-section-visible': mobileVisible, 'ws-macos-nav': macosLayout }]"
    data-ws-part="voice.member-panel"
  >
    <slot v-if="macosLayout" name="top" />
    <div v-if="macosLayout" class="ws-nav-scroll">
      <div
        class="member-panel-heading ws-server-heading"
        data-ws-part="voice.member-panel.heading"
      >
        <div class="ws-server-heading-copy">
          <h2>{{ serverName || t("people") }}</h2>
          <span class="ws-online-line"><i class="ws-dot"></i>{{ t("membersOnlineCount", { count: onlineCount ?? totalMemberCount }) }}</span>
        </div>
        <button
          type="button"
          class="status-button"
          :class="{ active: away }"
          @click="toggleAway"
        ><span class="status-dot"></span>{{ away ? t("away") : t("available") }}</button>
      </div>
      <div
        class="member-search ws-search"
        data-ws-part="voice.member-panel.search"
      >
        <Icon name="search" :size="15" />
        <input
          v-model="memberQuery"
          :placeholder="t('searchMembers')"
          :aria-label="t('searchMembers')"
        />
      </div>
      <div class="ws-channel-caption">{{ t("voiceChannels") }}</div>
      <div
        class="member-tree ws-channel-tree"
        data-ws-part="voice.member-panel.channels"
      >
        <section
          v-for="channelItem in filteredMemberChannels"
          :key="channelItem.id"
          :class="[
            'member-channel-group',
            {
              current: currentChannelId === channelItem.id,
              'drag-over': dragOverChannelId === channelItem.id,
            },
          ]"
          data-ws-part="voice.channel-group"
          :data-ws-state="
            currentChannelId === channelItem.id
              ? 'current'
              : dragOverChannelId === channelItem.id
                ? 'drag-over'
                : 'idle'
          "
          :data-member-channel-id="channelItem.id"
          :style="{ marginLeft: `${(isMobileViewport ? Math.min(channelItem.depth, 5) : channelItem.depth) * 10}px` }"
          @dragover="onChannelDragOver(channelItem, $event)"
          @dragleave="onChannelDragLeave(channelItem, $event)"
          @drop="onChannelDrop(channelItem, $event)"
          @pointermove="onMemberPointerMove($event)"
          @pointerup="onMemberPointerUp($event)"
          @pointercancel="onMemberPointerCancel($event)"
        >
          <button
            type="button"
            class="member-channel-heading ws-channel"
            :class="{ 'ws-selected': currentChannelId === channelItem.id }"
            data-ws-part="voice.channel-group.heading"
            :data-spacer="getChannelSpacer(channelItem) ? 'true' : undefined"
            :data-ws-state="channelItem.id === switchingChannelId ? 'switching' : channelItem.id === currentChannelId ? 'current' : 'idle'"
            :aria-current="channelItem.id === currentChannelId ? 'location' : undefined"
            :aria-busy="channelItem.id === switchingChannelId || undefined"
            :aria-disabled="Boolean(switchingChannelId) || channelItem.id === '__current__' || undefined"
            :title="t('switchChannel')"
            @click="!switchingChannelId && channelItem.id !== '__current__' && emit('selectChannel', channelItem)"
          >
            <span
              v-if="!getChannelSpacer(channelItem) && channelItem.members.length"
              class="ws-tree-arrow-hit"
              role="presentation"
              @click.stop="toggleChannelCollapse(channelItem.id)"
            >
              <Icon
                :name="isChannelExpanded(channelItem) ? 'chevron-down' : 'chevron-right'"
                :size="12"
                class="ws-tree-arrow"
              />
            </span>
            <Icon
              v-else-if="!getChannelSpacer(channelItem)"
              name="chevron-right"
              :size="12"
              class="ws-tree-arrow ws-tree-arrow-empty"
            />
            <Icon
              v-if="!getChannelSpacer(channelItem)"
              :name="channelItem.passwordProtected ? 'lock' : 'volume'"
              :size="16"
              class="ws-channel-glyph"
            />
            <ChannelSpacer v-if="getChannelSpacer(channelItem)" :spacer="getChannelSpacer(channelItem)!" />
            <span v-else>{{ channelItem.name }}</span>
            <small v-if="channelItem.id === switchingChannelId" role="status">{{ t('channelSwitchPending') }}</small>
            <small v-else-if="!getChannelSpacer(channelItem)">{{ channelItem.members.length }}</small>
          </button>
          <div
            v-if="channelItem.members.length && isChannelExpanded(channelItem)"
            class="member-list ws-tree-members"
            data-ws-part="voice.channel-group.members"
          >
            <div
              v-for="member in channelItem.members"
              :key="`${channelItem.id}-${member.id}`"
              :class="['member-row', 'ws-tree-member', { dragging: draggedMember?.id === member.id, 'ws-tree-self': member.isSelf }]"
              data-ws-part="voice.member-row"
              :data-ws-state="
                draggedMember?.id === member.id
                  ? 'dragging'
                  : isSpeaking(member)
                    ? 'speaking'
                    : 'connected'
              "
              :draggable="!isMobileViewport && !member.isSelf"
              @dragstart="isMobileViewport ? $event.preventDefault() : onMemberDragStart(member, $event)"
              @dragend="onMemberDragEnd"
              @pointerdown="!isMobileViewport && onMemberPointerDown(member, $event)"
              @pointermove="onMemberPointerMove($event)"
              @pointerup="onMemberPointerUp($event)"
              @pointercancel="onMemberPointerCancel($event)"
              @contextmenu.prevent="openMemberMenu(member, $event)"
            >
              <div
                :class="['member-avatar', { speaking: isSpeaking(member) }]"
                data-ws-part="voice.member-row.avatar"
                :style="avatarStyle(member.nickname, member.isSelf, member.avatar)"
              ><MemberAvatarContent :avatar="member.avatar" :initial="avatarInitial(member.nickname)" /><span class="member-presence"></span></div>
              <div
                class="member-copy"
                data-ws-part="voice.member-row.copy"
              >
                <strong>{{ member.nickname }}<small v-if="member.isSelf" class="ws-you-label">{{ t("you") }}</small></strong>
              </div>
              <div
                class="member-flags"
                data-ws-part="voice.member-row.flags"
                :aria-label="t('memberStates')"
              >
                <span v-if="isSpeaking(member)" class="ws-tree-self-status" :title="t('speaking')"><Icon name="activity" :size="12" /></span>
                <span v-if="member.away" :title="t('away')" :aria-label="t('away')"><Icon name="clock" :size="12" /></span>
                <span v-if="member.inputMuted" class="ws-muted-icon" :title="t('inputMuted')" :aria-label="t('inputMuted')"><Icon name="mic-off" :size="12" /></span>
                <span v-if="member.outputMuted" class="ws-muted-icon" :title="t('outputMuted')" :aria-label="t('outputMuted')"><Icon name="volume-off" :size="12" /></span>
                <span v-if="member.channelCommander" :title="t('channelCommander')" :aria-label="t('channelCommander')"><Icon name="shield" :size="12" /></span>
              </div>
              <button
                v-if="!member.isSelf"
                type="button"
                class="member-action-button ws-more-button"
                :aria-label="t('moreMemberOptions')"
                @click.stop="openMemberActions(member, $event)"
              ><Icon name="more" :size="14" /></button>
            </div>
          </div>
          <div
            v-else-if="!getChannelSpacer(channelItem)"
            class="channel-no-members"
          >{{ t("noMembersInChannel") }}</div>
        </section>
      </div>
      <div
        v-if="!filteredMemberChannels.length"
        class="member-empty"
      >{{ t("noMatchingMembers") }}</div>
    </div>
    <template v-else>
      <div
        class="member-panel-heading"
        data-ws-part="voice.member-panel.heading"
      ><div><h2>{{ t("people") }}</h2></div><button
        type="button"
        class="status-button"
        :class="{ active: away }"
        @click="toggleAway"
      ><span class="status-dot"></span>{{ away ? t("away") : t("available") }}</button></div>
      <div
        class="member-search"
        data-ws-part="voice.member-panel.search"
      ><Icon name="search" :size="15" /><input
        v-model="memberQuery"
        :placeholder="t('searchMembers')"
        :aria-label="t('searchMembers')"
      /></div>
      <div
        class="member-tree"
        data-ws-part="voice.member-panel.channels"
      >
        <section
          v-for="channelItem in filteredMemberChannels"
          :key="channelItem.id"
          :class="[
            'member-channel-group',
            {
              current: currentChannelId === channelItem.id,
              'drag-over': dragOverChannelId === channelItem.id,
            },
          ]"
          data-ws-part="voice.channel-group"
          :data-ws-state="
            currentChannelId === channelItem.id
              ? 'current'
              : dragOverChannelId === channelItem.id
                ? 'drag-over'
                : 'idle'
          "
          :data-member-channel-id="channelItem.id"
          :style="{ marginLeft: `${(isMobileViewport ? Math.min(channelItem.depth, 5) : channelItem.depth) * 10}px` }"
          @dragover="onChannelDragOver(channelItem, $event)"
          @dragleave="onChannelDragLeave(channelItem, $event)"
          @drop="onChannelDrop(channelItem, $event)"
          @pointermove="onMemberPointerMove($event)"
          @pointerup="onMemberPointerUp($event)"
          @pointercancel="onMemberPointerCancel($event)"
        >
          <button
            type="button"
            class="member-channel-heading"
            data-ws-part="voice.channel-group.heading"
            :data-spacer="getChannelSpacer(channelItem) ? 'true' : undefined"
            :data-ws-state="channelItem.id === switchingChannelId ? 'switching' : channelItem.id === currentChannelId ? 'current' : 'idle'"
            :aria-current="channelItem.id === currentChannelId ? 'location' : undefined"
            :aria-busy="channelItem.id === switchingChannelId || undefined"
            :aria-disabled="Boolean(switchingChannelId) || channelItem.id === '__current__' || undefined"
            :title="t('switchChannel')"
            @click="!switchingChannelId && channelItem.id !== '__current__' && emit('selectChannel', channelItem)"
          >
            <Icon
              v-if="!getChannelSpacer(channelItem)"
              :name="channelItem.passwordProtected ? 'lock' : 'speaker'"
              :size="16"
            />
            <ChannelSpacer v-if="getChannelSpacer(channelItem)" :spacer="getChannelSpacer(channelItem)!" />
            <span v-else>{{ channelItem.name }}</span>
            <small v-if="channelItem.id === switchingChannelId" role="status">{{ t('channelSwitchPending') }}</small>
            <small v-else-if="!getChannelSpacer(channelItem)">{{ channelItem.members.length }}</small>
          </button>
          <div
            v-if="channelItem.members.length"
            class="member-list"
            data-ws-part="voice.channel-group.members"
          >
            <div
              v-for="member in channelItem.members"
              :key="`${channelItem.id}-${member.id}`"
              :class="['member-row', { dragging: draggedMember?.id === member.id }]"
              data-ws-part="voice.member-row"
              :data-ws-state="
                draggedMember?.id === member.id
                  ? 'dragging'
                  : isSpeaking(member)
                    ? 'speaking'
                    : 'connected'
              "
              :draggable="!isMobileViewport && !member.isSelf"
              @dragstart="isMobileViewport ? $event.preventDefault() : onMemberDragStart(member, $event)"
              @dragend="onMemberDragEnd"
              @pointerdown="!isMobileViewport && onMemberPointerDown(member, $event)"
              @pointermove="onMemberPointerMove($event)"
              @pointerup="onMemberPointerUp($event)"
              @pointercancel="onMemberPointerCancel($event)"
              @contextmenu.prevent="openMemberMenu(member, $event)"
            >
              <div
                :class="['member-avatar', { speaking: isSpeaking(member) }]"
                data-ws-part="voice.member-row.avatar"
                :style="avatarStyle(member.nickname, member.isSelf, member.avatar)"
              ><MemberAvatarContent :avatar="member.avatar" :initial="avatarInitial(member.nickname)" /><span class="member-presence"></span></div>
              <div
                class="member-copy"
                data-ws-part="voice.member-row.copy"
              ><strong>{{ memberDisplayName(member) }}</strong><span>{{ t(memberPresenceKey(member, isSpeaking(member))) }}</span></div>
              <div
                class="member-flags"
                data-ws-part="voice.member-row.flags"
                :aria-label="t('memberStates')"
              ><span
                v-if="member.away"
                :title="t('away')"
                :aria-label="t('away')"
              ><Icon name="clock" :size="13" /></span><span
                v-if="member.inputMuted"
                :title="t('inputMuted')"
                :aria-label="t('inputMuted')"
              ><Icon name="mic-off" :size="13" /></span><span
                v-if="member.outputMuted"
                :title="t('outputMuted')"
                :aria-label="t('outputMuted')"
              ><Icon name="volume-off" :size="13" /></span><span
                v-if="member.channelCommander"
                :title="t('channelCommander')"
                :aria-label="t('channelCommander')"
              ><Icon name="shield" :size="13" /></span></div>
              <div
                class="member-volume"
                data-ws-part="voice.member-row.volume"
              ><Icon :name="(volumes[member.id] ?? 1) === 0 ? 'volume-off' : 'volume'" :size="14" /><input
                type="range"
                min="0"
                max="400"
                :value="(volumes[member.id] ?? 1) * 100"
                :style="rangeStyle((volumes[member.id] ?? 1) / 4, 1)"
                :aria-label="t('memberVolume')"
                @input="emit('volumeInput', member.id, $event)"
              /></div>
              <button
                v-if="isMobileViewport && !member.isSelf"
                type="button"
                class="member-action-button"
                :aria-label="t('moreMemberOptions')"
                @click.stop="openMemberActions(member, $event)"
              ><Icon name="more" :size="18" /></button>
            </div>
          </div>
          <div
            v-else-if="!getChannelSpacer(channelItem)"
            class="channel-no-members"
          >{{ t("noMembersInChannel") }}</div>
        </section>
      </div>
      <div
        v-if="!filteredMemberChannels.length"
        class="member-empty"
      >{{ t("noMatchingMembers") }}</div>
    </template>
    <slot />
  </aside>
</template>

<script setup lang="ts">
import { computed, reactive, type CSSProperties } from "vue";
import Icon from "../Icon.vue";
import MemberAvatarContent from "./MemberAvatarContent.vue";
import ChannelSpacer from "./ChannelSpacer.vue";
import { getChannelSpacer } from "../../../../src/shared/channel-spacer.js";
import { memberPresenceKey } from "../../services/member-presence.js";
import type { TreeChannel } from "../../composables/useWebClientChannels.js";
import type { useWebClientMembers } from "../../composables/useWebClientMembers.js";

type MemberPanelModel = Pick<ReturnType<typeof useWebClientMembers>,
  | "away"
  | "draggedMember"
  | "dragOverChannelId"
  | "toggleAway"
  | "isSpeaking"
  | "memberDisplayName"
  | "openMemberMenu"
  | "openMemberActions"
  | "onMemberDragStart"
  | "onMemberDragEnd"
  | "onMemberPointerDown"
  | "onMemberPointerMove"
  | "onMemberPointerUp"
  | "onMemberPointerCancel"
  | "onChannelDragOver"
  | "onChannelDragLeave"
  | "onChannelDrop"
>;
const memberQuery = defineModel<string>("query", { required: true });
const props = defineProps<{
  model: MemberPanelModel;
  filteredMemberChannels: readonly TreeChannel[];
  currentChannelId?: string;
  switchingChannelId?: string;
  mobileVisible: boolean;
  isMobileViewport: boolean;
  volumes: Record<number, number>;
  avatarStyle: (name: string, isSelf?: boolean, avatar?: string) => CSSProperties;
  avatarInitial: (name: string) => string;
  rangeStyle: (value: number, max: number) => CSSProperties;
  t: (key: string, variables?: Record<string, string | number>) => string;
  macosLayout?: boolean;
  serverName?: string;
  onlineCount?: number;
}>();
const emit = defineEmits<{
  selectChannel: [channel: TreeChannel];
  volumeInput: [clientId: number, event: Event];
}>();

const collapsedChannelIds = reactive(new Set<string>());
const totalMemberCount = computed(() =>
  props.filteredMemberChannels.reduce((sum, channel) => sum + channel.members.length, 0),
);

function toggleChannelCollapse(id: string): void {
  if (collapsedChannelIds.has(id)) collapsedChannelIds.delete(id);
  else collapsedChannelIds.add(id);
}

function isChannelExpanded(channelItem: TreeChannel): boolean {
  if (memberQuery.value.trim()) return true;
  if (channelItem.id === props.currentChannelId && !collapsedChannelIds.has(channelItem.id)) return true;
  return !collapsedChannelIds.has(channelItem.id);
}

// The page retains the controller and slot content across mobile view changes.
const {
  away,
  draggedMember,
  dragOverChannelId,
  toggleAway,
  isSpeaking,
  memberDisplayName,
  openMemberMenu,
  openMemberActions,
  onMemberDragStart,
  onMemberDragEnd,
  onMemberPointerDown,
  onMemberPointerMove,
  onMemberPointerUp,
  onMemberPointerCancel,
  onChannelDragOver,
  onChannelDragLeave,
  onChannelDrop,
} = props.model;
</script>

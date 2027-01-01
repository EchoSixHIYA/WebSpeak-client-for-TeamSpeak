import { computed, watch, type Ref } from "vue";
import type { ChannelInfo, ChannelMember } from "./useVoiceWebSocket.js";
import { channelDisplayName } from "../../../src/shared/channel-spacer.js";
import { buildChannelTree, type TreeChannel } from "../voice/channel-tree.js";
export type { TreeChannel } from "../voice/channel-tree.js";

interface UseWebClientChannelsOptions {
  channels: ChannelInfo[];
  members: ChannelMember[];
  clientId: Readonly<Ref<number>>;
  selectedChannelId: Ref<string>;
  channelName: Ref<string>;
  memberQuery: Ref<string>;
  whisperTargetIds: Set<number>;
  t: (key: string) => string;
}

export function useWebClientChannels({
  channels,
  members,
  clientId,
  selectedChannelId,
  channelName,
  memberQuery,
  whisperTargetIds,
  t,
}: UseWebClientChannelsOptions) {
  const channelTree = computed(() => buildChannelTree(channels, clientId.value));

  const currentChannel = computed<TreeChannel | undefined>(() => {
    const fromSelf = channelTree.value.find((item) => item.members.some((member) => member.id === clientId.value));
    if (fromSelf) return fromSelf;
    const explicitlySelected = channelTree.value.find((item) => item.id === selectedChannelId.value);
    if (explicitlySelected) return explicitlySelected;
    return channelTree.value.find((item) => item.name === channelName.value) ?? channelTree.value[0];
  });
  const currentChannelName = computed(() => (currentChannel.value ? channelDisplayName(currentChannel.value) : channelName.value) || t("voiceLobby"));
  const currentChannelDescription = computed(() => currentChannel.value?.description ?? "");
  const currentMembers = computed<ChannelMember[]>(() => {
    const source = currentChannel.value ? currentChannel.value.members : members;
    return source.map((member) => ({ ...member, isSelf: member.isSelf || member.id === clientId.value }));
  });
  const memberChannels = computed<TreeChannel[]>(() => {
    if (channelTree.value.length) return channelTree.value;
    return [{
      id: "__current__",
      parentID: "0",
      name: currentChannelName.value,
      description: currentChannelDescription.value,
      members: currentMembers.value,
      depth: 0,
    }];
  });
  const filteredMemberChannels = computed(() => {
    const search = memberQuery.value.trim().toLowerCase();
    if (!search) return memberChannels.value;
    return memberChannels.value.filter((item) => item.name.toLowerCase().includes(search)
      || item.members.some((member) => member.nickname.toLowerCase().includes(search)));
  });
  const whisperTargets = computed(() => [...whisperTargetIds]
    .map((id) => members.find((member) => member.id === id))
    .filter((member): member is ChannelMember => Boolean(member)));

  watch(channelTree, (list) => {
    if (!selectedChannelId.value && list[0]) {
      selectedChannelId.value = list.find((item) => item.members.some((member) => member.id === clientId.value))?.id
        ?? list.find((item) => item.name === channelName.value)?.id
        ?? "";
    }
  });

  return {
    channelTree,
    currentChannel,
    currentChannelName,
    currentChannelDescription,
    currentMembers,
    memberChannels,
    filteredMemberChannels,
    whisperTargets,
  };
}

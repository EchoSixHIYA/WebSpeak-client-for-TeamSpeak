<script setup lang="ts">
import type { ChannelMember } from "../composables/useVoiceWebSocket.js";

// Subscribe to this ID only. Speaking updates must not redraw the tree or the chat.
defineProps<{
  member: ChannelMember;
  speaking: Set<number>;
  canChat: boolean;
  t: (key: string) => string;
}>();
defineEmits<{ chat: [] }>();
</script>

<template>
  <div class="member" :class="{ speaking: speaking.has(member.id) }">
    <span class="dot" :aria-label="speaking.has(member.id) ? t('speaking') : undefined"></span>
    <button v-if="canChat" :title="t('privateMessage')" @click="$emit('chat')">{{ member.nickname }}</button>
    <span v-else>{{ member.nickname }}{{ member.isSelf ? " · " + t("you") : "" }}</span>
    <small v-if="member.inputMuted">{{ t("microphoneMuted") }}</small>
    <small v-if="member.outputMuted">{{ t("outputMuted") }}</small>
  </div>
</template>

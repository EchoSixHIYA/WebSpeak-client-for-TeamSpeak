<template>
  <div
    v-if="open"
    class="ws-mobile-sheet-backdrop"
    data-ws-part="voice.mobile-server-sheet-backdrop"
    @click="emit('close')"
  ></div>
  <section
    v-if="open"
    class="ws-mobile-sheet ws-server-sheet"
    data-ws-part="voice.mobile-server-sheet"
    role="dialog"
    aria-modal="true"
    :aria-label="t('mobileSwitchServer')"
    @click.stop
  >
    <div class="ws-sheet-grabber" aria-hidden="true"></div>
    <header class="ws-mobile-sheet-header">
      <h3>{{ t("mobileSwitchServer") }}</h3>
      <button
        type="button"
        class="ws-sheet-close"
        :aria-label="t('close')"
        @click="emit('close')"
      ><Icon name="close" :size="16" /></button>
    </header>
    <div class="ws-mobile-sheet-body">
      <div class="ws-mobile-sheet-caption">
        <span>{{ t("mobileFavoriteServers") }} ({{ favorites.length }})</span>
      </div>
      <div class="ws-mobile-sheet-group">
        <button
          v-for="server in favorites"
          :key="server.id"
          type="button"
          class="ws-mobile-sheet-row"
          :class="{ 'is-current': isCurrent(server) }"
          :disabled="connecting && isCurrent(server)"
          :aria-disabled="!canSwitch(server)"
          :aria-pressed="isCurrent(server)"
          @click="emit('select', server)"
        >
          <span class="ws-mobile-srv-avatar" :style="isCurrent(server) ? undefined : avatarStyle(server.label)">
            <img v-if="server.serverIcon" :src="server.serverIcon" alt="" aria-hidden="true" />
            <template v-else>{{ avatarInitial(server.serverName || server.label) }}</template>
            <i v-if="isCurrent(server) && connected" class="ws-mobile-srv-dot" aria-hidden="true"></i>
          </span>
          <span class="ws-mobile-sheet-row-label">
            <strong>{{ server.label }}</strong>
            <small>{{ server.address }}</small>
          </span>
          <Icon v-if="isCurrent(server)" name="check" :size="16" class="ws-mobile-sheet-check" />
          <span
            v-if="accessMode === 'open'"
            role="button"
            tabindex="0"
            class="ws-mobile-sheet-star is-fav"
            :aria-label="t('railRemoveServerFor', { server: server.label })"
            :title="t('railRemoveFromRail')"
            @click.stop="emit('toggleFavorite', server)"
            @keydown.enter.stop.prevent="emit('toggleFavorite', server)"
            @keydown.space.stop.prevent="emit('toggleFavorite', server)"
          ><Icon name="star" :size="16" /></span>
        </button>
        <div v-if="!favorites.length" class="ws-mobile-sheet-empty">
          {{ t("mobileNoFavorites") }}
        </div>
      </div>

      <template v-if="recents.length">
        <div class="ws-mobile-sheet-caption">
          <span>{{ t("mobileRecentServers") }}</span>
        </div>
        <div class="ws-mobile-sheet-group">
          <button
            v-for="server in recents"
            :key="server.id"
            type="button"
            class="ws-mobile-sheet-row"
            :class="{ 'is-current': isCurrent(server) }"
            :disabled="connecting && isCurrent(server)"
            :aria-disabled="!canSwitch(server)"
            :aria-pressed="isCurrent(server)"
            @click="emit('select', server)"
          >
            <span class="ws-mobile-srv-avatar" :style="isCurrent(server) ? undefined : avatarStyle(server.label)">
              <img v-if="server.serverIcon" :src="server.serverIcon" alt="" aria-hidden="true" />
              <template v-else>{{ avatarInitial(server.serverName || server.label) }}</template>
              <i v-if="isCurrent(server) && connected" class="ws-mobile-srv-dot" aria-hidden="true"></i>
            </span>
            <span class="ws-mobile-sheet-row-label">
              <strong>{{ server.label }}</strong>
              <small>{{ server.address }}</small>
            </span>
            <Icon v-if="isCurrent(server)" name="check" :size="16" class="ws-mobile-sheet-check" />
            <span
              v-if="accessMode === 'open'"
              role="button"
              tabindex="0"
              class="ws-mobile-sheet-star"
              :aria-label="t('saveFavoriteForServer', { server: server.label })"
              :title="t('saveFavorite')"
              @click.stop="emit('toggleFavorite', server)"
              @keydown.enter.stop.prevent="emit('toggleFavorite', server)"
              @keydown.space.stop.prevent="emit('toggleFavorite', server)"
            ><Icon name="star" :size="16" /></span>
          </button>
        </div>
      </template>

      <div class="ws-mobile-sheet-footer">
        <button type="button" class="ws-mobile-sheet-btn primary" @click="emit('addServer')">
          <Icon name="plus" :size="16" />
          <span>{{ t("addFavoriteServer") }}</span>
        </button>
        <button type="button" class="ws-mobile-sheet-btn" @click="emit('manageRail')">
          <Icon name="sliders" :size="16" />
          <span>{{ t("railManageTitle") }}</span>
        </button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, watch, type CSSProperties } from "vue";
import Icon from "../Icon.vue";
import type { QuickServer } from "../../services/quick-servers.js";

const props = defineProps<{
  open: boolean;
  favorites: readonly QuickServer[];
  recents: readonly QuickServer[];
  isCurrent: (server: QuickServer) => boolean;
  canSwitch: (server: QuickServer) => boolean;
  connecting: boolean;
  connected: boolean;
  accessMode: "open" | "fixed";
  avatarStyle: (name: string) => CSSProperties;
  avatarInitial: (name: string) => string;
  t: (key: string, vars?: Record<string, string | number>) => string;
}>();

const emit = defineEmits<{
  close: [];
  select: [server: QuickServer];
  toggleFavorite: [server: QuickServer];
  addServer: [];
  manageRail: [];
}>();

function onKeyDown(event: KeyboardEvent): void {
  if (!props.open || event.key !== "Escape") return;
  event.preventDefault();
  event.stopPropagation();
  emit("close");
}

watch(() => props.open, (isOpen) => {
  if (isOpen) document.addEventListener("keydown", onKeyDown);
  else document.removeEventListener("keydown", onKeyDown);
}, { immediate: true });

onBeforeUnmount(() => {
  document.removeEventListener("keydown", onKeyDown);
});
</script>

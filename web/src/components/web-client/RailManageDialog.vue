<template>
  <Teleport to="body">
  <div
    class="rail-manage-backdrop"
    data-ws-part="voice.rail-manage.backdrop"
    @click.self="emit('close')"
  >
    <section
      ref="dialog"
      class="rail-manage-dialog"
      :class="{ 'is-mobile': mobile }"
      data-ws-part="voice.rail-manage.dialog"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      tabindex="-1"
      @keydown="onDialogKeydown"
    >
      <header class="rail-manage-header" data-ws-part="voice.rail-manage.header">
        <div>
          <span class="rail-manage-kicker">{{ t("railManageKicker") }}</span>
          <h2 :id="titleId">{{ t("railManageTitle") }}</h2>
          <p>{{ t("railManageSubtitle") }}</p>
        </div>
        <button
          type="button"
          class="rail-manage-close"
          data-ws-part="voice.rail-manage.close"
          :aria-label="t('close')"
          :title="t('close')"
          @click="emit('close')"
        ><Icon name="close" :size="18" /></button>
      </header>

      <div class="rail-manage-body" data-ws-part="voice.rail-manage.body">
        <section class="rail-manage-section" data-ws-part="voice.rail-manage.servers">
          <header class="rail-manage-section-header">
            <div>
              <h3>{{ t("railServers") }} <span class="rail-manage-count">{{ props.favorites.length }}</span></h3>
              <p>{{ t("railManageServersHint") }}</p>
            </div>
            <button
              type="button"
              class="rail-manage-secondary"
              data-ws-part="voice.rail-manage.add-server"
              :disabled="!canAddServer"
              @click="emit('addServer')"
            ><Icon name="plus" :size="15" />{{ t("addFavoriteServer") }}</button>
          </header>

          <div v-if="!displayedFavorites.length" class="rail-manage-empty" data-ws-part="voice.rail-manage.empty-servers">
            {{ t("railNoPinnedServers") }}
          </div>
          <div
            v-else
            ref="serverList"
            class="rail-manage-list"
            data-ws-part="voice.rail-manage.server-list"
            @pointerdown="serverSort.onPointerDown"
          >
            <div
              v-for="(server, index) in displayedFavorites"
              :key="server.id"
              :class="['rail-manage-row', { dragging: serverSort.draggingId.value === server.id }]"
              data-ws-part="voice.rail-manage.server"
              :data-rail-drag-id="server.id"
              data-rail-kind="server"
            >
              <span class="rail-manage-drag" data-rail-drag-handle aria-hidden="true"><Icon name="grip" :size="16" /></span>
              <span class="rail-manage-server-avatar" aria-hidden="true"><img v-if="server.serverIcon" :src="server.serverIcon" alt="" /><template v-else>{{ initial(server.serverName || server.label) }}</template></span>
              <span class="rail-manage-copy">
                <strong>{{ server.label }}</strong>
                <small>{{ server.address }}</small>
              </span>
              <span class="rail-manage-actions">
                <button
                  type="button"
                  class="rail-manage-icon-button"
                  :disabled="index === 0"
                  :aria-label="`${t('railMoveUp')}: ${server.label}`"
                  :title="t('railMoveUp')"
                  @click="moveServer(server.id, -1)"
                ><Icon name="arrow-up" :size="15" /></button>
                <button
                  type="button"
                  class="rail-manage-icon-button"
                  :disabled="index === displayedFavorites.length - 1"
                  :aria-label="`${t('railMoveDown')}: ${server.label}`"
                  :title="t('railMoveDown')"
                  @click="moveServer(server.id, 1)"
                ><Icon name="arrow-down" :size="15" /></button>
                <button
                  type="button"
                  class="rail-manage-icon-button is-active"
                  :aria-label="t('railRemoveServerFor', { server: server.label })"
                  :title="t('railRemoveFromRail')"
                  @click="emit('unpinServer', server.id)"
                ><Icon name="star" :size="15" /></button>
              </span>
            </div>
          </div>

          <div class="rail-manage-subheading" data-ws-part="voice.rail-manage.recent-heading">
            <h4>{{ t("recentServers") }} <span class="rail-manage-count">{{ props.recents.length }}</span></h4>
            <small>{{ t("railManageRecentsHint") }}</small>
          </div>
          <div v-if="!props.recents.length" class="rail-manage-empty is-compact">{{ t("railNoRecentServers") }}</div>
          <div v-else class="rail-manage-list" data-ws-part="voice.rail-manage.recent-list">
            <div
              v-for="server in props.recents"
              :key="server.id"
              class="rail-manage-row is-recent"
              data-ws-part="voice.rail-manage.recent"
            >
              <span class="rail-manage-drag is-placeholder" aria-hidden="true"></span>
              <span class="rail-manage-server-avatar" aria-hidden="true"><img v-if="server.serverIcon" :src="server.serverIcon" alt="" /><template v-else>{{ initial(server.serverName || server.label) }}</template></span>
              <span class="rail-manage-copy">
                <strong>{{ server.label }}</strong>
                <small>{{ server.address }}</small>
              </span>
              <button
                type="button"
                class="rail-manage-pin-button"
                :aria-label="t('railPinServerFor', { server: server.label })"
                @click="emit('pinServer', server)"
              ><Icon name="pin" :size="14" /><span>{{ t("railPinRecent") }}</span></button>
            </div>
          </div>
        </section>

        <section class="rail-manage-section" data-ws-part="voice.rail-manage.plugins">
          <header class="rail-manage-section-header">
            <div>
              <h3>{{ t("railPlugins") }} <span class="rail-manage-count">{{ props.plugins.length }}</span></h3>
              <p>{{ t("railManagePluginsHint") }}</p>
            </div>
            <button
              type="button"
              class="rail-manage-secondary"
              data-ws-part="voice.rail-manage.open-library"
              :disabled="!pluginLibraryAvailable"
              :title="pluginLibraryAvailable ? undefined : t('railPluginLibraryUnavailable')"
              @click="emit('openPluginLibrary')"
            ><Icon name="grid" :size="15" />{{ t("railOpenPluginLibrary") }}</button>
          </header>

          <div class="rail-manage-subheading" data-ws-part="voice.rail-manage.pinned-heading">
            <h4>{{ t("railPinnedPlugins") }} <span class="rail-manage-count">{{ pinnedPlugins.length }}</span></h4>
            <small>{{ t("railManagePluginOrderHint") }}</small>
          </div>
          <div v-if="!pinnedPlugins.length" class="rail-manage-empty" data-ws-part="voice.rail-manage.empty-plugins">
            {{ t("railNoPinnedPlugins") }}
          </div>
          <div
            v-else
            ref="pluginList"
            class="rail-manage-list"
            data-ws-part="voice.rail-manage.plugin-list"
            @pointerdown="pluginSort.onPointerDown"
          >
            <div
              v-for="(plugin, index) in displayedPinnedPlugins"
              :key="plugin.id"
              :class="['rail-manage-row', { dragging: pluginSort.draggingId.value === plugin.id }]"
              data-ws-part="voice.rail-manage.plugin"
              :data-rail-drag-id="plugin.id"
              data-rail-kind="plugin"
            >
              <span class="rail-manage-drag" data-rail-drag-handle aria-hidden="true"><Icon name="grip" :size="16" /></span>
              <PluginAppIcon class="rail-manage-app-icon" :name="plugin.name" :src="plugin.iconDataUrl" />
              <span class="rail-manage-copy">
                <strong>{{ plugin.name }}</strong>
                <small>{{ plugin.toolbarPinned ? t("railPluginDefaultPinned") : t("railPluginDefaultHidden") }}</small>
              </span>
              <span class="rail-manage-actions">
                <button
                  type="button"
                  class="rail-manage-icon-button"
                  :disabled="index === 0"
                  :aria-label="`${t('railMoveUp')}: ${plugin.name}`"
                  :title="t('railMoveUp')"
                  @click="movePlugin(plugin.id, -1)"
                ><Icon name="arrow-up" :size="15" /></button>
                <button
                  type="button"
                  class="rail-manage-icon-button"
                  :disabled="index === displayedPinnedPlugins.length - 1"
                  :aria-label="`${t('railMoveDown')}: ${plugin.name}`"
                  :title="t('railMoveDown')"
                  @click="movePlugin(plugin.id, 1)"
                ><Icon name="arrow-down" :size="15" /></button>
                <button
                  type="button"
                  class="rail-manage-icon-button is-active"
                  :aria-label="t('railUnpinPluginFor', { plugin: plugin.name })"
                  :title="t('railUnpinPlugin')"
                  @click="emit('setPluginPinned', plugin.id, false)"
                ><Icon name="pin" :size="15" /></button>
              </span>
            </div>
          </div>

          <template v-if="otherPlugins.length">
            <div class="rail-manage-subheading" data-ws-part="voice.rail-manage.other-heading">
              <h4>{{ t("railOtherPlugins") }} <span class="rail-manage-count">{{ otherPlugins.length }}</span></h4>
            </div>
            <div class="rail-manage-list" data-ws-part="voice.rail-manage.other-list">
              <div
                v-for="plugin in otherPlugins"
                :key="plugin.id"
                class="rail-manage-row is-recent"
                data-ws-part="voice.rail-manage.other-plugin"
              >
                <span class="rail-manage-drag is-placeholder" aria-hidden="true"></span>
                <PluginAppIcon class="rail-manage-app-icon" :name="plugin.name" :src="plugin.iconDataUrl" />
                <span class="rail-manage-copy">
                  <strong>{{ plugin.name }}</strong>
                  <small>{{ plugin.toolbarPinned ? t("railPluginDefaultPinned") : t("railPluginDefaultHidden") }}</small>
                </span>
                <button
                  type="button"
                  class="rail-manage-pin-button"
                  :aria-label="t('railPinPluginFor', { plugin: plugin.name })"
                  @click="emit('setPluginPinned', plugin.id, true)"
                ><Icon name="pin" :size="14" /><span>{{ t("railPinPlugin") }}</span></button>
              </div>
            </div>
          </template>
          <div v-if="!props.plugins.length" class="rail-manage-empty is-compact">{{ t("railNoPlugins") }}</div>
        </section>
      </div>

      <footer class="rail-manage-footer" data-ws-part="voice.rail-manage.footer">
        <div class="rail-manage-footer-copy">
          <small>{{ t("railManageLocalOnly") }}</small>
          <span v-if="resetConfirming" class="rail-manage-confirm" role="status">{{ t("railResetConfirmText") }}</span>
        </div>
        <div class="rail-manage-footer-actions">
          <template v-if="resetConfirming">
            <button type="button" class="rail-manage-secondary" data-ws-part="voice.rail-manage.reset-cancel" @click="resetConfirming = false">{{ t("cancel") }}</button>
            <button type="button" class="rail-manage-primary is-danger" data-ws-part="voice.rail-manage.reset-confirm" @click="confirmReset">{{ t("railResetConfirmAction") }}</button>
          </template>
          <template v-else>
            <button type="button" class="rail-manage-secondary" data-ws-part="voice.rail-manage.reset" :disabled="!props.customized" @click="resetConfirming = true">{{ t("railResetDefaults") }}</button>
            <button type="button" class="rail-manage-primary" data-ws-part="voice.rail-manage.done" @click="emit('close')">{{ t("railManageDone") }}</button>
          </template>
        </div>
      </footer>
    </section>
  </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";
import Icon from "../Icon.vue";
import PluginAppIcon from "./PluginAppIcon.vue";
import { useDialogFocus } from "../../composables/useDialogFocus.js";
import { useRailSortable } from "../../composables/useRailSortable.js";
import type { QuickServer } from "../../services/quick-servers.js";
import {
  moveRailItemByOffset,
  orderRailPluginOptions,
  railPluginOptionEffectivePinned,
  type PluginRailLayout,
  type RailPluginOption,
} from "../../services/rail-layout.js";

const props = withDefaults(defineProps<{
  favorites: QuickServer[];
  recents: QuickServer[];
  plugins: RailPluginOption[];
  pluginLayout?: PluginRailLayout;
  customized: boolean;
  mobile?: boolean;
  canAddServer?: boolean;
  pluginLibraryAvailable?: boolean;
  t: (key: string, variables?: Record<string, string | number>) => string;
}>(), { mobile: false, canAddServer: true, pluginLibraryAvailable: true });

const emit = defineEmits<{
  close: [];
  addServer: [];
  openPluginLibrary: [];
  unpinServer: [id: string];
  pinServer: [server: QuickServer];
  reorderServers: [ids: string[]];
  setPluginPinned: [id: string, pinned: boolean];
  reorderPlugins: [ids: string[]];
  resetDefaults: [];
}>();

const titleId = useId();
const dialog = ref<HTMLElement | null>(null);
const { onDialogKeydown } = useDialogFocus(dialog, () => emit("close"));
const resetConfirming = ref(false);
const serverList = ref<HTMLElement | null>(null);
const pluginList = ref<HTMLElement | null>(null);

const serverSort = useRailSortable({
  container: serverList,
  itemSelector: '[data-rail-drag-id][data-rail-kind="server"]',
  handleSelector: "[data-rail-drag-handle]",
  onReorder: ids => emit("reorderServers", ids),
});
const pluginSort = useRailSortable({
  container: pluginList,
  itemSelector: '[data-rail-drag-id][data-rail-kind="plugin"]',
  handleSelector: "[data-rail-drag-handle]",
  onReorder: ids => emit("reorderPlugins", ids),
});

const displayedFavorites = computed(() => serverSort.applyPreview(props.favorites));
const pinnedPlugins = computed(() => orderRailPluginOptions(props.plugins, props.pluginLayout));
const otherPlugins = computed(() => props.plugins.filter(plugin => !railPluginOptionEffectivePinned(plugin, props.pluginLayout)));
const displayedPinnedPlugins = computed(() => pluginSort.applyPreview(pinnedPlugins.value));

watch(() => props.customized, customized => {
  if (!customized) resetConfirming.value = false;
});

function initial(name: string): string {
  return (Array.from(name.trim())[0] ?? "?").toUpperCase();
}

function moveServer(id: string, delta: number): void {
  const next = moveRailItemByOffset(props.favorites, id, delta);
  if (next.every((server, index) => server.id === props.favorites[index]?.id)) return;
  emit("reorderServers", next.map(server => server.id));
}

function movePlugin(id: string, delta: number): void {
  const next = moveRailItemByOffset(pinnedPlugins.value, id, delta);
  if (next.every((plugin, index) => plugin.id === pinnedPlugins.value[index]?.id)) return;
  emit("reorderPlugins", next.map(plugin => plugin.id));
}

function confirmReset(): void {
  resetConfirming.value = false;
  emit("resetDefaults");
}
</script>

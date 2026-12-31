<template>
  <Teleport v-if="!hideToolbar" :to="toolbarTarget ?? 'body'">
    <div v-if="thirdPartyAllowed && connected && sessionToken" ref="toolbar" class="ws-plugin-toolbar" :class="{ 'ws-plugin-toolbar-fallback': !toolbarTarget }" :data-ws-float="toolbarTarget ? undefined : fallbackPosition" data-ws-part="voice.plugin-launcher" :data-presentation="presentation" :data-theme="theme" @keydown.esc="dismissDrawer">
      <button v-if="!isHostPartHidden('host.plugins.launcher') && !inlineLibraryEntry" ref="launcher" class="header-action ws-plugin-toolbar-trigger" data-ws-part="host.plugins.launcher" type="button" :title="tr('title')" :aria-label="tr('title')" :aria-expanded="presentation === 'dialog' ? visible : drawerOpen" :aria-controls="drawerOpen ? drawerId : undefined" @click="toggle">
        <svg viewBox="0 0 24 24" data-ws-icon-slot="host.plugins.launcher" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" /></svg>
        <span v-if="presentation === 'drawer-side'">{{ tr('title') }}</span>
      </button>
      <template v-if="inlinePinnedApps.length">
        <button v-for="entry in inlinePinnedApps" :key="entry.manifest.id" type="button" class="header-action ws-plugin-toolbar-shortcut" :class="{ active: isAppOpen(entry.manifest.id), running: isAppRunning(entry.manifest.id) }" data-ws-part="voice.plugin-launcher.shortcut" :data-ws-state="isAppOpen(entry.manifest.id) ? 'open' : isAppRunning(entry.manifest.id) ? 'minimized' : 'idle'" :disabled="busy || entry.runtime.state === 'failed'" :title="entry.runtime.error || entry.manifest.name" :aria-label="entry.manifest.name" :aria-pressed="isAppOpen(entry.manifest.id)" @click="toggleShortcut(entry.manifest.id)">
          <PluginAppIcon class="ws-plugin-drawer-mark" :name="entry.manifest.name" :src="entry.iconDataUrl" />
          <span v-if="presentation === 'drawer-side'">{{ entry.manifest.name }}</span>
        </button>
      </template>
      <section v-if="drawerOpen" :id="drawerId" ref="drawer" class="ws-plugin-drawer" data-ws-part="voice.plugin-drawer" :aria-label="tr('title')">
        <input ref="drawerSearch" v-model="search" class="ws-plugin-drawer-search" type="search" :placeholder="ui.search" :aria-label="ui.search" />
        <p v-if="error" role="alert">{{ error }}</p>
        <p v-else-if="busy && !available.length" role="status">{{ tr('loading') }}</p>
        <p v-else-if="!filtered.length">{{ available.length ? ui.noResults : tr('empty') }}</p>
        <template v-for="group in libraryGroups" :key="group.id">
          <h3 v-if="group.label" class="ws-plugin-group-label" data-ws-part="voice.plugin-drawer.group">{{ group.label }}</h3>
          <ul :data-ws-state="group.id">
          <li v-for="entry in group.entries" :key="entry.manifest.id" class="ws-plugin-drawer-row">
            <button type="button" class="ws-plugin-drawer-app" data-ws-part="voice.plugin-drawer.app" :data-ws-state="isAppOpen(entry.manifest.id) ? 'open' : isAppRunning(entry.manifest.id) ? 'minimized' : 'idle'" :disabled="busy || entry.runtime.state === 'failed'" :title="entry.runtime.error || entry.manifest.name" @click="launch(entry.manifest.id)">
              <PluginAppIcon class="ws-plugin-drawer-mark" :name="entry.manifest.name" :src="entry.iconDataUrl" />
              <span>{{ entry.manifest.name }}</span><span v-if="isAppRunning(entry.manifest.id)" class="ws-plugin-library-running-dot" aria-hidden="true" />
            </button>
            <button type="button" class="ws-plugin-pin-toggle" :class="{ active: isPinned(entry) }" data-ws-part="voice.plugin-pin-toggle" :data-ws-state="isPinned(entry) ? 'pinned' : 'unpinned'" :aria-pressed="isPinned(entry)" :aria-label="isPinned(entry) ? ui.unpinFromRail : ui.pinToRail" :title="isPinned(entry) ? ui.unpinFromRail : ui.pinToRail" @click.stop="togglePinned(entry)">
              <Icon name="pin" :size="14" />
            </button>
          </li>
          </ul>
        </template>
      </section>
    </div>
  </Teleport>
  <Teleport v-if="railTarget" :to="railTarget">
    <div v-if="thirdPartyAllowed && connected && sessionToken && pinnedApps.length" ref="pluginRailList" class="ws-plugin-rail" data-ws-part="voice.plugin-rail.list" :data-theme="theme" role="group" :aria-label="tr('title')" @pointerdown="pluginRailSort.onPointerDown">
      <span v-if="groupedRail" class="ws-plugin-rail-heading" data-ws-part="voice.plugin-rail.heading" :title="ui.railApps">{{ ui.railApps }}</span>
      <button v-for="entry in displayedPinnedApps" :key="entry.manifest.id" type="button" :class="['ws-plugin-rail-app', { active: isAppOpen(entry.manifest.id), running: isAppRunning(entry.manifest.id), dragging: pluginRailSort.draggingId.value === entry.manifest.id }]" data-ws-part="voice.plugin-rail.app" :data-rail-drag-id="entry.manifest.id" :data-ws-state="isAppOpen(entry.manifest.id) ? 'open' : isAppRunning(entry.manifest.id) ? 'minimized' : 'idle'" :disabled="busy || entry.runtime.state === 'failed'" :title="entry.runtime.error || entry.manifest.name" :aria-label="entry.manifest.name" :aria-pressed="isAppOpen(entry.manifest.id)" @contextmenu.prevent="openPluginMenu(entry.manifest.id, contextMenuPoint($event, $event.currentTarget))" @click="toggleShortcut(entry.manifest.id)">
        <PluginAppIcon class="ws-plugin-rail-mark" :name="entry.manifest.name" :src="entry.iconDataUrl" />
        <span v-if="isAppRunning(entry.manifest.id)" class="ws-plugin-rail-dot" aria-hidden="true" />
        <span class="ws-plugin-rail-tooltip" aria-hidden="true"><strong>{{ entry.manifest.name }}</strong></span>
      </button>
    </div>
  </Teleport>
  <Teleport to="body">
    <div v-if="thirdPartyAllowed && connected && sessionToken" class="ws-plugin-overlay" :style="dockStyle" :class="{ 'ws-plugin-docked': docked }" :data-plugin-theme="theme">
      <section v-show="visible" ref="windowElement" id="ws-plugin-window" class="ws-plugin-window" data-ws-part="host.plugins.overlay" :data-ws-state="docked ? 'docked' : 'floating'" :class="{ 'is-maximized': !docked && maximized, 'is-dragging': dragging }" :style="docked ? undefined : position" :role="docked ? 'region' : 'dialog'" :aria-label="current && appView ? current.manifest.name : tr('title')" tabindex="-1" @keydown.esc.stop="minimize">
        <header v-show="!docked" ref="titlebarElement" class="ws-plugin-titlebar" :title="docked || maximized ? undefined : ui.move" @pointerdown="startDrag" @pointermove="moveDrag" @pointerup="endDrag" @pointercancel="endDrag" @lostpointercapture="endDrag" @dblclick="toggleMaximize">
          <span class="ws-plugin-mark" aria-hidden="true">◈</span>
          <div class="ws-plugin-window-title"><strong>{{ current && appView ? current.manifest.name : tr('title') }}</strong><small>{{ current && appView ? `v${current.manifest.version}` : "WebSpeak" }}</small></div>
          <div class="ws-plugin-window-controls" @pointerdown.stop @dblclick.stop>
            <button type="button" :title="ui.minimize" :aria-label="ui.minimize" @click="minimize"><svg viewBox="0 0 24 24"><path d="M5 17h14" /></svg></button>
            <button v-if="!docked" type="button" :title="maximized ? ui.restore : ui.maximize" :aria-label="maximized ? ui.restore : ui.maximize" @click="toggleMaximize"><svg viewBox="0 0 24 24"><path :d="maximized ? 'M8 4h12v12M4 8h12v12H4z' : 'M5 5h14v14H5z'" /></svg></button>
            <button class="ws-plugin-close" type="button" :title="tr('close')" :aria-label="tr('close')" @click="close"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
          </div>
        </header>
        <p v-if="busy && !current && !dialogLibrary" role="status" class="ws-plugin-empty">{{ tr('loading') }}</p>
        <nav v-if="dialogLibrary && (!docked || !appView)" class="ws-plugin-navigation" :aria-label="tr('title')">
          <button type="button" :class="{ active: !appView }" @click="appView = false">{{ ui.workspace }}</button>
          <button v-if="current" type="button" :class="{ active: appView }" @click="appView = true">{{ current.manifest.name }}</button>
          <span v-if="current && appView" class="ws-plugin-version">v{{ current.manifest.version }}</span>
        </nav>
        <p v-if="error" role="alert" class="ws-plugin-error">{{ error }}</p>
        <div v-if="dialogLibrary" v-show="!appView" class="ws-plugin-library">
          <div class="ws-plugin-library-heading"><div><h2>{{ tr('title') }}</h2><span>{{ available.length }} {{ ui.count }}</span></div><button type="button" :disabled="busy" @click="refresh">{{ busy ? tr('loading') : tr('refresh') }}</button></div>
          <input v-model="search" class="ws-plugin-search" type="search" :placeholder="ui.search" :aria-label="ui.search" />
          <p v-if="!busy && !filtered.length" class="ws-plugin-empty">{{ available.length ? ui.noResults : tr('empty') }}</p>
          <div class="ws-plugin-grid">
            <template v-for="group in libraryGroups" :key="group.id">
            <h3 v-if="group.label" class="ws-plugin-group-label ws-plugin-library-group" data-ws-part="voice.plugin-drawer.group">{{ group.label }}</h3>
            <article v-for="entry in group.entries" :key="entry.manifest.id" class="ws-plugin-entry">
              <PluginAppIcon class="ws-plugin-app-mark" :name="entry.manifest.name" :src="entry.iconDataUrl" />
              <div class="ws-plugin-entry-copy"><h3>{{ entry.manifest.name }}</h3><small>v{{ entry.manifest.version }} · {{ entry.scope === 'server' ? tr('server') : tr('instance') }}</small><p>{{ entry.manifest.description }}</p></div>
              <p v-if="entry.runtime.state === 'failed'" class="ws-plugin-entry-error">{{ entry.runtime.error }}</p>
              <div class="ws-plugin-entry-actions">
                <button type="button" class="ws-plugin-pin-button" :class="{ active: isPinned(entry) }" data-ws-part="voice.plugin-pin-button" :data-ws-state="isPinned(entry) ? 'pinned' : 'unpinned'" :aria-pressed="isPinned(entry)" @click="togglePinned(entry)">
                  <Icon name="pin" :size="14" /><span>{{ isPinned(entry) ? ui.unpinFromRail : ui.pinToRail }}</span>
                </button>
                <button type="button" :disabled="busy || entry.runtime.state === 'failed'" @click="launch(entry.manifest.id)">{{ tr('open') }} <span aria-hidden="true">↗</span></button>
              </div>
            </article>
            </template>
          </div>
        </div>
        <div v-show="appView && current" class="ws-plugin-browser">
          <iframe v-if="current" ref="frame" :key="current.id" :title="current.manifest.name" :src="frameSrc" :allow="browserFeatures" referrerpolicy="no-referrer" @load="publishThemeTokens"></iframe>
        </div>
        <div v-if="dragging" class="ws-plugin-drag-shield" />
      </section>
    </div>
  </Teleport>
  <RailActionMenu
    :open="Boolean(pluginRailMenu)"
    :title="pluginRailMenu?.name ?? ''"
    :items="pluginRailMenuItems"
    :x="pluginRailMenu?.x ?? 0"
    :y="pluginRailMenu?.y ?? 0"
    :sheet="isMobileViewport === true"
    :close-label="tr('close')"
    @select="onPluginMenuSelect"
    @close="pluginRailMenu = null"
  />
</template>
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue';
import Icon from './Icon.vue';
import PluginAppIcon from './web-client/PluginAppIcon.vue';
import RailActionMenu from './web-client/RailActionMenu.vue';
import { createPluginAppClient, type AvailablePluginApp, type PluginAppClient } from '../services/plugin-app-client.js';
import { useRailSortable, type RailMenuPoint } from '../composables/useRailSortable.js';
import {
  orderPluginApps,
  pluginAppEffectivePinned,
  type PluginRailLayout,
  type RailPluginOption,
} from '../services/rail-layout.js';
import { type PluginAppLaunch, pluginRecord } from '../../../src/shared/plugins.js';
import {
  isPluginRpcRequest,
  pluginHostCapabilityGranted,
  pluginRpcResponse,
  PluginRpcRateLimiter,
  validatePluginRpcArgs,
  type PluginHostCapability,
} from '../../../src/shared/plugin-capabilities.js';
import { pluginTranslations, type PluginTextKey } from '../i18n/plugins.js';
import { instanceAuthorizationCopy } from '../i18n/instance-authorization.js';
import { pluginWindowTranslations } from '../i18n/plugin-window.js';
import type { SiteLanguage } from '../../../src/site-copy.js';
import { thirdPartyAllowed } from '../services/instance-authorization.js';
import { isHostPartHidden, isHostPartVisuallyReachable, isInlineLibraryEntryVisible, pluginLibraryRequests } from '../services/host-chrome.js';
import type { SkinPluginWidgetOptions } from '../../../src/shared/skin-plugin.js';
import { bindFloatingAvoidance, type FloatingAvoidance, type FloatingPosition } from '../services/host-floating-placement.js';
import { clampDraggedPluginWindowPosition, clampInitialPluginWindowPosition } from '../services/plugin-window-geometry.js';
const props = defineProps<{
  sessionToken: string;
  gatewayUrl: string;
  connected: boolean;
  language: SiteLanguage;
  toolbarTarget: HTMLElement | null;
  railTarget?: HTMLElement | null;
  groupedRail?: boolean;
  presentation: NonNullable<SkinPluginWidgetOptions['pluginPresentation']>;
  stageTarget?: HTMLElement | null;
  pluginRailLayout?: PluginRailLayout;
  isMobileViewport?: boolean;
  hideToolbar?: boolean;
  externalShortcuts?: boolean;
  onHostInvoke?: (capability: PluginHostCapability, args: Record<string, string | number | boolean>) => Promise<unknown> | unknown;
}>();
const emit = defineEmits<{
  stage: [state: { open: boolean; title: string; visible: boolean }];
  libraryOpen: [];
  appsChange: [apps: RailPluginOption[]];
  setPinned: [id: string, pinned: boolean];
  reorderPinned: [ids: string[]];
  openManage: [];
}>();
const docked = computed(() => Boolean(props.stageTarget));
const dockStyle = shallowRef<Record<string, string>>();
const tr = (key: PluginTextKey) => pluginTranslations[props.language][key];
const ui = computed(() => pluginWindowTranslations[props.language]);
const windowElement = ref<HTMLElement | null>(null), titlebarElement = ref<HTMLElement | null>(null), launcher = ref<HTMLButtonElement | null>(null), frame = ref<HTMLIFrameElement | null>(null);
const available = shallowRef<AvailablePluginApp[]>([]), current = shallowRef<PluginAppLaunch | null>(null);
const toolbar = ref<HTMLElement | null>(null);
// A toolbar-mode recovery slot already renders the host-owned application
// library button; do not render a second launcher on the same page.
const inlineLibraryEntry = computed(() => isInlineLibraryEntryVisible());
// The fallback toolbar floats in a viewport corner the skin knows nothing
// about; move it off any skin control it would cover (runtime only).
const fallbackPosition = ref<FloatingPosition>('bottom-right');
let fallbackAvoidance: FloatingAvoidance | undefined;
const drawerOpen = ref(false);
const drawer = ref<HTMLElement | null>(null);
const drawerSearch = ref<HTMLInputElement | null>(null);
const drawerId = useId();
const dialogLibrary = ref(false);
const busy = ref(false), error = ref(''), theme = ref<'light' | 'dark'>('light');
const visible = ref(false), maximized = ref(false), appView = ref(false), dragging = ref(false), search = ref('');
const position = ref<Record<string, string>>({});

// Keep the iframe under body for its entire lifetime. Moving even an unchanged
// iframe between a skin and the built-in workspace reloads its document.
watch([() => props.stageTarget, visible], ([target, shown], _, cleanup) => {
  if (!target || !shown) { dockStyle.value = undefined; return; }
  // A skin may put the stage in its own scrolling or clipped column.
  // Mirror the visible intersection while keeping the iframe's full size.
  const ancestors: HTMLElement[] = [];
  for (let parent = target.parentElement; parent; parent = parent.parentElement) ancestors.push(parent);
  const clips = (value: string) => /^(auto|scroll|hidden|clip|overlay)$/.test(value);
  function applyDockStyle(style: Record<string, string>) {
    const previous = dockStyle.value;
    if (!previous || Object.keys(previous).length !== Object.keys(style).length || Object.entries(style).some(([key, value]) => previous[key] !== value)) {
      dockStyle.value = style;
    }
  }
  function align(box: DOMRect) {
    if (!target?.isConnected) { applyDockStyle({ display: 'none' }); return; }
    const targetStyle = getComputedStyle(target);
    if (!box.width || !box.height || targetStyle.visibility !== 'visible' || targetStyle.opacity === '0') {
      applyDockStyle({ display: 'none' }); return;
    }
    let left = Math.max(0, box.left), top = Math.max(0, box.top);
    let right = Math.min(innerWidth, box.right), bottom = Math.min(innerHeight, box.bottom);
    for (const parent of ancestors) {
      const style = getComputedStyle(parent);
      if (style.opacity === '0') { applyDockStyle({ display: 'none' }); return; }
      if (!clips(style.overflowX) && !clips(style.overflowY)) continue;
      const bounds = parent.getBoundingClientRect();
      if (clips(style.overflowX)) { left = Math.max(left, bounds.left); right = Math.min(right, bounds.right); }
      if (clips(style.overflowY)) { top = Math.max(top, bounds.top); bottom = Math.min(bottom, bounds.bottom); }
    }
    if (right <= left || bottom <= top) { applyDockStyle({ display: 'none' }); return; }
    applyDockStyle({
      left: box.left + 'px', top: box.top + 'px',
      width: box.width + 'px', height: box.height + 'px',
      // The dock is teleported to body. Mirror the stage corners independently of scroll clipping.
      borderRadius: targetStyle.borderRadius,
      clipPath: `inset(${top - box.top}px ${box.right - right}px ${box.bottom - bottom}px ${left - box.left}px)`,
    });
  }
  // ResizeObserver alone misses position-only changes (for example a skin
  // translating the stage, or a sibling dock moving). Track the target while
  // the plugin is shown, but avoid rewriting an unchanged iframe's style.
  let update = 0, dirty = true, lastAlign = 0;
  let lastBox: DOMRect | undefined;
  const invalidate = () => { dirty = true; };
  function track(now: number) {
    if (!target) return;
    const box = target.getBoundingClientRect();
    if (dirty || !lastBox || box.x !== lastBox.x || box.y !== lastBox.y || box.width !== lastBox.width || box.height !== lastBox.height || now - lastAlign >= 100) {
      align(box);
      lastBox = box;
      lastAlign = now;
      dirty = false;
    }
    update = requestAnimationFrame(track);
  }
  const observer = new ResizeObserver(invalidate);
  const mutations = new MutationObserver(invalidate);
  observer.observe(target);
  for (const ancestor of ancestors) observer.observe(ancestor);
  for (const element of [target, ...ancestors]) mutations.observe(element, { attributes: true });
  window.addEventListener('resize', invalidate);
  window.addEventListener('scroll', invalidate, true);
  align(target.getBoundingClientRect());
  update = requestAnimationFrame(track);
  // The parent can select the plugin tab in response to our visibility event.
  // Measure once more after v-show has committed, before the next paint.
  if (!target.offsetWidth) void nextTick(() => {
    if (props.stageTarget === target && visible.value) align(target.getBoundingClientRect());
  });
  cleanup(() => {
    cancelAnimationFrame(update);
    observer.disconnect();
    mutations.disconnect();
    window.removeEventListener('resize', invalidate);
    window.removeEventListener('scroll', invalidate, true);
  });
}, { flush: 'post' });
function isPinned(entry: AvailablePluginApp): boolean {
  return pluginAppEffectivePinned(entry, props.pluginRailLayout);
}
const pinnedApps = computed(() => orderPluginApps(available.value, props.pluginRailLayout));
const filtered = computed(() => available.value
  .filter(entry => `${entry.manifest.name} ${entry.manifest.description}`.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()))
  .sort((a, b) => Number(isPinned(b)) - Number(isPinned(a))));
const libraryGroups = computed(() => {
  const pinned = pinnedApps.value.filter(entry => filtered.value.includes(entry));
  const other = filtered.value.filter(entry => !isPinned(entry));
  if (!pinned.length) return other.length ? [{ id: 'all', label: '', entries: other }] : [];
  return [{ id: 'pinned', label: ui.value.pinned, entries: pinned }, ...(other.length ? [{ id: 'other', label: ui.value.otherApps, entries: other }] : [])];
});
const inlinePinnedApps = computed(() => (props.externalShortcuts || props.railTarget || props.presentation === 'drawer-side' ? [] : pinnedApps.value));
const pluginRailList = ref<HTMLElement | null>(null);
const pluginRailMenu = ref<{ appId: string; name: string; x: number; y: number } | null>(null);
const pluginRailMenuItems = computed(() => {
  if (!pluginRailMenu.value) return [];
  return [
    { id: 'open', label: tr('open'), icon: 'panel-right' },
    { id: 'unpin', label: ui.value.unpinFromRail, icon: 'pin' },
    { id: 'manage', label: ui.value.manageRail, icon: 'sliders' },
  ];
});
const pluginRailSort = useRailSortable({
  container: pluginRailList,
  itemSelector: '[data-rail-drag-id]',
  onReorder: ids => emit('reorderPinned', ids),
  onContext: (id, point) => openPluginMenu(id, point),
});
const displayedPinnedApps = computed(() => pluginRailSort.applyPreview(pinnedApps.value, entry => entry.manifest.id));
watch(available, entries => {
  emit('appsChange', entries.map(entry => ({
    id: entry.manifest.id,
    name: entry.manifest.name,
    description: entry.manifest.description,
    scope: entry.scope,
    toolbarPinned: entry.toolbarPinned,
    runtimeState: entry.runtime.state,
    ...(entry.iconDataUrl ? { iconDataUrl: entry.iconDataUrl } : {}),
  })));
}, { immediate: true });
let epoch = 0, pending: AbortController | undefined, opening: { client: PluginAppClient; key: string } | undefined, observer: MutationObserver | undefined;
let drag: { id: number; x: number; y: number; left: number; top: number; handle: HTMLElement; moved: boolean } | undefined;
let resizeObserver: ResizeObserver | undefined;
let hasCustomPosition = false;
const browserFeatures = computed(() => {
  const policy = (document as Document & { featurePolicy?: { features(): string[] } }).featurePolicy;
  const features = policy?.features() ?? ['fullscreen', 'autoplay', 'camera', 'microphone', 'display-capture', 'clipboard-read', 'clipboard-write', 'geolocation', 'screen-wake-lock'];
  return features.filter(feature => /^[a-z0-9-]+$/.test(feature)).map(feature => feature + ' *').join('; ');
});
function detectTheme() {
  const root = document.querySelector('.ws-skin-root');
  const style = getComputedStyle(root ?? document.documentElement);
  if (style.colorScheme === 'dark' || style.colorScheme === 'light') { theme.value = style.colorScheme; return; }
  const color = root ? style.color.match(/[\d.]+/g)?.map(Number) : null;
  theme.value = color && color.length >= 3 ? (color[0] * .2126 + color[1] * .7152 + color[2] * .0722 > 140 ? 'dark' : 'light') : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
const frameSrc = computed(() => {
  if (!current.value) return '';
  if (current.value.manifest.apiVersion === 2) return current.value.url;
  return `${current.value.url}#ws-host=${encodeURIComponent(location.origin)}`;
});
const rpcLimiter = new PluginRpcRateLimiter();
const THEME_TOKEN_NAMES = [
  '--ws-color-canvas', '--ws-color-surface', '--ws-color-surface-raised', '--ws-color-field',
  '--ws-color-text-primary', '--ws-color-text-secondary', '--ws-color-text-tertiary',
  '--ws-color-border', '--ws-color-border-strong', '--ws-color-accent', '--ws-color-accent-hover',
  '--ws-color-on-accent', '--ws-color-accent-soft', '--ws-color-success', '--ws-color-warning',
  '--ws-color-danger', '--ws-color-info', '--ws-radius-control', '--ws-radius-card', '--ws-radius-overlay',
  '--ws-space-base', '--ws-font-family', '--surface-0', '--surface-1', '--surface-2', '--text-primary', '--text-muted',
  '--accent', '--border',
] as const;
function collectThemeTokens(): Record<string, string> {
  const root = document.querySelector('.ws-skin-root') ?? document.documentElement;
  const style = getComputedStyle(root);
  const tokens: Record<string, string> = {};
  for (const name of THEME_TOKEN_NAMES) {
    const value = style.getPropertyValue(name).trim();
    if (value) tokens[name] = value;
  }
  return tokens;
}
function publishThemeTokens() {
  if (!current.value || !frame.value?.contentWindow || !pluginHostCapabilityGranted(current.value.manifest, 'host.theme.read')) return;
  frame.value.contentWindow.postMessage({
    type: 'webspeak-app-theme-tokens',
    appId: current.value.id,
    tokens: collectThemeTokens(),
  }, new URL(current.value.url).origin);
}
function client() { return createPluginAppClient(props.gatewayUrl, props.sessionToken); }
async function refresh() {
  if (!thirdPartyAllowed.value || !props.connected || !props.sessionToken) return;
  const owner = ++epoch; pending?.abort(); const controller = new AbortController(); pending = controller; busy.value = true; error.value = '';
  try { const entries = await client().list(controller.signal); if (owner === epoch) available.value = entries; }
  catch (e) { if (owner === epoch && !controller.signal.aborted) error.value = `${tr('error')}: ${e instanceof Error ? e.message : ''}`; }
  finally { if (owner === epoch) { busy.value = false; pending = undefined; } }
}
function toggle() {
  if (props.presentation === 'dialog') {
    if (visible.value && dialogLibrary.value && (!docked.value || !appView.value)) { minimize(); return; }
    openLibraryDialog();
    return;
  }
  if (drawerOpen.value) { drawerOpen.value = false; return; }
  openDrawer();
}
function openDrawer() {
  drawerOpen.value = true;
  detectTheme();
  if (!docked.value) visible.value = false;
  search.value = '';
  if (!busy.value) void refresh();
  void nextTick(() => { fitDrawer(); drawerSearch.value?.focus({ preventScroll: true }); });
}
function openLibraryDialog() {
  drawerOpen.value = false;
  emit('libraryOpen');
  detectTheme();
  dialogLibrary.value = true;
  visible.value = true;
  appView.value = false;
  if (!busy.value) void refresh();
  void nextTick(() => { fitWindow(); windowElement.value?.focus(); });
}
function dismissDrawer(event: KeyboardEvent) {
  if (!drawerOpen.value) return;
  event.stopPropagation();
  drawerOpen.value = false;
  launcher.value?.focus();
}
function closeDrawerOutside(event: PointerEvent) {
  if (drawerOpen.value && toolbar.value && !event.composedPath().includes(toolbar.value)) drawerOpen.value = false;
}
function fitDrawer() {
  const element = drawer.value;
  if (!element || props.presentation !== 'drawer-below') return;
  element.style.translate = '';
  const box = element.getBoundingClientRect();
  const delta = Math.max(8 - box.left, Math.min(0, document.documentElement.clientWidth - 8 - box.right));
  if (delta) element.style.translate = `${delta}px 0`;
}
function isAppRunning(id: string) { return current.value?.manifest.id === id; }
function isAppOpen(id: string) { return isAppRunning(id) && visible.value && appView.value; }
function togglePinned(entry: AvailablePluginApp): void {
  emit('setPinned', entry.manifest.id, !isPinned(entry));
}
function contextMenuPoint(event: MouseEvent, element: EventTarget | null): RailMenuPoint {
  if (event.clientX || event.clientY) return { clientX: event.clientX, clientY: event.clientY };
  const rect = (element instanceof HTMLElement ? element : null)?.getBoundingClientRect();
  return { clientX: rect ? rect.left + rect.width / 2 : 24, clientY: rect ? rect.top + rect.height / 2 : innerHeight - 24 };
}
function openPluginMenu(id: string, point: RailMenuPoint): void {
  if (pluginRailMenu.value?.appId === id) return;
  const entry = available.value.find(item => item.manifest.id === id);
  if (!entry) return;
  pluginRailMenu.value = { appId: id, name: entry.manifest.name, x: Math.round(point.clientX), y: Math.round(point.clientY) };
}
function onPluginMenuSelect(action: string): void {
  const menu = pluginRailMenu.value;
  if (!menu) return;
  if (action === 'unpin') emit('setPinned', menu.appId, false);
  else if (action === 'manage') emit('openManage');
  else if (action === 'open') openApp(menu.appId);
  pluginRailMenu.value = null;
}
function openApp(id: string): void {
  if (!thirdPartyAllowed.value || !props.connected || !props.sessionToken || busy.value) return;
  if (isAppOpen(id)) { focusAppWindow(); return; }
  if (isAppRunning(id)) {
    drawerOpen.value = false;
    dialogLibrary.value = false;
    detectTheme();
    visible.value = true;
    appView.value = true;
    focusAppWindow();
    return;
  }
  dialogLibrary.value = false;
  void launch(id);
}
function openLibrary(): void {
  if (!thirdPartyAllowed.value || !props.connected || !props.sessionToken) return;
  if (props.presentation === 'dialog') openLibraryDialog();
  else openDrawer();
}
function toggleShortcut(id: string) {
  if (!thirdPartyAllowed.value || !props.connected || !props.sessionToken || busy.value) return;
  if (isAppOpen(id)) { minimize(); return; }
  if (isAppRunning(id)) {
    drawerOpen.value = false;
    dialogLibrary.value = false;
    detectTheme();
    visible.value = true;
    appView.value = true;
    focusAppWindow();
    return;
  }
  dialogLibrary.value = false;
  void launch(id);
}
function minimize() {
  endDrag();
  visible.value = false;
  if (launcher.value && isHostPartVisuallyReachable('host.plugins.launcher')) launcher.value.focus();
}
function close() {
  drawerOpen.value = false;
  stop();
  error.value = '';
  search.value = '';
  hasCustomPosition = false;
  position.value = {};
  minimize();
}
function resetSession() {
  close();
  available.value = [];
}
function stop() {
  ++epoch; pending?.abort(); pending = undefined; rpcLimiter.reset(); const old = opening; opening = undefined; current.value = null; appView.value = false; busy.value = false;
  if (old) void old.client.cancelOpen(old.key).catch(() => undefined);
}
function confirmPluginControls(app: PluginAppLaunch): boolean {
  const copy = instanceAuthorizationCopy[props.language];
  const actions: string[] = [];
  if (pluginHostCapabilityGranted(app.manifest, 'host.audio.control')) actions.push(copy.audio);
  if (pluginHostCapabilityGranted(app.manifest, 'host.chat.send')) actions.push(copy.chat);
  if (actions.length === 0) return true;
  // Ask in trusted browser UI, before mounting the app. A reopened app needs fresh consent.
  return window.confirm([copy.controlPrompt, app.manifest.id, ...actions.map(action => '• ' + action)].join('\n'));
}
async function launch(id: string) {
  if (!thirdPartyAllowed.value || !props.connected || !props.sessionToken || busy.value) return;
  if (drawerOpen.value) dialogLibrary.value = false;
  drawerOpen.value = false;
  detectTheme(); visible.value = true;
  if (current.value?.manifest.id === id) { appView.value = true; focusAppWindow(); return; }
  stop(); const owner = ++epoch, controller = new AbortController(), service = client(), key = crypto.randomUUID(); pending = controller; opening = { client: service, key }; busy.value = true; error.value = '';
  try {
    const app = await service.open(id, { openId: key, theme: theme.value, language: props.language }, controller.signal);
    if (owner !== epoch) return;
    if (new URL(app.url).origin === location.origin) throw new Error('PLUGIN_SEPARATE_ORIGIN_REQUIRED');
    if (!confirmPluginControls(app)) { stop(); return; }
    current.value = app; appView.value = true;
    focusAppWindow();
  } catch (e) {
    if (owner === epoch) { const old = opening; opening = undefined; if (old) void old.client.cancelOpen(old.key).catch(() => undefined); if (!controller.signal.aborted) error.value = `${tr('error')}: ${e instanceof Error ? e.message : ''}`; }
  } finally { if (owner === epoch) { busy.value = false; pending = undefined; } }
}
function focusAppWindow() {
  if (!docked.value) void nextTick(() => { fitWindow(); windowElement.value?.focus(); });
}
function reveal() {
  visible.value = true;
  appView.value = Boolean(current.value);
  focusAppWindow();
}
// Hiding a tab leaves its iframe, RPC channel and launch session intact.
function hideStage() {
  if (docked.value && visible.value) visible.value = false;
}
defineExpose({ reveal, hideStage, close, openLibrary, toggleApp: toggleShortcut, isAppOpen });
const stageTitle = computed(() => appView.value ? current.value?.manifest.name ?? '' : '');
watch([docked, current, visible, stageTitle, error], () => {
  emit('stage', {
    open: docked.value && Boolean(current.value || visible.value || opening),
    title: stageTitle.value,
    visible: docked.value && visible.value,
  });
});
watch([() => props.toolbarTarget, () => props.presentation, () => props.hideToolbar], () => { drawerOpen.value = false; });
async function message(event: MessageEvent) {
  if (!thirdPartyAllowed.value || !props.connected || !current.value || event.source !== frame.value?.contentWindow || event.origin !== new URL(current.value.url).origin || !pluginRecord(event.data)) return;
  if (event.data.type === 'webspeak-app-closed' && event.data.id === current.value.id) { stop(); error.value = tr('context'); return; }

  if (!isPluginRpcRequest(event.data, current.value.id)) return;
  const request = event.data;
  const respond = (result: { ok: true; value: unknown } | { ok: false; code: string }) => {
    if (event.source && current.value?.id === request.appId) {
      (event.source as Window).postMessage(pluginRpcResponse(request.appId, request.requestId, result), event.origin);
    }
  };

  if (!rpcLimiter.allow()) {
    respond({ ok: false, code: 'PLUGIN_RPC_RATE_LIMITED' });
    return;
  }
  if (!pluginHostCapabilityGranted(current.value.manifest, request.capability)) {
    respond({ ok: false, code: 'PLUGIN_CAPABILITY_DENIED' });
    return;
  }
  const argsError = validatePluginRpcArgs(request.capability, request.args);
  if (argsError) {
    respond({ ok: false, code: argsError });
    return;
  }

  try {
    if (request.capability === 'host.theme.read') {
      respond({ ok: true, value: { theme: theme.value, language: props.language, tokens: collectThemeTokens() } });
      return;
    }
    if (request.capability === 'host.window.control') {
      respond({ ok: true, value: { accepted: true } });
      const action = request.args.action;
      if (action === 'minimize') minimize();
      else if (action === 'maximize') toggleMaximize();
      else if (action === 'close') close();
      return;
    }
    if (!props.onHostInvoke) {
      respond({ ok: false, code: 'PLUGIN_HOST_HANDLER_UNAVAILABLE' });
      return;
    }
    const value = await props.onHostInvoke(request.capability, request.args);
    respond({ ok: true, value: value ?? { accepted: true } });
  } catch (error) {
    respond({ ok: false, code: error instanceof Error && /^[A-Z0-9_]{3,80}$/.test(error.message) ? error.message : 'PLUGIN_HOST_ACTION_FAILED' });
  }
}
function appearance() { if (current.value && opening) void opening.client.appearance(current.value.id, theme.value, props.language).catch(() => undefined); }
function isNarrowViewport() { return matchMedia('(max-width: 600px)').matches; }
function titlebarReachHeight() {
  const height = titlebarElement.value?.getBoundingClientRect().height;
  return height && Number.isFinite(height) && height > 0 ? height : 62;
}
function fitWindow() {
  if (docked.value || !visible.value || maximized.value || !windowElement.value || isNarrowViewport()) return;
  const box = windowElement.value.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return;
  const next = hasCustomPosition
    ? clampDraggedPluginWindowPosition(box.left, box.top, { width: box.width, height: box.height }, { width: innerWidth, height: innerHeight }, { titlebarHeight: titlebarReachHeight() })
    : clampInitialPluginWindowPosition(box, { width: innerWidth, height: innerHeight });
  position.value = { left: `${next.left}px`, top: `${next.top}px`, transform: 'none' };
}
function toggleMaximize() { if (docked.value) return; endDrag(); maximized.value = !maximized.value; if (!maximized.value) void nextTick(fitWindow); }
function startDrag(event: PointerEvent) {
  if (docked.value || event.button !== 0 || maximized.value || isNarrowViewport() || (event.target as HTMLElement).closest('button')) return;
  const box = windowElement.value?.getBoundingClientRect(); if (!box) return;
  event.preventDefault(); const handle = event.currentTarget as HTMLElement;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: box.left, top: box.top, handle, moved: false }; dragging.value = true;
  try { handle.setPointerCapture(event.pointerId); } catch {}
}
function moveDrag(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId) return;
  const target = windowElement.value; if (!target) return;
  if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 3 && !drag.moved) return;
  drag.moved = true; hasCustomPosition = true; const box = target.getBoundingClientRect();
  const next = clampDraggedPluginWindowPosition(
    drag.left + event.clientX - drag.x,
    drag.top + event.clientY - drag.y,
    { width: box.width, height: box.height },
    { width: innerWidth, height: innerHeight },
    { titlebarHeight: titlebarReachHeight() },
  );
  position.value = { left: `${next.left}px`, top: `${next.top}px`, transform: 'none' };
}
function endDrag() {
  const old = drag; drag = undefined; dragging.value = false;
  try { if (old?.handle.hasPointerCapture(old.id)) old.handle.releasePointerCapture(old.id); } catch {}
}
watch([windowElement, docked], ([element, embedded]) => {
  resizeObserver?.disconnect();
  if (!element || embedded) return;
  resizeObserver = new ResizeObserver(fitWindow);
  resizeObserver.observe(element);
});
watch(() => [props.sessionToken, props.gatewayUrl, props.connected] as const, () => {
  resetSession();
  if (props.connected && thirdPartyAllowed.value) void refresh();
});
watch(thirdPartyAllowed, allowed => {
  if (!allowed) resetSession();
  else if (props.connected) void refresh();
}, { flush: 'sync' });
watch(() => props.language, appearance); watch(theme, appearance); watch(theme, publishThemeTokens);
// Trusted recovery entry (host chrome / skin menu) keeps the application
// library reachable when a skin hides the toolbar launcher.
watch(pluginLibraryRequests, () => {
  if (!thirdPartyAllowed.value || !props.connected || !props.sessionToken) return;
  if (props.presentation !== 'dialog' && isHostPartVisuallyReachable('host.plugins.launcher')) openDrawer();
  else openLibraryDialog();
});
watch([toolbar, () => props.toolbarTarget], ([element, target]) => {
  fallbackAvoidance?.dispose();
  fallbackAvoidance = undefined;
  fallbackPosition.value = 'bottom-right';
  if (!element || target) return;
  fallbackAvoidance = bindFloatingAvoidance({
    element,
    isSelf: node => element.contains(node),
    // Same numbers as .ws-plugin-toolbar-fallback in plugin-overlay.css.
    margins: insets => ({ top: 16 + insets.top, right: 16, bottom: 16 + insets.bottom, left: 16 }),
    defaultPosition: 'bottom-right',
    apply: next => { fallbackPosition.value = next; },
    // Sticky :hover after a tap on touch screens must not pause avoidance.
    paused: () => drawerOpen.value
      || (matchMedia('(hover: hover)').matches && element.matches(':hover'))
      || element.contains(document.activeElement),
  });
}, { flush: 'post' });
onBeforeUnmount(() => { fallbackAvoidance?.dispose(); fallbackAvoidance = undefined; });
onMounted(() => {
  document.addEventListener('pointerdown', closeDrawerOutside, true);
  window.addEventListener('resize', fitDrawer);
  detectTheme(); window.addEventListener('message', message); window.addEventListener('resize', fitWindow); window.addEventListener('pointermove', moveDrag); window.addEventListener('pointerup', endDrag); window.addEventListener('pointercancel', endDrag); window.addEventListener('blur', endDrag);
  if (props.connected && thirdPartyAllowed.value) void refresh();
  observer = new MutationObserver(detectTheme); observer.observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: ['data-ws-skin', 'data-ws-host-skin', 'data-theme'] });
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', closeDrawerOutside, true);
  window.removeEventListener('resize', fitDrawer);
});
onBeforeUnmount(() => { stop(); endDrag(); observer?.disconnect(); resizeObserver?.disconnect(); window.removeEventListener('message', message); window.removeEventListener('resize', fitWindow); window.removeEventListener('pointermove', moveDrag); window.removeEventListener('pointerup', endDrag); window.removeEventListener('pointercancel', endDrag); window.removeEventListener('blur', endDrag); });
</script>
<style src="../styles/plugin-overlay.css"></style>

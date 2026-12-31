<template>
  <div v-if="open && isMobileViewport" class="ws-popover-backdrop" @click="emit('close')"></div>
  <div
    v-if="open"
    ref="popoverEl"
    class="ws-popover ws-pin-popover"
    :class="{ 'is-sheet': isMobileViewport }"
    :data-placement="placement"
    :style="popoverStyle"
    role="dialog"
    :aria-label="t('managePinnedApps')"
    @click.stop
    @keydown.esc.stop.prevent="emit('close')"
  >
    <div class="ws-popover-heading">
      <strong>{{ t("pinnedApps") }}</strong>
      <button
        type="button"
        class="ws-menu-close"
        :aria-label="t('close')"
        @click="emit('close')"
      ><Icon name="close" :size="14" /></button>
    </div>
    <label
      v-for="app in apps"
      :key="app.id"
      class="ws-pin-choice"
    >
      <PluginAppIcon class="ws-pin-app-icon" :name="app.name" :src="app.iconDataUrl" />
      <span>{{ app.name }}</span>
      <input
        class="ws-pin-switch"
        type="checkbox"
        :checked="isPinned(app)"
        :aria-label="`${t('pinnedApps')}: ${app.name}`"
        @change="emit('togglePin', app.id, ($event.target as HTMLInputElement).checked)"
      />
    </label>
    <div class="ws-menu-separator" role="separator"></div>
    <button
      type="button"
      class="ws-popover-action-row"
      @click="emit('openLibrary')"
    >
      <Icon name="grid" :size="15" />
      <span>{{ t("openPluginLibrary") }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, shallowRef, watch, type CSSProperties } from "vue";
import Icon from "../Icon.vue";
import PluginAppIcon from "./PluginAppIcon.vue";
import type { RailPluginOption } from "../../services/rail-layout.js";

const props = defineProps<{
  open: boolean;
  anchor: HTMLElement | null;
  boundary: HTMLElement | null;
  apps: readonly RailPluginOption[];
  isPinned: (app: RailPluginOption) => boolean;
  isMobileViewport: boolean;
  t: (key: string) => string;
}>();

const emit = defineEmits<{
  close: [];
  togglePin: [id: string, pinned: boolean];
  openLibrary: [];
}>();

const popoverEl = ref<HTMLElement | null>(null);
const placement = ref<"below" | "above">("below");
const popoverStyle = shallowRef<CSSProperties>({});

function updatePosition(): void {
  const el = popoverEl.value;
  const trigger = props.anchor;
  const frame = props.boundary;
  if (!props.open || !el || !trigger || !frame || props.isMobileViewport) {
    popoverStyle.value = {};
    return;
  }
  const scale = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-scale")) || 1;
  const frameRect = frame.getBoundingClientRect();
  const triggerRect = trigger.getBoundingClientRect();
  const width = el.getBoundingClientRect().width || 254;
  const height = el.getBoundingClientRect().height || 140;
  const margin = 8 * scale;
  const gap = 11 * scale;
  const cardRight = trigger.closest(".ws-screen-share, .ws-add-pin")?.getBoundingClientRect().right ?? triggerRect.right;
  const preferredLeft = cardRight - width;
  const clampedLeft = Math.max(frameRect.left + margin, Math.min(frameRect.right - width - margin, preferredLeft));
  const fitsBelow = triggerRect.bottom + gap + height <= frameRect.bottom - margin;
  const moreRoomBelow = frameRect.bottom - triggerRect.bottom >= triggerRect.top - frameRect.top;
  const below = fitsBelow || moreRoomBelow;
  placement.value = below ? "below" : "above";
  const preferredTop = below ? triggerRect.bottom + gap : triggerRect.top - gap - height;
  const clampedTop = Math.max(frameRect.top + margin, Math.min(frameRect.bottom - height - margin, preferredTop));
  const triggerCenter = triggerRect.left + triggerRect.width / 2;
  const arrowX = Math.max(12, Math.min(width - 12, (triggerCenter - clampedLeft) / scale));
  popoverStyle.value = {
    left: `${(clampedLeft - frameRect.left) / scale}px`,
    top: `${(clampedTop - frameRect.top) / scale}px`,
    right: "auto",
    "--arrow-x": `${arrowX}px`,
  };
}

function onOutsidePointerDown(event: PointerEvent): void {
  if (!props.open) return;
  const target = event.target as Node | null;
  if (target && (popoverEl.value?.contains(target) || props.anchor?.contains(target))) return;
  emit("close");
}

function onDocumentKeyDown(event: KeyboardEvent): void {
  if (event.defaultPrevented || !props.open || event.key !== "Escape") return;
  event.preventDefault();
  emit("close");
  props.anchor?.focus({ preventScroll: true });
}

watch([() => props.open, () => props.anchor, () => props.apps.length, () => props.isMobileViewport], () => {
  if (props.open) void nextTick(updatePosition);
}, { flush: "post" });

onMounted(() => {
  document.addEventListener("pointerdown", onOutsidePointerDown);
  document.addEventListener("keydown", onDocumentKeyDown);
  window.addEventListener("resize", updatePosition);
  window.addEventListener("scroll", updatePosition, true);
});

onUnmounted(() => {
  document.removeEventListener("pointerdown", onOutsidePointerDown);
  document.removeEventListener("keydown", onDocumentKeyDown);
  window.removeEventListener("resize", updatePosition);
  window.removeEventListener("scroll", updatePosition, true);
});
</script>

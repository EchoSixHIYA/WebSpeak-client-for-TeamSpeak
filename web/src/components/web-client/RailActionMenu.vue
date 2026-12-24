<template>
  <Teleport to="body">
    <div
      v-if="open && sheet"
      class="rail-action-menu-backdrop"
      data-ws-part="voice.rail-context-menu.backdrop"
      @click="requestClose"
      @contextmenu.prevent
    ></div>
    <div
      v-if="open"
      ref="menuElement"
      :class="['rail-action-menu', { 'is-sheet': sheet, ready: menuReady }]"
      :style="sheet ? undefined : menuStyle"
      role="menu"
      :aria-label="title"
      data-ws-part="voice.rail-context-menu"
      @keydown="onKeyDown"
      @contextmenu.prevent
    >
      <header class="rail-action-menu-header" data-ws-part="voice.rail-context-menu.header">
        <strong>{{ title }}</strong>
        <small v-if="subtitle">{{ subtitle }}</small>
      </header>
      <div class="rail-action-menu-items">
        <button
          v-for="item in items"
          :key="item.id"
          type="button"
          role="menuitem"
          class="rail-action-menu-item"
          :class="{ danger: item.danger }"
          :disabled="item.disabled"
          data-ws-part="voice.rail-context-menu.item"
          :data-ws-action="item.id"
          @click="choose(item)"
        >
          <Icon v-if="item.icon" :name="item.icon" :size="16" />
          <span>{{ item.label }}</span>
        </button>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from "vue";
import Icon from "../Icon.vue";

export interface RailActionMenuItem {
  id: string;
  label: string;
  icon?: string;
  disabled?: boolean;
  danger?: boolean;
}

const props = withDefaults(defineProps<{
  open: boolean;
  title: string;
  subtitle?: string;
  items: RailActionMenuItem[];
  x: number;
  y: number;
  sheet?: boolean;
  closeLabel?: string;
}>(), { sheet: false, closeLabel: "Close" });

const emit = defineEmits<{ select: [id: string]; close: [] }>();

const menuElement = ref<HTMLElement | null>(null);
const menuStyle = ref<Record<string, string>>({});
const menuReady = ref(false);
let previousFocus: HTMLElement | null = null;
let skipRestore = false;

function requestClose(): void {
  emit("close");
}

function focusableItems(): HTMLButtonElement[] {
  return Array.from(menuElement.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
}

function focusFirst(): void {
  (focusableItems()[0] ?? menuElement.value)?.focus({ preventScroll: true });
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    requestClose();
    return;
  }
  if (event.key === "Tab") {
    const items = focusableItems();
    if (!items.length) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const delta = event.shiftKey ? -1 : 1;
    items[(index + delta + items.length) % items.length]?.focus();
    return;
  }
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
  const items = focusableItems();
  if (!items.length) return;
  event.preventDefault();
  const current = items.indexOf(document.activeElement as HTMLButtonElement);
  if (event.key === "Home") items[0]?.focus();
  else if (event.key === "End") items.at(-1)?.focus();
  else items[(current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
}

function choose(item: RailActionMenuItem): void {
  if (item.disabled) return;
  skipRestore = true;
  emit("select", item.id);
  emit("close");
}

async function positionMenu(): Promise<void> {
  if (!props.open) return;
  menuReady.value = false;
  if (props.sheet) {
    await nextTick();
    menuReady.value = true;
    focusFirst();
    return;
  }
  menuStyle.value = { left: `${props.x}px`, top: `${props.y}px` };
  await nextTick();
  const element = menuElement.value;
  if (!element) return;
  const rect = element.getBoundingClientRect();
  const margin = 8;
  const left = Math.min(Math.max(margin, props.x), Math.max(margin, innerWidth - rect.width - margin));
  const top = Math.min(Math.max(margin, props.y), Math.max(margin, innerHeight - rect.height - margin));
  menuStyle.value = { left: `${left}px`, top: `${top}px` };
  menuReady.value = true;
  focusFirst();
}

function onOutsidePointerDown(event: PointerEvent): void {
  if (!props.open) return;
  if (menuElement.value?.contains(event.target as Node)) return;
  requestClose();
}

function onViewportChange(event?: Event): void {
  if (!props.open) return;
  if (event?.type === "scroll" && event.target instanceof Node && menuElement.value?.contains(event.target)) return;
  requestClose();
}

function attachListeners(): void {
  window.addEventListener("pointerdown", onOutsidePointerDown, true);
  window.addEventListener("resize", onViewportChange);
  window.addEventListener("scroll", onViewportChange, true);
}

function detachListeners(): void {
  window.removeEventListener("pointerdown", onOutsidePointerDown, true);
  window.removeEventListener("resize", onViewportChange);
  window.removeEventListener("scroll", onViewportChange, true);
}

watch(() => props.open, (open) => {
  if (open) {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    skipRestore = false;
    attachListeners();
    void positionMenu();
  } else {
    detachListeners();
    menuReady.value = false;
    if (!skipRestore) {
      const target = previousFocus?.isConnected ? previousFocus : null;
      previousFocus = null;
      target?.focus({ preventScroll: true });
    }
  }
}, { immediate: true });

watch(() => [props.x, props.y, props.sheet] as const, () => {
  if (props.open) void positionMenu();
});

onBeforeUnmount(() => {
  detachListeners();
});
</script>
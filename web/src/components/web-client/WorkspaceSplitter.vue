<template>
  <div class="workspace-splitter" :class="`workspace-splitter-${side}`" :data-dragging="active ? 'true' : 'false'"
    :data-ws-side="side" role="separator" tabindex="0" aria-orientation="vertical"
    :aria-label="label" :title="label" :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="value"
    @pointerdown.stop.prevent="start" @pointermove="move" @pointerup="finish" @pointercancel="finish"
    @lostpointercapture="finish" @keydown="keyResize" @dblclick.stop.prevent="emit('reset')" @click.stop />
</template>
<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";
import type { WorkspaceSide } from "../../composables/useWorkspacePanelWidths.js";
const props = defineProps<{ side: WorkspaceSide; value: number; min: number; max: number; label: string }>();
const emit = defineEmits<{ resize: [request: number, origin: number]; dragging: [active: boolean]; change: []; reset: [] }>();
const active = ref(false);
let drag: { pointer: number; x: number; origin: number; scale: number; element: HTMLElement } | null = null;
// The chat dock sits on the right, so dragging left widens it.
function direction() { return -1; }
function request(origin: number, delta: number) {
  return origin + delta * direction();
}
function start(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || drag) return;
  const element = event.currentTarget as HTMLElement;
  const shell = element.closest<HTMLElement>(".app-shell");
  const visualWidth = shell?.getBoundingClientRect().width ?? 0;
  drag = { pointer: event.pointerId, x: event.clientX, origin: props.value, scale: visualWidth && shell ? shell.clientWidth / visualWidth : 1, element };
  element.focus({ preventScroll: true });
  try { element.setPointerCapture(event.pointerId); } catch { drag = null; return; }
  active.value = true;
  emit("dragging", true);
}
function move(event: PointerEvent) {
  if (drag?.pointer !== event.pointerId) return;
  emit("resize", request(drag.origin, (event.clientX - drag.x) * drag.scale), drag.origin);
}
function finish(event?: PointerEvent) {
  if (!drag || (event && drag.pointer !== event.pointerId)) return;
  const previous = drag;
  drag = null;
  active.value = false;
  if (previous.element.hasPointerCapture(previous.pointer)) previous.element.releasePointerCapture(previous.pointer);
  emit("dragging", false);
  emit("change");
}
function keyResize(event: KeyboardEvent) {
  const step = event.shiftKey ? 32 : 10;
  const next = event.key === "Home" ? props.min : event.key === "End" ? props.max
    : event.key === "ArrowLeft" ? request(props.value, -step)
    : event.key === "ArrowRight" ? request(props.value, step) : null;
  if (next === null) return;
  event.preventDefault();
  emit("resize", next, props.value);
  emit("change");
}
onBeforeUnmount(() => finish());
</script>

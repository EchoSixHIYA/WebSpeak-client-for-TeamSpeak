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
const emit = defineEmits<{ resize: [width: number]; dragging: [active: boolean]; change: []; reset: [] }>();
const active = ref(false);
let drag: { pointer: number; x: number; width: number; scale: number; element: HTMLElement } | null = null;
function direction() { return props.side === "channels" ? 1 : -1; }
function start(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || drag) return;
  const element = event.currentTarget as HTMLElement;
  const shell = element.closest<HTMLElement>(".app-shell");
  const visualWidth = shell?.getBoundingClientRect().width ?? 0;
  drag = { pointer: event.pointerId, x: event.clientX, width: props.value, scale: visualWidth && shell ? shell.clientWidth / visualWidth : 1, element };
  element.focus({ preventScroll: true });
  try { element.setPointerCapture(event.pointerId); } catch { drag = null; return; }
  active.value = true;
  emit("dragging", true);
}
function move(event: PointerEvent) {
  if (drag?.pointer !== event.pointerId) return;
  emit("resize", drag.width + (event.clientX - drag.x) * drag.scale * direction());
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
    : event.key === "ArrowLeft" ? props.value - step * direction()
    : event.key === "ArrowRight" ? props.value + step * direction() : null;
  if (next === null) return;
  event.preventDefault();
  emit("resize", next);
  emit("change");
}
onBeforeUnmount(() => finish());
</script>

import { onScopeDispose, ref, type Ref } from "vue";

export interface RailMenuPoint {
  clientX: number;
  clientY: number;
}

interface UseRailSortableOptions {
  container: Ref<HTMLElement | null>;
  itemSelector: string;
  idAttribute?: string;
  handleSelector?: string;
  onReorder: (orderedIds: string[]) => void;
  onContext?: (id: string, point: RailMenuPoint) => void;
}

const DRAG_THRESHOLD = 6;
const LONG_PRESS_DELAY = 480;

/**
 * Pointer-based ordering for the narrow desktop rail: mouse drag reorders,
 * touch/pen long-press opens the in-app action sheet, and a plain click passes
 * through unchanged. Scroll containers keep native touch scrolling because
 * non-mouse pointers only cancel the long-press timer instead of dragging.
 */
export function useRailSortable({ container, itemSelector, idAttribute = "data-rail-drag-id", handleSelector, onReorder, onContext }: UseRailSortableOptions) {
  const previewIds = ref<string[] | null>(null);
  const draggingId = ref<string | null>(null);
  let session: PointerSession | null = null;
  let blockClicks = false;
  let removeClickBlocker: (() => void) | null = null;

  interface PointerSession {
    pointerId: number;
    id: string;
    pointerType: string;
    startX: number;
    startY: number;
    clientX: number;
    clientY: number;
    moved: boolean;
    longPressed: boolean;
    timer?: ReturnType<typeof setTimeout>;
    initialIds?: string[];
    others?: string[];
    centers?: Map<string, number>;
    captured?: boolean;
    captureTarget?: HTMLElement;
  }

  function blockCaptureClick(event: MouseEvent): void {
    if (!blockClicks) return;
    event.preventDefault();
    event.stopPropagation();
    blockClicks = false;
  }

  function addClickBlocker(): void {
    if (removeClickBlocker) return;
    window.addEventListener("click", blockCaptureClick, true);
    removeClickBlocker = () => {
      window.removeEventListener("click", blockCaptureClick, true);
      removeClickBlocker = null;
      blockClicks = false;
    };
  }

  function onPointerDown(event: PointerEvent): void {
    if (session) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    const item = target?.closest<HTMLElement>(itemSelector);
    const root = container.value;
    if (!target || !item || !root?.contains(item)) return;
    if (handleSelector && !target.closest(handleSelector)) return;
    if (target.closest("[data-rail-no-drag]")) return;
    const id = item.getAttribute(idAttribute);
    if (!id) return;
    session = {
      pointerId: event.pointerId,
      id,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      clientX: event.clientX,
      clientY: event.clientY,
      moved: false,
      longPressed: false,
    };
    addClickBlocker();
    if (session.pointerType !== "mouse" && onContext) {
      const active = session;
      active.timer = setTimeout(() => {
        if (session !== active || active.moved) return;
        active.longPressed = true;
        blockClicks = true;
        onContext(active.id, { clientX: active.clientX, clientY: active.clientY });
      }, LONG_PRESS_DELAY);
    }
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("keydown", onKeyDown);
  }

  function onPointerMove(event: PointerEvent): void {
    const active = session;
    if (!active || event.pointerId !== active.pointerId) return;
    active.clientX = event.clientX;
    active.clientY = event.clientY;
    const distance = Math.hypot(event.clientX - active.startX, event.clientY - active.startY);
    if (distance >= DRAG_THRESHOLD) {
      active.moved = true;
      if (active.timer) {
        clearTimeout(active.timer);
        active.timer = undefined;
      }
    }
    if (active.pointerType !== "mouse") return;
    if (!active.moved) return;
    event.preventDefault();
    if (!draggingId.value) {
      if (!beginDrag(active)) return;
      blockClicks = true;
    }
    const proposed = proposedOrder(active, event.clientY);
    if (proposed && !sameOrder(proposed, previewIds.value)) previewIds.value = proposed;
  }

  function beginDrag(active: PointerSession): boolean {
    const root = container.value;
    if (!root) return false;
    const elements = Array.from(root.querySelectorAll<HTMLElement>(itemSelector));
    const initialIds = elements.map((element) => element.getAttribute(idAttribute)).filter((id): id is string => Boolean(id));
    if (!initialIds.includes(active.id) || initialIds.length < 2) return false;
    const others = initialIds.filter((id) => id !== active.id);
    const centers = new Map<string, number>();
    for (const element of elements) {
      const id = element.getAttribute(idAttribute);
      if (!id) continue;
      const box = element.getBoundingClientRect();
      centers.set(id, box.top + box.height / 2);
    }
    active.initialIds = initialIds;
    active.others = others;
    active.centers = centers;
    if (typeof root.setPointerCapture === "function") {
      try {
        root.setPointerCapture(active.pointerId);
        active.captured = true;
        active.captureTarget = root;
      } catch { /* Pointer capture is best-effort; window listeners still drive the drag. */ }
    }
    draggingId.value = active.id;
    previewIds.value = initialIds;
    return true;
  }

  function proposedOrder(active: PointerSession, clientY: number): string[] | null {
    if (!active.others || !active.centers) return null;
    let slot = 0;
    for (const id of active.others) {
      const center = active.centers.get(id);
      if (center !== undefined && center < clientY) slot += 1;
    }
    const next = [...active.others];
    next.splice(slot, 0, active.id);
    return next;
  }

  function onPointerUp(event: PointerEvent): void {
    const active = session;
    if (!active || event.pointerId !== active.pointerId) return;
    active.clientX = event.clientX;
    active.clientY = event.clientY;
    const final = previewIds.value ? [...previewIds.value] : null;
    const initial = active.initialIds;
    const shouldCommit = Boolean(final && initial && active.moved && !sameOrder(final, initial));
    cleanupSession(true);
    if (final) previewIds.value = null;
    draggingId.value = null;
    if (shouldCommit && final) onReorder(final);
  }

  function onPointerCancel(event: PointerEvent): void {
    if (!session || event.pointerId !== session.pointerId) return;
    cleanupSession(false);
  }

  function onWindowBlur(): void {
    cleanupSession(false);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || !previewIds.value) return;
    event.preventDefault();
    cleanupSession(false);
  }

  function cleanupSession(keepClickBlocker: boolean): void {
    const active = session;
    if (active?.timer) clearTimeout(active.timer);
    session = null;
    previewIds.value = null;
    draggingId.value = null;
    if (typeof window === "undefined") {
      removeClickBlocker = null;
      blockClicks = false;
      return;
    }
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerCancel);
    window.removeEventListener("blur", onWindowBlur);
    window.removeEventListener("keydown", onKeyDown);
    if (active?.captured && active.captureTarget && typeof active.captureTarget.hasPointerCapture === "function"
      && active.captureTarget.hasPointerCapture(active.pointerId)) {
      try { active.captureTarget.releasePointerCapture(active.pointerId); } catch { /* Element may already be detached. */ }
    }
    if (keepClickBlocker && (active?.moved || active?.longPressed)) {
      // A click follows pointerup on the same task; keep the blocker long enough to swallow it.
      setTimeout(() => removeClickBlocker?.(), 80);
    } else {
      removeClickBlocker?.();
    }
  }

  function applyPreview<T>(items: readonly T[], idOf?: (item: T) => string): T[] {
    const order = previewIds.value;
    if (!order) return [...items];
    const getId = idOf ?? ((item: T) => (item as { id?: string } | null)?.id ?? "");
    const byId = new Map(items.map((item) => [getId(item), item]));
    const ordered: T[] = [];
    const seen = new Set<string>();
    for (const id of order) {
      const item = byId.get(id);
      if (!item || seen.has(id)) continue;
      ordered.push(item);
      seen.add(id);
    }
    for (const item of items) if (!seen.has(getId(item))) ordered.push(item);
    return ordered;
  }

  onScopeDispose(() => cleanupSession(false));
  return { previewIds, draggingId, applyPreview, onPointerDown };
}

function sameOrder(left: readonly string[], right: readonly string[] | null): boolean {
  if (!right || left.length !== right.length) return false;
  return left.every((id, index) => id === right[index]);
}

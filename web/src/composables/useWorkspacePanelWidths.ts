import { computed, nextTick, ref, watch, type Ref } from "vue";

export type WorkspaceSide = "chat";
export interface WorkspaceChatState {
  preferred: { chat?: number };
  collapsed: boolean;
  stacked: boolean;
  // Remember the effective layout at the last adjusted viewport so the panel
  // stays still during a resize, even when its preference is constrained.
  applied?: { width: number; chat: number };
}
export const WORKSPACE_WIDTHS_KEY = "webspeak:workspace-panel-widths";
const RAIL_WIDTH = 64;
export const CHAT_MIN = 240;
export const CHAT_MAX = 560;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// The channel tree keeps its original responsive width and is not adjustable.
export function channelTreeWidth(width: number): number {
  return Math.round(clamp(width * .20, 220, 292));
}
export function workspaceWidth(width: number): number {
  return Math.max(0, width - RAIL_WIDTH - channelTreeWidth(width));
}
export function defaultChatWidth(width: number): number {
  return Math.round(clamp(width * .26, 286, 420));
}
// The side dock may take at most half of the workspace; pulling wider stacks chat below the stage.
export function chatWidthLimit(width: number): number {
  return clamp(Math.floor(workspaceWidth(width) / 2), CHAT_MIN, CHAT_MAX);
}
export function fitChatWidth(width: number, preferred?: number): number {
  return Math.round(clamp(preferred ?? defaultChatWidth(width), CHAT_MIN, chatWidthLimit(width)));
}
export function resolveChatWidth(width: number, state: WorkspaceChatState): number {
  return state.applied?.width === width ? state.applied.chat : fitChatWidth(width, state.preferred.chat);
}
export function resizeChat(width: number, state: WorkspaceChatState, requested: number, origin: number): WorkspaceChatState {
  if (!Number.isFinite(requested) || !Number.isFinite(origin) || state.stacked) return state;
  if (requested < CHAT_MIN) return state.collapsed ? state : { ...state, collapsed: true };
  const limit = chatWidthLimit(width);
  if (requested > limit) return { ...state, collapsed: false, stacked: true };
  const current = resolveChatWidth(width, state);
  const chat = Math.round(clamp(requested, CHAT_MIN, limit));
  if (!state.collapsed && !state.stacked && chat === current) return state;
  return { preferred: { ...state.preferred, chat }, collapsed: false, stacked: false, applied: { width, chat } };
}
export function setChatCollapsed(state: WorkspaceChatState, collapsed: boolean): WorkspaceChatState {
  return state.collapsed === collapsed ? state : { ...state, collapsed };
}
export function setChatStacked(state: WorkspaceChatState, stacked: boolean): WorkspaceChatState {
  if (stacked) return state.stacked && !state.collapsed ? state : { ...state, stacked: true, collapsed: false };
  return !state.stacked && !state.collapsed ? state : { ...state, stacked: false, collapsed: false };
}
export function defaultWorkspaceChatState(): WorkspaceChatState {
  return { preferred: {}, collapsed: false, stacked: true };
}
export function parseWorkspaceChatState(raw: unknown): WorkspaceChatState {
  if (!raw || typeof raw !== "object") return defaultWorkspaceChatState();
  const candidate = raw as { chat?: unknown; collapsed?: unknown; stacked?: unknown; applied?: { width?: unknown; chat?: unknown; widths?: { chat?: unknown } } };
  const state: WorkspaceChatState = { preferred: {}, collapsed: candidate.collapsed === true, stacked: candidate.stacked === true };
  if (candidate.chat !== undefined) {
    if (typeof candidate.chat !== "number" || !Number.isFinite(candidate.chat)) return defaultWorkspaceChatState();
    state.preferred.chat = Math.round(clamp(candidate.chat, CHAT_MIN, CHAT_MAX));
  }
  const applied = candidate.applied;
  const appliedWidth = applied?.width;
  const appliedChat = applied?.chat ?? applied?.widths?.chat;
  if (state.preferred.chat !== undefined && typeof appliedWidth === "number" && Number.isSafeInteger(appliedWidth) && appliedWidth > 0 &&
    typeof appliedChat === "number" && Number.isFinite(appliedChat)) {
    const chat = Math.round(appliedChat);
    if (chat >= CHAT_MIN && chat <= chatWidthLimit(appliedWidth)) state.applied = { width: appliedWidth, chat };
  }
  return state;
}
export function serializeWorkspaceChatState(state: WorkspaceChatState): string {
  // A dock chosen explicitly has no width until the first resize.
  const payload: { chat?: number; collapsed?: boolean; stacked: boolean; applied?: WorkspaceChatState["applied"] } = { stacked: state.stacked };
  if (state.preferred.chat !== undefined) payload.chat = state.preferred.chat;
  if (state.collapsed) payload.collapsed = true;
  if (state.applied) payload.applied = { width: state.applied.width, chat: state.applied.chat };
  return JSON.stringify(payload);
}
type WorkspaceLayoutMode = "dock" | "stacked" | "collapsed";
interface ViewTransitionHandle { finished: Promise<void>; skipTransition?: () => void }
type ViewTransitionDocument = Document & { startViewTransition?: (callback: () => Promise<void> | void) => ViewTransitionHandle };
export function workspaceLayoutMode(state: WorkspaceChatState): WorkspaceLayoutMode {
  return state.collapsed ? "collapsed" : state.stacked ? "stacked" : "dock";
}
function viewTransitionDocument(): ViewTransitionDocument | null {
  if (typeof document === "undefined") return null;
  const doc = document as ViewTransitionDocument;
  return typeof doc.startViewTransition === "function" ? doc : null;
}
function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
function elementCenter(element: Element | null): { x: number; y: number } | null {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0 ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
}
function clearViewTransitionState(): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  delete root.dataset.wsVt;
  root.style.removeProperty("--ws-chat-collapse-x");
  root.style.removeProperty("--ws-chat-collapse-y");
}
export function useWorkspacePanelWidths(shell: Readonly<Ref<HTMLElement | null>>, enabled: Readonly<Ref<boolean>>) {
  const width = ref(typeof window !== "undefined" ? window.innerWidth : 981);
  const state = ref<WorkspaceChatState>(defaultWorkspaceChatState());
  try { state.value = parseWorkspaceChatState(JSON.parse(localStorage.getItem(WORKSPACE_WIDTHS_KEY) ?? "null")); } catch { /* optional storage */ }
  // `latest` tracks the requested layout synchronously so persistence and queued
  // input stay correct while view transitions defer the rendered state update.
  let latest = state.value;
  let queued: WorkspaceChatState | null = null;
  let activeTransition: ViewTransitionHandle | null = null;
  let generation = 0;
  const chatWidth = computed(() => resolveChatWidth(width.value, state.value));
  const collapsed = computed(() => state.value.collapsed);
  const stacked = computed(() => state.value.stacked);
  const max = computed(() => chatWidthLimit(width.value));
  const dragging = ref(false);
  // Keep the pre-drag preference if the gesture ends in collapse or stacking.
  let dragStart: WorkspaceChatState | null = null;
  watch(dragging, active => { dragStart = active ? latest : null; }, { flush: "sync" });
  watch([shell, enabled], ([element, active], _, cleanup) => {
    if (!element || !active) { dragging.value = false; return; }
    const measure = () => { if (element.clientWidth > 0) width.value = element.clientWidth; };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    cleanup(() => observer.disconnect());
  }, { flush: "post" });
  function setCollapseOffset(panel: Element | null, anchor: { x: number; y: number } | null): void {
    if (typeof document === "undefined") return;
    const center = elementCenter(panel);
    if (!center || !anchor) return;
    const root = document.documentElement;
    root.style.setProperty("--ws-chat-collapse-x", `${Math.round(anchor.x - center.x)}px`);
    root.style.setProperty("--ws-chat-collapse-y", `${Math.round(anchor.y - center.y)}px`);
  }
  function animateFallbackCollapse(previousMode: WorkspaceLayoutMode, nextMode: WorkspaceLayoutMode, next: WorkspaceChatState): boolean {
    if (typeof document === "undefined" || typeof Element === "undefined") return false;
    if ((previousMode === "collapsed") === (nextMode === "collapsed")) return false;
    if (nextMode === "collapsed") {
      const panel = document.querySelector<HTMLElement>(".chat-panel");
      const anchor = elementCenter(document.querySelector(".workspace-actions .header-action"));
      const center = elementCenter(panel);
      if (!panel || !anchor || !center || typeof panel.animate !== "function") return false;
      const run = ++generation;
      queued = next;
      panel.style.pointerEvents = "none";
      const animation = panel.animate([
        { opacity: 1, transform: "translate(0px, 0px) scale(1)" },
        { opacity: 0, transform: `translate(${anchor.x - center.x}px, ${anchor.y - center.y}px) scale(0.12)` },
      ], { duration: 220, easing: "cubic-bezier(0.2, 0, 0, 1)", fill: "forwards" });
      const finish = () => {
        panel.style.pointerEvents = "";
        animation.cancel();
        if (run !== generation) return;
        const target = queued ?? next;
        queued = null;
        state.value = target;
      };
      animation.finished.then(finish, finish);
      return true;
    }
    const anchor = elementCenter(document.querySelector('.workspace-actions [data-ws-part="voice.chat.expand"]'));
    state.value = next;
    void nextTick().then(() => {
      const panel = document.querySelector<HTMLElement>(".chat-panel");
      const center = elementCenter(panel);
      if (!panel || !anchor || !center || typeof panel.animate !== "function") return;
      panel.animate([
        { opacity: 0, transform: `translate(${anchor.x - center.x}px, ${anchor.y - center.y}px) scale(0.12)` },
        { opacity: 1, transform: "translate(0px, 0px) scale(1)" },
      ], { duration: 240, easing: "cubic-bezier(0.2, 0, 0, 1)" });
    });
    return true;
  }
  function apply(next: WorkspaceChatState) {
    latest = next;
    if (queued) { queued = next; return; }
    const previousMode = workspaceLayoutMode(state.value);
    const nextMode = workspaceLayoutMode(next);
    if (!enabled.value || previousMode === nextMode) {
      state.value = next;
      return;
    }
    if (prefersReducedMotion()) {
      state.value = next;
      return;
    }
    const doc = viewTransitionDocument();
    if (!doc) {
      if (!animateFallbackCollapse(previousMode, nextMode, next)) state.value = next;
      return;
    }
    const kind = nextMode === "collapsed" ? "collapse" : previousMode === "collapsed" ? "expand" : "switch";
    if (kind === "collapse") {
      setCollapseOffset(document.querySelector(".chat-panel"), elementCenter(document.querySelector(".workspace-actions .header-action")));
    }
    const expandAnchor = kind === "expand" ? elementCenter(document.querySelector('.workspace-actions [data-ws-part="voice.chat.expand"]')) : null;
    document.documentElement.dataset.wsVt = kind;
    queued = next;
    const run = ++generation;
    const transition = doc.startViewTransition!(async () => {
      const target = queued ?? next;
      queued = null;
      if (run !== generation) return;
      state.value = target;
      await nextTick();
      if (kind === "expand") setCollapseOffset(document.querySelector(".chat-panel"), expandAnchor);
    });
    activeTransition = transition;
    transition.finished.catch(() => {}).finally(() => {
      if (activeTransition !== transition) return;
      activeTransition = null;
      clearViewTransitionState();
    });
  }
  function resize(requested: number, origin: number) {
    if (!enabled.value || !Number.isFinite(requested) || !Number.isFinite(origin)) return;
    if (dragStart && (latest.collapsed || latest.stacked)) return;
    const next = resizeChat(width.value, dragStart ?? latest, requested, origin);
    if (next !== latest) apply(next);
  }
  function persist() {
    try {
      localStorage.setItem(WORKSPACE_WIDTHS_KEY, serializeWorkspaceChatState(latest));
    } catch { /* optional storage */ }
  }
  function setCollapsed(next: boolean) {
    if (!enabled.value) return;
    const updated = setChatCollapsed(latest, next);
    if (updated === latest) return;
    apply(updated);
    persist();
  }
  function setStacked(next: boolean) {
    if (!enabled.value) return;
    const updated = setChatStacked(latest, next);
    if (updated === latest) return;
    apply(updated);
    persist();
  }
  function reset() {
    if (!enabled.value) return;
    const fallback = defaultWorkspaceChatState();
    if (latest.collapsed === fallback.collapsed && latest.stacked === fallback.stacked && latest.preferred.chat === undefined && !latest.applied) return;
    apply(fallback);
    persist();
  }
  function clear() {
    generation++;
    activeTransition?.skipTransition?.();
    activeTransition = null;
    queued = null;
    clearViewTransitionState();
    state.value = defaultWorkspaceChatState();
    latest = state.value;
    try { localStorage.removeItem(WORKSPACE_WIDTHS_KEY); } catch { /* optional storage */ }
  }
  const style = computed(() => enabled.value && !collapsed.value && !stacked.value ? { "--ws-chat-width": `${chatWidth.value}px` } : undefined);
  return { width: chatWidth, collapsed, stacked, dragging, style, min: CHAT_MIN, max, resize, setCollapsed, setStacked, persist, reset, clear };
}

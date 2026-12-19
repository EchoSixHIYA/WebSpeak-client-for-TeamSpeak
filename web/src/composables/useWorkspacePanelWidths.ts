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
export function parseWorkspaceChatState(raw: unknown): WorkspaceChatState {
  const empty: WorkspaceChatState = { preferred: {}, collapsed: false, stacked: false };
  if (!raw || typeof raw !== "object") return empty;
  const candidate = raw as { chat?: unknown; collapsed?: unknown; stacked?: unknown; applied?: { width?: unknown; chat?: unknown; widths?: { chat?: unknown } } };
  const state: WorkspaceChatState = { preferred: {}, collapsed: candidate.collapsed === true, stacked: candidate.stacked === true };
  if (candidate.chat !== undefined) {
    if (typeof candidate.chat !== "number" || !Number.isFinite(candidate.chat)) return empty;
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
export function serializeWorkspaceChatState(state: WorkspaceChatState): string | null {
  const payload: { chat?: number; collapsed?: boolean; stacked?: boolean; applied?: WorkspaceChatState["applied"] } = {};
  if (state.preferred.chat !== undefined) payload.chat = state.preferred.chat;
  if (state.collapsed) payload.collapsed = true;
  if (state.stacked) payload.stacked = true;
  if (state.applied) payload.applied = { width: state.applied.width, chat: state.applied.chat };
  return Object.keys(payload).length ? JSON.stringify(payload) : null;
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
export function useWorkspacePanelWidths(shell: Readonly<Ref<HTMLElement | null>>, enabled: Readonly<Ref<boolean>>) {
  const width = ref(typeof window !== "undefined" ? window.innerWidth : 981);
  const state = ref<WorkspaceChatState>({ preferred: {}, collapsed: false, stacked: false });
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
  watch([shell, enabled], ([element, active], _, cleanup) => {
    if (!element || !active) { dragging.value = false; return; }
    const measure = () => { if (element.clientWidth > 0) width.value = element.clientWidth; };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    cleanup(() => observer.disconnect());
  }, { flush: "post" });
  function apply(next: WorkspaceChatState) {
    latest = next;
    if (queued) { queued = next; return; }
    const doc = viewTransitionDocument();
    if (!enabled.value || !doc || prefersReducedMotion() || workspaceLayoutMode(next) === workspaceLayoutMode(state.value)) {
      state.value = next;
      return;
    }
    queued = next;
    const run = ++generation;
    const transition = doc.startViewTransition!(async () => {
      const target = queued ?? next;
      queued = null;
      if (run !== generation) return;
      state.value = target;
      await nextTick();
    });
    activeTransition = transition;
    transition.finished.catch(() => {}).finally(() => { if (activeTransition === transition) activeTransition = null; });
  }
  function resize(requested: number, origin: number) {
    if (!enabled.value || !Number.isFinite(requested) || !Number.isFinite(origin)) return;
    const next = resizeChat(width.value, latest, requested, origin);
    if (next !== latest) apply(next);
  }
  function persist() {
    try {
      const serialized = serializeWorkspaceChatState(latest);
      if (serialized) localStorage.setItem(WORKSPACE_WIDTHS_KEY, serialized);
      else localStorage.removeItem(WORKSPACE_WIDTHS_KEY);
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
    if (!latest.collapsed && !latest.stacked && latest.preferred.chat === undefined && !latest.applied) return;
    apply({ preferred: {}, collapsed: false, stacked: false });
    persist();
  }
  function clear() {
    generation++;
    activeTransition?.skipTransition?.();
    activeTransition = null;
    queued = null;
    state.value = { preferred: {}, collapsed: false, stacked: false };
    latest = state.value;
    persist();
  }
  const style = computed(() => enabled.value && !collapsed.value && !stacked.value ? { "--ws-chat-width": `${chatWidth.value}px` } : undefined);
  return { width: chatWidth, collapsed, stacked, dragging, style, min: CHAT_MIN, max, resize, setCollapsed, setStacked, persist, reset, clear };
}

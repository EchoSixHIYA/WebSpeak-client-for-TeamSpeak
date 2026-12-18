import { computed, ref, watch, type Ref } from "vue";

export type WorkspaceSide = "channels" | "chat";
export interface WorkspaceWidths { channels: number; chat: number }
export type WorkspaceWidthPreferences = Partial<WorkspaceWidths>;
export interface WorkspaceWidthState {
  preferred: WorkspaceWidthPreferences;
  // Remember the effective layout at the last adjusted viewport so the other
  // column stays still during a resize, even when its preference is constrained.
  applied?: { width: number; widths: WorkspaceWidths };
}
export const WORKSPACE_WIDTHS_KEY = "webspeak:workspace-panel-widths";
const RAIL_WIDTH = 64;
const STAGE_MIN = 340;
const MIN: WorkspaceWidths = { channels: 200, chat: 240 };
const MAX: WorkspaceWidths = { channels: 480, chat: 560 };
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export function defaultWorkspaceWidths(width: number): WorkspaceWidths {
  return { channels: Math.round(clamp(width * .20, 220, 292)), chat: Math.round(clamp(width * .26, 286, 420)) };
}
export function parseWorkspaceWidths(raw: unknown): WorkspaceWidthPreferences | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as WorkspaceWidthPreferences;
  const preferred: WorkspaceWidthPreferences = {};
  for (const side of ["channels", "chat"] as const) {
    const value = candidate[side];
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    preferred[side] = Math.round(clamp(value, MIN[side], MAX[side]));
  }
  return preferred;
}
function budget(width: number) { return Math.max(MIN.channels + MIN.chat, Math.floor(width - RAIL_WIDTH - STAGE_MIN)); }
// Fit both preferences into the current viewport, without overwriting the saved sizes.
export function fitWorkspaceWidths(width: number, preferred: WorkspaceWidthPreferences): WorkspaceWidths {
  const p = { ...defaultWorkspaceWidths(width), ...parseWorkspaceWidths(preferred) };
  const available = budget(width);
  if (p.channels + p.chat <= available) return p;
  const spare = available - MIN.channels - MIN.chat;
  const extra = p.channels + p.chat - MIN.channels - MIN.chat;
  const channels = MIN.channels + Math.floor(spare * (p.channels - MIN.channels) / extra);
  return { channels, chat: available - channels };
}
export function workspaceWidthLimit(width: number, side: WorkspaceSide, current: WorkspaceWidths): number {
  const other = side === "channels" ? "chat" : "channels";
  return clamp(budget(width) - current[other], MIN[side], MAX[side]);
}
export function resizeWorkspaceWidth(width: number, side: WorkspaceSide, current: WorkspaceWidths, requested: number): WorkspaceWidths {
  return { ...current, [side]: Math.round(clamp(Number.isFinite(requested) ? requested : current[side], MIN[side], workspaceWidthLimit(width, side, current))) };
}
export function resolveWorkspaceWidths(width: number, state: WorkspaceWidthState): WorkspaceWidths {
  return state.applied?.width === width ? state.applied.widths : fitWorkspaceWidths(width, state.preferred);
}
export function updateWorkspaceWidth(width: number, state: WorkspaceWidthState, side: WorkspaceSide, requested: number | null): WorkspaceWidthState {
  const current = resolveWorkspaceWidths(width, state);
  const next = resizeWorkspaceWidth(width, side, current, requested ?? defaultWorkspaceWidths(width)[side]);
  if (requested !== null && next[side] === current[side]) return state;
  const preferred = { ...state.preferred };
  if (requested === null) delete preferred[side];
  else preferred[side] = next[side];
  if (!Object.keys(preferred).length) return { preferred };
  return { preferred, applied: { width, widths: next } };
}
export function parseWorkspaceWidthState(raw: unknown): WorkspaceWidthState {
  const preferred = parseWorkspaceWidths(raw) ?? {};
  if (!raw || typeof raw !== "object" || !Object.keys(preferred).length) return { preferred };
  const applied = (raw as { applied?: { width?: unknown; widths?: unknown } }).applied;
  const widths = parseWorkspaceWidths(applied?.widths);
  const width = applied?.width;
  if (typeof width === "number" && Number.isSafeInteger(width) && width > 0 &&
    widths?.channels !== undefined && widths.chat !== undefined &&
    widths.channels + widths.chat <= budget(width)) {
    return { preferred, applied: { width, widths: { channels: widths.channels, chat: widths.chat } } };
  }
  return { preferred };
}
export function useWorkspacePanelWidths(shell: Readonly<Ref<HTMLElement | null>>, enabled: Readonly<Ref<boolean>>) {
  const width = ref(typeof window !== "undefined" ? window.innerWidth : 981);
  const state = ref<WorkspaceWidthState>({ preferred: {} });
  try { state.value = parseWorkspaceWidthState(JSON.parse(localStorage.getItem(WORKSPACE_WIDTHS_KEY) ?? "null")); } catch { /* optional storage */ }
  const widths = computed(() => resolveWorkspaceWidths(width.value, state.value));
  const dragging = ref(false);
  watch([shell, enabled], ([element, active], _, cleanup) => {
    if (!element || !active) { dragging.value = false; return; }
    const measure = () => { if (element.clientWidth > 0) width.value = element.clientWidth; };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    cleanup(() => observer.disconnect());
  }, { flush: "post" });
  function resize(side: WorkspaceSide, value: number) {
    if (enabled.value && Number.isFinite(value)) state.value = updateWorkspaceWidth(width.value, state.value, side, value);
  }
  function persist() {
    try {
      if (Object.keys(state.value.preferred).length) localStorage.setItem(WORKSPACE_WIDTHS_KEY, JSON.stringify({ ...state.value.preferred, applied: state.value.applied }));
      else localStorage.removeItem(WORKSPACE_WIDTHS_KEY);
    } catch { /* optional storage */ }
  }
  function reset(side: WorkspaceSide) {
    if (!enabled.value) return;
    state.value = updateWorkspaceWidth(width.value, state.value, side, null);
    persist();
  }
  function clear() { state.value = { preferred: {} }; persist(); }
  const style = computed(() => enabled.value ? { "--ws-channel-width": `${widths.value.channels}px`, "--ws-chat-width": `${widths.value.chat}px` } : undefined);
  return { widths, dragging, style, min: MIN, max: (side: WorkspaceSide) => workspaceWidthLimit(width.value, side, widths.value), resize, persist, reset, clear };
}

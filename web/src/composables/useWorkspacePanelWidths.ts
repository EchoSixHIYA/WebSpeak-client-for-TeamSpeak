import { computed, ref, watch, type Ref } from "vue";

export type WorkspaceSide = "left" | "right";
export interface WorkspacePaneState {
  preferred: { left?: number; right?: number };
  rightCollapsed: boolean;
  voiceCenter?: boolean;
}

export const WORKSPACE_WIDTHS_KEY = "webspeak:workspace-panel-widths";
export const LEFT_MIN = 184;
export const LEFT_MAX = 400;
export const RIGHT_MIN = 190;
export const RIGHT_MAX = 400;
export const CENTER_MIN = 300;
export const SHELL_PADDING = 10;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function paneBounds(side: WorkspaceSide): { min: number; max: number } {
  return side === "left" ? { min: LEFT_MIN, max: LEFT_MAX } : { min: RIGHT_MIN, max: RIGHT_MAX };
}

export function defaultPaneWidth(side: WorkspaceSide, available: number): number {
  if (side === "left") return Math.round(clamp(available * 0.24, 218, 292));
  return Math.round(clamp(available * 0.24, 226, 300));
}

export function minimumCenterWidth(available: number, rightCollapsed: boolean): number {
  const sideMinimums = LEFT_MIN + (rightCollapsed ? 0 : RIGHT_MIN);
  return Math.min(CENTER_MIN, Math.max(0, available - sideMinimums));
}

export function paneLimits(
  side: WorkspaceSide,
  available: number,
  leftWidth: number,
  rightWidth: number,
  rightCollapsed: boolean,
): { min: number; max: number } {
  const bounds = paneBounds(side);
  const otherWidth = side === "left" ? (rightCollapsed ? 0 : rightWidth) : leftWidth;
  const maxForViewport = Math.floor(available - minimumCenterWidth(available, rightCollapsed) - otherWidth);
  return {
    min: bounds.min,
    max: Math.max(bounds.min, Math.min(bounds.max, maxForViewport)),
  };
}

export function fitPaneWidths(
  available: number,
  state: WorkspacePaneState,
): { left: number; right: number } {
  const leftBase = state.preferred.left ?? defaultPaneWidth("left", available);
  const rightBase = state.preferred.right ?? defaultPaneWidth("right", available);
  let left = Math.round(clamp(leftBase, LEFT_MIN, LEFT_MAX));
  let right = state.rightCollapsed ? 0 : Math.round(clamp(rightBase, RIGHT_MIN, RIGHT_MAX));
  const minCenter = minimumCenterWidth(available, state.rightCollapsed);
  const excess = left + right - (available - minCenter);
  if (excess > 0) {
    const leftRoom = Math.max(0, left - LEFT_MIN);
    const rightRoom = state.rightCollapsed ? 0 : Math.max(0, right - RIGHT_MIN);
    const totalRoom = leftRoom + rightRoom;
    if (totalRoom > 0) {
      const shrink = Math.min(excess, totalRoom);
      if (leftRoom > 0) left = Math.max(LEFT_MIN, Math.floor(left - (shrink * leftRoom) / totalRoom));
      if (rightRoom > 0) right = Math.max(RIGHT_MIN, Math.floor(right - (shrink * rightRoom) / totalRoom));
    }
  }
  return {
    left,
    right: state.rightCollapsed ? Math.round(clamp(rightBase, RIGHT_MIN, RIGHT_MAX)) : right,
  };
}

export function resizePane(
  available: number,
  state: WorkspacePaneState,
  side: WorkspaceSide,
  requested: number,
): WorkspacePaneState {
  if (!Number.isFinite(requested)) return state;
  if (side === "right" && state.rightCollapsed) return state;
  const fitted = fitPaneWidths(available, state);
  const limits = paneLimits(side, available, fitted.left, fitted.right, state.rightCollapsed);
  const width = Math.round(clamp(requested, limits.min, limits.max));
  if (state.preferred[side] === width) return state;
  return {
    ...state,
    preferred: {
      ...state.preferred,
      [side]: width,
    },
  };
}

export function setRightCollapsed(state: WorkspacePaneState, collapsed: boolean): WorkspacePaneState {
  return state.rightCollapsed === collapsed ? state : { ...state, rightCollapsed: collapsed };
}

export function setVoiceCenter(state: WorkspacePaneState, enabled: boolean): WorkspacePaneState {
  const current = Boolean(state.voiceCenter);
  if (current === enabled) return state;
  if (enabled) return { ...state, voiceCenter: true };
  return { preferred: state.preferred, rightCollapsed: state.rightCollapsed };
}

export function resetPaneWidth(state: WorkspacePaneState, side: WorkspaceSide): WorkspacePaneState {
  if (state.preferred[side] === undefined) return state;
  const preferred = { ...state.preferred };
  delete preferred[side];
  return { ...state, preferred };
}

export function defaultWorkspacePaneState(): WorkspacePaneState {
  return { preferred: {}, rightCollapsed: false };
}

export function parseWorkspacePaneState(raw: unknown): WorkspacePaneState {
  if (!raw || typeof raw !== "object") return defaultWorkspacePaneState();
  const candidate = raw as { left?: unknown; right?: unknown; rightCollapsed?: unknown; voiceCenter?: unknown };
  // Safely ignore legacy { chat, stacked, collapsed } shapes without throwing.
  const state: WorkspacePaneState = {
    preferred: {},
    rightCollapsed: candidate.rightCollapsed === true,
  };
  if (candidate.voiceCenter === true) {
    state.voiceCenter = true;
  }
  if (typeof candidate.left === "number" && Number.isFinite(candidate.left)) {
    state.preferred.left = Math.round(clamp(candidate.left, LEFT_MIN, LEFT_MAX));
  }
  if (typeof candidate.right === "number" && Number.isFinite(candidate.right)) {
    state.preferred.right = Math.round(clamp(candidate.right, RIGHT_MIN, RIGHT_MAX));
  }
  return state;
}

export function serializeWorkspacePaneState(state: WorkspacePaneState): string {
  const payload: { left?: number; right?: number; rightCollapsed?: boolean; voiceCenter?: boolean } = {};
  if (state.preferred.left !== undefined) payload.left = state.preferred.left;
  if (state.preferred.right !== undefined) payload.right = state.preferred.right;
  if (state.rightCollapsed) payload.rightCollapsed = true;
  if (state.voiceCenter) payload.voiceCenter = true;
  return JSON.stringify(payload);
}

export function useWorkspacePanelWidths(
  shell: Readonly<Ref<HTMLElement | null>>,
  enabled: Readonly<Ref<boolean>>,
) {
  const available = ref(
    typeof window !== "undefined" ? Math.max(0, window.innerWidth - SHELL_PADDING * 2) : 1200,
  );
  const state = ref<WorkspacePaneState>(defaultWorkspacePaneState());
  try {
    state.value = parseWorkspacePaneState(JSON.parse(localStorage.getItem(WORKSPACE_WIDTHS_KEY) ?? "null"));
  } catch {
    /* optional storage */
  }

  const dragging = ref(false);
  const fitted = computed(() => fitPaneWidths(available.value, state.value));
  const leftWidth = computed(() => fitted.value.left);
  const rightWidth = computed(() => fitted.value.right);
  const rightCollapsed = computed(() => state.value.rightCollapsed);
  const voiceCenter = computed(() => Boolean(state.value.voiceCenter));
  const leftLimits = computed(() =>
    paneLimits("left", available.value, fitted.value.left, fitted.value.right, state.value.rightCollapsed),
  );
  const rightLimits = computed(() =>
    paneLimits("right", available.value, fitted.value.left, fitted.value.right, state.value.rightCollapsed),
  );

  watch(
    [shell, enabled],
    ([element, active], _, cleanup) => {
      if (!element || !active) {
        dragging.value = false;
        return;
      }
      const measure = () => {
        if (element.clientWidth <= 0) return;
        const computedStyle = typeof getComputedStyle === "function" ? getComputedStyle(element) : null;
        const padLeft = computedStyle ? parseFloat(computedStyle.paddingLeft) || 0 : SHELL_PADDING;
        const padRight = computedStyle ? parseFloat(computedStyle.paddingRight) || 0 : SHELL_PADDING;
        available.value = Math.max(0, element.clientWidth - padLeft - padRight);
      };
      measure();
      const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
      observer?.observe(element);
      cleanup(() => observer?.disconnect());
    },
    { flush: "post" },
  );

  function resize(side: WorkspaceSide, requested: number): void {
    if (!enabled.value || !Number.isFinite(requested)) return;
    const next = resizePane(available.value, state.value, side, requested);
    if (next !== state.value) state.value = next;
  }

  function persist(): void {
    try {
      localStorage.setItem(WORKSPACE_WIDTHS_KEY, serializeWorkspacePaneState(state.value));
    } catch {
      /* optional storage */
    }
  }

  function setCollapsed(collapsed: boolean): void {
    if (!enabled.value) return;
    const next = setRightCollapsed(state.value, collapsed);
    if (next === state.value) return;
    state.value = next;
    persist();
  }

  function toggleRightCollapsed(): void {
    setCollapsed(!state.value.rightCollapsed);
  }

  function setVoiceCenterEnabled(nextValue: boolean): void {
    if (!enabled.value) return;
    const next = setVoiceCenter(state.value, nextValue);
    if (next === state.value) return;
    state.value = next;
    persist();
  }

  function toggleVoiceCenter(): void {
    setVoiceCenterEnabled(!state.value.voiceCenter);
  }

  function reset(side?: WorkspaceSide): void {
    if (!enabled.value) return;
    if (side) {
      const next = resetPaneWidth(state.value, side);
      if (next === state.value) return;
      state.value = next;
      persist();
      return;
    }
    state.value = defaultWorkspacePaneState();
    persist();
  }

  function clear(): void {
    state.value = defaultWorkspacePaneState();
    try {
      localStorage.removeItem(WORKSPACE_WIDTHS_KEY);
    } catch {
      /* optional storage */
    }
  }

  const style = computed<Record<string, string> | undefined>(() => {
    if (!enabled.value) return undefined;
    const vars: Record<string, string> = {};
    const leftDefault = defaultPaneWidth("left", available.value);
    const rightDefault = defaultPaneWidth("right", available.value);
    if (state.value.preferred.left !== undefined || fitted.value.left !== leftDefault) {
      vars["--ws-left-size"] = `${fitted.value.left}px`;
    }
    if (!state.value.rightCollapsed && (state.value.preferred.right !== undefined || fitted.value.right !== rightDefault)) {
      vars["--ws-right-size"] = `${fitted.value.right}px`;
    }
    return Object.keys(vars).length ? vars : undefined;
  });

  return {
    leftWidth,
    rightWidth,
    leftLimits,
    rightLimits,
    rightCollapsed,
    voiceCenter,
    dragging,
    style,
    resize,
    setRightCollapsed: setCollapsed,
    toggleRightCollapsed,
    setVoiceCenter: setVoiceCenterEnabled,
    toggleVoiceCenter,
    persist,
    reset,
    clear,
  };
}

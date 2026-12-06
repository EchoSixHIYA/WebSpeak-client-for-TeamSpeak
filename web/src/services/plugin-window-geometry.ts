export interface PluginWindowRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PluginWindowSize {
  width: number;
  height: number;
}

export interface PluginWindowViewport {
  width: number;
  height: number;
}

export interface PluginWindowPoint {
  left: number;
  top: number;
}

export interface PluginWindowDragOptions {
  margin?: number;
  minVisibleX?: number;
  titlebarHeight?: number;
}

const DEFAULT_MARGIN = 8;
const DEFAULT_MIN_VISIBLE_X = 160;
const DEFAULT_TITLEBAR_HEIGHT = 62;

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function positiveFiniteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Keep a newly opened floating plugin window inside the viewport bounds. */
export function clampInitialPluginWindowPosition(
  rect: PluginWindowRect,
  viewport: PluginWindowViewport,
  margin = DEFAULT_MARGIN,
): PluginWindowPoint {
  const safeMargin = finiteOr(margin, DEFAULT_MARGIN);
  const vw = positiveFiniteOr(viewport.width, 0);
  const vh = positiveFiniteOr(viewport.height, 0);
  const width = positiveFiniteOr(rect.width, 0);
  const height = positiveFiniteOr(rect.height, 0);
  const maxLeft = Math.max(safeMargin, vw - width - safeMargin);
  const maxTop = Math.max(safeMargin, vh - height - safeMargin);
  return {
    left: Math.max(safeMargin, Math.min(finiteOr(rect.left, safeMargin), maxLeft)),
    top: Math.max(safeMargin, Math.min(finiteOr(rect.top, safeMargin), maxTop)),
  };
}

/**
 * Clamp a dragged or resized floating plugin window so even wide windows can
 * slide aside on narrower viewports while keeping a reachable titlebar grab zone.
 */
export function clampDraggedPluginWindowPosition(
  left: number,
  top: number,
  size: PluginWindowSize,
  viewport: PluginWindowViewport,
  options: PluginWindowDragOptions = {},
): PluginWindowPoint {
  const safeMargin = finiteOr(options.margin ?? DEFAULT_MARGIN, DEFAULT_MARGIN);
  const vw = positiveFiniteOr(viewport.width, 0);
  const vh = positiveFiniteOr(viewport.height, 0);
  const width = positiveFiniteOr(size.width, 0);
  const titlebarHeight = Math.min(
    vh > 0 ? vh : DEFAULT_TITLEBAR_HEIGHT,
    positiveFiniteOr(options.titlebarHeight, DEFAULT_TITLEBAR_HEIGHT),
  );
  const minVisibleX = Math.max(1, Math.min(width || DEFAULT_MIN_VISIBLE_X, positiveFiniteOr(options.minVisibleX, DEFAULT_MIN_VISIBLE_X)));

  const rawMinLeft = minVisibleX - width;
  const rawMaxLeft = vw - minVisibleX;
  const clampedLeft = rawMinLeft <= rawMaxLeft
    ? Math.max(rawMinLeft, Math.min(finiteOr(left, safeMargin), rawMaxLeft))
    : safeMargin;

  const maxTop = Math.max(safeMargin, vh - titlebarHeight - safeMargin);
  const clampedTop = Math.max(safeMargin, Math.min(finiteOr(top, safeMargin), maxTop));

  return {
    left: clampedLeft,
    top: clampedTop,
  };
}

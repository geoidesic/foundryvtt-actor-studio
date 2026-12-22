/** Default left-column cap as a fraction of the Actor Studio layout width. */
export const DEFAULT_LEFT_RATIO = 0.4;

/** Smallest usable two-column left panel. */
export const MIN_LEFT_PX = 220;

/** Smallest usable two-column right panel. */
export const MIN_RIGHT_PX = 260;

/** Splitter hit target width. */
export const SPLITTER_PX = 12;

/** Snap back to the default width when released this close to it. */
export const SNAP_DEADZONE_PX = 16;

/** Narrowest width shown while dragging toward collapse. */
export const DRAG_FLOOR_PX = 80;

/**
 * True when the layout is wide enough for a two-column split.
 * @param {number} containerWidth
 * @returns {boolean}
 */
export function twoColumnFits(containerWidth) {
  return Number(containerWidth) >= MIN_LEFT_PX + MIN_RIGHT_PX + SPLITTER_PX;
}

/**
 * Default left width: 40% of the layout, never below the two-column minimum
 * when that split still fits.
 * @param {number} containerWidth
 * @returns {number}
 */
export function defaultLeftWidth(containerWidth) {
  const width = Number(containerWidth) || 0;
  if (width <= 0) return MIN_LEFT_PX;
  const cap = Math.round(width * DEFAULT_LEFT_RATIO);
  const max = Math.max(MIN_LEFT_PX, width - MIN_RIGHT_PX - SPLITTER_PX);
  if (!twoColumnFits(width)) return width;
  return Math.min(max, Math.max(MIN_LEFT_PX, cap));
}

/**
 * Clamp a dragged left width to the live drag range.
 * @param {number} leftWidth
 * @param {number} containerWidth
 * @returns {number}
 */
export function clampDragLeftWidth(leftWidth, containerWidth) {
  const width = Number(containerWidth) || 0;
  const max = Math.max(DRAG_FLOOR_PX, width - MIN_RIGHT_PX - SPLITTER_PX);
  const next = Number(leftWidth);
  if (!Number.isFinite(next)) return defaultLeftWidth(width);
  return Math.min(max, Math.max(DRAG_FLOOR_PX, next));
}

/**
 * Snap a released width to the default when it lands in the deadzone.
 * @param {number} leftWidth
 * @param {number} containerWidth
 * @returns {number}
 */
export function snapLeftWidth(leftWidth, containerWidth) {
  const fallback = defaultLeftWidth(containerWidth);
  const next = Number(leftWidth);
  if (!Number.isFinite(next)) return fallback;
  if (Math.abs(next - fallback) <= SNAP_DEADZONE_PX) return fallback;
  const max = Math.max(MIN_LEFT_PX, (Number(containerWidth) || 0) - MIN_RIGHT_PX - SPLITTER_PX);
  return Math.min(max, Math.max(MIN_LEFT_PX, next));
}

/**
 * Resolve the left width from a stored ratio, or the default cap.
 * @param {number|null|undefined} ratio
 * @param {number} containerWidth
 * @returns {number}
 */
export function leftWidthFromRatio(ratio, containerWidth) {
  const fallback = defaultLeftWidth(containerWidth);
  if (ratio == null || !Number.isFinite(Number(ratio))) return fallback;
  return snapLeftWidth(Math.round(Number(ratio) * (Number(containerWidth) || 0)), containerWidth);
}

/**
 * Convert a pixel width into a stored ratio.
 * @param {number} leftWidth
 * @param {number} containerWidth
 * @returns {number|null}
 */
export function ratioFromLeftWidth(leftWidth, containerWidth) {
  const width = Number(containerWidth) || 0;
  if (width <= 0) return null;
  const resolved = snapLeftWidth(leftWidth, width);
  if (resolved === defaultLeftWidth(width)) return null;
  return resolved / width;
}

/**
 * True when a released drag should collapse the left column.
 * @param {number} leftWidth
 * @returns {boolean}
 */
export function shouldCollapseFromDrag(leftWidth) {
  return Number(leftWidth) < MIN_LEFT_PX;
}

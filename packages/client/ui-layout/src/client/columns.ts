/**
 * Normal column geometry: the left auxiliary column and the right column
 * shrink, then lose their tracks, before the center drops below its minimum.
 * The sidebar never concedes here; AppFrame supplies its effective preference
 * after responsive collapse.
 */

/** Resolved widths for one frame. */
export interface Columns { sidebar: number; leftbar: number; center: number; rightbar: number }

/** Center width protected while the normal right column is open. */
export const CENTER_MIN = 400
/** Sidebar drag clamp floor. */
export const SIDEBAR_MIN = 264
/** Sidebar drag clamp ceiling. */
export const SIDEBAR_MAX = 420
/** Sidebar width before any user drag. */
export const SIDEBAR_DEFAULT = 280
/** Closed-sidebar rail: a 24px icon column between 16px horizontal paddings. */
export const SIDEBAR_COLLAPSED = 56
/** Frame width below which the sidebar overlays the main content without a rail. */
export const SIDEBAR_DRAWER_BREAKPOINT = 768
/** Viewport width below which the sidebar auto-collapses to the rail (deepsuite
 * LG breakpoint); a manual toggle below it re-expands over the squeezed center
 * (stores.ts narrowExpanded). */
export const SIDEBAR_AUTO_COLLAPSE = 1024
/** Right column drag clamp floor. */
export const RIGHTBAR_MIN = 300
/** Maximum normal right panel width as a fraction of the frame. */
export const RIGHTBAR_MAX_RATIO = 0.7
/** First-open right panel preference as a fraction of the frame. */
export const RIGHTBAR_DEFAULT_RATIO = 0.45
/** Left auxiliary column drag clamp floor. */
export const LEFTBAR_MIN = 260
/** Left auxiliary column drag clamp ceiling. */
export const LEFTBAR_MAX = 480
/** Left auxiliary column width before any user drag. */
export const LEFTBAR_DEFAULT = 320

/**
 * Clamp a panel width into its contract range.
 * @param px - requested width.
 * @param min - range lower bound.
 * @param max - range upper bound.
 * @returns the clamped width.
 */
export function clampWidth(px: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(px)))
}

/**
 * Solve the column widths for one viewport frame. The left auxiliary column
 * keeps its room before the right column; the right column then shrinks or
 * loses its track before the center drops below its minimum.
 * @param viewport - available frame width in px.
 * @param sidebar - sidebar width preference in px (0 = closed).
 * @param rightbar - requested right panel width in px (0 = no track).
 * @param collapsedWidth - track width of the closed sidebar; the default keeps
 *   the icon rail, 0 hides the column entirely (macOS desktop).
 * @param centeredSidebar - place an expanded sidebar's edge at the frame midpoint.
 * @param leftbar - requested left auxiliary width in px (0 = no track).
 * @returns actual widths after shrinking or removing the right track; only
 *   without that track may the center fall below its minimum, down to zero.
 */
export function computeColumns(
  viewport: number, sidebar: number, rightbar: number, collapsedWidth = SIDEBAR_COLLAPSED, centeredSidebar = false,
  leftbar = 0,
): Columns {
  const s = sidebar === 0 ? collapsedWidth : centeredSidebar ? viewport / 2 : clampWidth(sidebar, SIDEBAR_MIN, SIDEBAR_MAX)
  const available = viewport - s - CENTER_MIN
  const l = leftbar === 0 || available < LEFTBAR_MIN
    ? 0
    : Math.min(available, clampWidth(leftbar, LEFTBAR_MIN, LEFTBAR_MAX))
  const remaining = available - l
  const r = rightbar === 0 || remaining < RIGHTBAR_MIN
    ? 0
    : Math.min(remaining, clampWidth(rightbar, RIGHTBAR_MIN, viewport * RIGHTBAR_MAX_RATIO))
  return { sidebar: s, leftbar: l, center: Math.max(0, viewport - s - l - r), rightbar: r }
}

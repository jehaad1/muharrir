/** Input of {@link windowRange}. */
export interface WindowInput {
  readonly scrollTop: number;
  /** Height of the scroll viewport in px. */
  readonly viewport: number;
  /** Height of one row in px (fixed: measured once per view, never per row). */
  readonly rowSize: number;
  readonly count: number;
  /** Extra rows rendered above and below (smooth fast scrolling). */
  readonly overscan?: number;
}

/** The slice of rows to render and the spacer geometry. */
export interface WindowRange {
  readonly start: number;
  /** Exclusive. */
  readonly end: number;
  /** Total scroll height of all rows. */
  readonly total: number;
}

/**
 * Which rows of a fixed-height list are visible (docs/internals/database.md §4: 100k rows at 60 fps = only ~40 are in the DOM).
 * Pure: the caller supplies `scrollTop` and the viewport height (from a ResizeObserver, never a layout read).
 *
 * @example
 * windowRange({ scrollTop: 400, viewport: 200, rowSize: 40, count: 100_000, overscan: 4 }) // { start: 6, end: 19, total: 4_000_000 }
 * @since 1.0.0
 */
export function windowRange(input: WindowInput): WindowRange {
  const { rowSize, count } = input;
  const overscan = input.overscan ?? 6;
  const size = Math.max(1, rowSize);
  const total = count * size;
  const top = Math.max(0, Math.min(input.scrollTop, Math.max(0, total - 1)));
  const first = Math.floor(top / size);
  const visible = Math.ceil(Math.max(1, input.viewport) / size) + 1;
  return {
    start: Math.max(0, first - overscan),
    end: Math.min(count, first + visible + overscan),
    total,
  };
}

/** `scrollTop` that brings row `index` fully into view with the least movement (keyboard navigation). */
export function scrollTopFor(
  index: number,
  input: { scrollTop: number; viewport: number; rowSize: number; header?: number },
): number {
  const header = input.header ?? 0;
  const top = index * input.rowSize;
  const bottom = top + input.rowSize;
  const visibleTop = input.scrollTop;
  const visibleBottom = input.scrollTop + input.viewport - header;
  if (top < visibleTop) return top;
  if (bottom > visibleBottom) return bottom - (input.viewport - header);
  return input.scrollTop;
}

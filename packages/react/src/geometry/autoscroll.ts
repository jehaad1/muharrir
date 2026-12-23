// module-state-ok: immutable constants from docs/internals/behaviors.md §9 (autoscroll zone / max speed)
/** How close (px) to an edge a drag starts scrolling toward it. */
export const AUTOSCROLL_ZONE = 80;
const MAX_SPEED = 1.2; // px per ms
/** A slow frame counts as this long at most, so the page never leaps under the pointer. */
const MAX_FRAME_MS = 50;

/** The nearest scrollable ancestor of `el`, or `null` (the window scrolls). */
export function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node: HTMLElement | null = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight)
      return node;
  }
  return null;
}

/**
 * One autoscroll step for a pointer at viewport `y`: ramps from 0 at 80 px from the scroller's edge to 1.2 px/ms at
 * the edge, so dragging toward the edge scrolls and moving away stops. `floor` is the lowest visible line: the top of a
 * toolbar docked over the page, or the window's bottom.
 *
 * `from` is where the drag was pressed: a block grabbed near an edge does not scroll the page until the pointer heads
 * for that edge. Returns whether the pointer is near an edge; once it is not, the drag forgets `from`.
 */
export function autoscrollStep(
  scroller: HTMLElement | null,
  win: Window,
  y: number,
  dtMs: number,
  floor: number = win.innerHeight,
  from?: number | undefined,
): boolean {
  const box = scroller ? scroller.getBoundingClientRect() : { top: 0, bottom: floor };
  /** How deep in the zone the pointer is, from its distance to an edge: 0 outside it, 1 at the edge and beyond. */
  const depth = (distance: number): number =>
    Math.max(0, 1 - Math.max(0, distance) / AUTOSCROLL_ZONE);
  const speed = (-depth(y - box.top) || depth(Math.min(box.bottom, floor) - y)) * MAX_SPEED;
  if (!speed) return false;
  if (from !== undefined && (speed < 0 ? y >= from : y <= from)) return true;
  const by = speed * Math.min(dtMs, MAX_FRAME_MS);
  if (scroller) scroller.scrollTop += by;
  else win.scrollBy(0, by);
  return true;
}

/** The viewport rectangle of an element (the one place UI code asks for it). */
export function rectOf(el: Element): {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
} {
  const r = el.getBoundingClientRect();
  return {
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
    width: r.width,
    height: r.height,
  };
}

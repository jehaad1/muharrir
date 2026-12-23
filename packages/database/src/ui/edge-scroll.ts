import { rectOf } from "@muharrir/react";

/** How close to an edge the pointer starts the scroll, and its speed right at the edge (px per ms). */
const ZONE = 48;
const SPEED = 0.9;

/**
 * Scroll `el` sideways while a drag holds the pointer near its inline edges, faster the closer it is: on a phone the
 * next column of a board is off the screen. Returns whether it scrolled.
 */
export function scrollSideways(el: HTMLElement, x: number, elapsed: number): boolean {
  const box = rectOf(el);
  const zone = Math.min(ZONE, box.width / 4);
  const left = Math.max(0, box.left + zone - x) / zone;
  const right = Math.max(0, x - (box.right - zone)) / zone;
  const by = (Math.min(1, right) - Math.min(1, left)) * SPEED * Math.min(elapsed, 50);
  if (by === 0) return false;
  const from = el.scrollLeft;
  el.scrollLeft = from + by;
  return el.scrollLeft !== from;
}

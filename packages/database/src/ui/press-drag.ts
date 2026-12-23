/** Pixels a press may move before it is a drag. */
const THRESHOLD = 5;
/** Touch: how long a finger must rest before it drags, and how far it may wander meanwhile. */
const HOLD_MS = 350;
const SLOP = 8;

/** A pointer position in the viewport. */
export interface PressPoint {
  readonly x: number;
  readonly y: number;
}

/** What {@link followPress} tells its caller. */
export interface PressDrag {
  /** Measure the drag along one axis only (default: any direction). */
  readonly axis?: "x" | "y";
  /**
   * The pressed element is a handle that never scrolls (`touch-action: none`): a finger drags it at once. Everywhere
   * else a finger must rest first, so that a swipe still scrolls.
   */
  readonly handle?: boolean;
  /** The press became a drag. */
  readonly onStart?: () => void;
  /** The pointer moved (only once it is a drag). */
  readonly onMove?: (at: PressPoint) => void;
  /** Runs every animation frame of the drag with the last position and the ms since the previous one (autoscroll). */
  readonly onFrame?: (at: PressPoint, elapsed: number) => void;
  /** The press ended. `moved`: it was a drag; `apply`: released (not canceled by `Esc`, the browser or a scroll). */
  readonly onEnd: (end: { readonly moved: boolean; readonly apply: boolean }) => void;
}

/**
 * Follow one pointer press to its end: the mouse and the pen drag after 5 px, a finger after resting 350 ms (so the
 * page still scrolls under a swipe), `Esc` cancels without also leaving the block, and the browser taking the pointer
 * over cancels too. One implementation for every drag that starts from content, so they cannot drift apart.
 */
export function followPress(
  win: Window,
  press: { readonly clientX: number; readonly clientY: number; readonly pointerType: string },
  drag: PressDrag,
): void {
  const from: PressPoint = { x: press.clientX, y: press.clientY };
  let at = from;
  let moved = false;
  let done = false;
  let armed = press.pointerType !== "touch" || drag.handle === true;
  let hold = 0;
  let raf = 0;
  let last = 0;
  const travelled = (): number => {
    const dx = Math.abs(at.x - from.x);
    const dy = Math.abs(at.y - from.y);
    return armed && drag.axis === "x" ? dx : armed && drag.axis === "y" ? dy : Math.hypot(dx, dy);
  };
  const block = (e: Event): void => {
    if (e.cancelable) e.preventDefault();
  };
  // Once a finger drags, neither native scrolling nor the long-press menu may take it over.
  const own = (): void => {
    win.addEventListener("touchmove", block, { passive: false });
    win.addEventListener("contextmenu", block, true);
  };
  const frame = (): void => {
    const now = win.performance.now();
    drag.onFrame?.(at, now - last);
    last = now;
    raf = win.requestAnimationFrame(frame);
  };
  const move = (e: PointerEvent): void => {
    at = { x: e.clientX, y: e.clientY };
    if (!armed) {
      if (travelled() > SLOP) finish(false); // moved before the hold: it is a scroll
      return;
    }
    if (!moved) {
      if (travelled() <= THRESHOLD) return;
      moved = true;
      drag.onStart?.();
      if (drag.onFrame) {
        last = win.performance.now();
        raf = win.requestAnimationFrame(frame);
      }
    }
    drag.onMove?.(at);
  };
  const finish = (apply: boolean): void => {
    done = true;
    win.clearTimeout(hold);
    win.cancelAnimationFrame(raf);
    win.removeEventListener("touchmove", block);
    // The long-press menu can arrive just after the finger lifts.
    win.setTimeout(() => win.removeEventListener("contextmenu", block, true), 400);
    win.removeEventListener("pointermove", move);
    win.removeEventListener("pointerup", up);
    win.removeEventListener("pointercancel", cancel);
    win.removeEventListener("keydown", key, true);
    if (moved && apply) drag.onFrame?.(at, 0); // a quick release lands where the pointer is, not where the last frame saw it
    drag.onEnd({ moved, apply });
  };
  // Engines drop or merge the moves of a quick drag: the release itself says where it ended.
  const up = (e: PointerEvent): void => {
    if (e.clientX !== at.x || e.clientY !== at.y) move(e);
    if (!done) finish(true);
  };
  const cancel = (): void => finish(false);
  const key = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    e.stopPropagation(); // the block's Esc ladder must not also fire
    e.preventDefault();
    finish(false);
  };
  if (press.pointerType === "touch") {
    if (armed) own();
    else
      hold = win.setTimeout(() => {
        armed = true;
        own();
        win.navigator.vibrate?.(10);
      }, HOLD_MS);
  }
  win.addEventListener("pointermove", move);
  win.addEventListener("pointerup", up);
  win.addEventListener("pointercancel", cancel);
  win.addEventListener("keydown", key, true);
}

/** A flag that stays true for the click that ends a drag, so that click does nothing else. */
export function swallowClick(win: Window, flag: { current: boolean }): void {
  flag.current = true;
  win.setTimeout(() => {
    flag.current = false;
  }, 0);
}

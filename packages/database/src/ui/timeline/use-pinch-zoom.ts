import { useEffect, useRef } from "react";
import { ZOOMS, type Zoom } from "../../view/timeline-math.ts";

/** The zoom one step finer (`in`) or coarser (`out`), or the same one at the ends of the scale. */
export function stepZoom(zoom: Zoom, direction: "in" | "out"): Zoom {
  const i = ZOOMS.indexOf(zoom);
  const next = ZOOMS[direction === "in" ? i - 1 : i + 1];
  return next ?? zoom;
}

/** The finger distance ratio that makes one zoom step, and the wheel travel (px) per step. */
const PINCH_STEP = 1.4;
const WHEEL_STEP = 120;

/**
 * Pinch (two touches) and Ctrl+wheel (trackpad pinch) change the timeline zoom one level per gesture step: spreading
 * zooms in, pinching zooms out. Each step re-bases the gesture so one long pinch can cross several levels. The element
 * needs `touch-action: pan-x pan-y` so the browser keeps its own pinch-zoom out of the way.
 */
export function usePinchZoom(
  el: HTMLElement | null,
  zoom: Zoom,
  onZoom: (zoom: Zoom) => void,
  enabled = true,
): void {
  const latest = useRef({ zoom, onZoom });
  latest.current = { zoom, onZoom };
  useEffect(() => {
    if (!el || !enabled) return;
    const touches = new Map<number, { x: number; y: number }>();
    let base = 0;
    const distance = (): number => {
      const [a, b] = [...touches.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const step = (direction: "in" | "out"): void => {
      const next = stepZoom(latest.current.zoom, direction);
      if (next !== latest.current.zoom) {
        latest.current.zoom = next; // several steps in one gesture, before React re-renders
        latest.current.onZoom(next);
      }
    };
    const down = (e: PointerEvent): void => {
      if (e.pointerType !== "touch") return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) base = distance();
    };
    const move = (e: PointerEvent): void => {
      const known = touches.get(e.pointerId);
      if (!known) return;
      known.x = e.clientX;
      known.y = e.clientY;
      if (touches.size !== 2 || base === 0) return;
      const ratio = distance() / base;
      if (ratio >= PINCH_STEP) {
        step("in");
        base = distance();
      } else if (ratio <= 1 / PINCH_STEP) {
        step("out");
        base = distance();
      }
    };
    const up = (e: PointerEvent): void => {
      touches.delete(e.pointerId);
      base = touches.size === 2 ? distance() : 0;
    };
    let travel = 0;
    const wheel = (e: WheelEvent): void => {
      if (!e.ctrlKey) return; // a plain wheel scrolls
      e.preventDefault();
      travel += e.deltaY;
      while (Math.abs(travel) >= WHEEL_STEP) {
        step(travel < 0 ? "in" : "out");
        travel -= Math.sign(travel) * WHEEL_STEP;
      }
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
    };
  }, [el, enabled]);
}

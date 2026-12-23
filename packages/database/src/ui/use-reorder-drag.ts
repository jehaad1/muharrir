import { autoscrollStep, rectOf } from "@muharrir/react";
import { useCallback, useRef, useState } from "react";
import { followPress, swallowClick } from "./press-drag.ts";

/** Pointer position relative to the body: `x` counts from the inline start (mirrored in RTL), `y` from the top. */
export interface BodyPoint {
  readonly x: number;
  readonly y: number;
}

/** The reorder in progress. */
export interface ReorderState {
  readonly from: number;
  /** Gap the item would land on (0 = before the first, `count` = after the last). */
  readonly gap: number;
}

/** Options of {@link useReorderDrag}. */
export interface ReorderDragOptions {
  /** The positioned body the items live in, and the element that scrolls. */
  readonly body: HTMLElement | null;
  readonly scroller: HTMLElement | null;
  readonly dir: "ltr" | "rtl";
  readonly enabled: boolean;
  /** Map a body point to a gap index (the view knows its geometry: rows, or a grid of cards). */
  readonly gapAt: (point: BodyPoint) => number;
  readonly onDrop: (from: number, gap: number) => void;
}

/**
 * Pointer-driven reordering for list-like views: a press that moves 5 px becomes a drag (a plain click still opens the
 * item), the scroller autoscrolls near its edges, `Esc` cancels without also leaving the block, one `onDrop` on release.
 * A finger rests on the item before it drags. Geometry is read only through `rectOf` (docs/internals/geometry.md).
 */
export function useReorderDrag({
  body,
  scroller,
  dir,
  enabled,
  gapAt,
  onDrop,
}: ReorderDragOptions): {
  readonly drag: ReorderState | null;
  readonly start: (index: number, e: React.PointerEvent<HTMLElement>) => void;
  /** True for the click that ends a drag. */
  readonly wasDragged: () => boolean;
} {
  const [drag, setDrag] = useState<ReorderState | null>(null);
  const swallow = useRef(false);
  const start = useCallback(
    (index: number, e: React.PointerEvent<HTMLElement>) => {
      const win = body?.ownerDocument.defaultView;
      if (!enabled || !body || !win || e.button !== 0) return;
      if ((e.target as HTMLElement).closest("a,input,textarea,select,button,[role=checkbox]"))
        return;
      let gap = index;
      let pressed: number | undefined = e.clientY;
      followPress(win, e, {
        onFrame: (at, elapsed) => {
          if (!autoscrollStep(scroller, win, at.y, elapsed, win.innerHeight, pressed))
            pressed = undefined;
          const box = rectOf(body);
          gap = gapAt({ x: dir === "rtl" ? box.right - at.x : at.x - box.left, y: at.y - box.top });
          setDrag({ from: index, gap });
        },
        onEnd: ({ moved, apply }) => {
          setDrag(null);
          if (!moved) return;
          swallowClick(win, swallow);
          if (apply) onDrop(index, gap);
        },
      });
    },
    [body, scroller, dir, enabled, gapAt, onDrop],
  );
  return { drag: enabled ? drag : null, start, wasDragged: () => swallow.current };
}

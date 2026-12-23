import { useCallback, useState } from "react";
import type { Axis } from "./line-menu.ts";

const THRESHOLD = 4;
/** Most lines one drag may add (the command clamps to the same number). */
export const MAX_ADD = 50;

/** The edge-handle gesture in progress: `count > 0` adds that many lines, `< 0` removes that many EMPTY ones. */
export interface EdgeDrag {
  readonly axis: Axis;
  readonly count: number;
}

/** Options of {@link useEdgeDrag}. */
export interface EdgeDragOptions {
  /** Size of one new line in px (average of the existing ones). */
  readonly unit: (axis: Axis) => number;
  /** How many lines the table has (a drag back never removes the last one). */
  readonly size: (axis: Axis) => number;
  /** Direction of the table: columns grow toward the left in RTL. */
  readonly rtl: boolean;
  /** A click (no drag) or a drag that ended on `count` lines. */
  readonly onCommit: (axis: Axis, count: number) => void;
}

/**
 * The "+" handles at the end of a table: a click adds one line, dragging outward adds as many as the pointer traveled
 * (snapped to the size of a line, with a live preview), dragging back inward removes empty trailing lines. One drag is
 * one transaction. `Esc` cancels.
 */
export function useEdgeDrag({ unit, size, rtl, onCommit }: EdgeDragOptions): {
  readonly drag: EdgeDrag | null;
  readonly start: (axis: Axis, e: React.PointerEvent<HTMLElement>) => void;
} {
  const [drag, setDrag] = useState<EdgeDrag | null>(null);
  const start = useCallback(
    (axis: Axis, e: React.PointerEvent<HTMLElement>) => {
      const win = e.currentTarget.ownerDocument.defaultView;
      if (!win || e.button !== 0 || e.pointerType === "touch") return;
      e.preventDefault();
      const origin = axis === "column" ? e.clientX : e.clientY;
      const sign = axis === "column" && rtl ? -1 : 1;
      let moved = false;
      let count = 0;
      const countAt = (ev: PointerEvent): number => {
        const delta = ((axis === "column" ? ev.clientX : ev.clientY) - origin) * sign;
        const n = Math.round(delta / Math.max(8, unit(axis)));
        return Math.max(-(size(axis) - 1), Math.min(MAX_ADD, n));
      };
      const move = (ev: PointerEvent): void => {
        const delta = Math.abs((axis === "column" ? ev.clientX : ev.clientY) - origin);
        if (!moved && delta < THRESHOLD) return;
        moved = true;
        count = countAt(ev);
        setDrag({ axis, count });
      };
      const finish = (apply: boolean): void => {
        win.removeEventListener("pointermove", move);
        win.removeEventListener("pointerup", up);
        win.removeEventListener("pointercancel", cancel);
        win.removeEventListener("keydown", key, true);
        setDrag(null);
        if (!apply) return;
        if (!moved) onCommit(axis, 1);
        else if (count !== 0) onCommit(axis, count);
      };
      const up = (): void => finish(true);
      const cancel = (): void => finish(false);
      const key = (ev: KeyboardEvent): void => {
        if (ev.key !== "Escape") return;
        ev.stopPropagation();
        ev.preventDefault();
        finish(false);
      };
      win.addEventListener("pointermove", move);
      win.addEventListener("pointerup", up);
      win.addEventListener("pointercancel", cancel);
      win.addEventListener("keydown", key, true);
    },
    [unit, size, rtl, onCommit],
  );
  return { drag, start };
}

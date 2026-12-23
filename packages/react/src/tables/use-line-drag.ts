import { useCallback, useRef, useState } from "react";
import type { GridLine } from "../geometry/table-grid.ts";
import type { Axis } from "./line-menu.ts";

const THRESHOLD = 4;

/** The reorder gesture in progress. */
export interface LineDrag {
  readonly axis: Axis;
  readonly from: number;
  /** Index the line would land on. */
  readonly to: number;
}

/** Options of {@link useLineDrag}. */
export interface LineDragOptions {
  readonly enabled: boolean;
  /** Called when a grip is clicked, not dragged. */
  readonly onClick: (axis: Axis, index: number, grip: HTMLElement) => void;
  readonly onDrop: (axis: Axis, from: number, to: number) => void;
  /** The current measured lines of an axis (logical order). */
  readonly lines: (axis: Axis) => readonly GridLine[];
  /** Viewport coordinate of the pointer along an axis (`x` for columns, `y` for rows). */
  readonly rtl: boolean;
}

/**
 * Dragging a row or column grip: a click selects and opens the menu, a drag past a few pixels reorders. The landing
 * index comes from where the pointer is relative to the measured lines (taken once at the start: the table does not
 * move while dragging), `Esc` cancels. Mouse and pen only; touch uses the menu's "move" entries.
 */
export function useLineDrag({ enabled, onClick, onDrop, lines }: LineDragOptions): {
  readonly drag: LineDrag | null;
  readonly start: (axis: Axis, index: number, e: React.PointerEvent<HTMLElement>) => void;
} {
  const [drag, setDrag] = useState<LineDrag | null>(null);
  const live = useRef(false);
  const start = useCallback(
    (axis: Axis, index: number, e: React.PointerEvent<HTMLElement>) => {
      const grip = e.currentTarget;
      const win = grip.ownerDocument.defaultView;
      if (!win || e.button !== 0 || e.pointerType === "touch") return;
      e.preventDefault(); // keep the editor's selection until the gesture decides what it is
      const measured = lines(axis);
      const origin = axis === "column" ? e.clientX : e.clientY;
      const along = (ev: PointerEvent): number => (axis === "column" ? ev.clientX : ev.clientY);
      const landing = (pos: number): number => {
        // Visual order for columns is left→right; `lines` are logical (reversed in RTL), so test by containment.
        const hit = measured.findIndex((l) => pos >= l.start && pos <= l.start + l.size);
        if (hit >= 0) return hit;
        const first = measured[0];
        const last = measured[measured.length - 1];
        if (!first || !last) return index;
        // Outside the table: clamp to the nearer end by distance.
        const nearFirst = Math.abs(pos - (first.start + first.size / 2));
        const nearLast = Math.abs(pos - (last.start + last.size / 2));
        return nearFirst <= nearLast ? 0 : measured.length - 1;
      };
      let moved = false;
      let to = index;
      const move = (ev: PointerEvent): void => {
        if (!moved && Math.abs(along(ev) - origin) < THRESHOLD) return;
        moved = true;
        live.current = true;
        to = landing(along(ev));
        setDrag({ axis, from: index, to });
      };
      const finish = (apply: boolean): void => {
        win.removeEventListener("pointermove", move);
        win.removeEventListener("pointerup", up);
        win.removeEventListener("pointercancel", cancel);
        win.removeEventListener("keydown", key, true);
        setDrag(null);
        if (!moved) {
          if (apply) onClick(axis, index, grip);
        } else if (apply && to !== index) onDrop(axis, index, to);
        win.setTimeout(() => {
          live.current = false;
        }, 0);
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
    [lines, onClick, onDrop],
  );
  return { drag: enabled ? drag : null, start };
}

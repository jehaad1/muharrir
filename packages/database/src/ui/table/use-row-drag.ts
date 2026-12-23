import { autoscrollStep, rectOf } from "@muharrir/react";
import { useRef, useState } from "react";
import type { RowPosition } from "../../adapter.ts";
import type { Row } from "../../model.ts";
import { followPress, swallowClick } from "../press-drag.ts";

/** Options of {@link useRowDrag}. */
export interface RowDragOptions {
  /** The positioned body the rows live in (hit testing) and the scroller (autoscroll). */
  readonly body: HTMLElement | null;
  readonly scroller: HTMLElement | null;
  readonly rows: readonly Row[];
  readonly height: number;
  readonly enabled: boolean;
  /** Called once on drop with the new and the previous position (for the undo entry). */
  readonly onMove: (row: Row, at: RowPosition, previous: RowPosition) => void;
}

/**
 * Pointer-driven row reordering: the drop gap comes from the pointer's offset in the body (rows have a fixed height),
 * the scroller autoscrolls near its edges, one `onMove` on drop. Geometry is read only through `rectOf` (docs/internals/geometry.md).
 */
export function useRowDrag({ body, scroller, rows, height, enabled, onMove }: RowDragOptions): {
  readonly drag: { readonly rowId: string; readonly target: number } | null;
  readonly start: (row: Row, e: React.PointerEvent<HTMLElement>) => void;
  /** True for the click that ends a drag. */
  readonly wasDragged: () => boolean;
} {
  const dragged = useRef(false);
  const [drag, setDrag] = useState<{ rowId: string; target: number } | null>(null);
  const start = (row: Row, e: React.PointerEvent<HTMLElement>): void => {
    const win = body?.ownerDocument.defaultView;
    if (!body || !win || !enabled || e.button !== 0) return;
    e.preventDefault();
    const from = rows.findIndex((r) => r.id === row.id);
    let target = from;
    let pressed: number | undefined = e.clientY;
    followPress(win, e, {
      handle: true,
      onFrame: (at, elapsed) => {
        if (!autoscrollStep(scroller, win, at.y, elapsed, win.innerHeight, pressed))
          pressed = undefined;
        target = Math.max(0, Math.min(rows.length, Math.round((at.y - rectOf(body).top) / height)));
        setDrag({ rowId: row.id, target });
      },
      onEnd: ({ moved, apply }) => {
        setDrag(null);
        if (moved) swallowClick(win, dragged);
        if (!moved || !apply || target === from || target === from + 1) return;
        const others = rows.filter((r) => r.id !== row.id);
        const before = others[target > from ? target - 1 : target];
        const after = others[others.length - 1];
        const prev = rows[from - 1];
        const next = rows[from + 1];
        const previous = next ? { before: next.id } : prev ? { after: prev.id } : {};
        onMove(row, before ? { before: before.id } : after ? { after: after.id } : {}, previous);
      },
    });
  };
  return { drag, start, wasDragged: () => dragged.current };
}

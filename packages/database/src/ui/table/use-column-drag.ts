import { rectOf } from "@muharrir/react";
import { useCallback, useRef, useState } from "react";
import type { FieldId } from "../../model.ts";
import { scrollSideways } from "../edge-scroll.ts";
import { followPress, swallowClick } from "../press-drag.ts";
import type { Column } from "./layout.ts";

/** The reorder in progress: which column is dragged and where it would land (indexes among the visible columns). */
export interface ColumnDrag {
  readonly from: number;
  readonly to: number;
}

/** Options of {@link useColumnDrag}. */
export interface ColumnDragOptions {
  readonly columns: readonly Column[];
  readonly dir: "ltr" | "rtl";
  readonly enabled: boolean;
  readonly onMove: (field: FieldId, to: number) => void;
}

/**
 * Dragging a column header by its label: a click (less than a few pixels) still sorts, a drag reorders. The landing
 * column comes from the pointer's offset along the header row from the inline start (mirrored in RTL), so frozen and
 * resized columns need no special case. A finger rests on the label before it drags. The click that ends a drag is swallowed (`wasDragged`).
 */
export function useColumnDrag({ columns, dir, enabled, onMove }: ColumnDragOptions): {
  readonly drag: ColumnDrag | null;
  readonly start: (index: number, e: React.PointerEvent<HTMLElement>) => void;
  readonly wasDragged: () => boolean;
} {
  const [drag, setDrag] = useState<ColumnDrag | null>(null);
  const swallow = useRef(false);
  const start = useCallback(
    (index: number, e: React.PointerEvent<HTMLElement>) => {
      const label = e.currentTarget;
      const win = label.ownerDocument.defaultView;
      const row = label.closest<HTMLElement>('[role="row"]');
      const column = columns[index];
      if (!enabled || !win || !row || !column || e.button !== 0) return;
      const scroller = label.closest<HTMLElement>(".muharrir-db-scroll");
      let to = index;
      const landing = (clientX: number): number => {
        const box = rectOf(row);
        const x = dir === "rtl" ? box.right - clientX : clientX - box.left;
        if (x <= (columns[0]?.offset ?? 0)) return 0;
        const hit = columns.findIndex((c) => x >= c.offset && x < c.offset + c.width);
        return hit < 0 ? columns.length - 1 : hit;
      };
      followPress(win, e, {
        axis: "x",
        onFrame: (at, elapsed) => {
          if (scroller) scrollSideways(scroller, at.x, elapsed);
          to = landing(at.x);
          setDrag({ from: index, to });
        },
        onEnd: ({ moved, apply }) => {
          setDrag(null);
          if (!moved) return;
          swallowClick(win, swallow);
          if (apply && to !== index) onMove(column.field.id, to);
        },
      });
    },
    [columns, dir, enabled, onMove],
  );
  return { drag: enabled ? drag : null, start, wasDragged: () => swallow.current };
}

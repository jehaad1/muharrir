import { rectOf } from "@muharrir/react";
import { useCallback, useState } from "react";
import { scrollSideways } from "./edge-scroll.ts";
import { followPress } from "./press-drag.ts";

/** The column reorder in progress: the dragged column key and the index it would take among all columns. */
export interface ColumnReorder {
  readonly key: string;
  readonly to: number;
}

/** Options of {@link useColumnReorder}. */
export interface ColumnReorderOptions {
  readonly board: HTMLElement | null;
  readonly dir: "ltr" | "rtl";
  readonly enabled: boolean;
  /** Called on drop with the dragged column key and its new index among the columns. */
  readonly onMove: (key: string, to: number) => void;
}

/**
 * Dragging a board column by its grip. The landing index is the number of OTHER columns whose center lies before the
 * pointer in reading direction (so RTL needs no special case beyond the comparison); `Esc` cancels (and does not also
 * leave the block). Geometry is read through `rectOf` only (docs/internals/geometry.md).
 */
export function useColumnReorder({ board, dir, enabled, onMove }: ColumnReorderOptions): {
  readonly reorder: ColumnReorder | null;
  readonly start: (key: string, e: React.PointerEvent<HTMLElement>) => void;
} {
  const [reorder, setReorder] = useState<ColumnReorder | null>(null);
  const start = useCallback(
    (key: string, e: React.PointerEvent<HTMLElement>) => {
      const win = board?.ownerDocument.defaultView;
      if (!enabled || !board || !win || e.button !== 0) return;
      e.preventDefault();
      let to = -1;
      const landing = (x: number): number => {
        const others = [...board.querySelectorAll<HTMLElement>("[data-column]")].filter(
          (el) => el.dataset["column"] !== key,
        );
        let index = 0;
        for (const el of others) {
          const r = rectOf(el);
          const center = r.left + r.width / 2;
          if (dir === "rtl" ? center > x : center < x) index++;
        }
        return index;
      };
      followPress(win, e, {
        axis: "x",
        handle: true,
        onFrame: (at, elapsed) => {
          scrollSideways(board, at.x, elapsed);
          to = landing(at.x);
          setReorder({ key, to });
        },
        onEnd: ({ moved, apply }) => {
          setReorder(null);
          if (moved && apply && to >= 0) onMove(key, to);
        },
      });
    },
    [board, dir, enabled, onMove],
  );
  return { reorder: enabled ? reorder : null, start };
}

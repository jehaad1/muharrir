import { autoscrollStep, rectOf } from "@muharrir/react";
import { useCallback, useRef, useState } from "react";
import { scrollSideways } from "./edge-scroll.ts";
import { followPress, type PressPoint, swallowClick } from "./press-drag.ts";

/** Where a card would land. */
export interface BoardDrop {
  readonly column: string | null;
  readonly index: number;
}

/** Options of {@link useCardDrag}. */
export interface CardDragOptions {
  /** The scrolling board element (hit testing and autoscroll). */
  readonly board: HTMLElement | null;
  readonly onDrop: (rowId: string, from: string | null, to: BoardDrop) => void;
  readonly enabled: boolean;
}

/**
 * Pointer-driven card dragging: from anywhere on the card (a finger rests on it first), or at once from the grip.
 * Hit testing reads geometry only through `rectOf` (docs/internals/geometry.md): the column under the pointer comes from
 * `elementsFromPoint`, the index from the cards' midpoints. A drop where nothing changes is ignored by the caller.
 */
export function useCardDrag({ board, onDrop, enabled }: CardDragOptions): {
  readonly dragging: { readonly rowId: string; readonly drop: BoardDrop | null } | null;
  readonly start: (rowId: string, from: string | null, e: React.PointerEvent<HTMLElement>) => void;
  /** True for the click that ends a drag (so the card is not opened by it). */
  readonly wasDragged: () => boolean;
} {
  const [dragging, setDragging] = useState<{ rowId: string; drop: BoardDrop | null } | null>(null);
  const active = useRef(false);
  const start = useCallback(
    (rowId: string, from: string | null, e: React.PointerEvent<HTMLElement>) => {
      const win = board?.ownerDocument.defaultView;
      if (!enabled || !board || !win || e.button !== 0) return;
      if ((e.target as HTMLElement).closest("a,input,textarea,select,[role=checkbox]")) return;
      const grip = (e.target as HTMLElement).closest("[data-grip]") !== null;
      let drop: BoardDrop | null = null;
      const resolve = (pos: PressPoint): void => {
        const doc = board.ownerDocument;
        const hit = doc
          .elementsFromPoint(pos.x, pos.y)
          .find((el) => el instanceof win.HTMLElement && el.hasAttribute("data-column")) as
          | HTMLElement
          | undefined; // as-ok: filtered by instanceof
        if (!hit) {
          drop = null;
        } else {
          const cards = [...hit.querySelectorAll<HTMLElement>("[data-row]")].filter(
            (c) => c.dataset["row"] !== rowId,
          );
          let index = cards.length;
          for (let i = 0; i < cards.length; i++) {
            const r = rectOf(cards[i] as HTMLElement); // as-ok: index in range
            if (pos.y < r.top + r.height / 2) {
              index = i;
              break;
            }
          }
          const key = hit.dataset["column"] ?? "";
          drop = { column: key === "\u0000" ? null : key, index };
        }
        setDragging({ rowId, drop });
      };
      let pressed: number | undefined = e.clientY;
      followPress(win, e, {
        handle: grip,
        onStart: () => {
          active.current = true;
        },
        onFrame: (at, elapsed) => {
          if (!autoscrollStep(board, win, at.y, elapsed, win.innerHeight, pressed))
            pressed = undefined;
          scrollSideways(board, at.x, elapsed);
          resolve(at);
        },
        onEnd: ({ moved, apply }) => {
          setDragging(null);
          if (!moved) return;
          swallowClick(win, active); // the click that ends a drag must not open the card
          if (apply && drop) onDrop(rowId, from, drop);
        },
      });
    },
    [board, enabled, onDrop],
  );
  return { dragging, start, wasDragged: () => active.current };
}

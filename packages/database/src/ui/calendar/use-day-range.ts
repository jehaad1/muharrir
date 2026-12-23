import { useCallback, useRef, useState } from "react";
import { followPress, swallowClick } from "../press-drag.ts";

/** The days a drag currently covers (inclusive, `from` is where the press started). */
export interface DayRange {
  readonly from: number;
  readonly to: number;
}

/** Options of {@link useDayRange}. */
export interface DayRangeOptions {
  readonly enabled: boolean;
  /** Called on release with the first and last day (`data-day` values, UTC midnight ms). */
  readonly onCreate: (from: number, to: number) => void;
}

/**
 * Dragging across empty days creates an event spanning them. The day under the pointer comes from `elementsFromPoint`
 * (`data-day`), so no layout is read. Only a press on the cell itself counts (events, buttons and links keep their own
 * gestures); a plain click is left to the day's "+" button. A finger rests on the first day before it drags.
 */
export function useDayRange({ enabled, onCreate }: DayRangeOptions): {
  readonly range: DayRange | null;
  readonly start: (day: number, e: React.PointerEvent<HTMLElement>) => void;
  readonly wasDragged: () => boolean;
} {
  const [range, setRange] = useState<DayRange | null>(null);
  const dragged = useRef(false);
  const start = useCallback(
    (day: number, e: React.PointerEvent<HTMLElement>) => {
      const win = e.currentTarget.ownerDocument.defaultView;
      if (!enabled || !win || e.button !== 0) return;
      if ((e.target as HTMLElement).closest("button,a,input,select,[data-event]")) return;
      const doc = e.currentTarget.ownerDocument;
      const dayAt = (x: number, y: number): number | null => {
        const hit = doc
          .elementsFromPoint(x, y)
          .find((el) => el instanceof win.HTMLElement && el.dataset["day"] !== undefined) as
          | HTMLElement
          | undefined; // as-ok: filtered by instanceof
        return hit?.dataset["day"] ? Number(hit.dataset["day"]) : null;
      };
      let to = day;
      followPress(win, e, {
        onMove: (at) => {
          dragged.current = true;
          to = dayAt(at.x, at.y) ?? to;
          setRange({ from: day, to });
        },
        onEnd: ({ moved, apply }) => {
          setRange(null);
          if (moved) swallowClick(win, dragged);
          if (moved && apply && to !== day) onCreate(day, to);
        },
      });
    },
    [enabled, onCreate],
  );
  return { range, start, wasDragged: () => dragged.current };
}

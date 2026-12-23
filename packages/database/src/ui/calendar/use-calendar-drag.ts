import { useCallback, useRef, useState } from "react";
import { followPress, swallowClick } from "../press-drag.ts";

/** Options of {@link useCalendarDrag}. */
export interface CalendarDragOptions {
  readonly enabled: boolean;
  /** Called on drop with the whole days the event moved by. */
  readonly onDrop: (rowId: string, days: number) => void;
}

/**
 * Pointer dragging of calendar events to another day. Touch needs a press-and-hold (350 ms) before the drag starts, so
 * a swipe still scrolls the month; the event popover remains the other way to reschedule. The day under the pointer
 * comes from `elementsFromPoint` (`data-day` = day start in ms): no layout reads at all. `Esc` cancels.
 */
export function useCalendarDrag({ enabled, onDrop }: CalendarDragOptions): {
  readonly hover: number | null;
  readonly draggingId: string | null;
  readonly start: (rowId: string, day: number, e: React.PointerEvent<HTMLElement>) => void;
  readonly wasDragged: () => boolean;
} {
  const [hover, setHover] = useState<number | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragged = useRef(false);
  const start = useCallback(
    (rowId: string, day: number, e: React.PointerEvent<HTMLElement>) => {
      const win = e.currentTarget.ownerDocument.defaultView;
      if (!enabled || !win || e.button !== 0) return;
      const doc = e.currentTarget.ownerDocument;
      const dayAt = (x: number, y: number): number | null => {
        const cell = doc
          .elementsFromPoint(x, y)
          .find((el) => el instanceof win.HTMLElement && el.dataset["day"] !== undefined) as
          | HTMLElement
          | undefined; // as-ok: filtered by instanceof
        return cell?.dataset["day"] ? Number(cell.dataset["day"]) : null;
      };
      const originDay = dayAt(e.clientX, e.clientY) ?? day;
      let target = originDay;
      followPress(win, e, {
        onStart: () => {
          dragged.current = true;
          setDraggingId(rowId);
        },
        onMove: (at) => {
          const hit = dayAt(at.x, at.y);
          if (hit === null) return;
          target = hit;
          setHover(hit);
        },
        onEnd: ({ moved, apply }) => {
          setHover(null);
          setDraggingId(null);
          if (!moved) return;
          swallowClick(win, dragged);
          if (apply && target !== originDay)
            onDrop(rowId, Math.round((target - originDay) / 86_400_000));
        },
      });
    },
    [enabled, onDrop],
  );
  return { hover, draggingId, start, wasDragged: () => dragged.current };
}

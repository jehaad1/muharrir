import { useCallback, useRef, useState } from "react";
import { SNAP_MINUTES, snap } from "../../view/time-math.ts";
import { followPress, swallowClick } from "../press-drag.ts";

/** Which part of an event a pointer gesture grabbed. */
export type TimeDragKind = "move" | "resize";

/** Options of {@link useTimeDrag}. */
export interface TimeDragOptions {
  readonly enabled: boolean;
  /** Rendered height of one hour in CSS px (the grid sets it, so no layout is ever measured). */
  readonly hourPx: number;
  /** Move: whole days and snapped minutes. */
  readonly onMove: (rowId: string, minutes: number, days: number) => void;
  /** Resize: snapped minutes added to the end. */
  readonly onResize: (rowId: string, minutes: number) => void;
}

/** The gesture in progress (what the grid previews). */
export interface TimeDragPreview {
  readonly id: string;
  readonly kind: TimeDragKind;
  readonly minutes: number;
  readonly days: number;
}

const DAY = 86_400_000;

/**
 * Pointer dragging on the time grid: vertical movement becomes snapped minutes (the hour height is known, nothing is
 * measured), the column under the pointer (`data-day` via `elementsFromPoint`) becomes whole days. Touch needs a press-and-hold (350 ms)
 * before a drag starts; a swipe scrolls the grid as usual. `Esc` cancels.
 */
export function useTimeDrag({ enabled, hourPx, onMove, onResize }: TimeDragOptions): {
  readonly preview: TimeDragPreview | null;
  readonly hoverDay: number | null;
  readonly start: (
    kind: TimeDragKind,
    rowId: string,
    day: number,
    e: React.PointerEvent<HTMLElement>,
  ) => void;
  readonly wasDragged: () => boolean;
} {
  const [preview, setPreview] = useState<TimeDragPreview | null>(null);
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const dragged = useRef(false);
  const start = useCallback(
    (kind: TimeDragKind, rowId: string, day: number, e: React.PointerEvent<HTMLElement>) => {
      const win = e.currentTarget.ownerDocument.defaultView;
      if (!enabled || !win || e.button !== 0) return;
      const doc = e.currentTarget.ownerDocument;
      const originY = e.clientY;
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
      let minutes = 0;
      const days = (): number => (kind === "move" ? Math.round((target - originDay) / DAY) : 0);
      followPress(win, e, {
        onStart: () => {
          dragged.current = true;
        },
        onMove: (at) => {
          minutes = snap(((at.y - originY) / hourPx) * 60);
          if (kind === "move") {
            target = dayAt(at.x, at.y) ?? target;
            setHoverDay(target);
          }
          setPreview({ id: rowId, kind, minutes, days: days() });
        },
        onEnd: ({ moved, apply }) => {
          setPreview(null);
          setHoverDay(null);
          if (!moved) return;
          swallowClick(win, dragged);
          if (!apply) return;
          if (kind === "move" && (minutes !== 0 || days() !== 0)) onMove(rowId, minutes, days());
          else if (kind === "resize" && Math.abs(minutes) >= SNAP_MINUTES) onResize(rowId, minutes);
        },
      });
    },
    [enabled, hourPx, onMove, onResize],
  );
  return { preview, hoverDay, start, wasDragged: () => dragged.current };
}

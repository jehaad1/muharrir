import { useCallback, useRef, useState } from "react";
import { DAY_MINUTES } from "../../view/time-math.ts";
import { followPress, swallowClick } from "../press-drag.ts";

/** The slot a drag down a day column covers (minutes of the day, `from` is where the press started). */
export interface TimeRange {
  readonly day: number;
  readonly from: number;
  readonly to: number;
}

/** Options of {@link useTimeRange}. */
export interface TimeRangeOptions {
  readonly enabled: boolean;
  /** Rendered height of one hour in CSS px (the grid sets it, so no layout is ever measured). */
  readonly hourPx: number;
  readonly onCreate: (day: number, from: number, to: number) => void;
}

/**
 * Dragging down an empty day column of the hour grid creates a timed event spanning the covered slots. The press point
 * comes from the event's own `offsetY`, the extent from vertical pointer travel over the known hour height; the column
 * stays the one the press started in. A click (no drag) keeps its own 30-minute behavior; a finger rests on the slot before it drags.
 */
export function useTimeRange({ enabled, hourPx, onCreate }: TimeRangeOptions): {
  readonly range: TimeRange | null;
  readonly start: (day: number, e: React.PointerEvent<HTMLElement>) => void;
  readonly wasDragged: () => boolean;
} {
  const [range, setRange] = useState<TimeRange | null>(null);
  const dragged = useRef(false);
  const start = useCallback(
    (day: number, e: React.PointerEvent<HTMLElement>) => {
      const win = e.currentTarget.ownerDocument.defaultView;
      if (!enabled || !win || e.button !== 0) return;
      if (e.target !== e.currentTarget) return; // an event or the now line keeps its own gesture
      const from = Math.max(0, Math.min(DAY_MINUTES, (e.nativeEvent.offsetY / hourPx) * 60));
      const originY = e.clientY;
      let to = from;
      followPress(win, e, {
        axis: "y",
        onMove: (at) => {
          dragged.current = true;
          to = Math.max(0, Math.min(DAY_MINUTES, from + ((at.y - originY) / hourPx) * 60));
          setRange({ day, from, to });
        },
        onEnd: ({ moved, apply }) => {
          setRange(null);
          if (moved) swallowClick(win, dragged);
          if (moved && apply) onCreate(day, from, to);
        },
      });
    },
    [enabled, hourPx, onCreate],
  );
  return { range, start, wasDragged: () => dragged.current };
}

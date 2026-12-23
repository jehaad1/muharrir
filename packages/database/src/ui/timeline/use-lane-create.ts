import { rectOf } from "@muharrir/react";
import { useCallback, useState } from "react";
import { msAt, type Scale } from "../../view/timeline-math.ts";
import { followPress } from "../press-drag.ts";

/** The days a lane drag covers (inclusive; `from` is where the press started). */
export interface LaneRange {
  readonly from: number;
  readonly to: number;
}

/** Options of {@link useLaneCreate}. */
export interface LaneCreateOptions {
  readonly enabled: boolean;
  readonly scale: Scale;
  readonly dir: "ltr" | "rtl";
  /** Called on release: a drag covers its days, a plain click one day. */
  readonly onCreate: (from: number, to: number) => void;
}

/**
 * The "new item" lane at the end of the timeline: press on a day and drag across days to create an item spanning them
 * (a click creates a one-day item). Day = distance from the lane's inline start over the zoom's px-per-day, so the lane
 * is measured once per move through `rectOf` (docs/internals/geometry.md). A finger taps, or rests on the first day and then drags.
 */
export function useLaneCreate({ enabled, scale, dir, onCreate }: LaneCreateOptions): {
  readonly range: LaneRange | null;
  readonly start: (e: React.PointerEvent<HTMLElement>) => void;
} {
  const [range, setRange] = useState<LaneRange | null>(null);
  const start = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const lane = e.currentTarget;
      const win = lane.ownerDocument.defaultView;
      if (!enabled || !win || e.button !== 0) return;
      const dayAt = (clientX: number): number => {
        const box = rectOf(lane);
        const x = dir === "rtl" ? box.right - clientX : clientX - box.left;
        return msAt(scale, Math.max(0, x));
      };
      const from = dayAt(e.clientX);
      let to = from;
      followPress(win, e, {
        axis: "x",
        onMove: (at) => {
          to = dayAt(at.x);
          setRange({ from, to });
        },
        onEnd: ({ apply }) => {
          setRange(null);
          if (apply) onCreate(Math.min(from, to), Math.max(from, to));
        },
      });
    },
    [enabled, scale, dir, onCreate],
  );
  return { range, start };
}

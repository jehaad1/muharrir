import { useMemo } from "react";
import { type CalendarSystem, DAY, monthGrid, startOfWeek } from "../../view/calendar-math.ts";
import { weekRangeLabel } from "../../view/week-label.ts";
import { useDatabaseUI } from "../context.tsx";

/** The weeks a calendar mode shows around `anchor` (a day in ms), and what its heading says. */
export function useCalendarRange(
  mode: "month" | "week" | "day",
  anchor: number,
  calendar: CalendarSystem,
  weekStart: number,
): { readonly weeks: ReturnType<typeof monthGrid>; readonly heading: string } {
  const { ctx, t } = useDatabaseUI();
  const weeks = useMemo(() => {
    if (mode === "month") return monthGrid(anchor, calendar, weekStart);
    const first = mode === "week" ? startOfWeek(anchor, weekStart) : anchor;
    return [
      Array.from({ length: mode === "week" ? 7 : 1 }, (_, i) => ({
        ms: first + i * DAY,
        inMonth: true,
        day: Number(
          new Intl.DateTimeFormat("en-u-nu-latn", {
            calendar,
            timeZone: "UTC",
            day: "numeric",
          }).format(first + i * DAY),
        ),
      })),
    ];
  }, [mode, anchor, calendar, weekStart]);
  const heading = useMemo(() => {
    const fmt = (o: Intl.DateTimeFormatOptions): string =>
      new Intl.DateTimeFormat(`${ctx.locale}-u-ca-${calendar}`, { timeZone: "UTC", ...o }).format(
        anchor,
      );
    return mode === "month"
      ? fmt({ month: "long", year: "numeric" })
      : mode === "week"
        ? weekRangeLabel(
            weeks[0]?.[0]?.ms ?? anchor,
            weeks[0]?.[6]?.ms ?? anchor,
            ctx.locale,
            calendar,
            t("database.calendar.rangeTo"),
          )
        : fmt({ dateStyle: "full" });
  }, [mode, anchor, calendar, ctx.locale, weeks, t]);
  return { weeks, heading };
}

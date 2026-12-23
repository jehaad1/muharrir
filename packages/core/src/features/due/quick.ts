/**
 * The date popover's four tiles (Today, Tomorrow, Weekend, Next week): one rule, shared with the native apps
 * (`docs/internals/due-dates.md` holds the case table they mirror).
 */
import { addDays, day0 } from "./days.ts";

/** A tile of the date popover. */
export type QuickId = "today" | "tomorrow" | "weekend" | "nextWeek";

/** A tile and the day it stands for (local midnight). */
export interface QuickDay {
  readonly id: QuickId;
  readonly date: Date;
}

/**
 * The popover's tiles for `today`, each on its own day, always in this order (people tap by position; the date under
 * each name tells the day):
 * - Today, then Tomorrow.
 * - Weekend: the next weekend start after today (on the weekend itself, the next one).
 * - Next week: the first day of the next week (`weekStart`, 0 Sunday to 6 Saturday).
 * Tiles take their days in that order; a tile whose day an earlier tile holds moves on one day at a time until its day
 * is free, so it stays inside its own span (Friday, weekend from Saturday: Weekend is Sunday; Saturday, week from
 * Sunday: Next week is Monday).
 *
 * @example
 * quickDays(new Date(2026, 11, 12), 0, 6); // today Dec 12, tomorrow Dec 13, weekend Dec 19, next week Dec 14
 * @since 1.0.0
 */
export function quickDays(today: Date, weekStart: number, weekend: number): QuickDay[] {
  const t = day0(today);
  const wd = t.getDay();
  const held: number[] = [];
  const take = (id: QuickId, first: Date): QuickDay => {
    let date = first;
    while (held.includes(date.getTime())) date = addDays(date, 1);
    held.push(date.getTime());
    return { id, date };
  };
  return [
    take("today", t),
    take("tomorrow", addDays(t, 1)),
    take("weekend", addDays(t, 1 + ((weekend - wd + 6) % 7))),
    take("nextWeek", addDays(t, 7 - ((wd - weekStart + 7) % 7))),
  ];
}

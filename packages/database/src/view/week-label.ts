import type { CalendarSystem } from "./calendar-math.ts";

/**
 * The heading of a week: its first and last day as one range, "Mar 8 to 14, 2026" or "8 إلى 14 مارس 2026". `Intl`
 * writes the range with a dash; the house style has none in copy, so the dash `Intl` puts between the two ends is
 * replaced by the language's own word (`to`, from the message catalogue).
 *
 * @example
 * weekRangeLabel(Date.UTC(2026, 2, 8), Date.UTC(2026, 2, 14), "en", "gregory", "to") // "Mar 8 to 14, 2026"
 * @since 1.0.0
 */
export function weekRangeLabel(
  first: number,
  last: number,
  locale: string,
  calendar: CalendarSystem,
  to: string,
): string {
  const parts = new Intl.DateTimeFormat(`${locale}-u-ca-${calendar}`, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).formatRangeToParts(first, last);
  return parts
    .map((p) =>
      p.type === "literal" && p.source === "shared" && /[‒-―-]/.test(p.value) ? ` ${to} ` : p.value,
    )
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

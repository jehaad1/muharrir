const pad = (n: number): string => String(n).padStart(2, "0");

/** The calendar date of `d` in the viewer's zone as `YYYY-MM-DD` (a date-only value carries no time zone). */
export const localDate = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Is `value` a real calendar date (`2024-02-30` is not) in a plausible range (EC-DAT-04)? */
export function isValidDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1000) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Is `value` a valid all-day date or an ISO datetime with an explicit offset? */
export function isValidDateValue(value: string): boolean {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return isValidDate(value);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value))
    return false;
  return isValidDate(value.slice(0, 10)) && !Number.isNaN(Date.parse(value));
}

/**
 * Format a stored value for display in `locale` (`calendar` selects e.g. `islamic-umalqura`); `null` = invalid.
 * @example
 * ```tsx
 * import { formatDateValue } from "@muharrir/core";
 *
 * formatDateValue("2026-12-23", false, { locale: "en" });
 * ```
 */
export function formatDateValue(
  value: string,
  hasTime: boolean,
  options: {
    readonly locale: string;
    readonly calendar?: string | null;
    readonly timeZone?: string;
  },
): string | null {
  if (!isValidDateValue(value)) return null;
  const base: Intl.DateTimeFormatOptions = {
    dateStyle: "medium",
    ...(options.calendar ? { calendar: options.calendar } : {}),
  };
  try {
    if (value.length === 10)
      // A date-only value is a calendar date: format it at noon UTC in UTC so no zone can move it to a neighbor day.
      return new Intl.DateTimeFormat(options.locale, { ...base, timeZone: "UTC" }).format(
        new Date(`${value}T12:00:00Z`),
      );
    return new Intl.DateTimeFormat(options.locale, {
      ...base,
      ...(hasTime ? { timeStyle: "short" as const } : {}),
      ...(options.timeZone ? { timeZone: options.timeZone } : {}),
    }).format(new Date(value));
  } catch {
    return null;
  }
}

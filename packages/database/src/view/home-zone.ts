import type { CellValue, Row } from "../model.ts";

/** An IANA zone id the platform knows (`Asia/Riyadh`), or `null`. */
export function validZone(zone: unknown): string | null {
  if (typeof zone !== "string" || zone.trim() === "") return null;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone.trim() });
    return zone.trim();
  } catch {
    return null;
  }
}

/** Start instant (ISO) of a date cell, or `null`. */
function startOf(value: CellValue | undefined): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && !Array.isArray(value) && "start" in value) {
    const start = (value as { start?: unknown }).start; // as-ok: narrowed by `in`
    return typeof start === "string" ? start : null;
  }
  return null;
}

/**
 * An event's own ("home") time: the start time in the zone named by the row's zone field, shown next to the grid time
 * (which is always in the view's zone). `null` when the row has no valid zone, the zone equals the view's, or the date
 * has no time of day.
 *
 * @example
 * homeTime(row, "tz", dateFieldId, "Europe/Paris", "en") // "10:00 AM"  (the row says America/New_York)
 * @since 1.0.0
 */
export function homeTime(
  row: Row,
  zoneFieldId: string,
  dateFieldId: string,
  viewZone: string,
  locale: string,
): { time: string; zone: string } | null {
  const zone = validZone(row.values[zoneFieldId]);
  if (!zone || zone === viewZone) return null;
  const iso = startOf(row.values[dateFieldId] as CellValue | undefined);
  if (!iso || !/T\d{2}:\d{2}/.test(iso)) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone: zone }).format(at);
  return { time, zone };
}

/** A zone as people say it: `America/New_York` → `New York`. */
export const zoneCity = (zone: string): string =>
  (zone.split("/").pop() ?? zone).replaceAll("_", " ");

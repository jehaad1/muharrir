/** Spreadsheet date helpers (Excel serials, 1900 system with its fictional 1900-02-29). */

const MS_PER_DAY = 86_400_000;
// Excel's day 1 is 1900-01-01 but it counts a non-existent 1900-02-29: from serial 61 on, day 0 is 1899-12-30.
const EPOCH_1900 = Date.UTC(1899, 11, 30);
const EPOCH_1904 = Date.UTC(1904, 0, 1);

/** Built-in number-format ids that are dates/times (ECMA-376 §18.8.30). */
// module-state-ok: immutable lookup, never mutated
const BUILTIN_DATE_IDS: ReadonlySet<number> = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51,
  52, 53, 54, 55, 56, 57, 58,
]);

/** Does a custom number-format code display a date or time (`yyyy-mm-dd`, `h:mm`) rather than a number? */
export function isDateFormat(code: string): boolean {
  // Drop quoted literals, bracketed sections ([Red], [$-409]) and escaped characters before looking for tokens.
  const bare = code
    .replace(/"[^"]*"/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\\./g, "");
  return /[ymdhs]/i.test(bare.replace(/General/gi, ""));
}

/** Is style format `id` (with the workbook's custom `formats`) a date format? */
export function dateFormatId(id: number, formats: ReadonlyMap<number, string>): boolean {
  const custom = formats.get(id);
  return custom === undefined ? BUILTIN_DATE_IDS.has(id) : isDateFormat(custom);
}

/**
 * An Excel serial as `YYYY-MM-DD` (whole days) or `YYYY-MM-DDTHH:MM:SS` (a time part), without any time-zone
 * conversion: a spreadsheet cell has no zone, so neither does the result (EC-LSS-12).
 */
export function serialToIso(serial: number, system1904 = false): string | null {
  if (!Number.isFinite(serial) || serial < 0 || serial > 2_958_465) return null;
  const days = Math.floor(serial);
  const ms = Math.round((serial - days) * MS_PER_DAY);
  const base = system1904 ? EPOCH_1904 : days < 61 ? Date.UTC(1899, 11, 31) : EPOCH_1900;
  const date = new Date(base + days * MS_PER_DAY + ms);
  const iso = date.toISOString();
  return ms === 0 ? iso.slice(0, 10) : iso.slice(0, 19);
}

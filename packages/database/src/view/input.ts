import type { ColorToken, DateValue, SelectOption } from "../model.ts";

const ARABIC_INDIC = /[٠-٩]/g;
const PERSIAN = /[۰-۹]/g;

/**
 * Parse a number typed by a person: Arabic-Indic and Persian digits, `٫` / `,` decimals, thousands separators and
 * spaces. `null` when it is not a number (the editor then keeps the old value instead of storing garbage).
 *
 * @example
 * parseNumberInput("١٬٢٣٤٫٥") // 1234.5
 * @since 1.0.0
 */
export function parseNumberInput(text: string): number | null {
  let s = text
    .replace(ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(PERSIAN, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[٬\s' ]/g, "")
    .replace("٫", ".")
    .replace("−", "-");
  if (s === "") return null;
  if (s.includes(",") && s.includes(".")) s = s.replace(/,/g, "");
  else if ((s.match(/,/g) ?? []).length === 1 && !/,\d{3}$/.test(s)) s = s.replace(",", ".");
  else s = s.replace(/,/g, "");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** A stable, unused id for a new select option. */
export function nextOptionId(options: readonly SelectOption[]): string {
  const used = new Set(options.map((o) => o.id));
  let n = options.length + 1;
  while (used.has(`o${n}`)) n++;
  return `o${n}`;
}

const COLORS: readonly ColorToken[] = [
  "gray",
  "blue",
  "green",
  "orange",
  "purple",
  "pink",
  "yellow",
  "red",
  "brown",
];

/** Color for the n-th option (cycles the palette so neighbors differ). */
export const colorForOption = (index: number): ColorToken =>
  COLORS[index % COLORS.length] ?? "gray";

/** `<input type="date|datetime-local">` value of a stored date (datetimes are stored in UTC, edited in local time). */
export function toDateInput(stored: string | undefined, withTime: boolean): string {
  if (!stored) return "";
  if (!withTime) return stored.slice(0, 10);
  const d = new Date(stored);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Stored form of an `<input>` date value (`""` → `undefined`). */
export function fromDateInput(input: string, withTime: boolean): string | undefined {
  if (!input) return undefined;
  if (!withTime) return input.slice(0, 10);
  const d = new Date(input);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/** Build the cell value from start / end inputs (a range needs a start; an end before the start swaps). */
export function dateCell(
  start: string | undefined,
  end: string | undefined,
): string | DateValue | null {
  if (!start) return null;
  if (!end) return start;
  return end < start ? { start: end, end: start } : { start, end };
}

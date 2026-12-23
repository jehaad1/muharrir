/** How a column or list of texts is compared. */
export type KeyKind = "text" | "number" | "date";

/** A sort key: `null` is blank (sorts last by default). */
export type SortKey = string | number | null;

const ARABIC_INDIC = /[٠-٩۰-۹]/g;
// module-state-ok: immutable patterns, used through `RegExp.test`/`String.replace` only (no `g` + `test`)
const CURRENCY =
  /^(?:[$€£¥₪₹₽₺₩฿₫]|USD|EUR|GBP|SAR|AED|EGP|ILS|JPY|ر\.س|د\.إ|ج\.م)\s*|\s*(?:[$€£¥₪₹₽₺₩฿₫]|USD|EUR|GBP|SAR|AED|EGP|ILS|JPY|ر\.س|د\.إ|ج\.م)$/giu;
const NUMBER = /^[+-]?\d{1,3}(?:[,٬\s]?\d{3})*(?:[.٫]\d+)?$|^[+-]?\d+(?:[.٫]\d+)?$/;

function normalizeDigits(s: string): string {
  return s.replace(ARABIC_INDIC, (d) => String((d.codePointAt(0) ?? 0x30) & 0xf));
}

/**
 * A number from display text: plain, grouped (`1,234.5`, Arabic `١٢٣٬٤٥٦٫٧`), currency (`$5`, `12 €`, `SAR 40`),
 * percent (`45%`, `٤٥٪`: the number before the sign) and accounting negatives (`(1,200)`); `null` when it is not one.
 */
export function toNumber(raw: string): number | null {
  let t = normalizeDigits(raw.trim())
    .replaceAll("٬", ",")
    .replaceAll("٫", ".")
    .replaceAll("٪", "%");
  let negative = false;
  const paren = /^\((.*)\)$/.exec(t);
  if (paren) {
    negative = true;
    t = paren[1] ?? "";
  }
  t = t.replace(CURRENCY, "").replace(/\s*%$/, "").trim();
  if (t === "" || !NUMBER.test(t)) return null;
  const n = Number(t.replace(/[,\s]/g, ""));
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

/** A timestamp from an ISO date (`2024-03-05`, with optional time) or `5 Mar 2024` / `Mar 5, 2024`; `null` otherwise. */
export function toDate(raw: string): number | null {
  const t = raw.trim();
  const textual =
    /^(?:\d{1,2}\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4})$/.test(t);
  if (!/^\d{4}-\d{2}-\d{2}/.test(t) && !textual) return null;
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? null : ms;
}

/** Detect the dominant type of a list of cell/block texts (`auto` sorting). */
export function detectKeyType(values: readonly string[]): KeyKind {
  const filled = values.map((v) => v.trim()).filter((v) => v !== "");
  if (filled.length === 0) return "text";
  if (filled.every((v) => toDate(v) !== null)) return "date";
  if (filled.every((v) => toNumber(v) !== null)) return "number";
  return "text";
}

/**
 * Some values read as numbers or dates and others do not (`12`, `n/a`, `7`): sorted as text, and the person is told
 * (EC-SRT-04) so the order is not mistaken for a numeric one.
 */
export function isMixed(values: readonly string[]): boolean {
  const filled = values.map((v) => v.trim()).filter((v) => v !== "");
  if (filled.length < 2) return false;
  const numeric = filled.filter((v) => toNumber(v) !== null).length;
  const dated = filled.filter((v) => toDate(v) !== null).length;
  return (numeric > 0 && numeric < filled.length) || (dated > 0 && dated < filled.length);
}

/** Keys of `texts` for a kind (`text` keeps the string; blank texts are `null`). */
export function keysOf(texts: readonly string[], kind: KeyKind): SortKey[] {
  return texts.map((t) => {
    if (t.trim() === "") return null;
    if (kind === "number") return toNumber(t);
    if (kind === "date") return toDate(t);
    return t;
  });
}

/** Comparison settings shared by list and table sorting. */
export interface CompareOptions {
  readonly direction?: "asc" | "desc";
  readonly locale?: string;
  readonly numeric?: boolean;
  readonly caseSensitive?: boolean;
  readonly blanksLast?: boolean;
}

/** One level of a (multi-)column sort: the keys of every item and how they compare. */
export interface SortLevel {
  readonly keys: readonly SortKey[];
  readonly options: CompareOptions;
}

/** Compare two keys of one level (`0` = tie): blanks last by default, numbers numerically, text by locale. */
function compareLevel(level: SortLevel, collator: Intl.Collator, a: number, b: number): number {
  const ka = level.keys[a] ?? null;
  const kb = level.keys[b] ?? null;
  const sign = level.options.direction === "desc" ? -1 : 1;
  if (ka === null || kb === null) {
    if (ka === kb) return 0;
    return (level.options.blanksLast ?? true)
      ? ka === null
        ? 1
        : -1
      : sign * (ka === null ? -1 : 1);
  }
  const cmp =
    typeof ka === "number" && typeof kb === "number"
      ? ka - kb
      : collator.compare(String(ka), String(kb));
  return sign * cmp;
}

/**
 * The order (indices) that sorts items by several levels — the first level decides, later ones break its ties (`A–Z by
 * Region, then 9–0 by Sales`). Stable: items equal on every level keep their order.
 *
 * @example
 * orderOfLevels([{ keys: ["b", "a", "b"], options: {} }, { keys: [1, 2, 3], options: { direction: "desc" } }]); // [1, 2, 0]
 * @since 1.0.0
 */
export function orderOfLevels(levels: readonly SortLevel[]): number[] {
  const collators = levels.map(
    (l) =>
      new Intl.Collator(l.options.locale, {
        numeric: l.options.numeric ?? true,
        sensitivity: l.options.caseSensitive ? "variant" : "accent",
      }),
  );
  const count = levels[0]?.keys.length ?? 0;
  const order = Array.from({ length: count }, (_, k) => k);
  order.sort((a, b) => {
    for (let i = 0; i < levels.length; i++) {
      const level = levels[i];
      const collator = collators[i];
      if (!level || !collator) continue;
      const cmp = compareLevel(level, collator, a, b);
      if (cmp !== 0) return cmp;
    }
    return a - b;
  });
  return order;
}

/** The order (indices into `keys`) that sorts them; stable, blanks last by default, locale-aware text. */
export function orderOf(keys: readonly SortKey[], options: CompareOptions = {}): number[] {
  return orderOfLevels([{ keys, options }]);
}

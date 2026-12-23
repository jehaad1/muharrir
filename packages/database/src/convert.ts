import type { CellValue, Field, Row } from "./model.ts";
import { cellText, foldText, isEmpty, toTime, type ValueContext } from "./values.ts";

const isTruthyText = (s: string): boolean => ["true", "yes", "y", "1", "✓", "x", "نعم"].includes(s);

/**
 * Convert one stored value to another field type (best effort, never throws). `null` means "cannot convert" and the
 * caller decides between clearing the cell and keeping the old value (the convert / clear dialog).
 */
export function convertCell(
  from: Field,
  to: Field,
  value: CellValue,
  ctx: ValueContext,
): CellValue {
  if (isEmpty(value)) return null;
  // Links to rows of another database mean nothing against a different target.
  if (from.type === "relation" && to.type === "relation")
    return from.target === to.target ? value : null;
  if (from.type === to.type && from.type !== "select" && from.type !== "multiSelect") return value;
  const text = cellText(from, value, ctx);
  switch (to.type) {
    case "text":
    case "url":
    case "email":
    case "phone":
    case "person":
      return text;
    case "number":
    case "rating": {
      const n = typeof value === "number" ? value : Number(text.replace(/[,\s]/g, ""));
      return Number.isFinite(n)
        ? to.type === "rating"
          ? Math.max(0, Math.min(to.max ?? 5, Math.round(n)))
          : n
        : null;
    }
    case "checkbox":
      return typeof value === "boolean" ? value : isTruthyText(text.trim().toLocaleLowerCase());
    case "date": {
      const t = typeof value === "string" ? value : text;
      return Number.isNaN(toTime(t)) ? null : t;
    }
    case "select":
    case "multiSelect": {
      const labels = Array.isArray(value)
        ? value.map(String)
        : text.split(/\s*[,;]\s*/).filter(Boolean);
      const ids: string[] = [];
      for (const label of labels) {
        const wanted = foldText(
          from.type === "select" || from.type === "multiSelect"
            ? cellText(from, label, ctx)
            : label,
          ctx.locale,
        );
        const hit = to.options.find(
          (o) => foldText(o.label, ctx.locale) === wanted || o.id === label,
        );
        if (hit && !ids.includes(hit.id)) ids.push(hit.id);
      }
      if (ids.length === 0) return null;
      return to.type === "select" ? (ids[0] ?? null) : ids;
    }
    default:
      return null;
  }
}

/** What a type change would do to existing data (shown before the user chooses "convert" or "clear"). */
export interface ConversionPreview {
  readonly total: number;
  readonly converted: number;
  readonly lost: number;
  /** Up to 5 values that cannot be converted. */
  readonly examples: readonly string[];
}

/** Count what survives converting `from` → `to` over `rows`. */
export function previewConversion(
  rows: readonly Row[],
  from: Field,
  to: Field,
  ctx: ValueContext,
): ConversionPreview {
  let total = 0;
  let converted = 0;
  const examples: string[] = [];
  for (const row of rows) {
    const v = row.values[from.id] ?? null;
    if (isEmpty(v)) continue;
    total++;
    if (convertCell(from, to, v, ctx) === null) {
      if (examples.length < 5) examples.push(cellText(from, v, ctx));
    } else converted++;
  }
  return { total, converted, lost: total - converted, examples };
}

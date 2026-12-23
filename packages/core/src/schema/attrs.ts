/** Shared block attributes (`docs/internals/schema.md §3.1`); which subset a node carries is declared per feature. */
export interface BlockAttrs {
  readonly id: string | null;
  readonly dir: DirAttr | null;
  readonly textAlign: AlignAttr | null;
  readonly textColor: ColorValue | null;
  readonly backgroundColor: ColorValue | null;
  readonly indent: number | null;
  readonly lineHeight: LineHeightAttr | null;
}

/** Block text direction attribute. */
export type DirAttr = "auto" | "ltr" | "rtl";
/** Logical text alignment. */
export type AlignAttr = "start" | "center" | "end" | "justify";
/** Named color tokens (adaptive in dark mode). */
export type ColorToken =
  | "default"
  | "gray"
  | "brown"
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple"
  | "pink";
/** A color token, a background token (`red-bg`) or a validated hex value. */
export type ColorValue = ColorToken | `${ColorToken}-bg` | `#${string}`;
/** Line height attribute. */
export type LineHeightAttr = "tight" | "normal" | "relaxed" | "loose" | number;

const TOKENS: readonly string[] = [
  "default",
  "gray",
  "brown",
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
];
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const LINE_HEIGHTS: readonly string[] = ["tight", "normal", "relaxed", "loose"];

/** Max indent level (`docs/internals/schema.md A-05`). */
export const MAX_INDENT = 8;

/** Validate a direction attribute; anything else becomes `null` (inherit). */
export function sanitizeDir(value: unknown): DirAttr | null {
  return value === "auto" || value === "ltr" || value === "rtl" ? value : null;
}

/** Validate a BCP-47 language tag for a block (`fr`, `ar-EG`, `zh-Hant`); returned in canonical case, else `null`. */
export function sanitizeLang(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length > 35 ||
    !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(value)
  )
    return null;
  try {
    return Intl.getCanonicalLocales(value)[0] ?? null;
  } catch {
    return null;
  }
}

/** Validate alignment; physical `left`/`right` are mapped to logical `start`/`end` (LTR assumption). */
export function sanitizeAlign(value: unknown): AlignAttr | null {
  switch (value) {
    case "start":
    case "left":
      return "start";
    case "end":
    case "right":
      return "end";
    case "center":
    case "justify":
      return value;
    default:
      return null;
  }
}

/** Validate a color token / `-bg` token / hex; `null` when invalid. */
export function sanitizeColor(value: unknown): ColorValue | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (HEX.test(v)) return v as ColorValue; // as-ok: validated hex
  const base = v.endsWith("-bg") ? v.slice(0, -3) : v;
  return TOKENS.includes(base) ? (v as ColorValue) : null; // as-ok: validated token
}

/** Validate indent: an integer in `0..MAX_INDENT`; `0` collapses to `null`. */
export function sanitizeIndent(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isInteger(n) || n <= 0) return null;
  return Math.min(n, MAX_INDENT);
}

/** Validate line height: a token or a number in `0.8..3`. */
export function sanitizeLineHeight(value: unknown): LineHeightAttr | null {
  if (typeof value === "string" && LINE_HEIGHTS.includes(value)) return value as LineHeightAttr; // as-ok: validated token
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= 0.8 && n <= 3 ? n : null;
}

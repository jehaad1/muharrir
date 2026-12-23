import { sanitizeColor } from "../../schema/attrs.ts";

/** Font-size tokens (relative `em`, so a size inside a heading scales with it). */
export const FONT_SIZE_TOKENS: readonly string[] = ["xs", "sm", "lg", "xl", "2xl", "3xl"];
/** Font families every editor knows; hosts add more through `features.fontFamily.families`. */
export const FONT_FAMILY_TOKENS: readonly string[] = ["sans", "serif", "mono"];

/** Text color: a token (`red`) or a hex value; background tokens (`red-bg`) are for highlights, not text. */
export function sanitizeTextColor(value: unknown): string | null {
  const color = sanitizeColor(value);
  return color && !color.endsWith("-bg") && color !== "default" ? color : null;
}

/** Font size: a token, or `NNpx` / `NNpt` / `NN` within `[min, max]` px (stored as whole-or-half `px`). */
export function sanitizeFontSize(value: unknown, min: number, max: number): string | null {
  if (typeof value === "number") return pxOf(value, 1, min, max);
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (FONT_SIZE_TOKENS.includes(v)) return v;
  const m = /^(\d{1,3}(?:\.\d+)?)(px|pt)?$/.exec(v);
  return m ? pxOf(Number(m[1]), m[2] === "pt" ? 96 / 72 : 1, min, max) : null;
}

function pxOf(n: number, scale: number, min: number, max: number): string | null {
  const px = Math.round(n * scale * 2) / 2;
  return Number.isFinite(px) && px >= min && px <= max ? `${px}px` : null;
}

/** Font family: an allow-listed id (lower-case, `[a-z0-9-]`). */
export function sanitizeFontFamily(value: unknown, allowed: readonly string[]): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  return allowed.includes(v) ? v : null;
}

/** The size scale in order, `""` being the default size. */
const SIZE_ORDER: readonly string[] = ["xs", "sm", "", "lg", "xl", "2xl", "3xl"];

/**
 * The size one step up (`1`) or down (`-1`) from `current` (`null` = the default size): the next token on the scale, or
 * ±2 px for a pixel size, kept inside `[min, max]`. `""` means "back to the default size"; `null` means there is no
 * step in that direction (the end of the scale or the limit of the range).
 */
export function stepFontSize(
  current: string | null,
  direction: 1 | -1,
  min: number,
  max: number,
): string | null {
  const now = current ?? "";
  const px = /^(\d+(?:\.\d+)?)px$/.exec(now);
  if (px) {
    const next = Number(px[1]) + 2 * direction;
    if (next < min || next > max) return null;
    return `${next}px`;
  }
  const at = SIZE_ORDER.indexOf(now);
  const next = SIZE_ORDER[at + direction];
  return at < 0 || next === undefined ? null : next;
}

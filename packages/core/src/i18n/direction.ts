import type { Dir } from "./types.ts";

// module-state-ok: immutable lookup table, never mutated
const RTL_LANGS = new Set(["ar", "he", "fa", "ur", "ps", "sd", "yi", "dv", "ug", "ckb"]);
// Strong RTL: Hebrew, Arabic, Syriac, Thaana, NKo, Samaritan, Mandaic, Arabic presentation forms.
const STRONG_RTL = /[֐-ࣿיִ-﷿ﹰ-﻿\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
const STRONG_LTR = /[A-Za-zÀ-ʸͰ-֏ऀ-῿Ⰰ-퟿豈-﬜]/u;

/**
 * Default direction for a BCP-47 locale tag.
 * @example
 * ```tsx
 * import { localeDir } from "@muharrir/core";
 *
 * localeDir("ar"); // "rtl"
 * ```
 */
export function localeDir(tag: string): Dir {
  const base = tag.split("-")[0]?.toLowerCase() ?? "";
  return RTL_LANGS.has(base) ? "rtl" : "ltr";
}

/**
 * First-strong-character direction of `text` (Unicode bidi rule P2/P3); `null` when neutral only.
 * @example
 * ```tsx
 * import { detectDir } from "@muharrir/core";
 *
 * detectDir("مرحبا"); // "rtl"
 * ```
 */
export function detectDir(text: string): Dir | null {
  for (const ch of text) {
    if (STRONG_RTL.test(ch)) return "rtl";
    if (STRONG_LTR.test(ch)) return "ltr";
  }
  return null;
}

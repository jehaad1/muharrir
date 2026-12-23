import type { ArabicFolding } from "./types.ts";

/** Folding configuration (the part of a query that changes how text is normalized). */
export interface FoldConfig {
  readonly caseSensitive: boolean;
  readonly ignoreDiacritics: boolean;
  readonly arabicFolding: ArabicFolding;
  readonly locale: string;
}

/** Folded text with exact maps back to the original (folding is length-changing). */
export interface Folded {
  readonly norm: string;
  /** Original offset of the first code unit that produced `norm[i]`; `null` = identity mapping. */
  readonly start: Uint32Array | null;
  /** Original offset just after the source of `norm[i]` (including trailing stripped marks). */
  readonly end: Uint32Array | null;
}

// Latin/Greek/Cyrillic combining marks, Hebrew points, Arabic tashkeel + tatweel (Indic vowel signs are NOT stripped).
const STRIP = /[̀-֑ͯ-ׇֽֿׁׂׅׄؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭـ]/gu;
const ARABIC: Readonly<Record<string, string>> = {
  أ: "ا",
  إ: "ا",
  آ: "ا",
  ٱ: "ا",
  ى: "ي",
  ی: "ي",
  ک: "ك",
};
const ARABIC_LOOSE: Readonly<Record<string, string>> = { ة: "ه" };
// eslint-free ASCII test without regex backtracking costs
// biome-ignore lint/suspicious/noControlCharactersInRegex: intentional ASCII range test
const ASCII = /^[\u0000-\u007f]*$/;

// Locales whose lower-casing of plain ASCII differs from the default (Turkish/Azeri dotless ı, Lithuanian accents).
const LOCALE_CASING = /^(tr|az|lt)(-|_|$)/i;

/** Stable cache key for a config. */
export function foldKey(c: FoldConfig): string {
  return `${c.caseSensitive ? 1 : 0}${c.ignoreDiacritics ? 1 : 0}${c.arabicFolding}:${c.locale}`;
}

function foldChar(ch: string, c: FoldConfig): string {
  let out = ch;
  if (out.charCodeAt(0) > 0x7f) {
    out = out.normalize("NFKC");
    if (c.ignoreDiacritics) out = out.normalize("NFD").replace(STRIP, "");
  }
  if (c.arabicFolding !== "off") {
    out = ARABIC[out] ?? out;
    if (c.arabicFolding === "loose") out = ARABIC_LOOSE[out] ?? out;
  }
  if (!c.caseSensitive) out = out.toLocaleLowerCase(c.locale);
  return out;
}

// Folding a character is a pure function of (config, character) but costs microseconds (normalize, strip, locale
// lower-casing). Real text repeats a few hundred distinct characters, so memoize them per config: first-search time
// on 50k blocks drops by an order of magnitude. Bounded; cleared when it grows past the limit.
// module-state-ok: bounded memo of a pure function, never observable
const CHAR_CACHES = new Map<string, Map<string, string>>();
const MAX_CACHED_CHARS = 20_000;

function charCache(config: FoldConfig): Map<string, string> {
  const key = foldKey(config);
  let cache = CHAR_CACHES.get(key);
  if (!cache) {
    if (CHAR_CACHES.size >= 16) CHAR_CACHES.clear();
    cache = new Map();
    CHAR_CACHES.set(key, cache);
  }
  if (cache.size > MAX_CACHED_CHARS) cache.clear();
  return cache;
}

/**
 * Fold `text` per `config`, recording exact offset maps. Fast paths: pure ASCII text allocates no maps; text whose
 * folding keeps every UTF-16 position (lower-casing, accents that precompose to one unit) allocates none either — the
 * maps are built only from the first character whose folded form differs in length.
 */
export function fold(text: string, config: FoldConfig): Folded {
  if (ASCII.test(text) && config.arabicFolding !== "loose" && !LOCALE_CASING.test(config.locale)) {
    return { norm: config.caseSensitive ? text : text.toLowerCase(), start: null, end: null };
  }
  const cache = charCache(config);
  let norm = "";
  let start: number[] | null = null;
  let end: number[] = [];
  let i = 0;
  let lastOut = -1;
  for (const ch of text) {
    const after = i + ch.length;
    let out = cache.get(ch);
    if (out === undefined) {
      out = foldChar(ch, config);
      cache.set(ch, out);
    }
    if (start === null) {
      if (ch.length === 1 && out.length === 1) {
        norm += out;
        i = after;
        continue;
      }
      // First deviation: materialize the identity mapping of everything folded so far.
      start = [];
      end = [];
      for (let k = 0; k < norm.length; k++) {
        start.push(k);
        end.push(k + 1);
      }
      lastOut = end.length - 1;
    }
    if (out === "") {
      if (lastOut >= 0) end[lastOut] = after;
    } else {
      for (let k = 0; k < out.length; k++) {
        start.push(i);
        end.push(after);
        lastOut = end.length - 1;
      }
      norm += out;
    }
    i = after;
  }
  if (start === null) return { norm, start: null, end: null };
  return { norm, start: Uint32Array.from(start), end: Uint32Array.from(end) };
}

/** Map a `[ns, ne)` range in folded text back to the original text. */
export function unfoldRange(f: Folded, ns: number, ne: number): { start: number; end: number } {
  if (!f.start || !f.end) return { start: ns, end: ne };
  return { start: f.start[ns] ?? ns, end: f.end[Math.max(ns, ne - 1)] ?? ne };
}

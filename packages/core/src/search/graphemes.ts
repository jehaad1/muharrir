import { segments } from "../internal/segment.ts";

/**
 * Grapheme boundaries of one block's text, computed lazily: ASCII/Latin text never pays for a segmenter pass, and
 * text with emoji sequences, flags, skin tones or combining marks does it once per block (EC-FND-07).
 *
 * @example
 * const g = graphemeGuard("a👨‍👩‍👧b");
 * g.isBoundary(1); // true
 * g.isBoundary(3); // false — inside the ZWJ family
 * @since 1.0.0
 */
export interface GraphemeGuard {
  /** Is `index` (a UTF-16 offset) between two grapheme clusters, or at either end? */
  isBoundary(index: number): boolean;
}

/** Create the guard for `text`. Without `Intl.Segmenter` every offset counts as a boundary. */
export function graphemeGuard(text: string): GraphemeGuard {
  let boundaries: Set<number> | null | undefined;
  const compute = (): Set<number> | null => {
    const parts = segments(text, "grapheme");
    return parts ? new Set([text.length, ...parts.map((p) => p.index)]) : null;
  };
  return {
    isBoundary(index) {
      if (index <= 0 || index >= text.length) return true;
      // Fast path: two code units below U+0300 can only join as CR LF.
      const before = text.charCodeAt(index - 1);
      const after = text.charCodeAt(index);
      if (before < 0x300 && after < 0x300 && !(before === 0x0d && after === 0x0a)) return true;
      boundaries ??= compute();
      return boundaries === null || boundaries.has(index);
    },
  };
}

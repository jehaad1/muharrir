/** One segment from `Intl.Segmenter`. */
export interface Part {
  readonly index: number;
  readonly segment: string;
  readonly isWordLike?: boolean;
}
type Segmenter = new (
  locale: string | undefined,
  options: { granularity: "grapheme" | "word" | "sentence" },
) => { segment(text: string): Iterable<Part> };

/** Segments of `text` (`Intl.Segmenter`); `null` when the runtime has none. */
export function segments(
  text: string,
  granularity: "grapheme" | "word" | "sentence",
  locale?: string,
): Part[] | null {
  const Seg = (Intl as unknown as { Segmenter?: Segmenter }).Segmenter; // as-ok: capability probe
  return Seg ? [...new Seg(locale, { granularity }).segment(text)] : null;
}

import { segments } from "../internal/segment.ts";
import type { ProseNode } from "../kernel/index.ts";

/** Which parts of a document the counters leave out (`docs/internals/edge-cases.md EC-LIM-04`). Everything else is counted. */
export interface CountOptions {
  /**
   * `code` (code blocks and the code mark), `math` (block and inline formulas), `mentions`, `dates`, `emoji`.
   * Default: nothing is excluded, except that formulas are *not* prose and are excluded unless listed in `include`.
   */
  readonly exclude?: readonly ("code" | "math" | "mentions" | "dates" | "emoji")[];
  /** Formulas are left out by default (LaTeX source is not prose); pass `["math"]` to count them. */
  readonly include?: readonly "math"[];
  /** BCP-47 tag for word segmentation of blocks that declare no `lang` (default: the runtime's). */
  readonly locale?: string;
}

/** Counters of a document or text. */
export interface TextStats {
  /** Grapheme clusters (an emoji family, a flag or a letter with combining marks counts once), spaces included. */
  readonly characters: number;
  /** Words by `Intl.Segmenter` (Arabic, CJK and Thai are segmented; whitespace splitting without it). */
  readonly words: number;
  /** Text blocks that contain any counted text. */
  readonly blocks: number;
}

/** UTF-16 offsets at which each grapheme cluster of `text` starts (code points without a segmenter). */
export function graphemeStarts(text: string): number[] {
  return segments(text, "grapheme")?.map((p) => p.index) ?? [...text].map((_, i) => i);
}

/** Number of grapheme clusters in `text` (code points when the runtime has no segmenter). */
export function countGraphemes(text: string): number {
  return text === "" ? 0 : (segments(text, "grapheme")?.length ?? [...text].length);
}

/**
 * Number of words in `text`, segmented for the language (`locale`).
 * @example
 * ```tsx
 * import { countWords } from "@muharrir/core";
 *
 * countWords("Two words"); // 2
 * ```
 */
export function countWords(text: string, locale?: string): number {
  if (text.trim() === "") return 0;
  const parts = segments(text, "word", locale);
  return parts ? parts.filter((p) => p.isWordLike).length : (text.match(/\S+/g)?.length ?? 0);
}

const TYPES: Readonly<Record<string, readonly string[]>> = {
  code: ["codeBlock"],
  math: ["mathBlock", "mathInline"],
  mentions: ["mention"],
  dates: ["date"],
  emoji: ["emoji"],
};

/** The nearest `lang` of a node or its ancestors (a block's own tag, else its container's, else the document's). */
const langOf = (node: ProseNode, inherited: string | null): string | null =>
  typeof node.attrs["lang"] === "string" ? (node.attrs["lang"] as string) : inherited; // as-ok: checked

/** The text a document contributes to the counters, one string per text block. */
export function countedBlocks(doc: ProseNode, options: CountOptions = {}): string[] {
  return countedBlocksWithLang(doc, options).map((b) => b.text);
}

/** {@link countedBlocks} with the language each block declares (`lang` on the block, a container or the document). */
export function countedBlocksWithLang(
  doc: ProseNode,
  options: CountOptions = {},
): { text: string; lang: string | null }[] {
  const skip = new Set<string>();
  for (const group of options.exclude ?? []) for (const t of TYPES[group] ?? []) skip.add(t);
  if (options.include?.includes("math") !== true) for (const t of TYPES["math"] ?? []) skip.add(t);
  const noCodeMark = (options.exclude ?? []).includes("code");
  const withMath = options.include?.includes("math") === true;
  const latexOf = (node: ProseNode): string => String(node.attrs["latex"] ?? "");
  const blocks: { text: string; lang: string | null }[] = [];
  const inline = (node: ProseNode, out: string[]): void => {
    if (skip.has(node.type.name)) return;
    if (node.isText) {
      if (!(noCodeMark && node.marks.some((m) => m.type.name === "code")))
        out.push(node.text ?? "");
    } else if (node.isLeaf) {
      if (node.type.name === "hardBreak") out.push("\n");
      else if (node.type.name === "mathInline") out.push(withMath ? latexOf(node) : "");
      else {
        const own = node.type.spec["muharrirText"];
        if (typeof own === "function") out.push(String(own(node)));
      }
    } else {
      node.forEach((child) => {
        inline(child, out);
      });
    }
  };
  const walk = (node: ProseNode, inherited: string | null): void => {
    if (skip.has(node.type.name) && !(withMath && node.type.name === "mathBlock")) return;
    const lang = langOf(node, inherited);
    if (node.type.name === "mathBlock") {
      blocks.push({ text: latexOf(node), lang });
      return;
    }
    if (node.isTextblock) {
      const out: string[] = [];
      inline(node, out);
      const text = out.join("");
      if (text !== "") blocks.push({ text, lang });
    } else {
      node.forEach((child) => {
        walk(child, lang);
      });
    }
  };
  walk(doc, null);
  return blocks;
}

/** Count a document (`editor.stats()` is this over the live state). */
export function textStats(doc: ProseNode, options: CountOptions = {}): TextStats {
  const blocks = countedBlocksWithLang(doc, options);
  let characters = 0;
  let words = 0;
  for (const block of blocks) {
    characters += countGraphemes(block.text);
    // A part's own language (`lang`) segments it; `locale` is the fallback for blocks that declare none.
    words += countWords(block.text, block.lang ?? options.locale);
  }
  return { characters, words, blocks: blocks.length };
}

import type { JSONObject } from "@muharrir/core";

/** Options of {@link generateDoc}. */
export interface GenerateDocOptions {
  /** Number of top-level blocks. */
  readonly blocks: number;
  /** Seed of the deterministic generator (same seed ⇒ same document). */
  readonly seed?: number;
  /** `plain` = paragraphs only; `rich` = headings, lists, quotes, marks and Arabic mixed in. */
  readonly mix?: "plain" | "rich";
}

/** Small deterministic PRNG (mulberry32): reproducible perf documents without a dependency. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS: readonly string[] = (
  "muharrir editor block document keyboard caret selection toolbar paragraph heading quote list " +
  "table image search replace paste undo redo collaboration offline fast small modern robust " +
  "lossless markdown html json schema command plugin feature preset layout position screen"
).split(" ");
const ARABIC: readonly string[] = [
  "محرر",
  "نص",
  "كتلة",
  "مستند",
  "لوحة",
  "المفاتيح",
  "تحديد",
  "بحث",
];

/** A pseudo-sentence of `n` words (about every 9th is Arabic in `rich` mode). */
function sentence(rand: () => number, n: number, arabic: boolean): string {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const pool = arabic && rand() < 0.11 ? ARABIC : WORDS;
    out.push(pool[Math.floor(rand() * pool.length)] ?? "word");
  }
  return out.join(" ");
}

const t = (value: string, marks?: JSONObject[]): JSONObject => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});

/**
 * A deterministic document of `blocks` top-level blocks for performance and scale tests. Block ids are NOT
 * included (so the id pass is part of what is measured). `rich` mixes headings, lists, quotes, marks and Arabic.
 * @example
 * ```tsx
 * import { generateDoc } from "@muharrir/testing";
 *
 * const big = generateDoc({ blocks: 5_000, seed: 1 });
 * ```
 */
export function generateDoc(options: GenerateDocOptions): JSONObject {
  const rand = seededRandom(options.seed ?? 1);
  const rich = options.mix === "rich";
  const content: JSONObject[] = [];
  for (let i = 0; i < options.blocks; i++) {
    const roll = rand();
    if (!rich || roll < 0.7) {
      const body = sentence(rand, 6 + Math.floor(rand() * 14), rich);
      content.push({
        type: "paragraph",
        content:
          rich && rand() < 0.2 ? [t(`${i} `), t(body, [{ type: "bold" }])] : [t(`${i} ${body}`)],
      });
    } else if (roll < 0.78) {
      content.push({
        type: "heading",
        attrs: { level: 1 + Math.floor(rand() * 3) },
        content: [t(`${i} ${sentence(rand, 4, rich)}`)],
      });
    } else if (roll < 0.9) {
      content.push({
        type: "bulletList",
        content: Array.from({ length: 2 + Math.floor(rand() * 3) }, () => ({
          type: "listItem",
          content: [{ type: "paragraph", content: [t(sentence(rand, 5, rich))] }],
        })),
      });
    } else {
      content.push({
        type: "blockquote",
        content: [{ type: "paragraph", content: [t(sentence(rand, 12, rich))] }],
      });
    }
  }
  return { type: "doc", content };
}

/** Median of a numeric sample. */
export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Percentile (0–100) of a numeric sample (nearest rank). */
export function percentile(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return (
    sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))] ?? 0
  );
}

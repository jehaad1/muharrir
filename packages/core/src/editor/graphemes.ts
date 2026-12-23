import { segments } from "../internal/segment.ts";
import type { ProseNode } from "../kernel/index.ts";

/** Characters that can be the second half of a user-perceived character (surrogates, joiners, marks, modifiers). */
// biome-ignore lint/suspicious/noMisleadingCharacterClass: the class deliberately lists the code points that join or modify a cluster
const RISKY = /[\uD800-\uDFFF‍‌︀-️̀-ͯ҃-҉֑-ׇؐ-ًؚ-ٰٟۖ-ۭั-ฺ็-๎᪰-᫿᷀-᷿⃐-⃿\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]/u;

function boundaries(text: string): readonly number[] {
  const out: number[] = [0];
  const parts = segments(text, "grapheme");
  if (parts) for (const p of parts) out.push(p.index + p.segment.length);
  else {
    // Without Intl.Segmenter fall back to code points (never splits a surrogate pair).
    let i = 0;
    for (const ch of text) {
      i += ch.length;
      out.push(i);
    }
  }
  return out;
}

/**
 * Move a document position that falls INSIDE a grapheme cluster (emoji ZWJ sequence, surrogate pair, base + combining
 * marks, Arabic harakat…) to its boundary. `dir`: `-1` floor, `1` ceil, `0` nearest (ties go forward). Positions
 * outside text blocks are returned unchanged. Fast path: ordinary text costs two character tests.
 */
export function snapToGrapheme(doc: ProseNode, pos: number, dir: -1 | 0 | 1): number {
  if (pos <= 0 || pos >= doc.content.size) return pos;
  const $pos = doc.resolve(pos);
  const parent = $pos.parent;
  if (!parent.isTextblock) return pos;
  const offset = $pos.parentOffset;
  const text = parent.textBetween(0, parent.content.size, "", "￼");
  const before = text[offset - 1] ?? "";
  const at = text[offset] ?? "";
  if (!RISKY.test(before) && !RISKY.test(at)) return pos;
  // `textBetween` keeps one character per leaf, so offsets stay aligned with positions.
  let lo = 0;
  let hi = text.length;
  for (const b of boundaries(text)) {
    if (b <= offset) lo = b;
    if (b >= offset) {
      hi = b;
      break;
    }
  }
  if (lo === hi) return pos;
  const snapped = dir < 0 ? lo : dir > 0 ? hi : offset - lo < hi - offset ? lo : hi;
  return pos - offset + snapped;
}

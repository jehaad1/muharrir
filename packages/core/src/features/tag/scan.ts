import type { MarkScanner } from "../../internal/lazy-marks.ts";
import {
  type BlockAt,
  caretIn,
  flatText,
  type MarkSpan,
  markScanner,
  markSpans,
} from "../../internal/mark-scan.ts";
import type { EditorState, MarkType } from "../../kernel/index.ts";

/**
 * A `#tag`: after a space, an opening bracket or the start of the line (an Arabic word may lead with one of و ف ب ل ك,
 * as in "و#مراجعة"); starts with a letter (Arabic too), then
 * letters, digits, `_`, `-` and `/` for nesting (`#uni/biology`). A trailing `/`, `_` or `-` is not part of it, so
 * "#draft-" at the end of a sentence tags "draft".
 */
const TAG = /(?:^|[\s([{،؛])[وفبلك]?#([\p{L}\p{M}][\p{L}\p{M}\p{N}_\-/]*)/gu;
const TRAILING = /[/_-]+$/u;
const MAX = 128;

/**
 * Every finished tag in a block's flat text, as spans of the `#` and the name. Pure.
 *
 * @example
 * findTags("plan #exam"); // [{ from: 5, to: 10, name: "exam" }]
 * @since 1.0.0
 */
export function findTags(text: string): { from: number; to: number; name: string }[] {
  const out: { from: number; to: number; name: string }[] = [];
  if (!text.includes("#")) return out;
  TAG.lastIndex = 0;
  for (let m = TAG.exec(text); m; m = TAG.exec(text)) {
    const raw = m[1] ?? "";
    const name = raw.replace(TRAILING, "");
    const from = m.index + m[0].length - raw.length - 1;
    if (name && name.length <= MAX) out.push({ from, to: from + 1 + name.length, name });
  }
  return out;
}

/** The tag spans a block should carry: not in code, and not the one the caret is still typing (unless it already has the mark). */
function wantedTags(state: EditorState, block: BlockAt, type: MarkType): MarkSpan[] {
  const node = block.node;
  if (node.type.spec.code) return [];
  const code = state.schema.marks["code"];
  const caret = caretIn(state, block);
  const have = markSpans(node, type);
  const out: MarkSpan[] = [];
  for (const t of findTags(flatText(node))) {
    if (code && node.rangeHasMark(t.from, t.to, code)) continue;
    const attrs = { name: t.name };
    const marked = have.some(
      (h) => h.from === t.from && h.to === t.to && h.attrs["name"] === t.name,
    );
    if (caret === t.to && !marked) continue; // still typing it: the mark comes when the word is finished
    out.push({ from: t.from, to: t.to, attrs });
  }
  return out;
}

/**
 * The tag scanner (a chunk of its own, loaded on the first `#`): tag marks follow the text of the blocks an edit
 * touched.
 *
 * @example
 * tagScanner(schema.marks.tag).sync(trs, oldState, newState);
 * @since 1.0.0
 */
export function tagScanner(type: MarkType): MarkScanner {
  return markScanner(type, (state, block) => wantedTags(state, block, type), true);
}

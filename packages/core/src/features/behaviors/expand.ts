import { segments } from "../../internal/segment.ts";
import {
  type EditorState,
  type ProseCommand,
  Selection,
  TextSelection,
} from "../../kernel/index.ts";
import { EMPTY, expandKey as key } from "./expand-state.ts";
import { stagedCandidates, strictlyInside } from "./select.ts";

/** Ranges of one granularity in `text` (`Intl.Segmenter`; none when the runtime lacks it). */
function ranges(
  text: string,
  granularity: "grapheme" | "word" | "sentence",
  lang?: string,
): readonly (readonly [number, number])[] {
  const parts = segments(text, granularity, lang) ?? [];
  return parts
    .filter((p) => granularity !== "word" || p.isWordLike)
    .map((p) => [p.index, p.index + p.segment.length] as const);
}

/** Text of a textblock with every atom counted as one character, so offsets equal document positions. */
const flat = (
  state: EditorState,
): { text: string; start: number; lang: string | undefined } | null => {
  const { $from, $to } = state.selection;
  if (!$from.parent.isTextblock || $from.parent !== $to.parent) return null;
  const parent = $from.parent;
  // The words of a part are found by ITS language (`lang` on the block, a container, or the document), EC-LNG.
  let lang: string | undefined;
  for (let d = $from.depth; d >= 0 && lang === undefined; d--) {
    const tag = $from.node(d).attrs["lang"];
    if (typeof tag === "string") lang = tag;
  }
  return {
    text: parent.textBetween(0, parent.content.size, undefined, "￼"),
    start: $from.start(),
    lang,
  };
};

/** The text-level steps around the selection: grapheme (only from a caret) → word → sentence. */
function textLevels(state: EditorState): Selection[] {
  const f = flat(state);
  if (!f || !(state.selection instanceof TextSelection)) return [];
  const { from, to } = state.selection;
  const at = (a: number, b: number): Selection =>
    TextSelection.create(state.doc, f.start + a, f.start + b);
  const out: Selection[] = [];
  const rel = [from - f.start, to - f.start] as const;
  const kinds =
    from === to ? (["grapheme", "word", "sentence"] as const) : (["word", "sentence"] as const);
  for (const kind of kinds) {
    const all = ranges(f.text, kind, f.lang);
    // From a caret prefer the segment after it; at the end of a segment (or the text) take the one before.
    const hit =
      all.find(([a, b]) => a <= rel[0] && rel[1] <= b && (rel[0] < rel[1] || rel[0] < b)) ??
      (rel[0] === rel[1] ? all.find(([, b]) => b === rel[0]) : undefined);
    if (hit) out.push(at(hit[0], hit[1]));
  }
  return out;
}

/** Expand the selection one level: grapheme → word → sentence → block → container(s) → document. */
export const expandSelection: ProseCommand = (state, dispatch) => {
  const { from, to } = state.selection;
  const next = [...textLevels(state), ...stagedCandidates(state)].find((c) =>
    strictlyInside(from, to, c.from, c.to),
  );
  if (!next) return false;
  if (dispatch) {
    const stack = key.getState(state) ?? EMPTY;
    dispatch(
      state.tr
        .setSelection(next)
        .setMeta(key, [...stack, state.selection.toJSON() as Record<string, unknown>]) // as-ok: JSON form
        .scrollIntoView(),
    );
  }
  return true;
};

/** Contract: back to exactly what the last expansion replaced; with nothing to undo, a range collapses to its end. */
export const contractSelection: ProseCommand = (state, dispatch) => {
  const stack = key.getState(state) ?? EMPTY;
  const last = stack[stack.length - 1];
  if (last) {
    if (dispatch) {
      let back: Selection;
      try {
        back = Selection.fromJSON(state.doc, last);
      } catch {
        return false;
      }
      dispatch(state.tr.setSelection(back).setMeta(key, stack.slice(0, -1)).scrollIntoView());
    }
    return true;
  }
  if (state.selection.empty || !(state.selection instanceof TextSelection)) return false;
  if (dispatch)
    dispatch(state.tr.setSelection(TextSelection.create(state.doc, state.selection.head)));
  return true;
};

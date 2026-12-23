/**
 * Keys over a due chip (chunk): a chip is one unit. Backspace right after the scanner made it turns it back into the
 * words as typed (like undoing an autocorrect); later Backspace or Delete takes the whole chip (Undo brings it back);
 * arrows step over it, in the line's own direction.
 */
import type { DocRange } from "../../internal/lazy-marks.ts";
import {
  closeHistory,
  type EditorState,
  type EditorView,
  type MarkType,
  TextSelection,
  type Transaction,
} from "../../kernel/index.ts";
import { DISMISS, type DueUi } from "./labels.ts";

/** The due chip `pos` touches on one side (or sits inside), as a range. */
function chipAt(
  state: EditorState,
  pos: number,
  type: MarkType,
  forward: boolean,
): DocRange | null {
  const $pos = state.doc.resolve(pos);
  const node = forward ? $pos.nodeAfter : $pos.nodeBefore;
  const mark = node ? type.isInSet(node.marks) : undefined;
  if (!mark) return null;
  const parent = $pos.parent;
  const at = $pos.textOffset > 0 || forward ? $pos.index() : $pos.index() - 1;
  const starts: number[] = [];
  parent.forEach((_child, offset) => {
    starts.push(offset);
  });
  const has = (i: number): boolean =>
    i >= 0 && i < parent.childCount && mark.isInSet(parent.child(i).marks);
  let first = at;
  let last = at;
  while (has(first - 1)) first--;
  while (has(last + 1)) last++;
  const base = $pos.start();
  return [base + (starts[first] ?? 0), base + (starts[last] ?? 0) + parent.child(last).nodeSize];
}

/** Which way a key goes in the document (`null`: not ours). */
function direction(view: EditorView, key: string): boolean | null {
  if (key === "Delete") return true;
  if (key === "Backspace") return false;
  if (key !== "ArrowLeft" && key !== "ArrowRight") return null;
  const el = view.domAtPos(view.state.selection.from).node;
  const block = el instanceof Element ? el : el.parentElement;
  const rtl = block?.ownerDocument.defaultView?.getComputedStyle(block).direction === "rtl";
  return (key === "ArrowRight") !== rtl;
}

/**
 * Handle a key over a due chip; true when it did.
 *
 * @example
 * dueKeys(view, event, schema.marks.due, ui);
 * @since 1.0.0
 */
export function dueKeys(
  view: EditorView,
  event: KeyboardEvent,
  type: MarkType,
  ui: DueUi | undefined,
): boolean {
  const { state } = view;
  const sel = state.selection;
  if (!sel.empty || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return false;
  if (view.composing || event.isComposing) return false;
  const made = ui?.made;
  // Right after the chip was made by a space: Backspace takes the space back and leaves the words as text, for good.
  if (event.key === "Backspace" && made && sel.from === made[1] + 1) {
    if (state.doc.textBetween(made[1], sel.from, "", "￼") === " ") {
      const tr = state.tr.delete(made[1], sel.from).removeMark(made[0], made[1], type);
      // Its own undo step: Undo brings the chip back, not the words before it.
      view.dispatch(closeHistory(tr).setMeta(DISMISS, made[0]));
      return true;
    }
  }
  const forward = direction(view, event.key);
  if (forward === null) return false;
  const chip = chipAt(state, sel.from, type, forward);
  if (!chip) return false;
  const tr =
    event.key === "Backspace" || event.key === "Delete"
      ? closeHistory(state.tr.delete(chip[0], chip[1]))
      : state.tr.setSelection(TextSelection.create(state.doc, forward ? chip[1] : chip[0]));
  view.dispatch(tr.scrollIntoView());
  return true;
}

const VALUE = /^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d)?$/u;

/**
 * Change the chip at `at` to another value (the date popover): its words become the value ("2026-12-10 17:00", read
 * back the same way), so `raw` stays in step; `null` takes the chip away.
 *
 * @example
 * view.dispatch(rewriteDue(state, pos, "2026-12-10T17:00", type));
 * @since 1.0.0
 */
export function rewriteDue(
  state: EditorState,
  at: number,
  date: string | null,
  type: MarkType,
): Transaction | null {
  const chip = chipAt(state, at, type, true) ?? chipAt(state, at, type, false);
  if (!chip) return null;
  if (date === null) return state.tr.delete(chip[0], chip[1]);
  if (!VALUE.test(date)) return null;
  const lead = state.doc.textBetween(chip[0], chip[0] + 1, "", "￼") === "@" ? "@" : "";
  const raw = date.replace("T", " ");
  const end = chip[0] + lead.length + raw.length;
  return state.tr
    .insertText(lead + raw, chip[0], chip[1])
    .addMark(chip[0], end, type.create({ date, raw }));
}

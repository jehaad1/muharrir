import { serializeFragment } from "../io/to-html.ts";
import type { EditorState, EditorView, ProseMark, Slice } from "../kernel/index.ts";
import { MUHARRIR_MIME, type MuharrirClipboard } from "./slice-ops.ts";

/** The slice a copy/cut of the current selection puts on the clipboard (`null` = nothing to copy). */
export function copySlice(state: EditorState, emptySelection: "none" | "block"): Slice | null {
  const { selection } = state;
  if (!selection.empty) return selection.content();
  if (emptySelection !== "block") return null;
  const { $from } = selection;
  return $from.depth === 0 ? null : state.doc.slice($from.before(), $from.after());
}

/** The plain text of a mark that reads as other words (a labeled due chip: "Tue, 5 PM", not "@tue 5pm"). */
function markText(mark: ProseMark): string | null {
  const own: unknown = mark.type.spec["muharrirText"];
  return typeof own === "function" ? String(own(mark)) : null;
}

/**
 * Plain-text rendering of a slice (blocks separated by a blank line, hard breaks as newlines, `textBetween`'s rules);
 * a run of a mark with `spec.muharrirText` reads as that text once.
 */
export function sliceText(slice: Slice): string {
  const { content } = slice;
  let text = "";
  let first = true;
  let last: ProseMark | null = null;
  content.nodesBetween(0, content.size, (node) => {
    let piece = node.isLeaf && node.type.name === "hardBreak" ? "\n" : "";
    let own: ProseMark | null = null;
    if (node.isText) {
      own = node.marks.find((m) => markText(m) !== null) ?? null;
      piece = own ? (last && own.eq(last) ? "" : (markText(own) ?? "")) : (node.text ?? "");
    }
    last = own;
    if (node.isBlock && ((node.isLeaf && piece) || node.isTextblock)) {
      if (first) first = false;
      else text += "\n\n";
    }
    text += piece;
  });
  return text;
}

/** Write the three flavors (Muharrir JSON, HTML, plain text) to a `DataTransfer` (EC-CPY-01/02). */
export function writeClipboard(
  dt: DataTransfer,
  slice: Slice,
  meta: { readonly source: string; readonly cut: boolean },
): void {
  const muharrir: MuharrirClipboard = {
    format: "muharrir-slice",
    version: 1,
    source: meta.source,
    cut: meta.cut,
    slice: slice.toJSON(),
  };
  dt.clearData();
  dt.setData(MUHARRIR_MIME, JSON.stringify(muharrir));
  dt.setData("text/html", serializeFragment(slice.content));
  dt.setData("text/plain", sliceText(slice));
}

/** Delete the cut selection as one `cut` transaction. */
export function deleteCut(view: EditorView): void {
  view.dispatch(view.state.tr.deleteSelection().scrollIntoView().setMeta("uiEvent", "cut"));
}

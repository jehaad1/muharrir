import { closeTriggerMeta, currentTrigger } from "../features/behaviors/triggers.ts";
import { type Kernel, Selection, TextSelection } from "../kernel/index.ts";
import type { SelectionContexts } from "../registry/types.ts";
import { snapToGrapheme } from "./graphemes.ts";
import type { MuharrirEditor } from "./types.ts";

/** Only whitespace / block boundaries between the positions (no text worth formatting). */
function isBlankRange(kernel: Kernel, from: number, to: number): boolean {
  return kernel.state.doc.textBetween(from, to, " ").trim() === "";
}

/**
 * The caret position as the BROWSER has it right now, or `null` when it is not a collapsed caret inside the editor.
 * ProseMirror learns of a native caret move (End, Home, a click, an arrow) on the next `selectionchange`; a key that
 * arrives before that event must still see where the caret is, or edge hand-offs (nested editors) miss the edge and
 * the browser moves the caret natively instead (EC-NST-03).
 */
function liveCaret(kernel: Kernel): number | null {
  if (!kernel.isMounted) return null;
  const view = kernel.tiptap.view;
  const root = view.root as Document | (ShadowRoot & { getSelection?: () => Selection | null });
  const dom = (root as Document).getSelection?.();
  const node = dom?.anchorNode;
  if (!dom || !node || !dom.isCollapsed || !view.dom.contains(node)) return null;
  try {
    return view.posAtDOM(node, dom.anchorOffset);
  } catch {
    return null; // a position PM cannot map: trust its own state
  }
}

/** `editor.selection`: cheap range, text snapshot, and a setter that never lands inside a grapheme cluster. */
export function createSelectionApi(
  kernel: Kernel,
  contexts: SelectionContexts = {},
): MuharrirEditor["selection"] {
  return {
    range() {
      const { from, to, empty } = kernel.state.selection;
      return {
        from,
        to,
        empty,
        blank: empty || (to - from <= 2000 && isBlankRange(kernel, from, to)),
      };
    },
    edge() {
      const { selection, doc } = kernel.state;
      const live = liveCaret(kernel);
      if (live === null && !selection.empty) return null;
      const at = live ?? selection.from;
      const start = at <= Selection.atStart(doc).from;
      const end = at >= Selection.atEnd(doc).from;
      return start && end ? "both" : start ? "start" : end ? "end" : null;
    },
    table: () => contexts.table?.(kernel.state) ?? null,
    media: () => contexts.media?.(kernel.state) ?? null,
    textBetween: (from, to) =>
      kernel.state.doc.textBetween(
        Math.max(0, Math.min(from, to)),
        Math.min(kernel.state.doc.content.size, Math.max(from, to)),
        "\n",
      ),
    get() {
      const { from, to, empty } = kernel.state.selection;
      return { from, to, empty, text: kernel.state.doc.textBetween(from, to, "\n") };
    },
    atPoint(left, top) {
      if (!kernel.isMounted) return false;
      const hit = kernel.tiptap.view.posAtCoords({ left, top });
      if (!hit) return false;
      this.set(hit.pos);
      return true;
    },
    set(from, to = from) {
      const doc = kernel.state.doc;
      const size = doc.content.size;
      const clamp = (n: number): number => Math.max(0, Math.min(size, n));
      // Never leave a caret or range edge inside a grapheme cluster (EC-INP-18).
      const collapsed = from === to;
      const a = snapToGrapheme(doc, clamp(from), collapsed ? 0 : -1);
      const b = snapToGrapheme(doc, clamp(to), collapsed ? 0 : 1);
      kernel.dispatch(
        kernel.state.tr.setSelection(TextSelection.between(doc.resolve(a), doc.resolve(b))),
      );
    },
  };
}

/** `editor.trigger`: the open typed trigger (`/` slash menu …). */
export function createTriggerApi(
  kernel: Kernel,
  canEdit: () => boolean,
): MuharrirEditor["trigger"] {
  return {
    current: () => currentTrigger(kernel.state),
    close() {
      if (currentTrigger(kernel.state)) kernel.dispatch(closeTriggerMeta(kernel.state.tr));
    },
    consume() {
      const info = currentTrigger(kernel.state);
      if (!info || !canEdit()) return null;
      kernel.dispatch(closeTriggerMeta(kernel.state.tr.delete(info.from, info.to)));
      return info;
    },
  };
}

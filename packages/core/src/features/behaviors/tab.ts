import { closeHistory, type ProseCommand, TextSelection } from "../../kernel/index.ts";
import { type BehaviorOptions, depthOf, LIST_ITEMS, TEXT_BLOCKS } from "./helpers.ts";

const MAX_INDENT = 8;

/** Indent / outdent the block at the caret by changing its `indent` attribute. */
export function indentBlock(delta: 1 | -1): ProseCommand {
  return (state, dispatch) => {
    const { $from } = state.selection;
    const node = $from.parent;
    if (
      !TEXT_BLOCKS.has(node.type.name) ||
      !node.type.spec.attrs ||
      !("indent" in node.type.spec.attrs)
    )
      return false;
    const current = typeof node.attrs["indent"] === "number" ? node.attrs["indent"] : 0;
    const next = Math.min(MAX_INDENT, Math.max(0, current + delta));
    if (next === current) return true; // at the limit: consumed (no focus jump)
    // Each indent step is its own undo step, however fast the keys repeat.
    if (dispatch)
      dispatch(
        closeHistory(state.tr.setNodeAttribute($from.before(), "indent", next === 0 ? null : next)),
      );
    return true;
  };
}

/** Code blocks: `Tab` inserts one indent step (or indents every selected line), `Shift-Tab` outdents lines. */
export function codeTab(opts: BehaviorOptions, outdent: boolean): ProseCommand {
  return (state, dispatch) => {
    const { $from, $to, empty } = state.selection;
    if ($from.parent.type.name !== "codeBlock") return false;
    if (!dispatch) return true;
    const unit = opts.codeIndent;
    const text = $from.parent.textContent;
    const start = $from.start();
    if (empty && !outdent) {
      dispatch(state.tr.insertText(unit, $from.pos));
      return true;
    }
    // Operate on whole lines covered by the selection.
    const fromOffset = $from.parentOffset;
    const toOffset = $to.parent === $from.parent ? $to.parentOffset : text.length;
    const lineStart = text.lastIndexOf("\n", fromOffset - 1) + 1;
    const lines = text.slice(lineStart, toOffset).split("\n");
    const changed = lines.map((line) => {
      if (!outdent) return `${unit}${line}`;
      if (line.startsWith(unit)) return line.slice(unit.length);
      if (line.startsWith("\t")) return line.slice(1);
      return line.replace(/^ {1,}/, (m) => m.slice(Math.min(m.length, unit.length)));
    });
    const replacement = changed.join("\n");
    const tr = state.tr.insertText(replacement, start + lineStart, start + toOffset);
    const delta = replacement.length - (toOffset - lineStart);
    const firstDelta = (changed[0]?.length ?? 0) - (lines[0]?.length ?? 0);
    tr.setSelection(
      TextSelection.create(
        tr.doc,
        Math.max(start + lineStart, $from.pos + firstDelta),
        Math.max(start + lineStart, $to.pos + delta),
      ),
    );
    dispatch(tr.scrollIntoView());
    return true;
  };
}

/**
 * `Tab`/`Shift-Tab` in lists (`docs/internals/behaviors.md §4.2`): sink under the previous sibling / lift one level. Impossible moves
 * (first item, top-level lift) are CONSUMED so focus never jumps out of the editor by accident.
 */
export function listTab(
  run: (command: "sinkListItem" | "liftListItem", itemType: string) => boolean,
  outdent: boolean,
): ProseCommand {
  return (state) => {
    const { $from } = state.selection;
    const itemDepth = depthOf($from, (n) => LIST_ITEMS.has(n.type.name));
    if (itemDepth < 1) return false;
    const itemName = $from.node(itemDepth).type.name;
    if (outdent) {
      const nested = itemDepth >= 2 && LIST_ITEMS.has($from.node(itemDepth - 2).type.name);
      if (nested) run("liftListItem", itemName);
      return true;
    }
    run("sinkListItem", itemName);
    return true;
  };
}

/** `Tab`/`Shift-Tab` for paragraphs and headings outside lists and code (lists own their Tab). */
export function blockTab(opts: BehaviorOptions, outdent: boolean): ProseCommand {
  return (state, dispatch, view) => {
    if (opts.tabMode !== "indent") return false;
    const { $from } = state.selection;
    if (depthOf($from, (n) => LIST_ITEMS.has(n.type.name)) >= 0) return false;
    return indentBlock(outdent ? -1 : 1)(state, dispatch, view);
  };
}

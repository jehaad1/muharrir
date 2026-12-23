import type { ProseCommand, ProseMark, ProseNode } from "../../kernel/index.ts";

/** Options of `clearFormatting`. */
export interface ClearFormattingOptions {
  /** Also reset block-level formatting (alignment, colors, indent, line height) of the touched blocks. Default `false`. */
  readonly blocks?: boolean;
  /** Also remove links. Default `false`: links are content, not formatting. */
  readonly links?: boolean;
}

/** Marks that carry meaning rather than looks: never cleared (comment anchors) — links are opt-in. */
// module-state-ok: immutable lookup, never mutated
const KEEP_MARKS: ReadonlySet<string> = new Set(["comment"]);
/** Block attributes that are formatting. `lang` and ids are content and stay. */
// module-state-ok: immutable lookup, never mutated
const FORMAT_ATTRS: readonly string[] = [
  "textAlign",
  "textColor",
  "backgroundColor",
  "indent",
  "lineHeight",
];

const clearable = (mark: ProseMark, links: boolean): boolean =>
  !KEEP_MARKS.has(mark.type.name) && (links || mark.type.name !== "link");

/**
 * Remove the formatting of the selection as one transaction (one undo step): every mark except comment anchors (and
 * links unless `links`), and with `blocks` the formatting attributes of the touched blocks. A caret clears the stored
 * marks and, with `blocks`, its block. Returns `false` when there is nothing to clear.
 *
 * @example
 * editor.commands.clearFormatting({ blocks: true });
 * @since 1.0.0
 */
export const clearFormatting =
  (options: ClearFormattingOptions = {}): ProseCommand =>
  (state, dispatch) => {
    const { from, to, empty, $from } = state.selection;
    const links = options.links === true;
    const tr = state.tr;
    let changed = false;

    if (empty) {
      const active = state.storedMarks ?? $from.marks();
      if (active.some((m) => clearable(m, links))) {
        tr.setStoredMarks(active.filter((m) => !clearable(m, links)));
        changed = true;
      }
    } else {
      state.doc.nodesBetween(from, to, (node: ProseNode, pos: number) => {
        if (!node.isInline) return true;
        const start = Math.max(from, pos);
        const end = Math.min(to, pos + node.nodeSize);
        for (const mark of node.marks) {
          if (!clearable(mark, links)) continue;
          tr.removeMark(start, end, mark);
          changed = true;
        }
        return false;
      });
    }

    if (options.blocks) {
      state.doc.nodesBetween(from, to, (node: ProseNode, pos: number) => {
        for (const name of FORMAT_ATTRS) {
          // Every formatting attribute defaults to `null` (block-attrs feature).
          if (!(name in (node.type.spec.attrs ?? {})) || (node.attrs[name] ?? null) === null)
            continue;
          tr.setNodeAttribute(pos, name, null);
          changed = true;
        }
        return !node.isTextblock;
      });
    }

    if (!changed) return false;
    if (dispatch) dispatch(tr.scrollIntoView());
    return true;
  };

import type { MuharrirEditor } from "@muharrir/core";

/** A block around the caret: where it starts, what it is and its id. */
export interface CaretBlock {
  readonly pos: number;
  readonly node: { readonly type: { readonly name: string } };
  readonly id: string;
}

/** The blocks around the selection head, innermost first (list items count as blocks; structural parts are skipped). */
export function caretChain(editor: MuharrirEditor): CaretBlock[] {
  const out: CaretBlock[] = [];
  const { $head } = editor.tiptap.state.selection;
  for (let d = $head.depth; d > 0; d--) {
    const node = $head.node(d);
    const id = node.attrs["id"];
    if (typeof id !== "string") continue;
    const name = node.type.name;
    const block = (node.type.spec.group ?? "").split(" ").includes("block");
    if (block || name === "listItem" || name === "taskItem")
      out.push({ pos: $head.before(d), node, id });
  }
  return out;
}

/** A selected block (the grip's block range, a picture) has its caret between blocks: the block starts at `from`. */
export function selectedBlock(editor: MuharrirEditor): string | null {
  const { selection } = editor.tiptap.state;
  if (selection.empty) return null;
  const node = selection.$from.nodeAfter;
  const id = node?.attrs["id"];
  return node && !node.isInline && typeof id === "string" ? id : null;
}

/** Id of the innermost block the selection head is in. */
export function currentBlockId(editor: MuharrirEditor): string | null {
  return selectedBlock(editor) ?? caretChain(editor)[0]?.id ?? null;
}

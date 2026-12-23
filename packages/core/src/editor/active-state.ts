import { type Kernel, redoDepth, undoDepth } from "../kernel/index.ts";
import type { ActiveState } from "./types.ts";

// module-state-ok: immutable lookup table, never mutated
const LIST_TYPES = new Set(["bulletList", "orderedList", "taskList"]);

/** Compute the toolbar-facing state of the current selection. */
export function activeStateOf(kernel: Kernel): ActiveState {
  const { state, tiptap } = kernel;
  const { $from, empty } = state.selection;
  const parent = $from.parent;
  const lists: string[] = [];
  for (let d = $from.depth; d >= 0; d--) {
    const name = $from.node(d).type.name;
    if (LIST_TYPES.has(name)) lists.push(name);
  }
  const marks = Object.keys(state.schema.marks).filter((name) => tiptap.isActive(name));
  const dir = parent.attrs["dir"];
  const href = marks.includes("link") ? tiptap.getAttributes("link")["href"] : null;
  const markValue = (mark: string, attr: string): string | null => {
    const v = marks.includes(mark) ? tiptap.getAttributes(mark)[attr] : null;
    return typeof v === "string" ? v : null;
  };
  const level = parent.type.name === "heading" ? Number(parent.attrs["level"]) : null;
  return {
    marks,
    blockType: parent.type.name,
    headingLevel: level,
    lists,
    canUndo: undoDepth(state) > 0,
    canRedo: redoDepth(state) > 0,
    empty,
    blockDir: dir === "ltr" || dir === "rtl" || dir === "auto" ? dir : null,
    linkHref: typeof href === "string" ? href : null,
    textStyle: {
      color: markValue("textColor", "color"),
      size: markValue("fontSize", "size"),
      family: markValue("fontFamily", "family"),
    },
  };
}

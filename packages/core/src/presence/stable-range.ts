import {
  type EditorState,
  type ProseNode,
  type ResolvedPos,
  type Selection,
  TextSelection,
} from "../kernel/index.ts";
import type { StableRange } from "../sync/types.ts";

/** One end of a {@link StableRange}. */
export type StablePoint = StableRange["start"];

/** The deepest ancestor of `$pos` that carries a block id: `[id, start of its content]`. */
function anchorOf($pos: ResolvedPos): { id: string; start: number } | null {
  for (let depth = $pos.depth; depth > 0; depth--) {
    const id = $pos.node(depth).attrs["id"];
    if (typeof id === "string") return { id, start: $pos.start(depth) };
  }
  return null;
}

/** A position as `blockId + offset` — survives concurrent edits elsewhere in the document. */
export function toStablePoint(doc: ProseNode, pos: number): StablePoint | null {
  const found = anchorOf(doc.resolve(Math.max(0, Math.min(doc.content.size, pos))));
  return found ? { blockId: found.id, offset: pos - found.start } : null;
}

/** The local selection as a {@link StableRange} (`null` when it is not inside an identified block). */
export function stableSelection(state: EditorState): StableRange | null {
  const { from, to } = state.selection;
  const start = toStablePoint(state.doc, from);
  const end = toStablePoint(state.doc, to);
  return start && end ? { start, end } : null;
}

/** Where blocks with the wanted ids start (`pos` = node start, `size` = node size). One pass, stops when all are found. */
export function locateBlocks(
  doc: ProseNode,
  ids: ReadonlySet<string>,
): ReadonlyMap<string, { readonly pos: number; readonly size: number }> {
  const found = new Map<string, { pos: number; size: number }>();
  if (ids.size === 0) return found;
  doc.descendants((node, pos) => {
    const id = node.attrs["id"];
    if (typeof id === "string" && ids.has(id) && !found.has(id))
      found.set(id, { pos, size: node.nodeSize });
    return found.size < ids.size;
  });
  return found;
}

/** A stable point back to a document position (`null` when its block is gone); the offset is clamped into the block. */
export function resolveStablePoint(
  doc: ProseNode,
  point: StablePoint,
  located?: ReadonlyMap<string, { readonly pos: number; readonly size: number }>,
): number | null {
  const block = (located ?? locateBlocks(doc, new Set([point.blockId]))).get(point.blockId);
  if (!block) return null;
  const start = block.pos + 1;
  return Math.max(start, Math.min(block.pos + block.size - 1, start + Math.max(0, point.offset)));
}

/** A text selection for the stable range (used by features that jump to a collaborator). */
export function selectionFor(doc: ProseNode, range: StableRange): Selection | null {
  const from = resolveStablePoint(doc, range.start);
  const to = resolveStablePoint(doc, range.end);
  return from === null || to === null
    ? null
    : TextSelection.between(doc.resolve(from), doc.resolve(to));
}

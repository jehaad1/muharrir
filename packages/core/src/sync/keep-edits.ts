import { jsonEqual } from "../internal/json.ts";
import {
  type EditorState,
  type Fragment,
  type ProseNode,
  Slice,
  type Step,
  TextSelection,
  type Transaction,
} from "../kernel/index.ts";

/** The four documents of a rebase, all with the same block ids. */
export interface RebaseDocs {
  /** The last document the server confirmed. */
  readonly base: ProseNode;
  /** `base` with this client's unsent changes. */
  readonly mine: ProseNode;
  /** `base` with what the server sent. */
  readonly theirs: ProseNode;
}

const idOf = (node: ProseNode): string | null => {
  const id: unknown = node.attrs["id"];
  return typeof id === "string" ? id : null;
};

/**
 * Does this step put whole existing blocks back into the document (a sort, a move, a cut and paste)? Such a step carries
 * a copy of those blocks, and the copy knows nothing of what someone else typed in them meanwhile. A split names the
 * block it opens as well, but only its two open halves.
 */
export function carriesBlocks(step: Step): boolean {
  const slice: unknown = "slice" in step ? step.slice : null;
  if (!(slice instanceof Slice)) return false;
  let found = false;
  slice.content.forEach((node, _offset, i) => {
    const open =
      (i === 0 && slice.openStart > 0) || (i === slice.content.childCount - 1 && slice.openEnd > 0);
    found ||= !open && node.isBlock && idOf(node) !== null;
  });
  return found;
}

type Attrs = Readonly<Record<string, unknown>>;

interface Entry {
  readonly node: ProseNode;
  readonly pos: number;
  /** Id of the block before it in the same parent (`null` = the first child). */
  readonly previous: string | null;
  readonly parent: string | null;
}

/** Every block with an id. */
function index(doc: ProseNode): Map<string, Entry> {
  const out = new Map<string, Entry>();
  const walk = (parent: ProseNode, start: number, parentId: string | null): void => {
    let previous: string | null = null;
    parent.forEach((node, offset) => {
      const id = node.isBlock ? idOf(node) : null;
      if (id) out.set(id, { node, pos: start + offset, previous, parent: parentId });
      if (id) previous = id;
      if (node.isBlock && !node.isTextblock) walk(node, start + offset + 1, id ?? parentId);
    });
  };
  walk(doc, 0, null);
  return out;
}

/** The caret as a block id and offsets, so it can follow its block to another place. */
function caretIn(state: EditorState): { id: string; anchor: number; head: number } | null {
  const { $from, $to, anchor, head } = state.selection;
  const id = $from.sameParent($to) ? idOf($from.parent) : null;
  return id ? { id, anchor: anchor - $from.start(), head: head - $from.start() } : null;
}

/** Where `from`…`to` of the old inline content became other content of the new one. */
interface Change {
  readonly from: number;
  readonly to: number;
  readonly newTo: number;
}

function changeOf(old: Fragment, next: Fragment): Change | null {
  const from = old.findDiffStart(next);
  const end = old.findDiffEnd(next);
  if (from === null || !end) return null;
  // Repeated letters can make the two scans cross ("aa" → "aaa").
  const overlap = Math.max(0, from - Math.min(end.a, end.b));
  return { from, to: end.a + overlap, newTo: end.b + overlap };
}

/** Every attribute as the side left it that changed it; `mine` wins where both did (it reaches the server last). */
function mergeAttrs(base: ProseNode, mine: ProseNode, theirs: ProseNode): Attrs {
  const changed = Object.entries(mine.attrs as Attrs).filter(
    ([key, v]) => !jsonEqual(v, base.attrs[key]),
  );
  return { ...theirs.attrs, ...Object.fromEntries(changed) };
}

/** Both sides changed one block: `mine`'s change made on top of `theirs`. Where they meet, both texts stay. */
function mergeBlock(base: ProseNode, mine: ProseNode, theirs: ProseNode): ProseNode {
  const attrs = mergeAttrs(base, mine, theirs);
  const type = mine.type === base.type ? theirs.type : mine.type;
  let content = theirs.content;
  const m = changeOf(base.content, mine.content);
  if (m) {
    const t = changeOf(base.content, theirs.content) ?? { from: m.from, to: m.from, newTo: m.from };
    const shift = t.newTo - t.to;
    const from = m.from < t.from ? m.from : m.from >= t.to ? m.from + shift : t.newTo;
    const to = m.to <= t.from ? m.to : m.to >= t.to ? m.to + shift : t.from;
    content = content
      .cut(0, from)
      .append(mine.content.cut(m.from, m.newTo))
      .append(content.cut(m.from === m.to ? from : Math.max(from, to)));
  }
  return type.validContent(content) ? type.create(attrs, content, theirs.marks) : theirs;
}

type Blocks = ReadonlyMap<string, Entry>;

/** The blocks of the three documents a rebase starts from. */
interface Sides {
  readonly base: Blocks;
  readonly mine: Blocks;
  readonly theirs: Blocks;
}

/** One replacement in the merged document (`null` = the range goes). */
interface Edit {
  readonly from: number;
  readonly to: number;
  readonly node: ProseNode | null;
}

/** What a block of the merged document should be, given what each side made of it. */
function expected(id: string, now: ProseNode, { base, mine, theirs }: Sides): ProseNode {
  const was = base.get(id)?.node;
  const [m, t] = [mine.get(id)?.node, theirs.get(id)?.node];
  if (!now.isTextblock) return now;
  // Made by one side only: letters the rebase carried over the split belong to the block they were typed in.
  if (!was && !(m && t)) return m ?? t ?? now;
  if (!was || !m || !t) return now;
  if (t.eq(was)) return m;
  if (m.eq(was)) return t;
  // Both changed it. The rebase merges letter by letter; only a copy that knows one side alone needs help.
  return now.eq(m) || now.eq(t) || now.eq(was) ? mergeBlock(was, m, t) : now;
}

/** A block that holds other blocks (or none) gets the attributes a rewrite of its node dropped; its content stays. */
function restoreAttrs(
  tr: Transaction,
  id: string,
  { node, pos }: Pick<Entry, "node" | "pos">,
  { base, mine, theirs }: Sides,
): void {
  const was = base.get(id)?.node;
  const [m, t] = [mine.get(id)?.node, theirs.get(id)?.node];
  if (!was || m?.type !== node.type || t?.type !== node.type) return;
  // No step changes a size, so the positions of the other edits stay valid.
  for (const [key, value] of Object.entries(mergeAttrs(was, m, t)))
    if (!jsonEqual(node.attrs[key], value)) tr.setNodeAttribute(pos, key, value);
}

/** Of a block that is there twice, the second copy goes (also from `now`). The id plugin has given it a new id. */
function dropCopies(merged: ProseNode, doc: ProseNode, now: Map<string, Entry>): Edit[] {
  const edits: Edit[] = [];
  let copyEnd = -1;
  for (const [id, { node, pos }] of now) {
    const old = merged.nodeAt(pos);
    const first = old && idOf(old);
    const inCopy = pos < copyEnd;
    if (!inCopy && (!first || first === id || !now.has(first))) continue;
    now.delete(id);
    const at = doc.resolve(pos);
    if (inCopy || !at.parent.canReplace(at.index(), at.index() + 1)) continue;
    copyEnd = pos + node.nodeSize;
    edits.push({ from: pos, to: copyEnd, node: null });
  }
  return edits;
}

/** Blocks either side added, or both still have, that the rebase left out: back beside the one they followed. */
function bringBack(doc: ProseNode, now: Blocks, sides: Sides): Edit[] {
  const { base, mine, theirs } = sides;
  const edits: Edit[] = [];
  const handled = new Set<string>(now.keys());
  const placeOf = (block: Entry, side: Blocks): number => {
    let anchor = block.previous;
    while (anchor && !now.has(anchor)) anchor = side.get(anchor)?.previous ?? null;
    const beside = anchor ? now.get(anchor) : undefined;
    if (beside) return beside.pos + beside.node.nodeSize;
    const container = block.parent ? now.get(block.parent) : undefined;
    return container ? container.pos + 1 : 0;
  };
  for (const side of [mine, theirs])
    for (const [id, block] of side) {
      if (handled.has(id)) continue;
      if (base.has(id) && !(mine.has(id) && theirs.has(id))) continue; // one side deleted it
      if (block.parent && !now.has(block.parent)) continue; // its container went too, or comes back with it
      handled.add(id);
      const from = placeOf(block, side);
      if (doc.resolve(from).parent.type.contentMatch.matchType(block.node.type))
        edits.push({ from, to: from, node: expected(id, block.node, sides) });
    }
  return edits;
}

/**
 * Put back what a rebase overwrote (EC-SRT-09). Operational transform drops an edit inside a range that another step
 * replaced: one person sorts a list while another types in it, and the typing is gone on both screens; two people who
 * move one block get two of it. Blocks keep their ids through a sort or a move, so both are recognizable:
 *
 *  - a block that holds one side's text only gets the other side's as well;
 *  - a block either side added, or both still have, is put back beside the one it followed;
 *  - of a block that is there twice, one copy goes.
 *
 * `merged` is the document as the rebase left it, `state` the editor's (the id plugin has given second copies a new id).
 * Returns the repair on top of `state`, or `null` when nothing was lost.
 */
export function restoreLostEdits(
  before: EditorState,
  merged: ProseNode,
  state: EditorState,
  docs: RebaseDocs,
): Transaction | null {
  const sides = { base: index(docs.base), mine: index(docs.mine), theirs: index(docs.theirs) };
  const now = index(state.doc);
  const edits = dropCopies(merged, state.doc, now);
  const tr = state.tr;
  for (const [id, { node, pos }] of now) {
    if (!node.isTextblock) restoreAttrs(tr, id, { node, pos }, sides);
    const want = expected(id, node, sides);
    if (!want.eq(node)) edits.push({ from: pos, to: pos + node.nodeSize, node: want });
  }
  edits.push(...bringBack(state.doc, now, sides));
  const caret = caretIn(before);
  const moved = caret !== null && sides.base.has(caret.id) && now.has(caret.id);
  // From the end, so earlier positions stay valid; at one position the block that starts there first, then what goes
  // before it, in order.
  const order = edits
    .map((e, i) => ({ ...e, i }))
    .sort((a, b) => b.from - a.from || b.to - a.to || b.i - a.i);
  for (const e of order) tr.replaceWith(e.from, e.to, e.node ?? []);
  const found = moved ? index(tr.doc).get(caret.id) : undefined;
  if (caret && found?.node.isTextblock) {
    const at = (offset: number): number =>
      found.pos + 1 + Math.min(offset, found.node.content.size);
    tr.setSelection(TextSelection.create(tr.doc, at(caret.anchor), at(caret.head)));
  }
  return tr.docChanged || tr.selectionSet ? tr.setMeta("addToHistory", false) : null;
}

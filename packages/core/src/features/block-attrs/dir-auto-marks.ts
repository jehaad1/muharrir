import { strongDir } from "../../internal/lazy-marks.ts";
import {
  Decoration,
  DecorationSet,
  type EditorState,
  type EditorView,
  type ProseNode,
} from "../../kernel/index.ts";

type Dir = "rtl" | "ltr";

/** The blocks of running text, whose line direction comes from their first strong letter. */
const TEXT = /^(paragraph|heading|toggleSummary)$/;
const LIST = /^(bulletList|orderedList|taskList)$/;
const ITEM = /^(listItem|taskItem)$/;
/** Side-by-side parts: the one before says nothing about the next, and nothing about the block after them all. */
const PART = /^(tableCell|tableHeader|column)$/;
const PARTS = /^(table|columns)$/;

/** How the letters of a text block read. */
interface Letters {
  /** The first strong letter, `null` while the block has none (atoms are isolated: they say nothing). */
  readonly dir: Dir | null;
  /** A line has no letter of its own while every line that has one reads the same way: all lines go that way. */
  readonly whole: boolean;
}

function read(node: ProseNode): Letters {
  const lines: (Dir | null)[] = [null];
  node.forEach((child) => {
    if (child.type.name === "hardBreak") lines.push(null);
    else if (child.isText) lines[lines.length - 1] ??= strongDir(child.text ?? "");
  });
  const dir = lines.find((line) => line !== null) ?? null;
  return {
    dir,
    whole: lines.includes(null) && lines.every((line) => line === null || line === dir),
  };
}

const own = (node: ProseNode): Dir | null => {
  const dir: unknown = node.attrs["dir"];
  return dir === "rtl" || dir === "ltr" ? dir : null;
};

type Attrs = Readonly<Record<string, string>>;

/** The attributes are the `spec` too, so a block's own mark can be put back at its new place after an edit. */
function mark(pos: number, node: ProseNode, dir: Dir, whole = false): Decoration {
  const attrs = { "data-auto-dir": dir, ...(whole ? { "data-auto-lines": "" } : {}) };
  return Decoration.node(pos, pos + node.nodeSize, attrs, attrs);
}

/** A block of the page with marks: its own and those of what it holds (positions from its content's start). */
interface Marked {
  readonly at: number;
  readonly size: number;
  readonly own: Attrs | null;
  readonly inner: DecorationSet | null;
}

/** Sort what a walk of `node` from position -1 found into its own mark and the rest. */
function marked(node: ProseNode, at: number, found: readonly Decoration[]): Marked | null {
  if (!found.length) return null;
  const own = found.find((deco) => deco.from === -1);
  const rest = found.filter((deco) => deco !== own);
  return {
    at,
    size: node.nodeSize,
    own: own?.spec ?? null,
    inner: rest.length ? DecorationSet.create(node, rest) : null,
  };
}

// as-ok: the constructor is not in the typings; `dir-auto-speed.test.ts` compares the result with `DecorationSet.create`.
const FromParts = DecorationSet as unknown as new (
  local: readonly Decoration[],
  children: readonly (number | DecorationSet)[],
) => DecorationSet;

/**
 * The same as `DecorationSet.create(doc, …)` for marks already sorted by block. ProseMirror asks a set for the marks
 * inside every block of the page on every key, and the stock answer reads the whole list each time: blocks times marks,
 * half of a keystroke's script at 20,000 blocks. This one looks the block up.
 */
class MarkSet extends FromParts {
  readonly #inside = new Map<number, DecorationSet>();

  constructor(blocks: readonly Marked[]) {
    const inside = blocks.filter((b) => b.inner);
    super(
      blocks.flatMap((b) => (b.own ? [Decoration.node(b.at, b.at + b.size, b.own, b.own)] : [])),
      inside.flatMap((b) => (b.inner ? [b.at, b.at + b.size, b.inner] : [])),
    );
    for (const b of inside) if (b.inner) this.#inside.set(b.at, b.inner);
  }

  override forChild(offset: number): DecorationSet {
    return this.#inside.get(offset) ?? DecorationSet.empty;
  }
}

/** No text block holds the caret. */
const NONE = Number.NEGATIVE_INFINITY;

/**
 * One editor's reading of its document. Every walk hands on `flow`, the way the text so far reads: a block with no
 * letter follows it, and it starts as the page's.
 */
class Reader {
  readonly #letters = new WeakMap<ProseNode, Letters>();

  letters(node: ProseNode): Letters {
    let found = this.#letters.get(node);
    if (!found) {
      found = read(node);
      this.#letters.set(node, found);
    }
    return found;
  }

  /** How the first line of a list or an item reads. */
  #first(node: ProseNode, flow: Dir): Dir {
    const child = node.firstChild;
    if (own(node) ?? !child) return own(node) ?? flow;
    if (TEXT.test(child.type.name)) return own(child) ?? this.letters(child).dir ?? flow;
    return ITEM.test(child.type.name) ? this.#first(child, flow) : flow;
  }

  /**
   * The marks `node` (at `pos`) and its content need, added to `out`; returns the flow after it. `around` is the
   * `direction` the node inherits in the DOM. `head` is the position before the text block the caret is in.
   */
  walk(node: ProseNode, pos: number, flow: Dir, around: Dir, out: Decoration[], head = NONE): Dir {
    const name = node.type.name;
    if (TEXT.test(name)) return this.#text(node, pos, flow, around, out, head === pos);
    if (node.isTextblock || node.isLeaf) return flow; // code reads left to right whatever is around it
    let inside = own(node);
    if (!inside && (LIST.test(name) || ITEM.test(name))) {
      inside = this.#first(node, flow);
      if (inside !== around) out.push(mark(pos, node, inside));
    }
    const context = inside ?? around;
    let next = own(node) ?? (PART.test(name) ? context : flow);
    node.forEach((child, offset) => {
      next = this.walk(child, pos + 1 + offset, next, context, out, head);
    });
    return PARTS.test(name) ? flow : next;
  }

  #text(
    node: ProseNode,
    pos: number,
    flow: Dir,
    around: Dir,
    out: Decoration[],
    caret: boolean,
  ): Dir {
    const { dir, whole } = this.letters(node);
    const way = own(node) ?? dir ?? flow;
    if (node.attrs["dir"] != null) return way;
    // Left alone, a line with no letter is laid out left to right, and an empty block (its line is not seen unless it
    // holds the caret or a toggle's hint) the way it inherits.
    const needed = dir
      ? caret || (whole && dir === "rtl")
      : node.content.size
        ? way === "rtl" || (caret && around === "rtl")
        : way !== around && (caret || node.type.name === "toggleSummary");
    if (needed) out.push(mark(pos, node, way, whole));
    return way;
  }
}

/** What is known about a document: its marks, by block, and the flow after each of its blocks. */
interface Reading {
  readonly doc: ProseNode;
  readonly page: Dir;
  readonly after: readonly Dir[];
  readonly blocks: readonly Marked[];
}

/**
 * Read `doc`, from what is known about an earlier one: only the blocks that differ are walked, then those after them
 * for as long as the flow they get is a new one. Finding them compares references, once per block.
 */
function reread(reader: Reader, doc: ProseNode, page: Dir, old: Reading | null): Reading {
  const known = old?.page === page ? old : null;
  const before = known?.doc;
  const count = doc.childCount;
  const oldCount = before?.childCount ?? 0;
  const shared = Math.min(count, oldCount);
  let start = 0;
  let from = 0;
  while (start < shared && doc.child(start) === before?.child(start))
    from += doc.child(start++).nodeSize;
  let same = 0;
  while (
    same < shared - start &&
    doc.child(count - 1 - same) === before?.child(oldCount - 1 - same)
  )
    same++;

  const found: Marked[] = [];
  const walked: Dir[] = [];
  let flow = known?.after[start - 1] ?? page;
  let to = from;
  let i = start;
  for (; i < count; i++) {
    if (i >= count - same && flow === (known?.after[i - 1 + oldCount - count] ?? page)) break;
    const node = doc.child(i);
    const inside: Decoration[] = [];
    flow = reader.walk(node, -1, flow, page, inside);
    walked.push(flow);
    const block = marked(node, to, inside);
    if (block) found.push(block);
    to += node.nodeSize;
  }
  if (!known) return { doc, page, after: walked, blocks: found };
  const moved = doc.content.size - known.doc.content.size;
  return {
    doc,
    page,
    after: [...known.after.slice(0, start), ...walked, ...known.after.slice(i + oldCount - count)],
    blocks: [
      ...known.blocks.filter((b) => b.at < from),
      ...found,
      ...known.blocks.filter((b) => b.at >= to - moved).map((b) => ({ ...b, at: b.at + moved })),
    ],
  };
}

/**
 * The marks of one editor's document (see `dir-auto.ts`): the text block the selection's head is in, and the blocks
 * the stylesheet alone would lay out the wrong way.
 */
export function directionMarks(view: EditorView): (state: EditorState) => DecorationSet {
  const reader = new Reader();
  let last: Reading | null = null;
  let caret = NONE;
  let set = DecorationSet.empty;
  return ({ doc, selection }) => {
    const page = own(doc) ?? (view.dom.dir === "rtl" ? "rtl" : "ltr");
    const { $head } = selection;
    const head = $head.parent.isTextblock ? $head.before() : NONE;
    if (last?.doc === doc && last.page === page && caret === head) return set;
    if (last?.doc !== doc || last.page !== page) last = reread(reader, doc, page, last);
    caret = head;
    let { blocks } = last;
    if (head !== NONE) {
      // The block around the caret is walked again with the caret in it.
      const index = $head.index(0);
      const at = $head.before(1);
      const node = doc.child(index);
      const found: Decoration[] = [];
      reader.walk(node, -1, last.after[index - 1] ?? page, page, found, head - at - 1);
      const block = marked(node, at, found);
      blocks = [
        ...blocks.filter((b) => b.at < at),
        ...(block ? [block] : []),
        ...blocks.filter((b) => b.at > at),
      ];
    }
    set = blocks.length ? new MarkSet(blocks) : DecorationSet.empty;
    return set;
  };
}

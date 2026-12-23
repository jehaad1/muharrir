import { indexOf } from "../editor/blocks-ops.ts";
import type { BlockId } from "../ids/generate.ts";
import { Fragment, type ProseNode, type Transaction } from "../kernel/index.ts";
import { detectKeyType, isMixed, type KeyKind, keysOf, orderOf, type SortKey } from "./keys.ts";
import { sortTableRows } from "./table-sort.ts";

/** A tie-breaking column of a multi-column table sort (`SortOptions.thenBy`). */
export interface SortThen {
  /** The grid column (0-based). */
  readonly column: number;
  readonly direction?: "asc" | "desc";
  /** Key type of this column (`auto` by default: detected from its values). */
  readonly by?: "text" | "number" | "date" | "auto";
}

/** How sort keys are derived and compared. */
export interface SortOptions {
  readonly direction?: "asc" | "desc";
  /** `text` (default), `number`, `date`, `auto` (detect from the values) or a custom key function. */
  readonly by?: "text" | "number" | "date" | "auto" | ((node: ProseNode) => string | number | null);
  readonly locale?: string;
  /** Natural ordering of digits inside text (`item 2` < `item 10`). Default true. */
  readonly numeric?: boolean;
  readonly caseSensitive?: boolean;
  /** Only reorder these children (relative order of the others is untouched). */
  readonly ids?: readonly BlockId[];
  /** Blank keys go last regardless of direction (default true). */
  readonly blanksLast?: boolean;
  /** When `parent` is a table: the grid column whose text is the key (0-based; default 0). */
  readonly column?: number;
  /** When `parent` is a table: further columns that break ties of `column`, in order (multi-column sort). */
  readonly thenBy?: readonly SortThen[];
  /** When `parent` is a table: rows kept at the top. `auto` (default) = the leading rows made of header cells. */
  readonly header?: "auto" | number;
}

/** Why a sort did nothing (besides "already in order"). */
export type SortRefusal = "not-found" | "merged-cells" | "column-out-of-range" | "too-few";

/** What a sort did — the data behind the "Sorted 12 rows by Name (A–Z)" message (EC-SRT-11). */
export interface SortReport {
  /** The order changed (a transaction step was added). */
  readonly changed: boolean;
  /** Items (children or table rows) that took part. */
  readonly sorted: number;
  /** Siblings left untouched because they are not comparable (another type than the sorted ones, EC-SRT-07). */
  readonly skipped: number;
  /** The key type used. */
  readonly kind: KeyKind;
  /** Some values looked like numbers/dates and some did not: sorted as text (EC-SRT-04). */
  readonly mixed: boolean;
  /** Table sorts: the rows kept at the top. */
  readonly headerRows: number;
  readonly refused: SortRefusal | null;
  /** Table sorts: how many columns took part (1 = a plain sort). */
  readonly levels?: number;
}

const refusal = (reason: SortRefusal): SortReport => ({
  changed: false,
  sorted: 0,
  skipped: 0,
  kind: "text",
  mixed: false,
  headerRows: 0,
  refused: reason,
});

/** The commonest node type among sibling candidates: only those are compared with each other. */
function dominantType(nodes: readonly ProseNode[]): string {
  const counts = new Map<string, number>();
  for (const n of nodes) counts.set(n.type.name, (counts.get(n.type.name) ?? 0) + 1);
  let best = "";
  let max = 0;
  for (const [type, n] of counts) if (n > max) [best, max] = [type, n];
  return best;
}

/**
 * Sort the children of `parent` (`"doc"`, a container block id, or a table) inside `tr` as ONE replace step.
 * Stable; ids are preserved (nodes are reordered, not recreated). Of a mixed set only the siblings of the dominant
 * type are sorted — the others stay where they are — and the report says so (EC-SRT-07).
 */
export function sortReport(
  tr: Transaction,
  parent: BlockId | "doc",
  options: SortOptions = {},
): SortReport {
  const doc = tr.doc;
  const index = indexOf(doc);
  let parentNode: ProseNode = doc;
  let contentStart = 0;
  if (parent !== "doc") {
    const e = index.get(parent);
    if (!e || e.node.isLeaf) return refusal("not-found");
    if (e.node.type.spec["tableRole"] === "table") return sortTableRows(tr, e.pos, options);
    parentNode = e.node;
    contentStart = e.pos + 1;
  }
  const children: { node: ProseNode; pos: number }[] = [];
  parentNode.forEach((node, offset) => {
    children.push({ node, pos: contentStart + offset });
  });
  const subset = options.ids ? new Set<string>(options.ids) : null;
  const candidates = children
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => !subset || subset.has(String(c.node.attrs["id"])));
  const type = dominantType(candidates.map(({ c }) => c.node));
  const slots = candidates.filter(({ c }) => c.node.type.name === type);
  const skipped = candidates.length - slots.length;
  if (slots.length < 2) return { ...refusal("too-few"), skipped };

  const texts = slots.map(({ c }) => c.node.textContent);
  const by = options.by ?? "text";
  const kind: KeyKind =
    typeof by === "function" ? "text" : by === "auto" ? detectKeyType(texts) : by;
  const mixed = by === "auto" && kind === "text" && isMixed(texts);
  const keys: SortKey[] =
    typeof by === "function" ? slots.map(({ c }) => by(c.node)) : keysOf(texts, kind);
  const order = orderOf(keys, options);
  const base = { sorted: slots.length, skipped, kind, mixed, headerRows: 0, refused: null };
  if (order.every((o, k) => o === k)) return { ...base, changed: false };

  const result = children.map((c) => c.node);
  slots.forEach(({ i }, k) => {
    const src = slots[order[k] ?? k];
    if (src) result[i] = src.c.node;
  });
  const first = children[0];
  const last = children[children.length - 1];
  if (!first || !last) return { ...base, changed: false };
  tr.replaceWith(first.pos, last.pos + last.node.nodeSize, Fragment.fromArray(result));
  return { ...base, changed: true };
}

/** {@link sortReport} without the details: did the order change? */
export function sortChildren(
  tr: Transaction,
  parent: BlockId | "doc",
  options: SortOptions = {},
): boolean {
  return sortReport(tr, parent, options).changed;
}

import {
  type EditorState,
  NodeSelection,
  type NodeType,
  type ProseNode,
  type ResolvedPos,
  Selection,
  TextSelection,
  type Transaction,
} from "../../kernel/index.ts";

/** Behavior options (`docs/internals/behaviors.md`; every default is configurable). */
export interface BehaviorOptions {
  /** `Enter` in the middle of a heading: second half becomes a paragraph or stays a heading. */
  readonly headingSplit: "paragraph" | "same";
  /** New paragraphs inherit text/background colors of the block they were split from. */
  readonly inheritBlockColors: boolean;
  /** `Enter` at the end of a list item that has children: new item becomes the first child (outliner) or a sibling. */
  readonly listEnterWithChildren: "firstChild" | "sibling";
  /** `Tab` in paragraphs and headings: indent the block, or let the browser move focus. */
  readonly tabMode: "indent" | "focus";
  /** Three consecutive `Enter`s at the end of a code block leave it. */
  readonly exitOnTripleEnter: boolean;
  /** One indentation step inside code blocks. */
  readonly codeIndent: string;
  /**
   * Locale-aware typography. `true`: smart quotes, ©, →, …, —. `"quotes"`: only the quotes and the ellipsis (nothing
   * that turns `--flag` or `->` into another glyph). `false`: none.
   */
  readonly typography: boolean | "quotes";
  /** Characters that open a typed trigger menu (`/` slash menu; mentions and emoji add `@` and `:` later). */
  readonly triggers: readonly string[];
}

/** Defaults. */
export const BEHAVIOR_DEFAULTS: BehaviorOptions = {
  headingSplit: "paragraph",
  inheritBlockColors: false,
  listEnterWithChildren: "firstChild",
  tabMode: "indent",
  exitOnTripleEnter: true,
  codeIndent: "  ",
  typography: true,
  triggers: ["/"],
};

/** List item node names. */
// module-state-ok: immutable lookup, never mutated
export const LIST_ITEMS: ReadonlySet<string> = new Set(["listItem", "taskItem"]);
/** List container node names. */
// module-state-ok: immutable lookup, never mutated
export const LISTS: ReadonlySet<string> = new Set(["bulletList", "orderedList", "taskList"]);
/** Text blocks the Enter / indent rules apply to. */
// module-state-ok: immutable lookup, never mutated
export const TEXT_BLOCKS: ReadonlySet<string> = new Set(["paragraph", "heading"]);
/** Containers a user "leaves" with Enter on an empty last paragraph. */
// module-state-ok: immutable lookup, never mutated
export const EXIT_CONTAINERS: ReadonlySet<string> = new Set(["callout", "blockquote"]);
/** Containers climbed by `Mod-Enter` ("exit below"). */
// module-state-ok: immutable lookup, never mutated
export const FLOW_CONTAINERS: ReadonlySet<string> = new Set([
  "callout",
  "blockquote",
  "toggle",
  "toggleContent",
  "listItem",
  "taskItem",
  "bulletList",
  "orderedList",
  "taskList",
]);
const INHERITED = ["dir", "textAlign", "indent", "lineHeight"] as const;
const COLORS = ["textColor", "backgroundColor"] as const;

/** Attributes a new paragraph inherits from the block it was created next to (never the id). */
export function inheritedAttrs(
  from: ProseNode,
  type: NodeType,
  inheritColors: boolean,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of inheritColors ? [...INHERITED, ...COLORS] : INHERITED) {
    if (type.spec.attrs && key in type.spec.attrs) {
      const value = from.attrs[key];
      if (value !== undefined && value !== null) out[key] = value;
    }
  }
  return out;
}

/** Marks that continue across a split (not non-inclusive marks like links, not inline code). */
export function continuingMarks(
  $pos: ResolvedPos,
  state: EditorState,
): readonly import("../../kernel/index.ts").ProseMark[] {
  const marks = state.storedMarks ?? $pos.marks();
  return marks.filter((m) => m.type.spec.inclusive !== false && m.type.name !== "code");
}

/** The enclosing node of `type` names above `$pos`, innermost first. */
export function ancestors($pos: ResolvedPos): readonly { node: ProseNode; depth: number }[] {
  const out: { node: ProseNode; depth: number }[] = [];
  for (let d = $pos.depth; d >= 0; d--) out.push({ node: $pos.node(d), depth: d });
  return out;
}

/** Depth of the nearest ancestor satisfying `test` (0 = doc), or `-1`. */
export function depthOf($pos: ResolvedPos, test: (node: ProseNode) => boolean): number {
  for (let d = $pos.depth; d >= 0; d--) if (test($pos.node(d))) return d;
  return -1;
}

/** Create an empty paragraph (with inherited attributes) in `state`'s schema. */
export function emptyParagraph(
  state: EditorState,
  attrs: Record<string, unknown> = {},
): ProseNode | null {
  return state.schema.nodes["paragraph"]?.createAndFill(attrs) ?? null;
}

/** Put a caret at `pos`, preferring text positions. */
export function caretAt(tr: Transaction, pos: number, bias: 1 | -1 = 1): Transaction {
  return tr.setSelection(Selection.near(tr.doc.resolve(pos), bias));
}

/** Select the node at `pos` (atoms and isolating containers). */
export function selectNode(tr: Transaction, pos: number): Transaction {
  return tr.setSelection(NodeSelection.create(tr.doc, pos));
}

/** True for blocks Backspace/Delete select instead of merging into: atoms and isolating containers. */
export function isSelectableBlock(node: ProseNode): boolean {
  return node.isAtom || node.type.spec.isolating === true;
}

/** Caret inside the first textblock of `node` at `pos`. */
export function textStartOf(tr: Transaction, pos: number): Transaction {
  return tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1), 1));
}

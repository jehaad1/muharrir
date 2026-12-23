import { EditorState, type ProseNode, type Transaction } from "../kernel/index.ts";
import type { SearchEngine } from "./engine.ts";
import type {
  ChildReplaceAll,
  IslandHits,
  IslandReplaceOutcome,
  IslandSearchResult,
  IslandSearchSupport,
} from "./islands-contract.ts";
import type { Replacement, SearchQuery } from "./types.ts";

/** The child document of an island node as a node of the parent schema, or `null` when it cannot be read. */
function childDoc(parent: EditorState, node: ProseNode): ProseNode | null {
  const doc: unknown = node.attrs["doc"];
  if (!doc || typeof doc !== "object") return null;
  try {
    return parent.schema.nodeFromJSON(doc);
  } catch {
    return null;
  }
}

/** Visit the island nodes (of the given node types) that carry their document in an attribute. */
function eachIsland(
  state: EditorState,
  types: ReadonlySet<string>,
  visit: (node: ProseNode, pos: number) => void,
): void {
  if (types.size === 0) return;
  state.doc.descendants((node, pos) => {
    if (types.has(node.type.name)) {
      visit(node, pos);
      return false; // one level: islands inside a child document are not searched
    }
    return true;
  });
}

/**
 * Search the documents stored inside nested-editor blocks (`storage: "attr"`) with the same query as the parent
 * (EC-NST-22). Headless: nothing needs to be mounted. Islands inside islands and reference blocks (their document lives
 * in a store) are not searched.
 *
 * @example
 * const { total, islands } = scanIslands(state, engine, { term: "invoice" }, new Set(["noteCard"]));
 * @since 1.0.0
 */
export function scanIslands(
  state: EditorState,
  engine: SearchEngine,
  query: SearchQuery,
  types: ReadonlySet<string>,
): IslandSearchResult {
  const islands: IslandHits[] = [];
  let total = 0;
  let skipped = 0;
  // A scope would address the parent document; inside an island the whole child is searched.
  const { scope: _scope, ...rest } = query;
  eachIsland(state, types, (node, pos) => {
    const doc = childDoc(state, node);
    if (!doc) {
      if (node.attrs["doc"]) skipped++;
      return;
    }
    const result = engine.search(doc, rest);
    if (result.matches.length === 0) return;
    const id: unknown = node.attrs["id"];
    islands.push({ blockId: typeof id === "string" ? id : null, pos, matches: result.matches });
    total += result.matches.length;
  });
  return { islands, total, skipped };
}

/**
 * Replace the query in every island's document, writing each changed document back into the parent **inside the same
 * transaction** (one undo step with the parent's own replacements). Each island is replaced against its own child
 * state; `replace` is the parent's replace-all for a document (injected to avoid a cycle with the session).
 */
export function replaceInIslands(
  state: EditorState,
  types: ReadonlySet<string>,
  tr: Transaction,
  replaceAll: ChildReplaceAll,
  replacement: Replacement,
): IslandReplaceOutcome {
  let replaced = 0;
  let islands = 0;
  eachIsland(state, types, (node, pos) => {
    const doc = childDoc(state, node);
    if (!doc) return;
    const child = EditorState.create({ doc });
    const out = replaceAll(child, replacement);
    if (out.replaced === 0) return;
    replaced += out.replaced;
    islands++;
    tr.setNodeAttribute(tr.mapping.map(pos), "doc", out.state.doc.toJSON());
  });
  return { replaced, islands };
}

/** The implementation the nested-editor feature registers (`IslandRegistry.provideSearch`). */
export const islandSearchSupport: IslandSearchSupport = {
  scan: scanIslands,
  replace: replaceInIslands,
};

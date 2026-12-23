import type { EditorState, Transaction } from "../kernel/index.ts";
import type { SearchEngine } from "./engine.ts";
import type { Match, Replacement, SearchQuery } from "./types.ts";

/** The hits inside one nested-editor block (attr storage): match positions are relative to the child document. */
export interface IslandHits {
  readonly blockId: string | null;
  /** Position of the island node in the parent document. */
  readonly pos: number;
  readonly matches: readonly Match[];
}

/** Result of searching the documents inside nested-editor blocks. */
export interface IslandSearchResult {
  readonly islands: readonly IslandHits[];
  /** Hits across all islands. */
  readonly total: number;
  /** Islands whose document the parent schema could not read (not searched). */
  readonly skipped: number;
}

/** What {@link IslandSearchSupport.replace} did. */
export interface IslandReplaceOutcome {
  readonly replaced: number;
  readonly islands: number;
}

/** Replace-all inside one child document (the session's own replace-all, injected to avoid a cycle). */
export type ChildReplaceAll = (
  child: EditorState,
  replacement: Replacement,
) => { state: EditorState; replaced: number };

/**
 * Search/replace inside nested-editor documents. Provided by the nested-editor feature through the island registry, so
 * editors without nested blocks do not carry the code.
 */
export interface IslandSearchSupport {
  scan(
    state: EditorState,
    engine: SearchEngine,
    query: SearchQuery,
    types: ReadonlySet<string>,
  ): IslandSearchResult;
  replace(
    state: EditorState,
    types: ReadonlySet<string>,
    tr: Transaction,
    replaceAll: ChildReplaceAll,
    replacement: Replacement,
  ): IslandReplaceOutcome;
}

/** The result when there is no query or the editor has no searchable islands. */
export const NO_ISLAND_HITS: IslandSearchResult = { islands: [], total: 0, skipped: 0 };

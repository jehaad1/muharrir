import { MuharrirError } from "../internal/errors.ts";
import { REVEAL_META, REVEAL_RESTORE_META } from "../internal/reveal.ts";
import {
  closeHistory,
  type EditorState,
  NodeSelection,
  type ProseNode,
  TextSelection,
  type Transaction,
} from "../kernel/index.ts";
import { createSearchEngine, type SearchEngine } from "./engine.ts";
import type { Highlights } from "./highlight.ts";
import { diffDocs, mapThrough, refreshResult } from "./incremental.ts";
import {
  type IslandSearchResult,
  type IslandSearchSupport,
  NO_ISLAND_HITS,
} from "./islands-contract.ts";
import { buildReplacement } from "./replace.ts";
import type {
  Match,
  Replacement,
  ReplaceReport,
  SearchQuery,
  SearchResult,
  SkipReason,
} from "./types.ts";

/** What a search session needs from its editor. */
export interface SearchHost {
  state(): EditorState;
  dispatch(tr: Transaction): boolean;
  canEdit(): boolean;
  /** Transaction meta applied to replace operations (change source etc.). */
  decorate?(tr: Transaction): Transaction;
  /** The query / current match changed: ask the view to repaint highlights (no document change). */
  refresh?(): void;
  /** A document scan finished (metrics): how long it took. */
  scanned?(durationMs: number): void;
  /** Node types of nested-editor blocks that keep their document in an attribute (searched with `islands`). */
  islandTypes?(): ReadonlySet<string>;
  /** The search/replace implementation for those blocks (provided by the nested-editor feature; absent = none). */
  islandSearch?(): IslandSearchSupport | null;
  /** Show hit `index` of the island at `pos` (mount the island, select the hit); the island node is already selected. */
  revealInIsland?(
    hit: { blockId: string | null; pos: number },
    query: SearchQuery,
    index: number,
  ): void;
}

/** Editor-facing search API: query, navigate, replace one / all (`docs/internals/search.md §6`). */
export interface SearchSession {
  /** `false` on an editor without the search service: nothing can match, and UIs should not offer find / replace. */
  readonly available: boolean;
  readonly query: SearchQuery | null;
  readonly replacement: Replacement;
  setQuery(query: SearchQuery | null): SearchResult;
  setReplacement(replacement: Replacement): void;
  results(): SearchResult;
  /** Index of the current match, or -1. */
  readonly current: number;
  next(): { index: number; wrapped: boolean };
  prev(): { index: number; wrapped: boolean };
  goTo(index: number): void;
  replaceCurrent(): ReplaceReport;
  /**
   * Replace every match. With `islands: true` the documents of nested-editor blocks (attr storage) are replaced too, in
   * the same transaction (one undo step); `report.islands` counts those replacements.
   */
  replaceAll(options?: { readonly islands?: boolean }): ReplaceReport;
  /**
   * Open a deep link `#<blockId>` or `#<blockId>?hl=<term>`: start a find session for the term (or just select the
   * block), reveal and select the first hit inside that block. Needs no edit permission. `found: false` (and nothing
   * changes) when no block has that id or the link is malformed.
   */
  openLink(link: string): { readonly found: boolean; readonly matches: number };
  /** Hits inside nested-editor blocks (attr storage) for the current query; `NO_ISLAND_HITS` without islands/query. */
  islandResults(): IslandSearchResult;
  /** Select the island holding hit `n` (0-based over all island hits) and ask the island to show it; `false` if none. */
  goToIslandHit(n: number): boolean;
  clear(): void;
  /** All matches and the current one, for highlight decorations (`null` without a query). */
  highlights(): Highlights | null;
  /** The engine (for async/regex use and tests). */
  readonly engine: SearchEngine;
}

/** `#id` or `#id?hl=term` (URI-encoded parts); `null` when there is no usable block id. */
function parseBlockLink(link: string): { blockId: string; term: string | null } | null {
  const raw = link.startsWith("#") ? link.slice(1) : link;
  const [idPart = "", query = ""] = raw.split("?", 2);
  try {
    const blockId = decodeURIComponent(idPart);
    if (blockId === "") return null;
    const hl = new URLSearchParams(query).get("hl");
    return { blockId, term: hl === null || hl === "" ? null : hl };
  } catch {
    return null; // malformed percent-encoding
  }
}

/** The block (any node) carrying `id`, with its position and size. */
function findBlock(doc: ProseNode, id: string): { pos: number; size: number } | null {
  let found: { pos: number; size: number } | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.attrs["id"] === id) {
      found = { pos, size: node.nodeSize };
      return false;
    }
    return !node.isTextblock;
  });
  return found;
}

const EMPTY: SearchResult = { matches: [], total: 0, truncated: false, durationMs: 0 };

/** Create a search session bound to a host editor. Results are re-scanned lazily when the document changed. */
export function createSearchSession(
  host: SearchHost,
  engine: SearchEngine = createSearchEngine(),
): SearchSession {
  let query: SearchQuery | null = null;
  let replacement: Replacement = {
    text: "",
    mode: "literal",
    preserveCase: false,
    inheritMarks: "first",
  };
  let result: SearchResult = EMPTY;
  let scannedDoc: ProseNode | null = null;
  let currentRef: { blockId: string | null; offset: number; from: number } | null = null;
  let currentIndex = -1;

  const rescan = (): SearchResult => {
    const state = host.state();
    const before = scannedDoc;
    // A range scope is captured once and follows the text it covered; typing before it must not slide it onto
    // other text, and typing inside it must not shrink it (`docs/internals/edge-cases.md` EC-FND-20).
    if (
      query &&
      before &&
      before !== state.doc &&
      typeof query.scope === "object" &&
      "range" in query.scope
    ) {
      const edit = diffDocs(before, state.doc);
      if (edit) {
        const { from, to } = query.scope.range;
        query = {
          ...query,
          scope: { range: { from: mapThrough(edit, from, -1), to: mapThrough(edit, to, 1) } },
        };
      }
    }
    // Only the textblocks around the edit are rescanned; the answer equals a full scan (EC-FND-22).
    const updated =
      query && before && result !== EMPTY
        ? refreshResult(engine, before, state.doc, result, query)
        : null;
    result = updated ?? (query ? engine.search(state.doc, query) : EMPTY);
    if (query) host.scanned?.(result.durationMs);
    scannedDoc = state.doc;
    // Re-locate the current match by stable ref; otherwise the first match at/after the previous position.
    if (currentRef) {
      const ref = currentRef;
      let idx = result.matches.findIndex(
        (m) => m.blockId === ref.blockId && m.offset === ref.offset,
      );
      if (idx < 0) idx = result.matches.findIndex((m) => m.from >= ref.from);
      currentIndex = idx >= 0 ? idx : result.matches.length > 0 ? 0 : -1;
    }
    return result;
  };
  const fresh = (): SearchResult => (scannedDoc === host.state().doc ? result : rescan());
  const remember = (m: Match | undefined): void => {
    currentRef = m ? { blockId: m.blockId, offset: m.offset, from: m.from } : null;
  };
  const select = (m: Match): void => {
    const state = host.state();
    const sel = TextSelection.create(state.doc, m.from, m.to);
    // A match inside a closed toggle opens it (view state) so the hit is visible and selectable.
    host.dispatch(state.tr.setSelection(sel).setMeta(REVEAL_META, m.from).scrollIntoView());
    // The selection transaction does not change the doc, so the cache stays valid.
    host.refresh?.();
  };
  const goTo = (index: number): void => {
    const r = fresh();
    const m = r.matches[index];
    if (!m) return;
    currentIndex = index;
    remember(m);
    select(m);
  };
  const nearest = (r: SearchResult): number => {
    const caret = host.state().selection.from;
    const idx = r.matches.findIndex((m) => m.from >= caret);
    return idx >= 0 ? idx : r.matches.length > 0 ? 0 : -1;
  };
  const step = (dir: 1 | -1): { index: number; wrapped: boolean } => {
    const r = fresh();
    if (r.matches.length === 0) return { index: -1, wrapped: false };
    let next = currentIndex < 0 ? nearest(r) : currentIndex + dir;
    let wrapped = false;
    if (next >= r.matches.length) {
      next = 0;
      wrapped = true;
    } else if (next < 0) {
      next = r.matches.length - 1;
      wrapped = true;
    }
    goTo(next);
    return { index: next, wrapped };
  };
  let islandDoc: unknown = null;
  let islandResult: IslandSearchResult = NO_ISLAND_HITS;
  const islandTypes = (): ReadonlySet<string> => host.islandTypes?.() ?? new Set();
  const islandHits = (): IslandSearchResult => {
    const state = host.state();
    const support = host.islandSearch?.();
    if (!query || !support || islandTypes().size === 0) return NO_ISLAND_HITS;
    if (islandDoc !== state.doc) {
      islandResult = support.scan(state, engine, query, islandTypes());
      islandDoc = state.doc;
    }
    return islandResult;
  };
  /** Replace-all inside one island document: a throwaway session over a state of the child document. */
  const replaceChild = (
    child: EditorState,
    r: Replacement,
  ): { state: EditorState; replaced: number } => {
    let current = child;
    const inner = createSearchSession(
      {
        state: () => current,
        dispatch(tr) {
          current = current.apply(tr);
          return true;
        },
        canEdit: () => true,
      },
      engine,
    );
    const { scope: _scope, ...rest } = query ?? { term: "" };
    inner.setQuery(rest);
    inner.setReplacement(r);
    const report = inner.replaceAll();
    return { state: current, replaced: report.replaced };
  };
  const apply = (
    matches: readonly Match[],
    advanceFrom: number | null,
    withIslands = false,
  ): ReplaceReport => {
    if (!host.canEdit())
      throw new MuharrirError("E_POLICY", "Replace is not available in the current mode.");
    const state = host.state();
    const built = buildReplacement(state, matches, replacement);
    let { report } = built;
    const tr = built.tr ?? (withIslands && islandHits().total > 0 ? state.tr : null);
    if (!tr) return report;
    let inIslands = 0;
    const support = host.islandSearch?.();
    if (withIslands && query && support) {
      inIslands = support.replace(state, islandTypes(), tr, replaceChild, replacement).replaced;
      if (inIslands > 0)
        report = { ...report, replaced: report.replaced + inIslands, islands: inIslands };
    }
    if (!tr.docChanged) return report;
    closeHistory(tr);
    const last = matches[matches.length - 1];
    if (last) {
      const end = tr.mapping.map(last.to);
      tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(end, tr.doc.content.size))));
    }
    const applied = host.dispatch(host.decorate ? host.decorate(tr) : tr);
    scannedDoc = null;
    if (!applied) {
      // Vetoed (character/block limit, beforeChange hook): all-or-nothing, so nothing was replaced — say so.
      const reason: SkipReason = "limit";
      return {
        replaced: 0,
        skipped: matches.map((match) => ({ match, reason })),
        durationMs: report.durationMs,
      };
    }
    if (advanceFrom !== null) {
      currentRef = { blockId: null, offset: -1, from: tr.mapping.map(advanceFrom) };
      const r = rescan();
      if (r.matches.length > 0) goTo(nearest(r));
      else currentIndex = -1;
    }
    return report;
  };

  return {
    available: true,
    get query() {
      return query;
    },
    get replacement() {
      return replacement;
    },
    get current() {
      fresh();
      return currentIndex;
    },
    engine,
    setQuery(q) {
      query = q;
      islandDoc = null;
      currentRef = null;
      scannedDoc = null; // a new query is never an increment of the old result
      const r = rescan();
      currentIndex = nearest(r);
      remember(r.matches[currentIndex]);
      host.refresh?.();
      return r;
    },
    setReplacement(r) {
      replacement = r;
    },
    results: fresh,
    highlights() {
      if (!query) return null;
      return { matches: fresh().matches, current: currentIndex };
    },
    next: () => step(1),
    prev: () => step(-1),
    goTo,
    replaceCurrent() {
      const r = rescan();
      const m = r.matches[currentIndex];
      return m ? apply([m], m.to) : { replaced: 0, skipped: [], durationMs: 0 };
    },
    replaceAll(options) {
      const r = rescan();
      return apply(r.matches, null, options?.islands === true);
    },
    openLink(link) {
      const parsed = parseBlockLink(link);
      const state = host.state();
      const block = parsed ? findBlock(state.doc, parsed.blockId) : null;
      if (!parsed || !block) return { found: false, matches: 0 };
      if (parsed.term === null) {
        host.dispatch(
          state.tr
            .setSelection(TextSelection.near(state.doc.resolve(block.pos + 1)))
            .setMeta(REVEAL_META, block.pos + 1)
            .scrollIntoView(),
        );
        return { found: true, matches: 0 };
      }
      const r = this.setQuery({ term: parsed.term });
      const first = r.matches.findIndex((m) => m.from > block.pos && m.to < block.pos + block.size);
      if (first >= 0) goTo(first);
      else
        host.dispatch(
          host
            .state()
            .tr.setSelection(TextSelection.near(host.state().doc.resolve(block.pos + 1)))
            .setMeta(REVEAL_META, block.pos + 1)
            .scrollIntoView(),
        );
      return { found: true, matches: r.total };
    },
    islandResults: islandHits,
    goToIslandHit(n) {
      const { islands } = islandHits();
      let left = n;
      for (const hit of islands) {
        if (left < hit.matches.length) {
          const state = host.state();
          if (!query || !state.doc.nodeAt(hit.pos)) return false;
          host.dispatch(
            state.tr.setSelection(NodeSelection.create(state.doc, hit.pos)).scrollIntoView(),
          );
          host.revealInIsland?.({ blockId: hit.blockId, pos: hit.pos }, query, left);
          return true;
        }
        left -= hit.matches.length;
      }
      return false;
    },
    clear() {
      // What a hit revealed is hidden again, except around the current selection (closing keeps the match selected).
      if (query) host.dispatch(host.state().tr.setMeta(REVEAL_RESTORE_META, true));
      query = null;
      islandDoc = null;
      result = EMPTY;
      scannedDoc = null;
      currentIndex = -1;
      currentRef = null;
      host.refresh?.();
    },
  };
}

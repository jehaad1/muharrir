import { asBlockId, type BlockId } from "../ids/generate.ts";
import { MuharrirError, toMuharrirError } from "../internal/errors.ts";
import type { ProseNode } from "../kernel/index.ts";
import { graphemeGuard } from "./graphemes.ts";
import { compileQuery, type Re2Api } from "./matcher.ts";
import { blockText } from "./text-index.ts";
import type { Match, SearchQuery, SearchResult } from "./types.ts";

/** Headless search engine: works on any ProseMirror doc (editor, Node script, Convex action). */
export interface SearchEngine {
  /** Synchronous scan. Regex mode requires `preloadRegex()` to have resolved (or `unsafeNativeRegex`). */
  search(doc: ProseNode, query: SearchQuery): SearchResult;
  /** Time-sliced scan that can load RE2 lazily and be aborted by a newer query. */
  searchAsync(
    doc: ProseNode,
    query: SearchQuery,
    options?: { signal?: AbortSignal; chunkMs?: number },
  ): Promise<SearchResult>;
  /** Lazily load the linear-time regex engine (`re2js`, ~42 KB gz). */
  preloadRegex(): Promise<void>;
}

const DEFAULT_MAX = 100_000;

interface Scope {
  readonly from: number;
  readonly to: number;
}

function scopeOf(doc: ProseNode, query: SearchQuery): Scope | null {
  const s = query.scope ?? "document";
  if (s === "document") return { from: 0, to: doc.content.size };
  if ("range" in s) return { from: s.range.from, to: s.range.to };
  const wanted: BlockId = "block" in s ? s.block : s.within;
  let found: Scope | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.attrs["id"] === wanted) {
      found = { from: pos, to: pos + node.nodeSize };
      return false;
    }
    return true;
  });
  return found;
}

function* textblocks(
  doc: ProseNode,
  scope: Scope,
  includeCode: boolean,
): Generator<{ node: ProseNode; pos: number }> {
  const stack: { node: ProseNode; pos: number }[] = [];
  doc.nodesBetween(scope.from, scope.to, (node, pos) => {
    if (node.isTextblock) {
      if (includeCode || !node.type.spec.code) stack.push({ node, pos });
      return false;
    }
    return true;
  });
  yield* stack;
}

interface Scan {
  /** Process blocks for up to `budgetMs`; returns true when finished. */
  step(budgetMs: number): boolean;
  result(): SearchResult;
}

/** Build a resumable scan so async callers can yield between slices. */
function startScan(doc: ProseNode, query: SearchQuery, re2: Re2Api | null): Scan {
  const t0 = performance.now();
  const max = query.maxMatches ?? DEFAULT_MAX;
  const matches: Match[] = [];
  let truncated = false;
  let error: MuharrirError | undefined;
  let finished = false;
  let blocks: Iterator<{ node: ProseNode; pos: number }> | null = null;
  let finder: ReturnType<typeof compileQuery> | null = null;
  let scope: Scope | null = null;
  try {
    if (query.term === "") finished = true;
    else {
      finder = compileQuery(query, re2);
      scope = scopeOf(doc, query);
      if (!scope) finished = true;
      else blocks = textblocks(doc, scope, query.include?.code ?? true);
    }
  } catch (e) {
    error = toMuharrirError(e, "E_INVALID_ARGUMENT");
    finished = true;
  }
  return {
    step(budgetMs) {
      if (finished || !blocks || !finder || !scope) return true;
      const deadline = performance.now() + budgetMs;
      const range = scope;
      const f = finder;
      try {
        for (let next = blocks.next(); !next.done; next = blocks.next()) {
          const { node, pos } = next.value;
          const bt = blockText(node);
          const base = pos + 1;
          const rawId = node.attrs["id"];
          const blockId = typeof rawId === "string" ? asBlockId(rawId) : null;
          const graphemes = graphemeGuard(bt.text);
          f.find(bt, (hit) => {
            // A match never splits a grapheme cluster ("👨" inside a ZWJ family, half a flag, a base letter without
            // its combining mark when diacritics are significant).
            if (!graphemes.isBoundary(hit.offset) || !graphemes.isBoundary(hit.offset + hit.length))
              return true;
            const from = base + bt.at(hit.offset);
            const lastIdx = hit.offset + hit.length - 1;
            const to = base + bt.at(lastIdx) + 1;
            if (from < range.from || to > range.to) return true;
            if (matches.length >= max) {
              truncated = true;
              return false;
            }
            matches.push({
              id: matches.length,
              blockId,
              blockPos: pos,
              offset: hit.offset,
              length: hit.length,
              from,
              to,
              text: bt.text.slice(hit.offset, hit.offset + hit.length),
              ...(hit.groups ? { groups: hit.groups } : {}),
              ...(hit.namedGroups ? { namedGroups: hit.namedGroups } : {}),
            });
            return true;
          });
          if (truncated) break;
          if (performance.now() > deadline) return false;
        }
      } catch (e) {
        error = toMuharrirError(e, "E_INVALID_ARGUMENT");
      }
      finished = true;
      return true;
    },
    result: () => ({
      matches: error ? [] : matches,
      total: error ? 0 : matches.length,
      truncated,
      durationMs: performance.now() - t0,
      ...(error ? { error } : {}),
    }),
  };
}

const yieldToEventLoop = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Create a search engine. */
export function createSearchEngine(): SearchEngine {
  let re2: Re2Api | null = null;
  let loading: Promise<void> | null = null;
  const preloadRegex = (): Promise<void> => {
    loading ??= import("re2js").then((m) => {
      re2 = m as unknown as Re2Api; // as-ok: structural subset of the re2js API
    });
    return loading;
  };
  return {
    preloadRegex,
    search(doc, query) {
      const scan = startScan(doc, query, re2);
      scan.step(Number.POSITIVE_INFINITY);
      return scan.result();
    },
    async searchAsync(doc, query, options = {}) {
      if (query.mode === "regex" && !query.unsafeNativeRegex) await preloadRegex();
      const scan = startScan(doc, query, re2);
      const slice = options.chunkMs ?? 8;
      for (;;) {
        if (options.signal?.aborted) throw new MuharrirError("E_ABORTED", "Search aborted.");
        if (scan.step(slice)) return scan.result();
        await yieldToEventLoop();
      }
    },
  };
}

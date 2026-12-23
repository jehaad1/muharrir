import { MuharrirError } from "../internal/errors.ts";
import { segments } from "../internal/segment.ts";
import { type FoldConfig, fold, unfoldRange } from "./fold.ts";
import type { BlockText } from "./text-index.ts";
import type { SearchQuery } from "./types.ts";

/** One hit inside a block's search text. */
export interface RawHit {
  readonly offset: number;
  readonly length: number;
  readonly groups?: readonly string[];
  readonly namedGroups?: Readonly<Record<string, string>>;
}

/** A compiled query: scans one block at a time. */
export interface Finder {
  find(block: BlockText, emit: (hit: RawHit) => boolean): void;
}

/** The subset of `re2js` used by the engine (loaded lazily). */
export interface Re2Api {
  readonly RE2JS: {
    readonly CASE_INSENSITIVE: number;
    compile(
      pattern: string,
      flags?: number,
    ): {
      matcher(input: string): {
        find(): boolean;
        start(group?: number): number;
        end(group?: number): number;
        group(group?: number | string): string | null;
        groupCount(): number;
      };
    };
  };
}

const CJK = /[぀-ヿ㐀-鿿豈-﫿฀-๿]/u;
const WORD = /[\p{L}\p{N}\p{M}_]/u;
const MAX_WILDCARDS = 8;

/** Folding config derived from a query (defaults per `docs/internals/search.md §2.2`). */
export function foldConfigOf(query: SearchQuery): FoldConfig {
  return {
    caseSensitive: query.caseSensitive ?? false,
    ignoreDiacritics: query.ignoreDiacritics ?? true,
    arabicFolding: query.arabicFolding ?? "standard",
    locale: query.locale ?? "en",
  };
}

function lastCodePoint(s: string, end: number): string {
  const slice = s.slice(Math.max(0, end - 2), end);
  const cps = [...slice];
  return cps[cps.length - 1] ?? "";
}

const MID_LETTER = /['\u2019\u00B7]/u;

function isBoundary(norm: string, ns: number, ne: number): boolean {
  const before = ns > 0 ? lastCodePoint(norm, ns) : "";
  const after = ne < norm.length ? String.fromCodePoint(norm.codePointAt(ne) ?? 32) : "";
  if (before && WORD.test(before)) return false;
  if (after && WORD.test(after)) return false;
  // UAX #29 MidLetter: an apostrophe between two letters (don't, l'eau) does not end a word.
  const afterNext =
    ne + 1 < norm.length ? String.fromCodePoint(norm.codePointAt(ne + 1) ?? 32) : "";
  if (after && MID_LETTER.test(after) && WORD.test(afterNext)) return false;
  const beforePrev = ns > 1 ? lastCodePoint(norm, ns - 1) : "";
  if (before && MID_LETTER.test(before) && WORD.test(beforePrev)) return false;
  return true;
}

function segmenterBoundaries(norm: string, locale: string): Set<number> | null {
  const parts = segments(norm, "word", locale);
  return parts ? new Set([norm.length, ...parts.map((p) => p.index)]) : null;
}

function literalFinder(query: SearchQuery, wholeWord: boolean): Finder {
  const config = foldConfigOf(query);
  const term = fold(query.term, config).norm.replaceAll("\n", " ");
  const cjk = wholeWord && CJK.test(query.term);
  return {
    find(block, emit) {
      if (term === "") return;
      const f = block.folded(config);
      const hay = f.norm.includes("\n") ? f.norm.replaceAll("\n", " ") : f.norm;
      const seg = cjk ? segmenterBoundaries(hay, config.locale) : null;
      let from = 0;
      for (;;) {
        const ns = hay.indexOf(term, from);
        if (ns < 0) return;
        const ne = ns + term.length;
        from = ne;
        if (wholeWord && !(seg ? seg.has(ns) && seg.has(ne) : isBoundary(hay, ns, ne))) {
          from = ns + 1;
          continue;
        }
        const { start, end } = unfoldRange(f, ns, ne);
        if (!emit({ offset: start, length: end - start })) return;
      }
    },
  };
}

function wildcardFinder(query: SearchQuery): Finder {
  const config = foldConfigOf(query);
  const stars = (query.term.match(/\*/g) ?? []).length;
  if (stars > MAX_WILDCARDS) {
    throw new MuharrirError(
      "E_INVALID_ARGUMENT",
      `Wildcard queries may contain at most ${MAX_WILDCARDS} "*".`,
    );
  }
  let source = "";
  for (const ch of fold(query.term, config).norm) {
    if (ch === "*") source += "[^\\n]*?";
    else if (ch === "?") source += "[^\\n]";
    else source += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  const re = new RegExp(source, "gu");
  return {
    find(block, emit) {
      const f = block.folded(config);
      re.lastIndex = 0;
      for (let m = re.exec(f.norm); m !== null; m = re.exec(f.norm)) {
        if (m[0].length === 0) {
          re.lastIndex++;
          continue;
        }
        const { start, end } = unfoldRange(f, m.index, m.index + m[0].length);
        if (!emit({ offset: start, length: end - start })) return;
      }
    },
  };
}

function regexFinder(query: SearchQuery, re2: Re2Api | null): Finder {
  const flags = query.caseSensitive ? 0 : (re2?.RE2JS.CASE_INSENSITIVE ?? 0);
  if (query.unsafeNativeRegex) {
    const re = new RegExp(query.term, `gu${query.caseSensitive ? "" : "i"}`);
    return {
      find(block, emit) {
        re.lastIndex = 0;
        for (let m = re.exec(block.text); m !== null; m = re.exec(block.text)) {
          if (m[0].length === 0) {
            re.lastIndex++;
            continue;
          }
          const groups = m.slice(1).map((g) => g ?? "");
          const hit: RawHit = {
            offset: m.index,
            length: m[0].length,
            groups,
            ...(m.groups ? { namedGroups: m.groups } : {}),
          };
          if (!emit(hit)) return;
        }
      },
    };
  }
  if (!re2)
    throw new MuharrirError(
      "E_UNSUPPORTED",
      "Regex search needs the RE2 engine: await engine.preloadRegex() or use searchAsync().",
    );
  let compiled: ReturnType<Re2Api["RE2JS"]["compile"]>;
  try {
    compiled = re2.RE2JS.compile(
      query.term.replaceAll("(?<", "(?P<").replaceAll("(?P<=", "(?<=").replaceAll("(?P<!", "(?<!"),
      flags,
    );
  } catch (error) {
    throw new MuharrirError(
      "E_INVALID_ARGUMENT",
      `Unsupported or invalid regex (linear-time subset): ${String(error)}`,
      undefined,
      { cause: error },
    );
  }
  const names = [...query.term.matchAll(/\(\?P?<([A-Za-z_][A-Za-z0-9_]*)>/g)].map(
    (m) => m[1] ?? "",
  );
  return {
    find(block, emit) {
      const m = compiled.matcher(block.text);
      while (m.find()) {
        const start = m.start();
        const length = m.end() - start;
        if (length === 0) continue;
        const groups: string[] = [];
        for (let g = 1; g <= m.groupCount(); g++) groups.push(m.group(g) ?? "");
        const namedGroups =
          names.length > 0
            ? Object.fromEntries(names.map((n) => [n, m.group(n) ?? ""]))
            : undefined;
        if (!emit({ offset: start, length, groups, ...(namedGroups ? { namedGroups } : {}) }))
          return;
      }
    },
  };
}

/** Compile a query into a block finder. Throws `MuharrirError` for invalid/unsupported patterns. */
export function compileQuery(query: SearchQuery, re2: Re2Api | null): Finder {
  switch (query.mode ?? "literal") {
    case "literal":
      return literalFinder(query, false);
    case "wholeWord":
      return literalFinder(query, true);
    case "wildcard":
      return wildcardFinder(query);
    case "regex":
      return regexFinder(query, re2);
  }
}

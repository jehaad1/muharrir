import type { BlockId } from "../ids/generate.ts";
import type { MuharrirError } from "../internal/errors.ts";

/** How the search term is interpreted. */
export type SearchMode = "literal" | "wholeWord" | "regex" | "wildcard";
/** Arabic letter folding strength (`docs/internals/search.md §2.2`). */
export type ArabicFolding = "off" | "standard" | "loose";

/** Which part of the document to search. */
export type SearchScope =
  | "document"
  | { readonly range: { readonly from: number; readonly to: number } }
  | { readonly block: BlockId }
  | { readonly within: BlockId };

/** What kinds of content participate. */
export interface SearchInclude {
  readonly code: boolean;
  readonly atoms: boolean;
}

/** A search request. All fields except `term` are optional. */
export interface SearchQuery {
  readonly term: string;
  readonly mode?: SearchMode;
  readonly caseSensitive?: boolean;
  readonly ignoreDiacritics?: boolean;
  readonly arabicFolding?: ArabicFolding;
  readonly scope?: SearchScope;
  readonly include?: Partial<SearchInclude>;
  readonly maxMatches?: number;
  /** BCP-47 tag used for case folding (Turkish İ/ı etc.). */
  readonly locale?: string;
  /** Allow the platform `RegExp` (look-around/backrefs) instead of linear-time RE2. Trusted contexts only. */
  readonly unsafeNativeRegex?: boolean;
}

/** A single hit. `blockId` + `offset` + `length` is the stable reference; `from`/`to` are positions at scan time. */
export interface Match {
  readonly id: number;
  readonly blockId: BlockId | null;
  /** Position just before the owning textblock at scan time (lets replace avoid O(n) position lookups). */
  readonly blockPos: number;
  /** Offset into the block's search text. */
  readonly offset: number;
  readonly length: number;
  readonly from: number;
  readonly to: number;
  readonly text: string;
  readonly groups?: readonly string[];
  readonly namedGroups?: Readonly<Record<string, string>>;
}

/** Result of a scan. */
export interface SearchResult {
  readonly matches: readonly Match[];
  readonly total: number;
  readonly truncated: boolean;
  readonly durationMs: number;
  readonly error?: MuharrirError;
}

/** How replacement text is interpreted. */
export interface Replacement {
  readonly text: string;
  /** `template` expands `$&`, `$1`…`$9`, `$<name>`, `\n`, `\t`, `$$`. */
  readonly mode?: "literal" | "template";
  readonly preserveCase?: boolean;
  readonly inheritMarks?: "first" | "none";
}

/** Why a match was not replaced (`limit`: the whole replacement was vetoed by a size limit or a `beforeChange` hook). */
export type SkipReason = "atom" | "code" | "limit" | "locked";

/** Outcome of replace/replace-all. */
export interface ReplaceReport {
  readonly replaced: number;
  readonly skipped: readonly { readonly match: Match; readonly reason: SkipReason }[];
  readonly durationMs: number;
  /** `replaceAll({ islands: true })`: how many of `replaced` were inside nested-editor blocks. */
  readonly islands?: number;
}

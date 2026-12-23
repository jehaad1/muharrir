import { fold } from "./fold.ts";
import { foldConfigOf } from "./matcher.ts";
import type { SearchQuery } from "./types.ts";

/** The folding options that decide what two strings count as "the same text" in a search. */
export type SearchTextOptions = Pick<
  SearchQuery,
  "caseSensitive" | "ignoreDiacritics" | "arabicFolding" | "locale"
>;

/**
 * Normalize `text` exactly as the search engine does before comparing (case, diacritics, Arabic letter variants,
 * compatibility forms). A server-side index (a Convex search field, a database column) that stores
 * `toSearchText(text)` and queries with `toSearchText(term)` finds precisely what the in-editor search finds; both
 * sides run this one function, so they cannot drift apart (`docs/internals/edge-cases.md` EC-FND-31).
 *
 * @example
 * toSearchText("Café"); // "cafe"
 * toSearchText("أَحْمَد"); // "احمد"
 * @since 1.0.0
 */
export function toSearchText(text: string, options: SearchTextOptions = {}): string {
  return fold(text, foldConfigOf({ term: "", ...options })).norm;
}

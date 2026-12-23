import {
  Decoration,
  DecorationSet,
  type KernelExtension,
  KernelExtensionBuilder,
  Plugin,
  PluginKey,
} from "../kernel/index.ts";
import type { Match } from "./types.ts";

/** What the highlight plugin renders: all matches and the current one. */
export interface Highlights {
  readonly matches: readonly Match[];
  readonly current: number;
}

/** Transaction meta that asks the view to re-read the highlights (no document change). */
export const SEARCH_REFRESH_META = "muharrir:search";
/** Matches decorated at once (the current match is always decorated). */
const MAX_DECORATED = 2000;

/** Decorate search matches (`.muharrir-search-match`, `.muharrir-search-current`). The document is never touched. */
export function searchHighlightExtension(get: () => Highlights | null): KernelExtension {
  return KernelExtensionBuilder.create({
    name: "muharrirSearchHighlight",
    addProseMirrorPlugins: () => [
      new Plugin({
        key: new PluginKey("muharrirSearchHighlight"),
        props: {
          decorations(state) {
            const highlights = get();
            if (!highlights || highlights.matches.length === 0) return null;
            const size = state.doc.content.size;
            const decorations: Decoration[] = [];
            highlights.matches.forEach((m, i) => {
              if (m.to > size || (i >= MAX_DECORATED && i !== highlights.current)) return;
              decorations.push(
                Decoration.inline(m.from, m.to, {
                  class:
                    i === highlights.current
                      ? "muharrir-search-match muharrir-search-current"
                      : "muharrir-search-match",
                }),
              );
            });
            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
    ],
  });
}

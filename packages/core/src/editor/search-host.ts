import type { MetricsRecorder } from "../diagnostics/metrics.ts";
import type { IslandRegistry } from "../features/island/registry.ts";
import type { Kernel } from "../kernel/index.ts";
import { SEARCH_REFRESH_META } from "../search/highlight.ts";
import { createSearchSession, type SearchSession } from "../search/session.ts";
import type { GuardState } from "./mode-guard.ts";
import { SOURCE_META } from "./mode-guard.ts";

/** What the editor's search session needs from the engine. */
export interface SearchHostDeps {
  readonly kernel: () => Kernel;
  readonly guard: GuardState;
  readonly metrics: MetricsRecorder;
  readonly islands: IslandRegistry;
  readonly destroyed: () => boolean;
}

/** The editor's search session: bound to the kernel, mode guard, metrics and the nested-editor registry. */
export function createEditorSearch(d: SearchHostDeps): SearchSession {
  return createSearchSession({
    state: () => d.kernel().state,
    dispatch: (tr) => d.kernel().dispatch(tr),
    canEdit: () => d.guard.mode === "edit",
    decorate: (tr) => tr.setMeta(SOURCE_META, "api"),
    refresh: () => {
      if (!d.destroyed())
        d.kernel().dispatch(d.kernel().state.tr.setMeta(SEARCH_REFRESH_META, true));
    },
    scanned: (ms) => {
      d.metrics.inc("searches");
      d.metrics.set("lastSearchMs", ms);
      d.metrics.mark("search");
    },
    // Only blocks that keep their child document in an attribute can be searched without mounting an editor.
    islandTypes: () =>
      new Set(
        [...d.islands.blocks()].filter(([, c]) => c.storage === "attr").map(([name]) => name),
      ),
    islandSearch: () => d.islands.searchSupport(),
    revealInIsland: (hit, query, index) => {
      d.islands.get(hit.blockId ?? "")?.reveal?.(query, index);
    },
  });
}

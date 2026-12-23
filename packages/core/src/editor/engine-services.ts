import type { createJournalSystem } from "../journal/wire.ts";
import type { searchHighlightExtension } from "../search/highlight.ts";
import type { sortReport } from "../sorting/sort.ts";
import type { createAgentApi } from "./agent-api.ts";
import type { createEditorSearch } from "./search-host.ts";

/**
 * Engine services a host can install on an editor (`EditorOptions.services`). The full entries (`@muharrir/core`,
 * `@muharrir/react`) install all of them; the lean entries install none, so a chat box or comment field does not carry
 * the journal, the agent surface, find/replace or sorting. A missing service is replaced by an inert one that answers
 * "not available" (`editor/inert-services.ts`); configuring a service that needs one (`journal: {…}` without
 * `services.journal`) fails fast with a hint.
 *
 * @example
 * import { createEditor } from "@muharrir/core/lean";
 * import { searchService, sortService } from "@muharrir/core/lean";
 * createEditor({ ...comment, services: { search: searchService, sort: sortService } });
 */
export interface EngineServices {
  /** Write-ahead recovery snapshots (`journal` option, `editor.recovery`). */
  readonly journal?: typeof createJournalSystem;
  /** `editor.agent`: manifest, schemas and the atomic operation executor. */
  readonly agent?: typeof createAgentApi;
  /** `editor.search` (find / replace / highlights). */
  readonly search?: {
    readonly session: typeof createEditorSearch;
    readonly highlight: typeof searchHighlightExtension;
  };
  /** `blocks.sort` / `blocks.sortReport`. */
  readonly sort?: typeof sortReport;
}

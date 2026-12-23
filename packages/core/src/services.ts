import { createAgentApi } from "./editor/agent-api.ts";
import type { EngineServices } from "./editor/engine-services.ts";
import { createEditorSearch } from "./editor/search-host.ts";
import { createJournalSystem } from "./journal/wire.ts";
import { searchHighlightExtension } from "./search/highlight.ts";
import { sortReport } from "./sorting/sort.ts";

/** Recovery snapshots (`journal` option, `editor.recovery`): pass as `services: { journal: journalService }`. */
export const journalService: NonNullable<EngineServices["journal"]> = createJournalSystem;
/** `editor.agent` (manifest, schemas, operations): `services: { agent: agentService }`. */
export const agentService: NonNullable<EngineServices["agent"]> = createAgentApi;
/** `editor.search` (find / replace / highlights): `services: { search: searchService }`. */
export const searchService: NonNullable<EngineServices["search"]> = {
  session: createEditorSearch,
  highlight: searchHighlightExtension,
};
/** `blocks.sort` / `blocks.sortReport`: `services: { sort: sortService }`. */
export const sortService: NonNullable<EngineServices["sort"]> = sortReport;

/** Every engine service (what the full entries install). */
export const builtinServices: EngineServices = {
  journal: journalService,
  agent: agentService,
  search: searchService,
  sort: sortService,
};

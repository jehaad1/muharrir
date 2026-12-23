import type { ApplyReport } from "../agent/types.ts";
import type { CommentsApi, CommentsDeps } from "../comments/api.ts";
import { MuharrirError } from "../internal/errors.ts";
import { err } from "../internal/result.ts";
import type { createJournalSystem } from "../journal/wire.ts";
import type { EditorServices } from "../registry/services.ts";
import type { SearchSession } from "../search/session.ts";
import type { SearchResult } from "../search/types.ts";
import { createStore } from "../sync/types.ts";
import type { createAgentApi } from "./agent-api.ts";
import type { EmbedsApi } from "./embeds-api.ts";
import type { UploadsApi } from "./uploads-api.ts";

/**
 * `editor.uploads` of an editor without a media feature: nothing can be uploaded and every call is a harmless no-op
 * (the same answers the real service gives when no `uploader` was configured).
 */
export function inertUploads(): UploadsApi {
  return {
    enabled: false,
    insertFiles: () => Promise.resolve({ inserted: [], rejected: [] }),
    retry: () => false,
    cancel: () => false,
    get: () => undefined,
    list: () => [],
    pending: () => 0,
    stateOf: () => "interrupted",
    resume: () => Promise.resolve({ resumed: 0, missing: 0, discarded: 0 }),
    attachFile: () => Promise.resolve(false),
    subscribe: () => () => undefined,
  };
}

/** `editor.embeds` of an editor without an embed/bookmark feature. */
export function inertEmbeds(): EmbedsApi {
  return {
    canEmbed: () => false,
    canBookmark: false,
    convertLink: () => false,
    prompt: () => undefined,
    insert: () => false,
    refreshBookmark: () => Promise.resolve(false),
  };
}

/** `editor.comments` of an editor without the `comment` feature: disabled, no threads, nothing can be created. */
export function inertComments(): CommentsApi {
  const unavailable = (): ReturnType<CommentsApi["remove"]> =>
    Promise.resolve(err(new MuharrirError("E_UNSUPPORTED", "The comment feature is not enabled.")));
  return {
    enabled: false,
    store: null,
    threads: createStore([]),
    canComment: () => false,
    anchored: () => new Map(),
    threadsAt: () => [],
    rangeOf: () => null,
    orphans: () => [],
    create: unavailable as unknown as CommentsApi["create"],
    attach: () => false,
    detach: () => false,
    remove: unavailable,
    request: () => undefined,
  };
}

/** `editor.comments`: the service the `comment` feature provided, or the inert one. */
export function commentsFor(
  services: EditorServices,
  deps: CommentsDeps,
): { api: CommentsApi; dispose(): void } {
  return services.get("comments")?.(deps) ?? { api: inertComments(), dispose: () => undefined };
}

const hint = (what: string, service: string): string =>
  `${what} is not part of this editor: pass \`services: { ${service}: ${service}Service }\` (exported by @muharrir/core), or use the full entry, which installs every service.`;

/**
 * The journal of an editor without the journal service: no snapshots, no recovery. Configuring a `journal` store
 * without the service fails at construction (silently not journaling would lose work).
 */
export const inertJournal: typeof createJournalSystem = (w) => {
  if (w.settings) throw new MuharrirError("E_FEATURE", hint("The `journal` option", "journal"));
  return {
    recovery: {
      pending: null,
      check: () => Promise.resolve(null),
      restore: () => Promise.resolve(false),
      discard: () => Promise.resolve(),
      flush: () => Promise.resolve(),
      degraded: false,
    },
    touch: () => undefined,
    saved: () => undefined,
    dispose: () => undefined,
    start: () => undefined,
  };
};

/** `editor.agent` of an editor without the agent service: reads throw `E_UNSUPPORTED`, operations come back as errors. */
export const inertAgent: typeof createAgentApi = () => {
  const fail = (): never => {
    throw new MuharrirError("E_UNSUPPORTED", hint("`editor.agent`", "agent"));
  };
  const report = (op: string): ApplyReport => ({
    applied: 0,
    created: [],
    replaced: 0,
    committed: false,
    errors: [{ index: 0, op, code: "E_UNSUPPORTED", message: hint("`editor.agent`", "agent") }],
  });
  return {
    manifest: fail,
    prompt: fail,
    documentSchema: fail,
    operationSchemas: fail,
    blockHash: fail,
    parseMarkdown: fail,
    serializeBlocks: fail,
    replaceRange: () => report("replaceRange"),
    applyOperations: () => report("applyOperations"),
  };
};

const NO_MATCHES: SearchResult = { matches: [], total: 0, truncated: false, durationMs: 0 };

/** `editor.search` of an editor without the search service: no query ever matches, nothing is replaced. */
export function inertSearch(): SearchSession {
  const nothing = { replaced: 0, skipped: [], durationMs: 0 };
  const engineGone = (): never => {
    throw new MuharrirError("E_UNSUPPORTED", hint("`editor.search`", "search"));
  };
  return {
    available: false,
    query: null,
    replacement: { text: "", mode: "literal", preserveCase: false, inheritMarks: "first" },
    setQuery: () => NO_MATCHES,
    setReplacement: () => undefined,
    results: () => NO_MATCHES,
    current: -1,
    next: () => ({ index: -1, wrapped: false }),
    prev: () => ({ index: -1, wrapped: false }),
    goTo: () => undefined,
    replaceCurrent: () => nothing,
    replaceAll: () => nothing,
    openLink: () => ({ found: false, matches: 0 }),
    islandResults: () => ({ islands: [], total: 0, skipped: 0 }),
    goToIslandHit: () => false,
    clear: () => undefined,
    highlights: () => null,
    engine: { search: engineGone, searchAsync: engineGone, preloadRegex: engineGone },
  };
}

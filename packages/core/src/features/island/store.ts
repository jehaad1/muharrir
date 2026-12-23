import type { MuharrirError } from "../../internal/errors.ts";
import type { JSONObject } from "../../internal/json.ts";
import type { Result } from "../../internal/result.ts";

/** A stored document as a nested block sees it. */
export interface NestedDocument {
  /** The document (TipTap JSON; the child editor validates and migrates it like any other content). */
  readonly doc: JSONObject;
  /** Shown while the block is not mounted and in static renders; the block caches it in its `title` attribute. */
  readonly title?: string | null;
}

/** One entry of the document picker (`NestedDocumentStore.list`). */
export interface NestedDocumentSummary {
  readonly id: string;
  readonly title: string | null;
}

/** Options of every store call. */
export interface NestedStoreOptions {
  readonly signal?: AbortSignal;
}

/**
 * Where documents of `storage: { kind: "reference" }` blocks live (a synced block, a transcluded page). All calls are
 * async and JSON-safe, so a Convex/REST backend fits without an adapter layer.
 *
 * A missing or forbidden document is `ok(null)` / an `E_NOT_FOUND`/`E_FORBIDDEN` error — the block shows its
 * placeholder, never throws. `save` is last-writer-wins unless the backend merges.
 *
 * @example
 * const store: NestedDocumentStore = { load: async (id) => ok(await db.get(id)), save: async (id, doc) => ok(void (await db.put(id, doc))) };
 * @since 1.0.0
 */
export interface NestedDocumentStore {
  /** Load a document, or `ok(null)` when it does not exist. */
  load(
    docId: string,
    options?: NestedStoreOptions,
  ): Promise<Result<NestedDocument | null, MuharrirError>>;
  /** Create or replace a document. */
  save(
    docId: string,
    value: NestedDocument,
    options?: NestedStoreOptions,
  ): Promise<Result<void, MuharrirError>>;
  /**
   * Optional: documents a reference block can point at, filtered by `search` (a substring of the title; empty = the
   * most relevant ones). Without it the block has no document picker (hosts set `docId` themselves).
   */
  list?(
    query: { readonly search: string; readonly limit?: number },
    options?: NestedStoreOptions,
  ): Promise<Result<readonly NestedDocumentSummary[], MuharrirError>>;
  /**
   * Optional: be told when another editor/tab/user changes the document (the block reloads its child editor unless
   * the change is its own echo). Returns the unsubscribe function.
   */
  subscribe?(docId: string, onChange: (value: NestedDocument | null) => void): () => void;
}

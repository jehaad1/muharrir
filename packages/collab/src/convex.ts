import {
  createContentEngine,
  type JSONObject,
  type OtSync,
  type OtSyncOptions,
  type OtTransport,
  openOtSync,
  type PresenceAdapter,
  type SyncHost,
  type UserRef,
} from "@muharrir/core";

/**
 * The server functions a Convex deployment exposes for document sync. Bind your generated `api.*` references to this
 * shape (see `apps/examples/convex-reference` for a backend with the semantics below); the adapter never imports
 * Convex itself, so it is contract-tested without a deployment.
 *
 * Semantics the server must keep:
 * - `submitSteps(version, …)` appends only when `version` equals the current log length, otherwise `needs-rebase`
 *   (the client pulls and resubmits). Steps are opaque JSON strings: the server never needs the schema.
 * - `create` is idempotent: when several clients race, the first content wins and the rest are no-ops.
 * - Authorization is enforced here (Clerk identity), never in the client.
 */
export interface ConvexSyncApi {
  /** Create the document with `content` (JSON) unless it exists. */
  create(content: string): Promise<void>;
  /** The latest snapshot (`content` is the document JSON at `version`), or `null` when the document does not exist. */
  getSnapshot(): Promise<{ readonly content: string; readonly version: number } | null>;
  /** Store a compaction snapshot of the document at `version` (clients call this every `snapshotEvery` steps). */
  submitSnapshot(version: number, content: string): Promise<void>;
  /** Steps after `version` (JSON strings) with their authors. */
  getSteps(version: number): Promise<{
    readonly steps: readonly string[];
    readonly clientIds: readonly string[];
  }>;
  submitSteps(
    version: number,
    steps: readonly string[],
    clientId: string,
  ): Promise<{ readonly status: "synced" | "needs-rebase" }>;
  /** Be told when the latest version changes (a Convex query subscription over `latestVersion`). */
  watch(onChange: () => void): () => void;
}

/** A deterministic empty document: identical on every client, no random ids (those are assigned after load). */
export const EMPTY_MUHARRIR_DOC: JSONObject = {
  type: "doc",
  attrs: { schemaVersion: 1 },
  content: [{ type: "paragraph" }],
};

/** Options of {@link convexSync}. */
export interface ConvexSyncOptions {
  readonly api: ConvexSyncApi;
  /** Used when the document does not exist yet (default {@link EMPTY_MUHARRIR_DOC}). */
  readonly initialContent?: JSONObject;
  /**
   * The editor's schema options (`preset`, `features`, `extend`). The seed is loaded through them so it carries block
   * ids BEFORE it is stored: every client then starts from the same ids (default preset `blocks`).
   */
  readonly schema?: Parameters<typeof createContentEngine>[0];
  readonly clientId?: string;
  readonly user?: UserRef;
  /** Who else is here ({@link transportPresence} over a presence table). The adapter owns it: both end together. */
  readonly presence?: PresenceAdapter;
  /** Submit a compaction snapshot after this many steps since the last one (default 200; `0` = never). */
  readonly snapshotEvery?: number;
  /** Retry backoff (ms). */
  readonly retryMs?: { readonly min: number; readonly max: number };
  /** Surfaced instead of thrown: transient failures are retried, these are reported. */
  readonly onSyncError?: (error: unknown) => void;
  /**
   * Resync when the page wakes (tab visible, back online, bfcache restore). Default: the browser's
   * `visibilitychange` / `online` / `pageshow` events; pass your own for React Native, or `() => () => {}` to opt out.
   */
  readonly wake?: OtSyncOptions["wake"];
  /** Resilience knobs of the OT client (`errorAfter`, `offlineAfterMs`, `classify`, `random`, `deniedMessage`). */
  readonly resilience?: Pick<
    OtSyncOptions,
    "errorAfter" | "offlineAfterMs" | "classify" | "random" | "deniedMessage"
  >;
}

/** Page-lifecycle wake-ups of a browser: the tab became visible again, the network came back, a bfcache restore. */
function browserWake(resync: () => void): () => void {
  if (typeof document === "undefined" || typeof window === "undefined") return () => undefined;
  const visible = (): void => {
    if (document.visibilityState === "visible") resync();
  };
  document.addEventListener("visibilitychange", visible);
  window.addEventListener("online", resync);
  window.addEventListener("pageshow", resync);
  return () => {
    document.removeEventListener("visibilitychange", visible);
    window.removeEventListener("online", resync);
    window.removeEventListener("pageshow", resync);
  };
}

const parse = (text: string): JSONObject => JSON.parse(text) as JSONObject; // as-ok: server-stored JSON, re-validated by the editor

/** An {@link OtTransport} over {@link ConvexSyncApi}. Exported for custom wiring and the contract tests. */
export function createConvexTransport(
  api: ConvexSyncApi,
  initialContent: JSONObject = EMPTY_MUHARRIR_DOC,
): OtTransport {
  return {
    async load() {
      let snapshot = await api.getSnapshot();
      if (!snapshot) {
        await api.create(JSON.stringify(initialContent));
        snapshot = await api.getSnapshot();
      }
      if (!snapshot) throw new Error("The document could not be created.");
      return { doc: parse(snapshot.content), version: snapshot.version };
    },
    async submit(version, steps, clientId) {
      const result = await api.submitSteps(
        version,
        steps.map((s) => JSON.stringify(s)),
        clientId,
      );
      return { accepted: result.status === "synced" };
    },
    async pull(version) {
      const got = await api.getSteps(version);
      return { steps: got.steps.map(parse), clientIds: got.clientIds };
    },
    subscribe: (onChange) => api.watch(onChange),
  };
}

/**
 * Sync a document through Convex (operational transform over ProseMirror steps). Resolves once the snapshot is
 * loaded; create the editor afterward: `createEditor({ sync, content: sync.initial })`.
 */
export async function convexSync(options: ConvexSyncOptions): Promise<OtSync> {
  // Ids are part of the shared state: only the client that wins `create` decides them (the losers' seeds are discarded).
  const seed = createContentEngine(options.schema ?? { preset: "blocks" }).load(
    options.initialContent ?? EMPTY_MUHARRIR_DOC,
  ).json;
  const transport = createConvexTransport(options.api, seed);
  const guarded: OtTransport = {
    ...transport,
    // Failures are retried by the OT client; the host also hears about them.
    submit: (...args) => transport.submit(...args).catch((e: unknown) => report(e)),
    pull: (...args) => transport.pull(...args).catch((e: unknown) => report(e)),
  };
  // An error the transport already reported must not be reported again when the OT client escalates it (denial).
  const reported = new WeakSet<object>();
  const report = (error: unknown): never => {
    if (typeof error === "object" && error !== null) reported.add(error);
    options.onSyncError?.(error);
    throw error;
  };
  const sync = await openOtSync({
    transport: guarded,
    ...(options.clientId ? { clientId: options.clientId } : {}),
    ...(options.user ? { user: options.user } : {}),
    ...(options.retryMs ? { retryMs: options.retryMs } : {}),
    ...options.resilience,
    wake: options.wake ?? browserWake,
    // Access denied, a second editor on this adapter, steps lost at destroy: the status cannot say these.
    onError: (e: unknown) => {
      if (typeof e === "object" && e !== null && reported.has(e)) return;
      options.onSyncError?.(e);
    },
  });
  const { presence } = options;
  const destroy = sync.destroy.bind(sync);
  if (presence)
    Object.assign(sync, {
      presence,
      destroy() {
        destroy();
        presence.destroy?.();
      },
    });
  const every = options.snapshotEvery ?? 200;
  if (every === 0) return sync;
  let lastSnapshot = sync.version;
  let submitting = false;
  let mine: SyncHost | null = null;
  const compact = (host: SyncHost): void => {
    if (submitting || host.isDestroyed() || sync.pending.getSnapshot() > 0) return;
    if (sync.version - lastSnapshot < every) return;
    submitting = true;
    const version = sync.version;
    const content = JSON.stringify(host.kernel.state.doc.toJSON());
    options.api
      .submitSnapshot(version, content)
      .then(() => {
        lastSnapshot = version;
      })
      .catch((e: unknown) => options.onSyncError?.(e))
      .finally(() => {
        submitting = false;
      });
  };
  const attach = sync.attach?.bind(sync);
  return Object.assign(sync, {
    attach(host: SyncHost) {
      attach?.(host);
      // A second editor on this adapter is refused: its document is not the one this version belongs to.
      if (mine && mine !== host && !mine.isDestroyed()) return;
      mine = host;
      // While a change is being applied the document is already newer than `sync.version`: look once it is done.
      host.subscribe(() => queueMicrotask(() => compact(host)));
    },
  });
}

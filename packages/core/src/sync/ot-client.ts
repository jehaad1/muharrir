import { FORCE_META, SOURCE_META } from "../editor/mode-guard.ts";
import { MuharrirError } from "../internal/errors.ts";
import type { JSONObject } from "../internal/json.ts";
import { isRecord } from "../internal/json.ts";
import {
  collab,
  getVersion,
  KernelExtensionBuilder,
  type ProseNode,
  receiveTransaction,
  Step,
  sendableSteps,
} from "../kernel/index.ts";
import { carriesBlocks, restoreLostEdits } from "./keep-edits.ts";
import {
  createStore,
  type SyncAdapter,
  type SyncHost,
  type SyncStatus,
  type UserRef,
} from "./types.ts";

/** Meta key marking a transaction that came from another client (the id plugin never assigns ids in it). */
export const REMOTE_META = "muharrir:remote";

/** The server side of operational-transform sync: a linear, authoritative step log (`docs/internals/collaboration.md §4`). */
export interface OtTransport {
  /** The document at the latest version. */
  load(): Promise<{ readonly doc: JSONObject; readonly version: number }>;
  /** Submit steps made on top of `version`; `accepted: false` means the client is behind and must pull first. */
  submit(
    version: number,
    steps: readonly JSONObject[],
    clientId: string,
  ): Promise<{ readonly accepted: boolean }>;
  /** Every step after `version`, with the client that made each. */
  pull(
    version: number,
  ): Promise<{ readonly steps: readonly JSONObject[]; readonly clientIds: readonly string[] }>;
  /** Be told when another client committed (a push channel, or a poll). */
  subscribe(onChange: () => void): () => void;
}

/** How a failed request is treated: try again later, or the server refused us for good (permission, schema). */
export type OtFailureKind = "retry" | "denied";

/**
 * Default classification: HTTP 401/403 or a `forbidden` / `unauthorized` / `permission` / `E_POLICY` code means the
 * server will keep refusing, so retrying is pointless (and would hammer it); everything else (network, 429, 5xx) is retried.
 */
export function classifyOtFailure(error: unknown): OtFailureKind {
  const status = isRecord(error) && typeof error["status"] === "number" ? error["status"] : 0;
  const code = isRecord(error) && typeof error["code"] === "string" ? error["code"] : "";
  return status === 401 ||
    status === 403 ||
    /^(forbidden|unauthori[sz]ed|permission|E_POLICY)/i.test(code)
    ? "denied"
    : "retry";
}

/** Options of {@link openOtSync}. */
export interface OtSyncOptions {
  readonly transport: OtTransport;
  /** Unique per editor instance (two tabs of one user are two clients). */
  readonly clientId?: string;
  readonly user?: UserRef;
  /** Backoff between retries after a failure (ms; default 250 → 5000, doubling, with jitter). */
  readonly retryMs?: { readonly min: number; readonly max: number };
  /** Random source for the backoff jitter (inject a fixed one in tests). Default `Math.random`. */
  readonly random?: () => number;
  /**
   * Consecutive server-reported failures (errors carrying an HTTP `status`: 429, 5xx) before the status becomes
   * `"error"`; it keeps retrying at the slowest rate. A network that is simply down stays `"offline"`. Default 5.
   */
  readonly errorAfter?: number;
  /** A failure shows `"offline"` only after this long without recovering, so a flapping connection does not flicker. Default 1500. */
  readonly offlineAfterMs?: number;
  /** Decide whether a failure is worth retrying (default {@link classifyOtFailure}). */
  readonly classify?: (error: unknown) => OtFailureKind;
  /** Problems the status cannot express: access denied, a second editor on this adapter, unsynced steps at destroy. */
  readonly onError?: (error: unknown) => void;
  /** Subscribe to "the page woke up" (tab visible, back online, bfcache restore) and call `resync`; returns the unsubscribe. */
  readonly wake?: (resync: () => void) => () => void;
  /** Banner text when the server denies access, in place of the `sync.denied` message (the editor becomes read-only; unsent changes stay in the document). */
  readonly deniedMessage?: string;
}

/** An OT adapter plus the snapshot it loaded. */
export interface OtSync extends SyncAdapter {
  readonly kind: "ot";
  readonly initial: JSONObject;
  readonly clientId: string;
  /** Version of the last step this client has applied. */
  readonly version: number;
  /** Try now (a "Retry" button): resets the backoff. Does nothing after access was denied. */
  retryNow(): void;
}

const randomClientId = (): string =>
  `c${(Date.now() % 1e9).toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/**
 * Connect to an OT authority (Convex component, in-memory reference, your own server) and return an adapter.
 * The editor is created AFTER this resolves: `createEditor({ sync, content: sync.initial })`.
 *
 * Protocol (single in-flight request, the `prosemirror-collab` guide): send unconfirmed steps; whether accepted or
 * not, pull everything after our version and rebase; repeat while local steps remain. Own steps come back through
 * `pull` and are recognized by `clientId`, so confirmation and remote application are one code path.
 */
export async function openOtSync(options: OtSyncOptions): Promise<OtSync> {
  const { transport } = options;
  const clientId = options.clientId ?? randomClientId();
  const loaded = await transport.load();
  const status = createStore<SyncStatus>("connecting");
  const pending = createStore(0);
  let host: SyncHost | null = null;
  let version = loaded.version;
  /** The document at `version`; `null` when it is not known (edits made before the first exchange). */
  let confirmed: ProseNode | null = null;
  let running = false;
  let again = false;
  let destroyed = false;
  let retry = options.retryMs?.min ?? 250;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let offlineTimer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  let denied: MuharrirError | null = null;
  const random = options.random ?? Math.random;
  const classify = options.classify ?? classifyOtFailure;
  let stopWake: (() => void) | null = null;
  const waiters: { resolve(): void; reject(e: Error): void }[] = [];
  let unsubscribeHost: (() => void) | null = null;
  let unsubscribeRemote: (() => void) | null = null;

  const countPending = (): number => {
    if (!host || host.isDestroyed()) return 0;
    return sendableSteps(host.kernel.state)?.steps.length ?? 0;
  };
  const settle = (): void => {
    const n = countPending();
    pending.set(n);
    if (n === 0) for (const w of waiters.splice(0)) w.resolve();
  };

  const applyRemote = (steps: readonly JSONObject[], clientIds: readonly string[]): void => {
    if (!host || host.isDestroyed() || steps.length === 0) return;
    const { kernel } = host;
    const parsed = steps.map((s) => Step.fromJSON(kernel.state.schema, s));
    const before = kernel.state;
    const mine = sendableSteps(before)?.steps ?? [];
    // Only while something is unsent: the server's document is then not the editor's, and has to be followed. Our own
    // steps come back first (a submit is only accepted on top of everything before it): they are no news.
    const follow = (doc: ProseNode | null, some: readonly Step[]): ProseNode | null =>
      some.reduce<ProseNode | null>((d, s) => d && s.apply(d).doc, doc);
    const other = clientIds.findIndex((id) => id !== clientId);
    const own = other < 0 ? parsed.length : other;
    const base = follow(mine.length > 0 ? confirmed : null, parsed.slice(0, own));
    const theirs = follow(base, parsed.slice(own));
    const tr = receiveTransaction(kernel.state, parsed, [...clientIds]);
    kernel.dispatch(
      tr.setMeta(REMOTE_META, true).setMeta(FORCE_META, true).setMeta(SOURCE_META, "remote"),
    );
    if (base && theirs && own < parsed.length && [...parsed, ...mine].some(carriesBlocks)) {
      const repair = restoreLostEdits(before, tr.doc, kernel.state, {
        base,
        mine: before.doc,
        theirs,
      });
      if (repair) kernel.dispatch(repair.setMeta(FORCE_META, true)); // a change of ours: it is sent like any other
    }
    confirmed = countPending() === 0 ? kernel.state.doc : theirs;
  };

  const step = async (): Promise<void> => {
    if (!host || host.isDestroyed()) return;
    const sendable = sendableSteps(host.kernel.state);
    if (sendable) {
      status.set("syncing");
      await transport.submit(
        sendable.version,
        sendable.steps.map((s) => s.toJSON() as JSONObject),
        clientId,
      ); // as-ok: step JSON
    }
    const from = getVersion(host.kernel.state);
    const got = await transport.pull(from);
    if (host.isDestroyed()) return;
    applyRemote(got.steps, got.clientIds);
    version = getVersion(host.kernel.state);
    if (countPending() > 0) again = true;
  };

  const clearOffline = (): void => {
    if (offlineTimer) clearTimeout(offlineTimer);
    offlineTimer = null;
  };
  /** The server refused us: stop for good, make the editor read-only and say so; the document keeps unsent edits. */
  const deny = (cause: unknown): void => {
    denied = new MuharrirError("E_POLICY", "Sync was denied by the server.", {}, { cause });
    clearOffline();
    if (timer) clearTimeout(timer);
    status.set("error");
    if (host) host.lock(options.deniedMessage ?? host.t.t("sync.denied"));
    options.onError?.(cause);
    for (const w of waiters.splice(0)) w.reject(denied);
  };
  /** Retry-After style hint carried by the error (ms), bounded. */
  const hinted = (error: unknown): number => {
    const ms = isRecord(error) ? error["retryAfterMs"] : undefined;
    return typeof ms === "number" && ms > 0 ? Math.min(ms, 60_000) : 0;
  };

  /** A request failed: deny for good, or schedule the next attempt (status, jittered backoff, Retry-After). */
  const failed = (cause: unknown): void => {
    if (classify(cause) === "denied") {
      deny(cause);
      return;
    }
    failures += 1;
    // Only failures the server reported (an HTTP status: 429, 5xx) escalate to "error"; a network that is simply down
    // stays "offline" however long it lasts, and the queue waits for it (EC-SYN-04).
    const serverSide = isRecord(cause) && typeof cause["status"] === "number";
    if (serverSide && failures >= (options.errorAfter ?? 5)) {
      clearOffline();
      status.set("error");
    } else if (!offlineTimer && status.getSnapshot() !== "offline") {
      const after = options.offlineAfterMs ?? 1500;
      if (after <= 0) status.set("offline");
      else
        offlineTimer = setTimeout(() => {
          offlineTimer = null;
          if (failures > 0 && status.getSnapshot() !== "error") status.set("offline");
        }, after);
    }
    // Equal jitter: half fixed, half random, so many clients that failed together do not retry together.
    const base = retry;
    retry = Math.min(options.retryMs?.max ?? 5000, retry * 2);
    const wait = Math.max(base / 2 + (random() * base) / 2, hinted(cause));
    if (!destroyed) timer = setTimeout(() => void pump(), wait);
  };

  const pump = async (): Promise<void> => {
    if (denied) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        try {
          await step();
          retry = options.retryMs?.min ?? 250;
          failures = 0;
          clearOffline();
          status.set(countPending() > 0 ? "syncing" : "synced");
        } catch (cause) {
          failed(cause);
          return;
        }
      } while (again && !destroyed);
    } finally {
      running = false;
      settle();
    }
  };

  const retryNow = (): void => {
    if (denied || destroyed) return;
    if (timer) clearTimeout(timer);
    timer = null;
    retry = options.retryMs?.min ?? 250;
    void pump();
  };

  const adapter: OtSync = {
    kind: "ot",
    capabilities: {
      remoteCarets: "approximate",
      offline: true,
      serverTransforms: true,
      undo: "pm",
    },
    initial: loaded.doc,
    clientId,
    get version() {
      return version;
    },
    extensions: () => [
      KernelExtensionBuilder.create({
        name: "muharrirOtCollab",
        priority: 50,
        addProseMirrorPlugins: () => [collab({ version: loaded.version, clientID: clientId })],
      }),
    ],
    status,
    pending,
    attach(h) {
      // One adapter serves one editor: a second one would take over the host and the first editor's edits would never
      // be sent. Refuse it loudly instead (EC-SYN-11).
      if (host && host !== h && !host.isDestroyed()) {
        h.lock(h.t.t("sync.inUse"));
        options.onError?.(
          new MuharrirError(
            "E_CONFLICT",
            "A sync adapter can serve only one editor: create one adapter per editor.",
          ),
        );
        return;
      }
      host = h;
      if (countPending() === 0) confirmed = h.kernel.state.doc;
      unsubscribeHost = h.subscribe(() => {
        settle();
        if (countPending() > 0) void pump();
      });
      unsubscribeRemote = transport.subscribe(() => void pump());
      stopWake = options.wake?.(() => retryNow()) ?? null;
      void pump();
    },
    retryNow,
    flush() {
      if (denied) return Promise.reject(denied);
      if (countPending() === 0 && !running) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        waiters.push({ resolve, reject });
        if (status.getSnapshot() === "offline" || status.getSnapshot() === "error") retryNow();
      });
    },
    destroy() {
      destroyed = true;
      if (timer) clearTimeout(timer);
      clearOffline();
      stopWake?.();
      unsubscribeHost?.();
      unsubscribeRemote?.();
      const unsent = pending.getSnapshot();
      if (unsent > 0 && !denied)
        options.onError?.(
          new MuharrirError("E_ABORTED", "Unsynced steps could not be flushed after destroy.", {
            pending: unsent,
          }),
        );
      for (const w of waiters.splice(0))
        w.reject(new MuharrirError("E_ABORTED", "Sync destroyed with changes pending."));
    },
  };
  return adapter;
}

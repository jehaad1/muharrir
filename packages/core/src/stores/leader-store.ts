import type { Unsubscribe } from "../events/emitter.ts";
import { MuharrirError } from "../internal/errors.ts";
import type { JSONObject } from "../internal/json.ts";
import type { ChannelLike, WriterElection } from "./election.ts";
import type { DocumentStore, LoadedDoc, SaveResult } from "./types.ts";

/** Options of {@link leaderDocumentStore}. */
export interface LeaderStoreOptions {
  /** Transport between the tabs (default: a `BroadcastChannel` named `name`). */
  readonly channel?: ChannelLike | null;
  /** Channel name, normally the election's: `muharrir:writer:${docId}`. */
  readonly name: string;
  /** How long a tab waits for the writer to confirm a forwarded save before it takes the role over itself (default 2000). */
  readonly requestTimeoutMs?: number;
  /** Injectable for tests. */
  readonly now?: () => number;
  readonly timers?: {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
  readonly newId?: () => string;
}

/** A {@link DocumentStore} whose saves go through the elected writer tab. */
export interface LeaderDocumentStore extends DocumentStore {
  /** Stop listening (the editor unmounts). The election is destroyed separately. */
  destroy(): void;
}

interface SaveRequest {
  readonly id: string;
  readonly json: JSONObject;
  readonly baseVersion: string | null;
  readonly saveId: string;
}

type Wire =
  | { readonly t: "save"; readonly rid: string; readonly req: SaveRequest }
  | { readonly t: "result"; readonly rid: string; readonly result: WireResult }
  | { readonly t: "doc"; readonly id: string; readonly doc: LoadedDoc };

type WireResult =
  | { readonly ok: true; readonly version: string; readonly hash: string }
  | { readonly ok: false; readonly conflict: LoadedDoc }
  | { readonly ok: false; readonly failure: { readonly code: string; readonly message: string } };

const toWire = (result: SaveResult): WireResult =>
  result.ok || "conflict" in result
    ? result
    : { ok: false, failure: { code: result.error.code, message: result.error.message } };
const fromWire = (result: WireResult): SaveResult =>
  "failure" in result
    ? {
        ok: false,
        error: new MuharrirError(result.failure.code as never, result.failure.message), // as-ok: the code traveled as a string
      }
    : result;

/**
 * Make one tab the only writer of a document (EC-STO-08). The writer — chosen by {@link createWriterElection} — saves
 * to `inner`; every other tab forwards its saves to it over the channel and gets the real result back (same
 * `saveId`, so a retry is applied once), so there are never two competing writers and no duplicate saves. The writer
 * broadcasts each saved version, which followers receive through `subscribe` (live update; feed it to
 * `reconcileRemote`). When the writer disappears the election promotes another tab and the saves that were waiting are
 * carried out by the new writer; a save nobody answers within `requestTimeoutMs` fails with `E_NO_LEADER` (the save
 * queue retries it).
 *
 * @example
 * const election = createWriterElection({ name: `muharrir:writer:${docId}` });
 * const store = leaderDocumentStore(convexStore, election, { name: `muharrir:writer:${docId}` });
 * @since 1.0.0
 */
export function leaderDocumentStore(
  inner: DocumentStore,
  election: WriterElection,
  options: LeaderStoreOptions,
): LeaderDocumentStore {
  const channel =
    options.channel === undefined
      ? (() => {
          const C = (globalThis as { BroadcastChannel?: new (n: string) => ChannelLike })
            .BroadcastChannel; // as-ok: optional host global
          return C ? new C(options.name) : null;
        })()
      : options.channel;
  const now = options.now ?? ((): number => Date.now());
  const timers = options.timers ?? {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), // as-ok: opaque handle round-trip
  };
  const timeoutMs = options.requestTimeoutMs ?? 2000;
  let counter = 0;
  const newId =
    options.newId ?? ((): string => `${now().toString(36)}-${(counter++).toString(36)}`);
  const subs = new Map<string, Set<(doc: LoadedDoc) => void>>();
  const lastVersion = new Map<string, string>();
  const pending = new Map<
    string,
    { req: SaveRequest; resolve: (r: SaveResult) => void; timer: unknown }
  >();
  const post = (message: Wire): void => channel?.postMessage(message);

  const notify = (id: string, doc: LoadedDoc): void => {
    if (lastVersion.get(id) === doc.version) return; // already delivered (by the inner store or an earlier broadcast)
    lastVersion.set(id, doc.version);
    for (const cb of subs.get(id) ?? []) cb(doc);
  };

  /** Only the writer calls this: save for real, then tell the other tabs. */
  async function write(req: SaveRequest, signal?: AbortSignal): Promise<SaveResult> {
    const result = await inner.save(req.id, req.json, {
      baseVersion: req.baseVersion,
      saveId: req.saveId,
      ...(signal ? { signal } : {}),
    });
    if (result.ok) {
      const doc: LoadedDoc = { json: req.json, version: result.version, savedAt: now() };
      post({ t: "doc", id: req.id, doc });
      notify(req.id, doc);
    }
    return result;
  }

  const settle = (rid: string, result: SaveResult): void => {
    const entry = pending.get(rid);
    if (!entry) return;
    pending.delete(rid);
    timers.clearTimeout(entry.timer);
    entry.resolve(result);
  };

  if (channel) {
    channel.onmessage = (event) => {
      const m = event.data as Wire | null;
      if (!m || typeof m !== "object") return;
      if (m.t === "save" && election.isLeader()) {
        void write(m.req).then(
          (result) => post({ t: "result", rid: m.rid, result: toWire(result) }),
          (error: unknown) =>
            post({
              t: "result",
              rid: m.rid,
              result: {
                ok: false,
                failure: {
                  code: "E_STORE",
                  message: error instanceof Error ? error.message : String(error),
                },
              },
            }),
        );
      } else if (m.t === "result") settle(m.rid, fromWire(m.result));
      else if (m.t === "doc") notify(m.id, m.doc);
    };
  }
  // A follower that becomes the writer carries out what was still waiting for the old one.
  const stopElection = election.subscribe((leader) => {
    if (!leader) return;
    for (const [rid, entry] of [...pending]) {
      void write(entry.req).then(
        (r) => settle(rid, r),
        (error: unknown) =>
          settle(rid, {
            ok: false,
            error:
              error instanceof MuharrirError ? error : new MuharrirError("E_STORE", String(error)),
          }),
      );
    }
  });
  const stopInner = new Set<Unsubscribe>();

  return {
    ...inner,
    async save(id, json, o) {
      const req: SaveRequest = { id, json, baseVersion: o.baseVersion, saveId: o.saveId };
      if (election.isLeader() || !channel) return write(req, o.signal);
      const rid = newId();
      return new Promise<SaveResult>((resolve) => {
        const timer = timers.setTimeout(() => {
          pending.delete(rid);
          if (election.isLeader())
            resolve(
              write(req, o.signal).catch((e: unknown) => ({
                ok: false as const,
                error: new MuharrirError("E_STORE", e instanceof Error ? e.message : String(e)),
              })),
            );
          else
            resolve({
              ok: false,
              error: new MuharrirError("E_NO_LEADER", "No tab confirmed the save in time.", {
                hint: "The writer tab may be closing; the save is retried.",
              }),
            });
        }, timeoutMs);
        pending.set(rid, { req, resolve, timer });
        post({ t: "save", rid, req });
      });
    },
    subscribe(id, cb): Unsubscribe {
      let set = subs.get(id);
      if (!set) {
        set = new Set();
        subs.set(id, set);
      }
      set.add(cb);
      const off = inner.subscribe?.(id, (doc) => notify(id, doc));
      if (off) stopInner.add(off);
      return () => {
        set?.delete(cb);
        if (off) {
          off();
          stopInner.delete(off);
        }
      };
    },
    destroy() {
      stopElection();
      for (const off of stopInner) off();
      stopInner.clear();
      for (const [, entry] of pending) timers.clearTimeout(entry.timer);
      pending.clear();
      if (channel) {
        channel.onmessage = null;
        channel.close();
      }
    },
  };
}

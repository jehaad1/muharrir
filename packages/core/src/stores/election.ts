import type { Unsubscribe } from "../events/emitter.ts";

/** The slice of `navigator.locks` the election uses. */
export interface LockManagerLike {
  request(
    name: string,
    options: { readonly mode?: "exclusive"; readonly signal?: AbortSignal },
    callback: () => Promise<unknown>,
  ): Promise<unknown>;
}

/** The slice of `BroadcastChannel` the election and the leader store use (messages are structured-cloned). */
export interface ChannelLike {
  postMessage(message: unknown): void;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  close(): void;
}

/** Who may write a document right now (EC-STO-08). */
export interface WriterElection {
  /** Is this tab the writer? */
  isLeader(): boolean;
  /** Called with `true`/`false` whenever this tab gains or loses the writer role. */
  subscribe(listener: (leader: boolean) => void): Unsubscribe;
  /** Give the role up (the tab closes, the editor unmounts) so another tab takes over at once. */
  destroy(): void;
}

/** Options of {@link createWriterElection}. */
export interface WriterElectionOptions {
  /** Election name, normally one per document: `muharrir:writer:${docId}`. */
  readonly name: string;
  /** Web Locks (default `navigator.locks` when present): the browser hands the lock over the moment a tab closes. */
  readonly locks?: LockManagerLike | null;
  /** Heartbeat fallback transport (default: a `BroadcastChannel` named after the election) when there are no locks. */
  readonly channel?: ChannelLike | null;
  /** Leader heartbeat period in ms (default 500). */
  readonly beatMs?: number;
  /** A leader that has been silent this long is replaced (default 1500, so a new leader is in place within 2 s). */
  readonly timeoutMs?: number;
  /** Injectable for tests. */
  readonly now?: () => number;
  readonly timers?: {
    setInterval(fn: () => void, ms: number): unknown;
    clearInterval(handle: unknown): void;
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
  readonly random?: () => number;
}

interface Beat {
  readonly t: "hello" | "hb" | "resign";
  readonly id: string;
}

/**
 * Elect one writer among the tabs that have the same document open (EC-STO-08). With the Web Locks API the lock is
 * the leadership: it is released by the browser when the leader tab closes or crashes, so the next tab takes over
 * immediately and there is never a split brain. Without it a `BroadcastChannel` heartbeat decides: the leader
 * announces itself every `beatMs`; a follower that hears nothing for `timeoutMs` claims the role, and when two tabs
 * claim at once the one with the lower id keeps it. Pair it with {@link leaderDocumentStore} so only the leader
 * writes while every tab still saves and live-updates.
 *
 * @example
 * const election = createWriterElection({ name: `muharrir:writer:${docId}` });
 * election.subscribe((leader) => setStatus(leader ? "writing" : "following"));
 * @since 1.0.0
 */
export function createWriterElection(options: WriterElectionOptions): WriterElection {
  const listeners = new Set<(leader: boolean) => void>();
  let leader = false;
  let destroyed = false;
  const set = (next: boolean): void => {
    if (leader === next || destroyed) return;
    leader = next;
    for (const l of [...listeners]) l(next);
  };
  const api: WriterElection = {
    isLeader: () => leader,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy() {
      if (destroyed) return;
      leaderGone?.();
      destroyed = true;
      leader = false;
      listeners.clear();
    },
  };
  let leaderGone: (() => void) | null = null;

  const locks =
    options.locks === undefined
      ? ((globalThis as { navigator?: { locks?: LockManagerLike } }).navigator?.locks ?? null) // as-ok: optional host global
      : options.locks;
  if (locks) {
    const abort = new AbortController();
    let release: (() => void) | null = null;
    leaderGone = () => {
      abort.abort();
      release?.();
    };
    void locks
      .request(options.name, { mode: "exclusive", signal: abort.signal }, () => {
        set(true);
        return new Promise<void>((resolve) => {
          release = () => {
            set(false);
            resolve();
          };
        });
      })
      .catch(() => undefined); // aborted while waiting: this tab never led
    return api;
  }

  // Heartbeat fallback.
  const channel =
    options.channel === undefined
      ? (() => {
          const C = (globalThis as { BroadcastChannel?: new (n: string) => ChannelLike })
            .BroadcastChannel; // as-ok: optional host global
          return C ? new C(options.name) : null;
        })()
      : options.channel;
  if (!channel) {
    set(true); // a single context (no other tab can exist): it writes
    return api;
  }
  const now = options.now ?? ((): number => Date.now());
  const timers = options.timers ?? {
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>), // as-ok: opaque handle round-trip
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), // as-ok: opaque handle round-trip
  };
  const beatMs = options.beatMs ?? 500;
  const timeoutMs = options.timeoutMs ?? 1500;
  const me = `${Math.floor((options.random ?? Math.random)() * 1e9).toString(36)}-${now().toString(36)}`;
  const started = now();
  let heard = false;
  let lastBeat = started;
  const send = (t: Beat["t"]): void => channel.postMessage({ t, id: me } satisfies Beat);
  const tick = timers.setInterval(() => {
    if (destroyed) return;
    if (leader) {
      send("hb");
      return;
    }
    // A new tab waits two beats for a leader to answer its hello; after that a leader silent for `timeoutMs` is replaced.
    const quiet = heard ? now() - lastBeat >= timeoutMs : now() - started >= beatMs * 2;
    if (quiet) {
      set(true);
      send("hb");
    }
  }, beatMs);
  channel.onmessage = (event) => {
    const m = event.data as Partial<Beat> | null;
    if (!m || typeof m.id !== "string" || m.id === me) return;
    if (m.t === "hello") {
      if (leader) send("hb");
    } else if (m.t === "hb") {
      heard = true;
      lastBeat = now();
      if (leader && m.id < me) set(false); // two writers: the lower id keeps the role
    } else if (m.t === "resign") {
      heard = true;
      lastBeat = now() - timeoutMs; // claim on the next tick
    }
  };
  send("hello");
  leaderGone = () => {
    timers.clearInterval(tick);
    if (leader) send("resign");
    channel.onmessage = null;
    channel.close();
  };
  return api;
}

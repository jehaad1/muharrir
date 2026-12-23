import { createStore, type Store } from "../sync/types.ts";

/** Where the queue stands. */
export type SaveStatus = "idle" | "saving" | "saved" | "error" | "offline" | "conflict";

/** What a `save` callback reports besides success (throw for transient failures: they are retried). */
export type SaveOutcome<T> = void | { readonly conflict: T };

/** Options of {@link createSaveQueue}. */
export interface SaveQueueOptions<T> {
  /** Persist `value` (your Convex mutation / REST call). Throw to signal a transient failure; return `{ conflict }` on a version mismatch. */
  save(
    value: T,
    ctx: { readonly version: number; readonly saveId: string; readonly signal: AbortSignal },
  ): Promise<SaveOutcome<T>>;
  /** Backoff between attempts, in ms (default 500 → 30 s). The last entry repeats; `attempts` bounds the retries. */
  readonly retry?: {
    readonly attempts?: number;
    readonly backoffMs?: readonly number[];
    readonly jitter?: boolean;
  };
  /** Wait this long after the latest `push` before saving (default 0: your `onChange` is already debounced). */
  readonly debounceMs?: number;
  readonly onStatus?: (status: SaveStatus) => void;
  /** The store rejected the save because the remote moved on. The queue stops until `resolveConflict()`. */
  readonly onConflict?: (remote: T) => void;
  readonly onError?: (error: unknown) => void;
  /** Connectivity (default: assume online). */
  readonly online?: { isOnline(): boolean; subscribe(listener: () => void): () => void };
  /** Last-chance delivery on page hide (`navigator.sendBeacon`): return `true` when the value was handed off. */
  readonly beacon?: (
    value: T,
    ctx: { readonly version: number; readonly saveId: string },
  ) => boolean;
  /** Injectable for tests. */
  readonly timers?: {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
  readonly random?: () => number;
}

/** A coalescing, ordered, retrying autosave queue (`docs/internals/collaboration.md §8`). */
export interface SaveQueue<T> {
  /** Latest value wins; older unsaved values are dropped (never reordered). */
  push(value: T, version: number): void;
  /** Resolves when nothing is pending (saved, or the queue gave up/conflicted: check `status`). */
  flush(): Promise<void>;
  /** After a conflict: discard the local pending value (the host adopted `remote`) and resume. */
  resolveConflict(): void;
  /** Retry now (after `error`). */
  retryNow(): void;
  /** Last page-hide hook: tries the beacon for what is still pending. */
  pageHide(): void;
  readonly status: Store<SaveStatus>;
  /** `1` while a value is unsaved, else `0` (feeds a "Saving…" indicator and the `beforeunload` guard). */
  readonly pending: Store<number>;
  /** Highest version acknowledged by the store. */
  readonly savedVersion: () => number;
  destroy(): void;
}

const DEFAULT_BACKOFF: readonly number[] = [500, 1500, 4000, 10_000, 30_000];

/**
 * Create the queue. Guarantees: coalescing, one request in flight, ordered, retry with backoff + jitter, offline pause.
 * @example
 * ```tsx
 * import { createSaveQueue, flushOnPageHide } from "@muharrir/core";
 *
 * const queue = createSaveQueue({ save: async (next: unknown) => save(next) });
 * flushOnPageHide(queue, window);
 * ```
 */
export function createSaveQueue<T>(options: SaveQueueOptions<T>): SaveQueue<T> {
  const timers = options.timers ?? {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), // as-ok: opaque handle round-trip
  };
  const random = options.random ?? Math.random;
  const backoff = options.retry?.backoffMs ?? DEFAULT_BACKOFF;
  const attempts = options.retry?.attempts ?? 5;
  const status = createStore<SaveStatus>("idle");
  const pending = createStore<number>(0);
  const controller = { current: new AbortController() };
  let latest: { value: T; version: number } | null = null;
  let saved = 0;
  let running = false;
  let destroyed = false;
  let timer: unknown = null;
  let failures = 0;
  let seq = 0;
  let waiters: Array<() => void> = [];
  const setStatus = (next: SaveStatus): void => {
    if (status.getSnapshot() === next) return;
    status.set(next);
    options.onStatus?.(next);
  };
  const settle = (): void => {
    for (const w of waiters.splice(0)) w();
  };
  const clearTimer = (): void => {
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
  };
  const schedule = (ms: number): void => {
    clearTimer();
    timer = timers.setTimeout(() => {
      timer = null;
      void run();
    }, ms);
  };
  const delay = (): number => {
    const base = backoff[Math.min(failures - 1, backoff.length - 1)] ?? 1000;
    return options.retry?.jitter === false ? base : Math.round(base * (0.5 + random() * 0.5));
  };

  async function run(): Promise<void> {
    if (running || destroyed || !latest) return;
    if (status.getSnapshot() === "conflict") {
      settle();
      return;
    }
    if (options.online && !options.online.isOnline()) {
      setStatus("offline");
      settle();
      return;
    }
    running = true;
    setStatus("saving");
    try {
      while (latest && !destroyed) {
        const job: { value: T; version: number } = latest;
        const saveId = `s${(++seq).toString(36)}-${job.version}`;
        let outcome: SaveOutcome<T>;
        try {
          outcome = await options.save(job.value, {
            version: job.version,
            saveId,
            signal: controller.current.signal,
          });
        } catch (error) {
          if (destroyed) return;
          failures++;
          options.onError?.(error);
          if (options.online && !options.online.isOnline()) {
            setStatus("offline");
            settle();
          } else if (failures >= attempts) {
            setStatus("error");
            settle();
          } else schedule(delay()); // waiters stay: the retry decides
          return;
        }
        if (destroyed) return;
        if (outcome && "conflict" in outcome) {
          setStatus("conflict");
          options.onConflict?.(outcome.conflict);
          settle();
          return;
        }
        failures = 0;
        saved = Math.max(saved, job.version);
        if (latest === job) latest = null; // a newer push arrived meanwhile ⇒ the loop saves it next
      }
      pending.set(0);
      setStatus("saved");
      settle();
    } finally {
      running = false;
    }
  }

  const unsubscribeOnline = options.online?.subscribe(() => {
    if (options.online?.isOnline()) {
      if (latest && status.getSnapshot() === "offline") void run();
    } else if (latest) setStatus("offline");
  });

  return {
    push(value, version) {
      if (destroyed) return;
      if (latest && version < latest.version) return;
      latest = { value, version };
      pending.set(1);
      if (status.getSnapshot() === "saved" || status.getSnapshot() === "idle") setStatus("idle");
      if (running || status.getSnapshot() === "conflict") return;
      failures = 0;
      schedule(options.debounceMs ?? 0);
    },
    flush() {
      if (!latest) return Promise.resolve();
      return new Promise<void>((resolve) => {
        waiters.push(resolve);
        clearTimer();
        if (status.getSnapshot() === "error") failures = 0; // flushing is an explicit retry
        void run();
      });
    },
    resolveConflict() {
      latest = null;
      pending.set(0);
      setStatus("idle");
      settle();
    },
    retryNow() {
      if (!latest) return;
      failures = 0;
      clearTimer();
      void run();
    },
    pageHide() {
      if (!latest || !options.beacon) return;
      const job = latest;
      if (
        options.beacon(job.value, {
          version: job.version,
          saveId: `b${(++seq).toString(36)}-${job.version}`,
        })
      ) {
        saved = Math.max(saved, job.version);
        latest = null;
        pending.set(0);
        controller.current.abort();
        controller.current = new AbortController();
        clearTimer();
        setStatus("saved");
        settle();
      }
    },
    status,
    pending,
    savedVersion: () => saved,
    destroy() {
      destroyed = true;
      clearTimer();
      unsubscribeOnline?.();
      controller.current.abort();
      waiters = [];
    },
  };
}

/**
 * Flush on `visibilitychange → hidden` and `pagehide` (and offer the beacon). Returns the cleanup.
 * `target` is `window`/`document` (pass both listeners' host: the helper only needs `addEventListener`).
 */
export function flushOnPageHide(
  queue: SaveQueue<never> | { flush(): Promise<void>; pageHide(): void },
  target: Pick<EventTarget, "addEventListener" | "removeEventListener">,
  visibility: { readonly visibilityState: string } | null = null,
): () => void {
  const onHide = (): void => {
    queue.pageHide();
    void queue.flush();
  };
  const onVisibility = (): void => {
    if (visibility?.visibilityState === "hidden") onHide();
  };
  target.addEventListener("pagehide", onHide);
  target.addEventListener("visibilitychange", onVisibility);
  return () => {
    target.removeEventListener("pagehide", onHide);
    target.removeEventListener("visibilitychange", onVisibility);
  };
}

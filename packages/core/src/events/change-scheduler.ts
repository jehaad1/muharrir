/** Timer abstraction so tests (and replay) can drive time. */
export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
  now(): number;
}

/** Real timers. */
export const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), // as-ok: handle came from set()
  now: () => Date.now(),
};

/** Scheduler configuration (`docs/internals/api.md §3`). */
export interface ChangeSchedulerOptions {
  /** Fire after this many ms without changes (default 400). */
  readonly idleMs: number;
  /** Fire at least this often while changes keep arriving (default 5000). */
  readonly maxWaitMs: number;
}

/** Debounces change notifications: idle + max-wait + explicit flush. */
export interface ChangeScheduler {
  /** Record that a change happened (cheap; no serialization). */
  touch(): void;
  /** Fire now if anything is pending. */
  flush(): boolean;
  /** True when a notification is pending. */
  readonly pending: boolean;
  cancel(): void;
}

/** Create the scheduler; `fire` is invoked at most once per burst window. */
export function createChangeScheduler(
  fire: () => void,
  options: ChangeSchedulerOptions,
  timers: Timers = realTimers,
): ChangeScheduler {
  let idleHandle: unknown = null;
  let maxHandle: unknown = null;
  let pending = false;

  const clear = (): void => {
    if (idleHandle !== null) timers.clear(idleHandle);
    if (maxHandle !== null) timers.clear(maxHandle);
    idleHandle = null;
    maxHandle = null;
  };
  const run = (): boolean => {
    if (!pending) return false;
    pending = false;
    clear();
    fire();
    return true;
  };
  return {
    touch() {
      pending = true;
      if (idleHandle !== null) timers.clear(idleHandle);
      idleHandle = timers.set(run, options.idleMs);
      if (maxHandle === null) maxHandle = timers.set(run, options.maxWaitMs);
    },
    flush: run,
    get pending() {
      return pending;
    },
    cancel() {
      pending = false;
      clear();
    },
  };
}

/** Deliver what is pending (a listener that throws is reported, never left to stop the caller), then stop the timers. */
export function drainChanges(scheduler: ChangeScheduler, onError: (error: unknown) => void): void {
  try {
    scheduler.flush();
  } catch (error) {
    onError(error);
  }
  scheduler.cancel();
}

/** Reports "is typing" to the host without ever carrying content (EC-CHT-13). */
export interface TypingReporter {
  /** A local edit happened. */
  keystroke(): void;
  /** Blur, send or destroy: report `false` now. */
  stop(): void;
  dispose(): void;
}

/** Timers the reporter needs (injectable for tests). */
export interface TypingClock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const realClock: TypingClock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>), // as-ok: handle we created
};

/**
 * `true` is emitted on the first keystroke and then at most once per `throttleMs`; `false` after `throttleMs` of
 * silence, and immediately on {@link TypingReporter.stop}.
 */
export function createTypingReporter(
  onChange: (typing: boolean) => void,
  throttleMs = 3000,
  clock: TypingClock = realClock,
): TypingReporter {
  /** What the host last heard (`false` until the first `true`). */
  let announced = false;
  let lastTrueAt = Number.NEGATIVE_INFINITY;
  let idle: unknown = null;
  const emit = (value: boolean): void => {
    announced = value;
    if (value) lastTrueAt = clock.now();
    onChange(value);
  };
  const clearIdle = (): void => {
    if (idle !== null) clock.clearTimeout(idle);
    idle = null;
  };
  return {
    keystroke() {
      clearIdle();
      // Inside the throttle window the host keeps believing "not typing": no event, no extra traffic.
      if (!announced && clock.now() - lastTrueAt >= throttleMs) emit(true);
      idle = clock.setTimeout(() => {
        idle = null;
        if (announced) emit(false);
      }, throttleMs);
    },
    stop() {
      clearIdle();
      if (announced) emit(false);
    },
    dispose() {
      clearIdle();
      announced = false;
    },
  };
}

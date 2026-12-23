import { type Clock, systemClock } from "../internal/env.ts";

/** Options for {@link createCircuitBreaker}. */
export interface CircuitBreakerOptions {
  /** Failures within the window that open the circuit (default 3). */
  readonly threshold?: number;
  readonly windowMs?: number;
  readonly clock?: Clock;
  readonly onOpen?: (name: string, error: unknown) => void;
}

/** Contains failures of one feature/adapter: after N failures it is disabled for the session (I6 Containment). */
export interface CircuitBreaker {
  /** Run `fn`; on throw (or when open) return `fallback`. */
  guard<T>(name: string, fn: () => T, fallback: T): T;
  record(name: string, error: unknown): void;
  isOpen(name: string): boolean;
  reset(name: string): void;
  open(): readonly string[];
}

/** Create a breaker. */
export function createCircuitBreaker(options: CircuitBreakerOptions = {}): CircuitBreaker {
  const threshold = options.threshold ?? 3;
  const windowMs = options.windowMs ?? 10_000;
  const clock = options.clock ?? systemClock;
  const failures = new Map<string, number[]>();
  const opened = new Set<string>();
  const breaker: CircuitBreaker = {
    guard(name, fn, fallback) {
      if (opened.has(name)) return fallback;
      try {
        return fn();
      } catch (error) {
        breaker.record(name, error);
        return fallback;
      }
    },
    record(name, error) {
      const now = clock.now();
      const recent = (failures.get(name) ?? []).filter((t) => now - t <= windowMs);
      recent.push(now);
      failures.set(name, recent);
      if (recent.length >= threshold && !opened.has(name)) {
        opened.add(name);
        options.onOpen?.(name, error);
      }
    },
    isOpen: (name) => opened.has(name),
    reset(name) {
      opened.delete(name);
      failures.delete(name);
    },
    open: () => [...opened],
  };
  return breaker;
}

import type { Logger } from "../internal/env.ts";

/** Unsubscribe function returned by every subscription. */
export type Unsubscribe = () => void;

/** A typed, error-isolating event emitter: one throwing handler never breaks the others. */
export interface Emitter<M extends { [K in keyof M]: unknown }> {
  on<K extends keyof M>(name: K, handler: (payload: M[K]) => void): Unsubscribe;
  once<K extends keyof M>(name: K, handler: (payload: M[K]) => void): Unsubscribe;
  emit<K extends keyof M>(name: K, payload: M[K]): void;
  /** Number of handlers for `name` (diagnostics/tests). */
  listenerCount(name: keyof M): number;
  clear(): void;
}

/** Create an emitter; handler exceptions are routed to `onHandlerError` / `logger`. */
export function createEmitter<M extends { [K in keyof M]: unknown }>(
  logger?: Logger,
  onHandlerError?: (error: unknown, event: keyof M) => void,
  /** Called for EVERY emitted event before its handlers (the host's `onEvent` firehose); errors are isolated. */
  tap?: <K extends keyof M>(name: K, payload: M[K]) => void,
): Emitter<M> {
  const handlers = new Map<keyof M, Set<(payload: never) => void>>();
  const emitter: Emitter<M> = {
    on(name, handler) {
      let set = handlers.get(name);
      if (!set) {
        set = new Set();
        handlers.set(name, set);
      }
      set.add(handler as (payload: never) => void); // as-ok: handler payload type is keyed by `name`
      return () => {
        set?.delete(handler as (payload: never) => void); // as-ok: same cast as above
      };
    },
    once(name, handler) {
      const off = emitter.on(name, (payload) => {
        off();
        handler(payload);
      });
      return off;
    },
    emit(name, payload) {
      try {
        tap?.(name, payload);
      } catch (error) {
        logger?.error(`onEvent threw for "${String(name)}"`, error);
      }
      const set = handlers.get(name);
      if (!set) return;
      for (const handler of [...set]) {
        try {
          (handler as (p: M[typeof name]) => void)(payload); // as-ok: handler payload type is keyed by `name`
        } catch (error) {
          logger?.error(`Handler for "${String(name)}" threw`, error);
          onHandlerError?.(error, name);
        }
      }
    },
    listenerCount: (name) => handlers.get(name)?.size ?? 0,
    clear: () => handlers.clear(),
  };
  return emitter;
}

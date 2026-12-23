import {
  type ChatMessage,
  type Connectivity,
  createOutbox,
  type Outbox,
  type OutboxItem,
  type OutboxOptions,
  webOutboxCoordinator,
} from "@muharrir/core";
import { useMemo, useRef, useSyncExternalStore } from "react";

/** `Connectivity` from the browser's `online` / `offline` events (pass `window`, or any object shaped like it). */
export function browserConnectivity(win: {
  readonly navigator: { readonly onLine: boolean };
  addEventListener(type: "online" | "offline", listener: () => void): void;
  removeEventListener(type: "online" | "offline", listener: () => void): void;
}): Connectivity {
  return {
    get: () => win.navigator.onLine,
    subscribe(cb) {
      const up = (): void => cb(true);
      const down = (): void => cb(false);
      win.addEventListener("online", up);
      win.addEventListener("offline", down);
      return () => {
        win.removeEventListener("online", up);
        win.removeEventListener("offline", down);
      };
    },
  };
}

/** Options of {@link useOutbox}: the core options plus the multi-tab switch. */
export interface UseOutboxOptions extends OutboxOptions {
  /**
   * Share one queue between the tabs of the same conversation (leader election by Web Locks, mirrored through a
   * BroadcastChannel): only one tab delivers, every tab shows the queue. Ignored where the platform has no Web Locks.
   */
  readonly multiTab?: boolean;
}

/** What {@link useOutbox} returns. */
export interface OutboxHandle {
  /** Queued messages, oldest first (render them as optimistic messages with their `status`). */
  readonly items: readonly OutboxItem[];
  /** Durably queue a message; resolves when stored, so it is the composer's `onSubmit`. */
  enqueue(message: ChatMessage): Promise<void>;
  retry(id: string): void;
  discard(id: string): Promise<void>;
}

// module-state-ok: immutable shared empty snapshot (a stable reference for useSyncExternalStore)
const EMPTY: readonly OutboxItem[] = [];

/**
 * The delivery queue of one conversation as React state (`docs/internals/edge-cases.md` EC-CHT-20). The queue exists while the component is
 * mounted (it starts on the first subscription, so React StrictMode's discarded twin never sends anything) and its
 * content survives reloads through `options.store`. `options.send` is read at call time: pass an inline function.
 *
 * @example
 * const outbox = useOutbox({ store: outboxStore, key: `convo:${id}`, send: api.post, connectivity });
 * const composer = useChatComposer({ onSubmit: outbox.enqueue, … });
 * @since 1.0.0
 */
export function useOutbox(options: UseOutboxOptions): OutboxHandle {
  const latest = useRef(options);
  latest.current = options;
  const { store, key } = options;
  // A new store or conversation is a new queue.
  // biome-ignore lint/correctness/useExhaustiveDependencies: identity follows the store and the key only
  const core = useMemo(() => {
    let outbox: Outbox | null = null;
    let release: (() => void) | null = null;
    const listeners = new Set<() => void>();
    const ensure = (): Outbox => {
      if (outbox) return outbox;
      const { multiTab, ...rest } = latest.current;
      const coordinator = multiTab ? webOutboxCoordinator(key) : null;
      const created = createOutbox({
        ...rest,
        ...(coordinator ? { coordinator } : {}),
        send: (m) => latest.current.send(m),
      });
      outbox = created;
      release = created.items.subscribe(() => {
        for (const l of [...listeners]) l();
      });
      return created;
    };
    return {
      subscribe(listener: () => void): () => void {
        listeners.add(listener);
        ensure();
        return () => {
          listeners.delete(listener);
          if (listeners.size > 0) return;
          release?.();
          outbox?.destroy();
          outbox = null;
          release = null;
        };
      },
      snapshot: (): readonly OutboxItem[] => outbox?.items.getSnapshot() ?? EMPTY,
      get: ensure,
    };
  }, [store, key]);
  const items = useSyncExternalStore(core.subscribe, core.snapshot, () => EMPTY);
  return useMemo<OutboxHandle>(
    () => ({
      items,
      enqueue: (m) => core.get().enqueue(m),
      retry: (id) => core.get().retry(id),
      discard: (id) => core.get().discard(id),
    }),
    [items, core],
  );
}

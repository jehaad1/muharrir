import type { JSONValue } from "../internal/json.ts";
import type { KeyValueStore } from "../stores/types.ts";
import { createStore, type Store } from "../sync/types.ts";
import type { OutboxCoordinator } from "./outbox-coordination.ts";
import type { ChatMessage } from "./types.ts";

/** Where one queued message is in its life. */
export type OutboxStatus = "queued" | "sending" | "failed";

/** One message waiting to be delivered (what an optimistic message list renders). */
export interface OutboxItem {
  /** The message's idempotency key: the id of the queue entry and what the host de-duplicates on. */
  readonly id: string;
  readonly message: ChatMessage;
  readonly status: OutboxStatus;
  /** Delivery attempts so far. */
  readonly attempts: number;
  readonly error: string | null;
  /** Epoch ms of the enqueue (for display and ordering diagnostics). */
  readonly queuedAt: number;
}

/** Connectivity source: the outbox does not try to deliver while it reports `false`. */
export interface Connectivity {
  get(): boolean;
  /** Notify when it changes; returns the unsubscribe. */
  subscribe(cb: (online: boolean) => void): () => void;
}

/** Options of {@link createOutbox}. */
export interface OutboxOptions {
  /** Durable storage (`outbox` store: IndexedDB in browsers; memory in tests). */
  readonly store: KeyValueStore;
  /** Key of this queue (one per conversation). */
  readonly key: string;
  /** Deliver one message. Reject to retry later; the host must de-duplicate on `message.idempotencyKey`. */
  readonly send: (message: ChatMessage) => Promise<void>;
  readonly connectivity?: Connectivity;
  /** First retry delay in ms (default 1000); doubles per attempt up to `maxDelayMs`. */
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  /** After this many failed attempts the head becomes `failed` and the queue waits for `retry` / `discard` (default 5). */
  readonly maxAttempts?: number;
  /** Injected for tests. */
  readonly clock?: () => number;
  readonly schedule?: (fn: () => void, ms: number) => () => void;
  /**
   * Share ONE queue between the tabs of the same conversation: only the leader tab persists and delivers, the others
   * mirror it and forward `enqueue` / `retry` / `discard` (`webOutboxCoordinator`). Without it every tab runs its own.
   */
  readonly coordinator?: OutboxCoordinator;
}

/** A durable FIFO of outgoing messages (`docs/internals/edge-cases.md` EC-CHT-20). */
export interface Outbox {
  /** Observable snapshot of the queue (referentially stable until something changes). */
  readonly items: Store<readonly OutboxItem[]>;
  /** Resolves when the message is durably queued (so a composer may clear); a known idempotency key is ignored. */
  enqueue(message: ChatMessage): Promise<void>;
  /** Make a failed head eligible again (resets its attempts). */
  retry(id: string): void;
  /** Drop a message (a failed one the person gave up on). */
  discard(id: string): Promise<void>;
  /** Attempt delivery now, ignoring the retry delay. */
  flush(): Promise<void>;
  /** Resolves once the queue loaded what a previous session persisted. */
  readonly ready: Promise<void>;
  destroy(): void;
}

const VERSION = 1;

/** A follower tab hands a message to the leader and waits for its acknowledgement (re-sending while it waits). */
function followerEnqueue(coordinator: OutboxCoordinator, message: ChatMessage): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let tries = 0;
    const stop = (): void => {
      off();
      clearInterval(timer);
    };
    const off = coordinator.onAck((id) => {
      if (id !== message.idempotencyKey) return;
      stop();
      resolve();
    });
    const send = (): void => {
      if (++tries > 10) {
        stop();
        reject(new Error("The outbox leader did not answer"));
        return;
      }
      coordinator.send({ type: "enqueue", message });
    };
    const timer = setInterval(send, 500);
    send();
  });
}

interface Persisted {
  readonly v: number;
  readonly items: readonly Omit<OutboxItem, "status" | "error">[];
}

/**
 * Create the outbox: messages are persisted before `enqueue` resolves, delivered strictly in order (one at a time),
 * retried with exponential backoff while the network or the host fails, held while offline and resumed on reconnect,
 * and restored after a reload (a message that was `sending` when the page died is simply sent again — the same
 * idempotency key makes that safe). Duplicates are impossible: an id is queued once.
 *
 * @example
 * const outbox = createOutbox({ store: indexedDb, key: `convo:${id}`, send: api.postMessage });
 * const composer = createChatComposer(editor, { onSubmit: (m) => outbox.enqueue(m) });
 * @since 1.0.0
 */
export function createOutbox(options: OutboxOptions): Outbox {
  const clock = options.clock ?? Date.now;
  const schedule =
    options.schedule ??
    ((fn: () => void, ms: number): (() => void) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    });
  const base = options.baseDelayMs ?? 1000;
  const cap = options.maxDelayMs ?? 30_000;
  const maxAttempts = options.maxAttempts ?? 5;
  const store = createStore<readonly OutboxItem[]>([]);
  let items: OutboxItem[] = [];
  let cancelTimer: (() => void) | null = null;
  let running = false;
  let asked: "due" | "now" | null = null; // a delivery was asked for while one was running
  let destroyed = false;
  let writes: Promise<void> = Promise.resolve();
  const coordinator = options.coordinator;
  // Without a coordinator this tab always owns its queue; with one it only does once it is elected.
  let leading = coordinator === undefined;
  // What was stored is being read. A new leader already mirrors those messages, so until it has them all nothing is
  // sent: a message gone from the queue by then would come back with the read and go out again.
  let loading: Promise<void> | null = null;
  const dropped = new Set<string>(); // discarded while reading: the read must not bring them back

  const publish = (): void => {
    store.set([...items]);
    if (leading) coordinator?.publish(items);
  };
  const persist = (): Promise<void> => {
    const snapshot: Persisted = {
      v: VERSION,
      items: items.map(({ id, message, attempts, queuedAt }) => ({
        id,
        message,
        attempts,
        queuedAt,
      })),
    };
    // Serialized: two quick writes never land out of order.
    writes = writes.then(async () => {
      try {
        if (snapshot.items.length === 0) await options.store.delete(options.key);
        else await options.store.set(options.key, snapshot as unknown as JSONValue); // as-ok: JSON-safe by construction
      } catch {
        // The queue keeps working from memory; durability is best effort once storage fails.
      }
    });
    return writes;
  };
  const patch = (id: string, change: Partial<OutboxItem>): void => {
    items = items.map((i) => (i.id === id ? { ...i, ...change } : i));
    publish();
  };
  const online = (): boolean => options.connectivity?.get() ?? true;
  const clearTimer = (): void => {
    cancelTimer?.();
    cancelTimer = null;
  };

  async function pump(immediate = false): Promise<void> {
    if (destroyed || !leading || loading !== null) return;
    if (running) {
      // A retry that comes due while the failure is still being written: remembered, or nobody would try again.
      asked = immediate || asked === "now" ? "now" : "due";
      return;
    }
    let ignoreDelay = immediate;
    running = true;
    try {
      for (;;) {
        const head = items[0];
        if (!head || head.status === "failed" || !online() || destroyed) return;
        if (!ignoreDelay && cancelTimer) return; // a retry is already scheduled
        patch(head.id, { status: "sending", attempts: head.attempts + 1 });
        try {
          await options.send(head.message);
        } catch (error) {
          const attempts = head.attempts + 1;
          const text = error instanceof Error ? error.message : "Delivery failed";
          if (attempts >= maxAttempts) {
            patch(head.id, { status: "failed", error: text, attempts });
          } else {
            patch(head.id, { status: "queued", error: text, attempts });
            const delay = Math.min(cap, base * 2 ** (attempts - 1));
            clearTimer();
            cancelTimer = schedule(() => {
              cancelTimer = null;
              void pump();
            }, delay);
          }
          await persist();
          return;
        }
        items = items.filter((i) => i.id !== head.id);
        publish();
        await persist();
        ignoreDelay = false;
      }
    } finally {
      running = false;
      const next = asked;
      asked = null;
      if (next === "now") clearTimer();
      if (next) void pump(next === "now");
    }
  }

  const unsubscribe = options.connectivity?.subscribe((isOnline) => {
    if (isOnline) {
      clearTimer();
      void pump(true);
    }
  });

  /** Read what a previous session (or the previous leader) persisted, then start delivering. */
  const load = async (): Promise<void> => {
    try {
      const saved = await options.store.get<Persisted & JSONValue>(options.key);
      if (destroyed || !saved || saved.v !== VERSION) return;
      // Whatever was queued before this session comes first, then anything enqueued while loading.
      const known = new Set(items.map((i) => i.id));
      const restored: OutboxItem[] = saved.items
        .filter((i) => !known.has(i.id) && !dropped.has(i.id))
        .map((i) => ({ ...i, status: "queued", error: null }));
      items = [...restored, ...items];
      publish();
    } catch {
      // Unreadable storage: start empty.
    } finally {
      loading = null;
      dropped.clear();
    }
    void pump();
  };
  const startLoading = (): Promise<void> => {
    // What the previous leader gave up on gets another try, as it does after a reload.
    items = items.map((i) => ({ ...i, status: "queued", error: null }));
    loading = load();
    return loading;
  };
  let ready: Promise<void>;
  let stopCoordination: (() => void) | undefined;
  if (!coordinator) ready = startLoading();
  else {
    let markReady: () => void = () => undefined;
    ready = new Promise<void>((resolve) => {
      markReady = resolve;
    });
    const offItems = coordinator.onItems((list) => {
      if (leading) return;
      items = [...list];
      store.set(items);
      markReady();
    });
    const offCommands = coordinator.onCommand((cmd) => {
      if (!leading) return;
      if (cmd.type === "hello") coordinator.publish(items);
      else if (cmd.type === "enqueue")
        void outbox.enqueue(cmd.message).then(() => coordinator.ack(cmd.message.idempotencyKey));
      else if (cmd.type === "retry") outbox.retry(cmd.id);
      else void outbox.discard(cmd.id);
    });
    const leave = coordinator.join(
      () => {
        leading = true;
        void startLoading().then(markReady);
      },
      () => {
        leading = false;
        clearTimer();
        coordinator.send({ type: "hello" });
        setTimeout(markReady, 400); // no answer: the leader is still starting; mirror whatever arrives later
      },
    );
    stopCoordination = (): void => {
      offItems();
      offCommands();
      leave();
    };
  }

  const outbox: Outbox = {
    items: store,
    async enqueue(message) {
      await ready;
      if (!leading && coordinator) return followerEnqueue(coordinator, message);
      await loading;
      if (destroyed || items.some((i) => i.id === message.idempotencyKey)) return;
      items = [
        ...items,
        {
          id: message.idempotencyKey,
          message,
          status: "queued",
          attempts: 0,
          error: null,
          queuedAt: clock(),
        },
      ];
      publish();
      await persist();
      void pump();
    },
    retry(id) {
      if (!leading && coordinator) return coordinator.send({ type: "retry", id });
      const head = items[0];
      if (head?.id !== id || head.status !== "failed") return;
      patch(id, { status: "queued", attempts: 0, error: null });
      void pump(true);
    },
    async discard(id) {
      if (!leading && coordinator) return coordinator.send({ type: "discard", id });
      if (loading !== null) dropped.add(id);
      const was = items[0]?.id === id;
      items = items.filter((i) => i.id !== id);
      publish();
      await loading; // what is written next must hold the stored messages too
      await persist();
      // Dropping a failed head releases the messages behind it.
      if (was) void pump(true);
    },
    async flush() {
      await ready;
      if (!leading) return; // the leader delivers
      await loading;
      clearTimer();
      await pump(true);
    },
    ready,
    destroy() {
      destroyed = true;
      clearTimer();
      unsubscribe?.();
      stopCoordination?.();
    },
  };
  return outbox;
}

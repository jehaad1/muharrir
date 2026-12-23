import type { OutboxItem } from "./outbox.ts";
import type { ChatMessage } from "./types.ts";

/** What a follower tab asks the leader to do. */
export type OutboxCommand =
  | { readonly type: "enqueue"; readonly message: ChatMessage }
  | { readonly type: "retry"; readonly id: string }
  | { readonly type: "discard"; readonly id: string }
  /** A follower joined: the leader answers with its current items. */
  | { readonly type: "hello" };

/**
 * How several tabs share ONE delivery queue: exactly one tab (the leader) owns the queue, persists it and delivers;
 * the others (followers) mirror its items and forward their actions. Implementations: {@link webOutboxCoordinator}
 * (Web Locks + BroadcastChannel) and, for tests, {@link createOutboxHub}.
 */
export interface OutboxCoordinator {
  /**
   * Start taking part. `lead` runs when this tab becomes the leader (also later, when the previous leader's tab went
   * away), `follow` runs while another tab leads. Returns the stop function.
   */
  join(lead: () => void, follow: () => void): () => void;
  /** Leader → followers: the queue as it is now. */
  publish(items: readonly OutboxItem[]): void;
  onItems(cb: (items: readonly OutboxItem[]) => void): () => void;
  /** Follower → leader. */
  send(command: OutboxCommand): void;
  onCommand(cb: (command: OutboxCommand) => void): () => void;
  /** Leader → follower: the message `id` is queued durably. */
  ack(id: string): void;
  onAck(cb: (id: string) => void): () => void;
}

type Wire =
  | { readonly kind: "items"; readonly items: readonly OutboxItem[] }
  | { readonly kind: "command"; readonly command: OutboxCommand }
  | { readonly kind: "ack"; readonly id: string };

/** The slice of the Web Locks API the coordinator uses. */
export interface LockApi {
  request(
    name: string,
    options: { readonly mode: "exclusive" },
    callback: () => Promise<unknown>,
  ): Promise<unknown>;
}
/** The slice of `BroadcastChannel` the coordinator uses. */
export interface ChannelLike {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (event: { readonly data: unknown }) => void): void;
  close(): void;
}

/** Environment of {@link webOutboxCoordinator} (defaults to the browser's). */
export interface WebCoordinatorEnv {
  readonly locks?: LockApi;
  readonly channel?: (name: string) => ChannelLike;
}

/**
 * The browser coordinator: leadership is an exclusive Web Lock named after the queue (released when the leader's tab
 * goes away, which hands it to the next waiting tab); tabs talk over a `BroadcastChannel`. `null` when the platform has
 * neither (then every tab simply runs its own queue, as before).
 *
 * @example
 * const coordinator = webOutboxCoordinator(`convo:${id}`);
 * const outbox = createOutbox({ store, key: `convo:${id}`, send, ...(coordinator ? { coordinator } : {}) });
 * @since 1.0.0
 */
export function webOutboxCoordinator(
  key: string,
  env: WebCoordinatorEnv = {},
): OutboxCoordinator | null {
  // Capability probes through `globalThis` (core never names DOM globals; the lint rule is about accidental use).
  const g = globalThis as unknown as {
    navigator?: { locks?: LockApi };
    BroadcastChannel?: new (name: string) => ChannelLike;
  };
  const locks = env.locks ?? g.navigator?.locks;
  const Channel = g.BroadcastChannel;
  const makeChannel =
    env.channel ?? (Channel ? (name: string): ChannelLike => new Channel(name) : undefined);
  if (!locks || !makeChannel) return null;
  const channel = makeChannel(`muharrir-outbox:${key}`);
  const items = new Set<(i: readonly OutboxItem[]) => void>();
  const commands = new Set<(c: OutboxCommand) => void>();
  const acks = new Set<(id: string) => void>();
  channel.addEventListener("message", ({ data }) => {
    const wire = data as Wire;
    if (wire.kind === "items") for (const cb of [...items]) cb(wire.items);
    else if (wire.kind === "command") for (const cb of [...commands]) cb(wire.command);
    else if (wire.kind === "ack") for (const cb of [...acks]) cb(wire.id);
  });
  const post = (wire: Wire): void => channel.postMessage(wire);
  return {
    join(lead, follow) {
      let release: (() => void) | null = null;
      let stopped = false;
      follow();
      void locks.request(`muharrir-outbox:${key}`, { mode: "exclusive" }, () => {
        if (stopped) return Promise.resolve();
        lead();
        return new Promise<void>((resolve) => {
          release = resolve;
        });
      });
      return () => {
        stopped = true;
        release?.();
        channel.close();
      };
    },
    publish: (list) => post({ kind: "items", items: list }),
    onItems: (cb) => {
      items.add(cb);
      return () => items.delete(cb);
    },
    send: (command) => post({ kind: "command", command }),
    onCommand: (cb) => {
      commands.add(cb);
      return () => commands.delete(cb);
    },
    ack: (id) => post({ kind: "ack", id }),
    onAck: (cb) => {
      acks.add(cb);
      return () => acks.delete(cb);
    },
  };
}

/**
 * An in-memory "browser" for tests: coordinators created from one hub elect the first joiner, hand leadership to the
 * next when the leader stops, and deliver messages synchronously.
 */
export function createOutboxHub(): { create(): OutboxCoordinator } {
  interface Peer {
    readonly lead: () => void;
    readonly follow: () => void;
    readonly items: Set<(i: readonly OutboxItem[]) => void>;
    readonly commands: Set<(c: OutboxCommand) => void>;
    readonly acks: Set<(id: string) => void>;
  }
  type Mutable = { -readonly [K in keyof Peer]: Peer[K] };
  const peers: Mutable[] = [];
  let leader: Mutable | null = null;
  const elect = (): void => {
    if (leader || peers.length === 0) return;
    leader = peers[0] ?? null;
    leader?.lead();
  };
  return {
    create() {
      const me: Mutable = {
        lead: () => undefined,
        follow: () => undefined,
        items: new Set(),
        commands: new Set(),
        acks: new Set(),
      };
      const others = (): Mutable[] => peers.filter((p) => p !== me);
      return {
        join(lead, follow) {
          me.lead = lead;
          me.follow = follow;
          peers.push(me);
          follow();
          elect();
          return () => {
            const i = peers.indexOf(me);
            if (i >= 0) peers.splice(i, 1);
            if (leader === me) {
              leader = null;
              for (const p of peers) p.follow();
              elect();
            }
          };
        },
        publish: (list) => {
          for (const p of others()) for (const cb of [...p.items]) cb(list);
        },
        onItems: (cb) => {
          me.items.add(cb);
          return () => me.items.delete(cb);
        },
        send: (command) => {
          for (const p of others()) for (const cb of [...p.commands]) cb(command);
        },
        onCommand: (cb) => {
          me.commands.add(cb);
          return () => me.commands.delete(cb);
        },
        ack: (id) => {
          for (const p of others()) for (const cb of [...p.acks]) cb(id);
        },
        onAck: (cb) => {
          me.acks.add(cb);
          return () => me.acks.delete(cb);
        },
      };
    },
  };
}

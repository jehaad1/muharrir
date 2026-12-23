import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import {
  type ChatMessage,
  type Connectivity,
  createOutbox,
  createOutboxHub,
  type JSONObject,
  memoryKeyValue,
  webOutboxCoordinator,
} from "../src/index.ts";

const msg = (key: string): ChatMessage => ({
  json: { type: "doc", content: [{ type: "paragraph" }] } as JSONObject,
  markdown: key,
  text: key,
  attachments: [],
  mentions: [],
  idempotencyKey: key,
});

/** A scheduler the test drives by hand. */
function manualClock(): {
  schedule: (fn: () => void, ms: number) => () => void;
  delays: number[];
  fire: () => boolean;
} {
  let pending: { fn: () => void; ms: number } | null = null;
  const delays: number[] = [];
  return {
    delays,
    schedule: (fn, ms) => {
      delays.push(ms);
      const entry = { fn, ms };
      pending = entry;
      return () => {
        if (pending === entry) pending = null;
      };
    },
    fire: () => {
      const entry = pending;
      pending = null;
      entry?.fn();
      return entry !== null;
    },
  };
}

function link(initial: boolean): Connectivity & { set(online: boolean): void } {
  let online = initial;
  const listeners = new Set<(o: boolean) => void>();
  return {
    get: () => online,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    set(next) {
      online = next;
      for (const l of [...listeners]) l(next);
    },
  };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const drain = async (outbox: { items: { getSnapshot(): readonly unknown[] } }): Promise<void> => {
  for (let i = 0; i < 100 && outbox.items.getSnapshot().length > 0; i++) await settle();
  await settle();
};
const ids = (outbox: ReturnType<typeof createOutbox>): string[] =>
  outbox.items.getSnapshot().map((i) => i.id);

describe("EC-CHT-20 · outbox", () => {
  it("a retry that comes due while the failure is still being stored is not lost", async () => {
    const inner = memoryKeyValue();
    let write: Promise<void> = Promise.resolve();
    const store: typeof inner = {
      ...inner,
      set: async (key, value) => {
        await write;
        await inner.set(key, value);
      },
    };
    const clock = manualClock();
    const sent: string[] = [];
    const net = { up: false };
    let stored: () => void = () => undefined;
    const outbox = createOutbox({
      store,
      key: "convo",
      schedule: clock.schedule,
      send: async (m) => {
        if (net.up) return void sent.push(m.idempotencyKey);
        // The failed attempt is written slower than the retry waits.
        write = new Promise((resolve) => {
          stored = resolve;
        });
        throw new Error("offline");
      },
    });
    await outbox.enqueue(msg("one"));
    await settle();
    expect(clock.delays).toHaveLength(1);
    net.up = true;
    expect(clock.fire()).toBe(true);
    await settle();
    stored();
    await drain(outbox);
    expect(sent).toEqual(["one"]);
    outbox.destroy();
  });

  it("delivers strictly in order, one at a time, and leaves nothing stored", async () => {
    const store = memoryKeyValue();
    const sent: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const outbox = createOutbox({
      store,
      key: "c1",
      send: async (m) => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await settle();
        sent.push(m.idempotencyKey);
        inFlight--;
      },
    });
    await Promise.all([
      outbox.enqueue(msg("a")),
      outbox.enqueue(msg("b")),
      outbox.enqueue(msg("c")),
    ]);
    await outbox.flush();
    await drain(outbox);
    expect(sent).toEqual(["a", "b", "c"]);
    expect(maxInFlight).toBe(1);
    expect(ids(outbox)).toEqual([]);
    expect(await store.get("c1")).toBeNull();
  });

  it("holds messages while offline (durably) and resumes in order on reconnect", async () => {
    const store = memoryKeyValue();
    const net = link(false);
    const sent: string[] = [];
    const outbox = createOutbox({
      store,
      key: "c1",
      connectivity: net,
      send: async (m) => void sent.push(m.idempotencyKey),
    });
    await outbox.enqueue(msg("a"));
    await outbox.enqueue(msg("b"));
    expect(sent).toEqual([]);
    expect(ids(outbox)).toEqual(["a", "b"]);
    expect(((await store.get("c1")) as { items: unknown[] }).items).toHaveLength(2);
    net.set(true);
    await settle();
    await settle();
    expect(sent).toEqual(["a", "b"]);
    expect(await store.get("c1")).toBeNull();
  });

  it("retries a failing head with exponential backoff, keeps the order, and gives up after maxAttempts", async () => {
    const clock = manualClock();
    const sent: string[] = [];
    let failures = 3;
    const outbox = createOutbox({
      store: memoryKeyValue(),
      key: "c1",
      schedule: clock.schedule,
      baseDelayMs: 100,
      maxDelayMs: 350,
      maxAttempts: 4,
      send: async (m) => {
        if (m.idempotencyKey === "a" && failures-- > 0) throw new Error("503");
        sent.push(m.idempotencyKey);
      },
    });
    await outbox.enqueue(msg("a"));
    await outbox.enqueue(msg("b"));
    await settle();
    expect(sent).toEqual([]); // "b" must not overtake the failing "a"
    expect(outbox.items.getSnapshot()[0]).toMatchObject({
      id: "a",
      status: "queued",
      attempts: 1,
      error: "503",
    });
    for (let i = 0; i < 2; i++) {
      expect(clock.fire()).toBe(true);
      await settle();
    }
    expect(clock.delays).toEqual([100, 200, 350]); // doubled, then capped
    expect(clock.fire()).toBe(true);
    await settle();
    await settle();
    expect(sent).toEqual(["a", "b"]);

    // Permanent failure: the head becomes `failed`, the queue waits, retry / discard resume it.
    const stuck = createOutbox({
      store: memoryKeyValue(),
      key: "c2",
      schedule: clock.schedule,
      maxAttempts: 1,
      send: async (m) => {
        if (m.idempotencyKey === "x") throw new Error("403");
        sent.push(m.idempotencyKey);
      },
    });
    await stuck.enqueue(msg("x"));
    await stuck.enqueue(msg("y"));
    await settle();
    expect(stuck.items.getSnapshot().map((i) => [i.id, i.status])).toEqual([
      ["x", "failed"],
      ["y", "queued"],
    ]);
    await stuck.discard("x");
    await settle();
    await settle();
    expect(sent.at(-1)).toBe("y");
    expect(ids(stuck)).toEqual([]);
  });

  it("an idempotency key is queued once while it waits or is being sent", async () => {
    const sent: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const outbox = createOutbox({
      store: memoryKeyValue(),
      key: "c1",
      send: async (m) => {
        await gate;
        sent.push(m.idempotencyKey);
      },
    });
    await Promise.all([outbox.enqueue(msg("a")), outbox.enqueue(msg("a"))]);
    await settle(); // "a" is in flight now
    await outbox.enqueue(msg("a"));
    expect(ids(outbox)).toEqual(["a"]);
    release();
    await drain(outbox);
    expect(sent).toEqual(["a"]);
  });

  it("survives a reload: what was queued (or half-sent) is delivered again with the same key, in order", async () => {
    const store = memoryKeyValue();
    const net = link(false);
    const first = createOutbox({
      store,
      key: "c1",
      connectivity: net,
      send: async () => undefined,
    });
    await first.enqueue(msg("a"));
    await first.enqueue(msg("b"));
    first.destroy();
    const sent: string[] = [];
    const second = createOutbox({
      store,
      key: "c1",
      send: async (m) => void sent.push(m.idempotencyKey),
    });
    await second.enqueue(msg("c")); // enqueued while the old queue is still loading
    await second.flush();
    await settle();
    await settle();
    expect(sent).toEqual(["a", "b", "c"]);
  });

  it("a failing store never breaks the queue", async () => {
    const store = memoryKeyValue();
    store.set = () => Promise.reject(new Error("quota"));
    store.get = () => Promise.reject(new Error("unreadable"));
    const sent: string[] = [];
    const outbox = createOutbox({
      store,
      key: "c1",
      send: async (m) => void sent.push(m.idempotencyKey),
    });
    await outbox.enqueue(msg("a"));
    await outbox.flush();
    await settle();
    expect(sent).toEqual(["a"]);
  });

  it("property: with random failures and connectivity flips every message is delivered exactly once, in order", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.boolean(), { minLength: 1, maxLength: 12 }),
        fc.array(fc.integer({ min: 0, max: 6 }), { minLength: 1, maxLength: 8 }),
        async (failurePlan, flips) => {
          const clock = manualClock();
          const net = link(true);
          const delivered: string[] = [];
          let call = 0;
          const outbox = createOutbox({
            store: memoryKeyValue(),
            key: "p",
            connectivity: net,
            schedule: clock.schedule,
            maxAttempts: 1000,
            send: async (m) => {
              const fail = failurePlan[call++] === true; // beyond the plan every call succeeds
              if (fail) throw new Error("flaky");
              delivered.push(m.idempotencyKey);
            },
          });
          const keys = flips.map((_, i) => `m${i}`);
          for (const [i, key] of keys.entries()) {
            await outbox.enqueue(msg(key));
            if (flips[i] === 0) net.set(false);
            if (flips[i] === 1) net.set(true);
            await settle();
          }
          net.set(true);
          // Let backoff timers fire until the queue drains (bounded: failurePlan may fail many calls in a row).
          for (let i = 0; i < 200 && ids(outbox).length > 0; i++) {
            clock.fire();
            await outbox.flush();
            await settle();
          }
          expect(ids(outbox)).toEqual([]);
          expect(delivered).toEqual(keys);
        },
      ),
      { numRuns: 40 },
    );
  });
});

describe("EC-CHT-21 · outbox shared between tabs", () => {
  const tab = (
    hub: ReturnType<typeof createOutboxHub>,
    store: ReturnType<typeof memoryKeyValue>,
    sent: string[],
    gate?: { open: boolean },
  ) =>
    createOutbox({
      store,
      key: "convo",
      coordinator: hub.create(),
      send: async (m) => {
        while (gate && !gate.open) await settle();
        sent.push(m.idempotencyKey);
      },
    });

  it("only the leader delivers; a message enqueued in a follower is delivered once and shown in both tabs", async () => {
    const hub = createOutboxHub();
    const store = memoryKeyValue();
    const sent: string[] = [];
    const gate = { open: false };
    const a = tab(hub, store, sent, gate); // elected leader
    const b = tab(hub, store, sent, gate); // follower
    await Promise.all([a.ready, b.ready]);
    await b.enqueue(msg("from-b"));
    await a.enqueue(msg("from-a"));
    await settle();
    expect(ids(a)).toEqual(["from-b", "from-a"]);
    expect(ids(b)).toEqual(["from-b", "from-a"]); // the follower mirrors the leader
    gate.open = true;
    await drain(a);
    await drain(b);
    expect(sent).toEqual(["from-b", "from-a"]); // once each, in order, from the leader only
    expect(ids(b)).toEqual([]);
    a.destroy();
    b.destroy();
  });

  /** Storage whose next read answers late, with what was stored when it was asked. */
  const slowRead = () => {
    const inner = memoryKeyValue();
    let hold: Promise<void> | null = null;
    let go: () => void = () => undefined;
    const store: typeof inner = {
      ...inner,
      get: async (key) => {
        const value = await inner.get(key);
        await hold;
        return value as never;
      },
    };
    return {
      store,
      hold: () => {
        hold = new Promise((resolve) => {
          go = resolve;
        });
      },
      release: () => go(),
    };
  };

  it("EC-CHT-21 a flush while the new leader still reads the stored queue sends nothing twice", async () => {
    const hub = createOutboxHub();
    const slow = slowRead();
    const sent: string[] = [];
    const a = tab(hub, slow.store, sent, { open: false });
    const b = tab(hub, slow.store, sent);
    await Promise.all([a.ready, b.ready]);
    await a.enqueue(msg("survivor"));
    expect(ids(b)).toEqual(["survivor"]);
    slow.hold();
    a.destroy();
    const flushed = b.flush();
    await settle();
    slow.release();
    await flushed;
    await drain(b);
    expect(sent).toEqual(["survivor"]);
    b.destroy();
  });

  it("EC-CHT-21 a message the closed tab had given up on is tried again by the next one, as after a reload", async () => {
    const hub = createOutboxHub();
    const store = memoryKeyValue();
    const sent: string[] = [];
    const net = { up: false };
    const open = () =>
      createOutbox({
        store,
        key: "convo",
        coordinator: hub.create(),
        maxAttempts: 1,
        send: async (m) => {
          if (!net.up) throw new Error("offline");
          sent.push(m.idempotencyKey);
        },
      });
    const a = open();
    const b = open();
    await Promise.all([a.ready, b.ready]);
    await a.enqueue(msg("survivor"));
    await settle();
    expect(b.items.getSnapshot()[0]?.status).toBe("failed");
    net.up = true;
    a.destroy();
    await drain(b);
    expect(sent).toEqual(["survivor"]);
    b.destroy();
  });

  it("EC-CHT-21 a message discarded while the new leader still reads the stored queue stays discarded", async () => {
    const hub = createOutboxHub();
    const slow = slowRead();
    const sent: string[] = [];
    const a = tab(hub, slow.store, sent, { open: false });
    const b = tab(hub, slow.store, sent);
    await Promise.all([a.ready, b.ready]);
    await a.enqueue(msg("unwanted"));
    slow.hold();
    a.destroy();
    const discarded = b.discard("unwanted");
    await settle();
    slow.release();
    await discarded;
    await drain(b);
    expect(ids(b)).toEqual([]);
    expect(sent).toEqual([]);
    b.destroy();
  });

  it("when the leader's tab goes away the next tab takes over and delivers what was still queued", async () => {
    const hub = createOutboxHub();
    const store = memoryKeyValue();
    const sent: string[] = [];
    const deadGate = { open: false }; // the leader's network never answers: its tab is gone
    const gate = { open: false };
    const a = tab(hub, store, sent, deadGate);
    const b = tab(hub, store, sent, gate);
    await Promise.all([a.ready, b.ready]);
    await a.enqueue(msg("one"));
    await a.enqueue(msg("two"));
    await settle();
    a.destroy(); // the leader tab closes while nothing has been delivered
    gate.open = true;
    await drain(b);
    expect(sent).toEqual(["one", "two"]); // b loaded the persisted queue and delivered it
    expect(ids(b)).toEqual([]);
    b.destroy();
  });

  it("retry and discard from a follower act on the leader's queue", async () => {
    const hub = createOutboxHub();
    const store = memoryKeyValue();
    const a = createOutbox({
      store,
      key: "convo",
      coordinator: hub.create(),
      maxAttempts: 1,
      send: async () => {
        throw new Error("down");
      },
    });
    const b = createOutbox({
      store,
      key: "convo",
      coordinator: hub.create(),
      send: async () => undefined,
    });
    await Promise.all([a.ready, b.ready]);
    await a.enqueue(msg("bad"));
    await settle();
    expect(a.items.getSnapshot()[0]?.status).toBe("failed");
    expect(b.items.getSnapshot()[0]?.status).toBe("failed");
    await b.discard("bad");
    await settle();
    expect(ids(a)).toEqual([]);
    expect(ids(b)).toEqual([]);
    a.destroy();
    b.destroy();
  });

  it("the browser coordinator uses Web Locks for leadership and a channel for messages; it is null without them", async () => {
    // Recent Node releases provide Web Locks too: test absence explicitly, independent of the host.
    vi.stubGlobal("navigator", undefined);
    try {
      expect(webOutboxCoordinator("k", {})).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
    const granted: string[] = [];
    let releaseLock: (() => void) | null = null;
    const posted: unknown[] = [];
    const coordinator = webOutboxCoordinator("convo", {
      locks: {
        request: async (name, _o, cb) => {
          granted.push(name);
          await cb();
        },
      },
      channel: () => ({
        postMessage: (m) => posted.push(m),
        addEventListener: () => undefined,
        close: () => undefined,
      }),
    });
    const events: string[] = [];
    const stop = coordinator?.join(
      () => events.push("lead"),
      () => events.push("follow"),
    );
    await settle();
    expect(granted).toEqual(["muharrir-outbox:convo"]);
    expect(events).toEqual(["follow", "lead"]);
    coordinator?.publish([]);
    coordinator?.ack("x");
    expect(posted).toEqual([
      { kind: "items", items: [] },
      { kind: "ack", id: "x" },
    ]);
    releaseLock = stop ?? null;
    releaseLock?.();
  });
});

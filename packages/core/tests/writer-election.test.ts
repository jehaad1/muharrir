import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ChannelLike,
  createWriterElection,
  type DocumentStore,
  type JSONObject,
  type LockManagerLike,
  leaderDocumentStore,
  memoryDocumentStore,
} from "../src/index.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** BroadcastChannel semantics: a message reaches every other open channel of the same name, asynchronously. */
function hub() {
  const open = new Set<ChannelLike>();
  const channel = (): ChannelLike => {
    const mine: ChannelLike = {
      onmessage: null,
      postMessage(message) {
        if (!open.has(mine)) return; // a closed (crashed) tab sends nothing
        const data = structuredClone(message);
        for (const other of open)
          if (other !== mine) queueMicrotask(() => other.onmessage?.({ data }));
      },
      close() {
        open.delete(mine);
      },
    };
    open.add(mine);
    return mine;
  };
  return { channel };
}

/** `navigator.locks`: exclusive, FIFO, released when the holder's callback promise settles. */
function lockManager(): LockManagerLike {
  const queue: (() => void)[] = [];
  let held = false;
  const next = (): void => {
    const run = queue.shift();
    if (run) run();
    else held = false;
  };
  return {
    request(_name, { signal }, callback) {
      return new Promise((resolve, reject) => {
        const start = (): void => {
          if (signal?.aborted) {
            next();
            return;
          }
          callback().then(
            (v) => {
              next();
              resolve(v);
            },
            (e) => {
              next();
              reject(e);
            },
          );
        };
        signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        if (held) queue.push(start);
        else {
          held = true;
          start();
        }
      });
    },
  };
}

const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const doc = (text: string): JSONObject => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

describe("EC-STO-08 · writer election with Web Locks", () => {
  it("one tab leads; when it closes the next one takes over at once, in order", async () => {
    const locks = lockManager();
    const a = createWriterElection({ name: "w", locks });
    const b = createWriterElection({ name: "w", locks });
    const c = createWriterElection({ name: "w", locks });
    await tick(0);
    expect([a, b, c].map((e) => e.isLeader())).toEqual([true, false, false]);
    const seen: boolean[] = [];
    b.subscribe((l) => seen.push(l));
    a.destroy();
    await tick(0);
    expect([a, b, c].map((e) => e.isLeader())).toEqual([false, true, false]);
    b.destroy();
    await tick(0);
    expect(c.isLeader()).toBe(true);
    expect(seen).toEqual([true, false]);
    c.destroy();
  });

  it("a tab destroyed while waiting never leads", async () => {
    const locks = lockManager();
    const a = createWriterElection({ name: "w", locks });
    const b = createWriterElection({ name: "w", locks });
    b.destroy();
    a.destroy();
    await tick(0);
    expect(b.isLeader()).toBe(false);
  });
});

describe("EC-STO-08 · heartbeat fallback (no Web Locks)", () => {
  const mk = (h: ReturnType<typeof hub>, random: number) => {
    const channel = h.channel();
    return {
      channel,
      election: createWriterElection({ name: "w", locks: null, channel, random: () => random }),
    };
  };

  it("exactly one leader among three starting tabs; a closed leader is replaced within 2 s", async () => {
    const h = hub();
    const tabs = [mk(h, 0.1), mk(h, 0.5), mk(h, 0.9)];
    await tick(1500);
    expect(tabs.filter((t) => t.election.isLeader())).toHaveLength(1);
    const leader = tabs.find((t) => t.election.isLeader()) as (typeof tabs)[number];
    leader.election.destroy(); // resigns
    await tick(2000);
    const rest = tabs.filter((t) => t !== leader);
    expect(rest.filter((t) => t.election.isLeader())).toHaveLength(1);
    for (const t of rest) t.election.destroy();
  });

  it("a leader that falls silent (crash, no resign) is replaced after the timeout; a lone tab leads", async () => {
    const h = hub();
    const a = mk(h, 0.2);
    await tick(1200);
    expect(a.election.isLeader()).toBe(true); // alone
    const b = mk(h, 0.7);
    await tick(600);
    expect(b.election.isLeader()).toBe(false); // heard the leader
    a.channel.close(); // a crash sends nothing: no more beats, no resign
    await tick(2100);
    expect(b.election.isLeader()).toBe(true);
    b.election.destroy();
    a.election.destroy();
  });

  it("two tabs that claim at the same moment settle on one leader (the lower id)", async () => {
    const h = hub();
    const a = mk(h, 0.3);
    const b = mk(h, 0.31); // both started together, so both claim on the same tick
    await tick(3000);
    expect([a, b].filter((t) => t.election.isLeader())).toHaveLength(1);
    a.election.destroy();
    b.election.destroy();
  });
});

describe("EC-STO-08 · only the writer saves; followers forward and live-update", () => {
  function tabs() {
    const h = hub();
    const locks = lockManager();
    const backend = memoryDocumentStore();
    const saves: string[] = [];
    const counted: DocumentStore = {
      ...backend,
      async save(id, json, o) {
        saves.push(o.saveId);
        return backend.save(id, json, o);
      },
    };
    const make = () => {
      const election = createWriterElection({ name: "d", locks });
      const store = leaderDocumentStore(counted, election, { name: "d", channel: h.channel() });
      return { election, store };
    };
    return { make, backend, saves };
  }

  it("a follower's save is carried out by the writer, once, and its result comes back", async () => {
    const { make, backend, saves } = tabs();
    const a = make();
    const b = make();
    await tick(0);
    expect(a.election.isLeader() && !b.election.isLeader()).toBe(true);
    const pending = b.store.save("d", doc("from follower"), { baseVersion: null, saveId: "s1" });
    await tick(10);
    const result = await pending;
    expect(result).toMatchObject({ ok: true, version: "v1" });
    expect(saves).toEqual(["s1"]); // exactly one write, performed by the leader
    expect((await backend.load("d"))?.json).toEqual(doc("from follower"));
    // conflicts travel back too (the follower used a stale base)
    const stale = b.store.save("d", doc("stale"), { baseVersion: null, saveId: "s2" });
    await tick(10);
    const lost = await stale;
    expect(lost.ok).toBe(false);
    expect(!lost.ok && "conflict" in lost && lost.conflict.version).toBe("v1");
  });

  it("followers see the writer's saves through subscribe (once per version)", async () => {
    const { make } = tabs();
    const a = make();
    const b = make();
    await tick(0);
    const seen: string[] = [];
    b.store.subscribe?.("d", (d) => seen.push(`${d.version}:${JSON.stringify(d.json).length}`));
    await a.store.save("d", doc("one"), { baseVersion: null, saveId: "s1" });
    await tick(10);
    await a.store.save("d", doc("two"), { baseVersion: "v1", saveId: "s2" });
    await tick(10);
    expect(seen.map((s) => s.split(":")[0])).toEqual(["v1", "v2"]);
  });

  it("when the writer closes, a waiting forwarded save is carried out by the new writer; with nobody answering it fails as E_NO_LEADER", async () => {
    const { make, backend } = tabs();
    const a = make();
    const b = make();
    await tick(0);
    // the writer goes away before it can answer
    a.store.destroy();
    const pending = b.store.save("d", doc("kept"), { baseVersion: null, saveId: "s1" });
    a.election.destroy();
    await tick(10);
    expect(await pending).toMatchObject({ ok: true });
    expect((await backend.load("d"))?.json).toEqual(doc("kept"));
    // a lone follower with no election result: nobody confirms
    const lonely = leaderDocumentStore(
      memoryDocumentStore(),
      { isLeader: () => false, subscribe: () => () => undefined, destroy() {} },
      { name: "x", channel: hub().channel(), requestTimeoutMs: 100 },
    );
    const waiting = lonely.save("d", doc("x"), { baseVersion: null, saveId: "z" });
    await tick(150);
    const out = await waiting;
    expect(!out.ok && "error" in out && out.error.code).toBe("E_NO_LEADER");
  });
});

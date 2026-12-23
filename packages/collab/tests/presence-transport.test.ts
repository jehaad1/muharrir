import { describe, expect, it } from "vitest";
import { type PresenceRecord, type PresenceTransport, transportPresence } from "../src/index.ts";

function harness(): {
  transport: PresenceTransport;
  published: PresenceRecord[];
  push(records: PresenceRecord[]): void;
  left: string[];
  time: { now: number };
  timers: NonNullable<Parameters<typeof transportPresence>[0]["timers"]>;
  fire(): void;
} {
  const published: PresenceRecord[] = [];
  const left: string[] = [];
  let watcher: ((r: readonly PresenceRecord[]) => void) | null = null;
  const time = { now: 1000 };
  const pending = new Map<number, () => void>();
  let next = 1;
  return {
    published,
    left,
    time,
    transport: {
      publish: (r) => void published.push(r),
      watch: (cb) => {
        watcher = cb;
        return () => {
          watcher = null;
        };
      },
      leave: (id) => void left.push(id),
    },
    push: (records) => watcher?.(records),
    timers: {
      setTimeout: (fn) => {
        const id = next++;
        pending.set(id, fn);
        return id;
      },
      clearTimeout: (h) => void pending.delete(h as number),
      setInterval: () => next++,
      clearInterval: () => undefined,
    },
    fire() {
      const jobs = [...pending.values()];
      pending.clear();
      for (const j of jobs) j();
    },
  };
}
const rec = (
  userId: string,
  extra: Partial<PresenceRecord> = {},
  updatedAt = 1000,
): PresenceRecord => ({
  userId,
  name: userId.toUpperCase(),
  updatedAt,
  ...extra,
});

describe("transportPresence", () => {
  it("shows everyone but me, deduped per user, deterministic colors, sorted", () => {
    const h = harness();
    const p = transportPresence({
      transport: h.transport,
      user: { id: "me", name: "Me" },
      clock: () => h.time.now,
      timers: h.timers,
      heartbeatMs: 0,
    });
    h.push([
      rec("me"),
      rec("zed"),
      rec("ada"),
      rec("ada", {
        selection: { start: { blockId: "b1", offset: 0 }, end: { blockId: "b1", offset: 4 } },
      }),
    ]);
    const users = p.users.getSnapshot();
    expect(users.map((u) => u.id)).toEqual(["ada", "zed"]);
    expect(users[0]?.selection?.end.offset).toBe(4);
    expect(users[0]?.color).toMatch(/^#/);
    p.destroy?.();
  });

  it("EC-SYN-PRES-01 stale records expire", () => {
    const h = harness();
    const p = transportPresence({
      transport: h.transport,
      user: { id: "me", name: "Me" },
      ttlMs: 5000,
      clock: () => h.time.now,
      timers: h.timers,
      heartbeatMs: 0,
    });
    h.push([rec("old", {}, 1000), rec("new", {}, 5500)]);
    h.time.now = 7000;
    h.push([rec("old", {}, 1000), rec("new", {}, 5500)]);
    expect(p.users.getSnapshot().map((u) => u.id)).toEqual(["new"]);
    p.destroy?.();
  });

  it("throttles outbound publishes and always delivers the latest state (trailing edge)", () => {
    const h = harness();
    const p = transportPresence({
      transport: h.transport,
      user: { id: "me", name: "Me" },
      throttleMs: 250,
      clock: () => h.time.now,
      timers: h.timers,
      heartbeatMs: 0,
    });
    const initial = h.published.length; // the join announcement
    h.time.now += 300;
    p.setLocal({ typing: true });
    expect(h.published.length).toBe(initial + 1);
    h.time.now += 10;
    p.setLocal({ typing: false });
    p.setLocal({ focusedBlock: "b9" });
    expect(h.published.length).toBe(initial + 1); // held back
    h.time.now += 300;
    h.fire();
    expect(h.published.length).toBe(initial + 2);
    expect(h.published.at(-1)).toMatchObject({ typing: false, focusedBlock: "b9", userId: "me" });
    p.destroy?.();
  });

  it("destroy leaves the channel and stops publishing", () => {
    const h = harness();
    const p = transportPresence({
      transport: h.transport,
      user: { id: "me", name: "Me" },
      clock: () => h.time.now,
      timers: h.timers,
      heartbeatMs: 0,
    });
    p.destroy?.();
    const count = h.published.length;
    p.setLocal({ typing: true });
    expect(h.published.length).toBe(count);
    expect(h.left).toEqual(["me"]);
  });
});

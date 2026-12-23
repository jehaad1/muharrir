import { MuharrirError } from "@muharrir/core";
import { describe, expect, it } from "vitest";
import { createDomHandle, createSnapshotClient, type DomEvent } from "../src/index.ts";

/** Manual timers: no real time passes in the unit tests. */
function fakeTimers() {
  const pending = new Map<number, () => void>();
  let next = 1;
  return {
    timers: {
      set: (fn: () => void) => {
        pending.set(next, fn);
        return next++;
      },
      clear: (h: unknown) => void pending.delete(h as number),
    },
    fireAll: () => {
      for (const [id, fn] of [...pending]) {
        pending.delete(id);
        fn();
      }
    },
    count: () => pending.size,
  };
}

describe("EC-EXP-02 · snapshot request/response", () => {
  it("resolves the matching request and ignores foreign or malformed events", async () => {
    const sent: string[] = [];
    const t = fakeTimers();
    const client = createSnapshotClient({ send: (id) => sent.push(id), timers: t.timers });
    const a = client.request();
    const b = client.request();
    expect(sent).toEqual(["snap-1", "snap-2"]);
    expect(client.handle({ name: "focus", payload: {} })).toBe(false);
    expect(client.handle({ name: "snapshot", payload: "nope" })).toBe(false);
    expect(client.handle({ name: "snapshot", payload: { requestId: "zzz", json: {} } })).toBe(
      false,
    );
    expect(
      client.handle({ name: "snapshot", payload: { requestId: "snap-2", json: { n: 2 } } }),
    ).toBe(true);
    expect(
      client.handle({ name: "snapshot", payload: { requestId: "snap-1", json: { n: 1 } } }),
    ).toBe(true);
    await expect(a).resolves.toEqual({ n: 1 });
    await expect(b).resolves.toEqual({ n: 2 });
    expect(t.count()).toBe(0);
  });

  it("times out with E_IO, rejects when send throws, and rejects everything on dispose", async () => {
    const t = fakeTimers();
    const slow = createSnapshotClient({ send: () => undefined, timers: t.timers });
    const timedOut = slow.request();
    t.fireAll();
    await expect(timedOut).rejects.toMatchObject({ code: "E_IO" });

    const broken = createSnapshotClient({
      send: () => {
        throw new Error("webview gone");
      },
      timers: t.timers,
    });
    await expect(broken.request()).rejects.toThrow("webview gone");
    expect(t.count()).toBe(0);

    const client = createSnapshotClient({ send: () => undefined, timers: t.timers });
    const pending = client.request();
    client.dispose();
    await expect(pending).rejects.toBeInstanceOf(MuharrirError);
    await expect(pending).rejects.toMatchObject({ code: "E_ABORTED" });
  });

  it("a request the editor could not answer fails at once with its reason, not after the timeout", async () => {
    const t = fakeTimers();
    const events: DomEvent[] = [];
    const handle = createDomHandle(
      () => null,
      (e) => events.push(e),
    );
    const client = createSnapshotClient({
      send: (id) => handle.requestSnapshot(id),
      timers: t.timers,
    });
    const asked = client.request();
    expect(client.handle({ name: "error", payload: { code: "E_IO", message: "other" } })).toBe(
      false,
    );
    expect(events).toHaveLength(1);
    expect(events.map((e) => client.handle(e))).toEqual([true]);
    await expect(asked).rejects.toMatchObject({ code: "E_DESTROYED" });
  });
});

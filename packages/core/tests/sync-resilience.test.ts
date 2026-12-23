// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  build,
  classifyOtFailure,
  createContentEngine,
  createEditor,
  createMemoryAuthority,
  type JSONObject,
  type MemoryAuthority,
  type MuharrirEditor,
  type OtSync,
  type OtSyncOptions,
  type OtTransport,
  openOtSync,
} from "../src/index.ts";

const T = build.text;
const engine = createContentEngine({ preset: "blocks" });
const seedDoc = (): JSONObject => engine.load(build.doc(build.p(T("hello world")))).json;
const open: MuharrirEditor[] = [];

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
  vi.useRealTimers();
});

/** An authority whose submit/pull can be made to fail on demand. */
function flaky(authority: MemoryAuthority): OtTransport & {
  failWith: unknown;
  hang: boolean;
  readonly attempts: number[];
} {
  const attempts: number[] = [];
  const t = {
    failWith: null as unknown,
    hang: false,
    attempts,
    load: () => authority.load(),
    pull: (v: number) => authority.pull(v),
    subscribe: (cb: () => void) => authority.subscribe(cb),
    async submit(...args: Parameters<OtTransport["submit"]>) {
      attempts.push(Date.now());
      if (t.hang) return new Promise<never>(() => undefined);
      if (t.failWith) throw t.failWith;
      return authority.submit(...args);
    },
  };
  return t;
}

async function connect(
  transport: OtTransport,
  options: Partial<OtSyncOptions> = {},
  locale = "en",
): Promise<{ sync: OtSync; editor: MuharrirEditor }> {
  const sync = await openOtSync({
    transport,
    clientId: `c${open.length}`,
    retryMs: { min: 100, max: 800 },
    offlineAfterMs: 0,
    random: () => 1, // no jitter unless a test asks for it
    ...options,
  });
  const editor = createEditor({ preset: "blocks", sync, locale });
  const el = document.createElement("div");
  document.body.append(el);
  editor.mount(el);
  open.push(editor);
  return { sync, editor };
}
const edit = (e: MuharrirEditor, text: string): void => {
  e.selection.set(1);
  e.tiptap.commands.insertContent(text);
};
const gaps = (attempts: readonly number[]): number[] =>
  attempts.slice(1).map((t, i) => t - (attempts[i] ?? 0));

describe("EC-SYN-10 · 429 / 5xx from the sync backend", () => {
  it("backs off exponentially up to the cap, shows offline then error after the threshold, and recovers", async () => {
    const t = flaky(createMemoryAuthority(engine.compiled.schema, seedDoc()));
    const { sync, editor } = await connect(t, { errorAfter: 3 });
    const seen: string[] = [];
    sync.status.subscribe(() => seen.push(sync.status.getSnapshot()));
    t.failWith = Object.assign(new Error("Service Unavailable"), { status: 503 });
    edit(editor, "x");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(gaps(t.attempts).slice(0, 5)).toEqual([100, 200, 400, 800, 800]); // doubles, capped at max
    expect(seen).toContain("offline");
    expect(sync.status.getSnapshot()).toBe("error"); // past the threshold, still retrying at the slowest rate
    t.failWith = null; // the backend comes back
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync.status.getSnapshot()).toBe("synced");
    expect(sync.pending.getSnapshot()).toBe(0);
  });

  it("a network that is simply down stays offline however long it lasts: the error state is for server failures", async () => {
    const t = flaky(createMemoryAuthority(engine.compiled.schema, seedDoc()));
    const { sync, editor } = await connect(t, { errorAfter: 3 });
    t.failWith = new TypeError("Failed to fetch"); // no HTTP status: the request never reached a server
    edit(editor, "x");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.attempts.length).toBeGreaterThan(5);
    expect(sync.status.getSnapshot()).toBe("offline");
    t.failWith = null;
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync.status.getSnapshot()).toBe("synced");
  });

  it("jitters the wait between half and the full backoff so a crowd of clients does not retry in step", async () => {
    const lows: number[] = [];
    for (const r of [0, 1]) {
      const t = flaky(createMemoryAuthority(engine.compiled.schema, seedDoc()));
      const { editor } = await connect(t, { random: () => r });
      t.failWith = Object.assign(new Error("busy"), { status: 429 });
      edit(editor, "x");
      await vi.advanceTimersByTimeAsync(1000);
      lows.push(gaps(t.attempts)[0] ?? 0);
      editor.destroy();
    }
    expect(lows).toEqual([50, 100]); // base 100 ms: equal jitter spans [50, 100]
  });

  it("honors a Retry-After hint on a 429, and a manual retry skips the wait", async () => {
    const t = flaky(createMemoryAuthority(engine.compiled.schema, seedDoc()));
    const { sync, editor } = await connect(t);
    t.failWith = Object.assign(new Error("slow down"), { status: 429, retryAfterMs: 5000 });
    edit(editor, "x");
    await vi.advanceTimersByTimeAsync(4000);
    expect(t.attempts).toHaveLength(1); // still waiting for the hinted 5 s
    t.failWith = null;
    sync.retryNow(); // the user presses "Retry"
    await vi.advanceTimersByTimeAsync(10);
    expect(sync.status.getSnapshot()).toBe("synced");
    expect(t.attempts.length).toBe(2);
  });

  it("a flapping connection does not flicker: offline shows only after the debounce, never for a blip", async () => {
    const t = flaky(createMemoryAuthority(engine.compiled.schema, seedDoc()));
    const { sync, editor } = await connect(t, { offlineAfterMs: 1500 });
    const seen: string[] = [];
    sync.status.subscribe(() => seen.push(sync.status.getSnapshot()));
    t.failWith = new Error("blip");
    edit(editor, "x");
    await vi.advanceTimersByTimeAsync(400);
    t.failWith = null; // recovers within the debounce
    await vi.advanceTimersByTimeAsync(2000);
    expect(seen).not.toContain("offline");
    expect(sync.status.getSnapshot()).toBe("synced");
  });
});

describe("EC-SYN-05 · permission revoked mid-session", () => {
  it.each([
    ["ar", undefined, /^أزيلت صلاحيتك للوصول إلى هذا المستند/],
    ["en", undefined, /^Your access to this document was removed/],
    ["ar", "انتهت الدعوة", /^انتهت الدعوة$/],
  ])(
    "the notice is in the editor's language (%s), the host's own text wins",
    async (locale, deniedMessage, said) => {
      const t = flaky(createMemoryAuthority(engine.compiled.schema, seedDoc()));
      const { editor } = await connect(t, deniedMessage ? { deniedMessage } : {}, locale);
      const notices: string[] = [];
      editor.on("notice", (n) => notices.push(n.message));
      t.failWith = Object.assign(new Error("Forbidden"), { status: 403 });
      edit(editor, "x");
      await vi.advanceTimersByTimeAsync(100);
      expect(notices).toHaveLength(1);
      expect(notices[0]).toMatch(said);
    },
  );

  it("a 403 stops retrying, makes the editor read-only with a notice, keeps the unsent text and reports it", async () => {
    const t = flaky(createMemoryAuthority(engine.compiled.schema, seedDoc()));
    const errors: unknown[] = [];
    const { sync, editor } = await connect(t, { onError: (e) => errors.push(e) });
    const notices: string[] = [];
    editor.on("notice", (n) => notices.push(n.message));
    t.failWith = Object.assign(new Error("Forbidden"), { status: 403 });
    edit(editor, "UNSENT ");
    await vi.advanceTimersByTimeAsync(100);
    expect(editor.mode).toBe("readOnly");
    expect(notices.join(" ")).toMatch(/access to this document was removed/i);
    expect(sync.status.getSnapshot()).toBe("error");
    expect(errors).toHaveLength(1);
    const calls = t.attempts.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.attempts.length).toBe(calls); // it does not hammer a server that said no
    expect(editor.getText()).toContain("UNSENT"); // the user can still copy or export what they typed
    await expect(sync.flush()).rejects.toMatchObject({ code: "E_POLICY" });
    sync.retryNow(); // nothing to retry
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.attempts.length).toBe(calls);
  });

  it("classifies denial narrowly: network errors, 429 and 5xx are retried", () => {
    expect(classifyOtFailure(Object.assign(new Error("x"), { status: 401 }))).toBe("denied");
    expect(classifyOtFailure(Object.assign(new Error("x"), { status: 403 }))).toBe("denied");
    expect(classifyOtFailure({ code: "forbidden" })).toBe("denied");
    expect(classifyOtFailure({ code: "E_POLICY" })).toBe("denied");
    for (const e of [
      new Error("net"),
      { status: 429 },
      { status: 500 },
      { status: 502 },
      null,
      "x",
    ])
      expect(classifyOtFailure(e)).toBe("retry");
  });
});

describe("EC-SYN-14 · unsynced steps at destroy", () => {
  it("are reported once, with how many, instead of vanishing", async () => {
    const t = flaky(createMemoryAuthority(engine.compiled.schema, seedDoc()));
    const errors: unknown[] = [];
    const { editor } = await connect(t, { onError: (e) => errors.push(e) });
    t.hang = true; // the request never completes
    edit(editor, "a");
    edit(editor, "b");
    await vi.advanceTimersByTimeAsync(10);
    editor.destroy();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code: "E_ABORTED" });
    expect((errors[0] as { details?: { pending?: number } }).details?.pending).toBeGreaterThan(0);
  });

  it("nothing is reported when everything was flushed first", async () => {
    const t = flaky(createMemoryAuthority(engine.compiled.schema, seedDoc()));
    const errors: unknown[] = [];
    const { sync, editor } = await connect(t, { onError: (e) => errors.push(e) });
    edit(editor, "a");
    await vi.advanceTimersByTimeAsync(50);
    await sync.flush();
    editor.destroy();
    expect(errors).toEqual([]);
  });
});

describe("EC-SYN-11 · two editors on one adapter", () => {
  it("the second is locked read-only and the conflict is reported; the first keeps syncing", async () => {
    const authority = createMemoryAuthority(engine.compiled.schema, seedDoc());
    const errors: unknown[] = [];
    const { sync, editor: first } = await connect(authority, { onError: (e) => errors.push(e) });
    const second = createEditor({ preset: "blocks", sync });
    const el = document.createElement("div");
    document.body.append(el);
    second.mount(el);
    open.push(second);
    expect(second.mode).toBe("readOnly");
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code: "E_CONFLICT" });
    expect(first.mode).toBe("edit");
    edit(first, "still syncing ");
    await vi.advanceTimersByTimeAsync(50);
    await sync.flush();
    expect(JSON.stringify(authority.json())).toContain("still syncing");
  });

  it("an editor that replaces a destroyed one on the same adapter attaches normally", async () => {
    const authority = createMemoryAuthority(engine.compiled.schema, seedDoc());
    const { sync, editor: first } = await connect(authority);
    first.destroy();
    const next = createEditor({ preset: "blocks", sync });
    const el = document.createElement("div");
    document.body.append(el);
    next.mount(el);
    open.push(next);
    expect(next.mode).toBe("edit");
  });
});

describe("EC-SYN-09 · sleep / wake / bfcache restore", () => {
  it("a wake signal retries at once instead of waiting out a long backoff, and is unsubscribed on destroy", async () => {
    const t = flaky(createMemoryAuthority(engine.compiled.schema, seedDoc()));
    let resync: () => void = () => undefined;
    const unsubscribe = vi.fn();
    const { sync, editor } = await connect(t, {
      retryMs: { min: 60_000, max: 60_000 },
      wake: (cb) => {
        resync = cb;
        return unsubscribe;
      },
    });
    t.failWith = new Error("asleep");
    edit(editor, "x");
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.attempts).toHaveLength(1); // next attempt is a minute away
    t.failWith = null;
    resync(); // visibilitychange / online / pageshow
    await vi.advanceTimersByTimeAsync(10);
    expect(sync.status.getSnapshot()).toBe("synced");
    editor.destroy();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe("EC-SYN-13 · client clocks", () => {
  it("two clients with clocks decades apart converge to the same document (no logic reads the clock)", async () => {
    const authority = createMemoryAuthority(engine.compiled.schema, seedDoc());
    vi.setSystemTime(new Date("2099-06-01T00:00:00Z"));
    const a = await connect(authority);
    vi.setSystemTime(new Date("1999-06-01T00:00:00Z"));
    const b = await connect(authority);
    edit(a.editor, "AAA ");
    vi.setSystemTime(new Date("2099-06-01T00:00:01Z"));
    edit(b.editor, "BBB ");
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(50);
      await Promise.all([a.sync.flush(), b.sync.flush()]);
    }
    const canon = (e: MuharrirEditor): string => JSON.stringify(e.getJSON({ compact: false }));
    expect(canon(a.editor)).toBe(canon(b.editor));
    expect(a.editor.getText()).toContain("AAA");
    expect(a.editor.getText()).toContain("BBB");
  });
});

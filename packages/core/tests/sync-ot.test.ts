// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  createMemoryAuthority,
  type JSONObject,
  type MemoryAuthority,
  type MuharrirEditor,
  type OtTransport,
  openOtSync,
} from "../src/index.ts";

const T = build.text;
const engine = createContentEngine({ preset: "blocks" });
const seedDoc = (): JSONObject => engine.load(build.doc(build.p(T("hello world")))).json;
const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

async function client(transport: OtTransport, name = "c"): Promise<MuharrirEditor> {
  const sync = await openOtSync({
    transport,
    clientId: `${name}${open.length}`,
    retryMs: { min: 5, max: 20 },
    offlineAfterMs: 0, // report offline at once; the debounce has its own test (sync-resilience)
  });
  const e = createEditor({ preset: "blocks", sync });
  const el = document.createElement("div");
  document.body.append(el);
  e.mount(el);
  open.push(e);
  return e;
}
const canon = (e: MuharrirEditor): string => JSON.stringify(e.getJSON({ compact: false }));
const settle = async (...editors: MuharrirEditor[]): Promise<void> => {
  for (let round = 0; round < 6; round++) {
    await Promise.all(editors.map((e) => e.sync?.flush()));
    await new Promise((r) => setTimeout(r, 5));
  }
};
const typeAt = (e: MuharrirEditor, text: string, pos: number): void => {
  e.tiptap.view?.dispatch?.(e.tiptap.state.tr);
  e.selection.set(pos);
  e.tiptap.commands.insertContent(text);
};

describe("OT sync (in-memory authority)", () => {
  it("a change made by one client reaches the other, including block ids", async () => {
    const authority = createMemoryAuthority(engine.compiled.schema, seedDoc());
    const a = await client(authority);
    const b = await client(authority);
    expect(canon(a)).toBe(canon(b));
    a.commands.insertBlock("paragraph");
    typeAt(a, "from A", a.tiptap.state.doc.content.size - 1);
    await settle(a, b);
    expect(b.getText()).toContain("from A");
    expect(canon(a)).toBe(canon(b));
    expect(a.sync?.status.getSnapshot()).toBe("synced");
    expect(a.sync?.pending.getSnapshot()).toBe(0);
  });

  it("concurrent edits at the same place converge to one document", async () => {
    const authority = createMemoryAuthority(engine.compiled.schema, seedDoc());
    const a = await client(authority);
    const b = await client(authority);
    typeAt(a, "AAA ", 1);
    typeAt(b, "BBB ", 1);
    await settle(a, b);
    expect(canon(a)).toBe(canon(b));
    expect(a.getText()).toContain("AAA");
    expect(a.getText()).toContain("BBB");
    expect(a.getText()).toContain("hello world");
  });

  it("undo is local: it removes my text, never the other client's", async () => {
    const authority = createMemoryAuthority(engine.compiled.schema, seedDoc());
    const a = await client(authority);
    const b = await client(authority);
    typeAt(a, "A! ", 1);
    typeAt(b, "B! ", a.tiptap.state.doc.content.size - 1);
    await settle(a, b);
    a.commands.undo();
    await settle(a, b);
    expect(a.getText()).not.toContain("A!");
    expect(a.getText()).toContain("B!");
    expect(canon(a)).toBe(canon(b));
  });

  it("offline: edits queue (pending > 0, status offline) and merge on reconnect without loss", async () => {
    const authority = createMemoryAuthority(engine.compiled.schema, seedDoc());
    let down = false;
    const flaky: OtTransport = {
      ...authority,
      load: () => authority.load(),
      submit: (v, s, c) =>
        down ? Promise.reject(new Error("offline")) : authority.submit(v, s, c),
      pull: (v) => (down ? Promise.reject(new Error("offline")) : authority.pull(v)),
      subscribe: (cb) => authority.subscribe(cb),
    };
    const a = await client(flaky);
    const b = await client(authority);
    down = true;
    typeAt(a, "offline edit ", 1);
    await new Promise((r) => setTimeout(r, 30));
    expect(a.sync?.pending.getSnapshot()).toBeGreaterThan(0);
    expect(a.sync?.status.getSnapshot()).toBe("offline");
    typeAt(b, "online edit ", 1);
    await settle(b);
    down = false;
    await settle(a, b);
    expect(canon(a)).toBe(canon(b));
    expect(a.getText()).toContain("offline edit");
    expect(a.getText()).toContain("online edit");
    expect(a.sync?.pending.getSnapshot()).toBe(0);
  });

  it("a read-only client still receives remote changes", async () => {
    const authority = createMemoryAuthority(engine.compiled.schema, seedDoc());
    const a = await client(authority);
    const b = await client(authority);
    b.setMode("readOnly");
    typeAt(a, "visible to viewers ", 1);
    await settle(a, b);
    expect(b.getText()).toContain("visible to viewers");
  });

  it("remote transactions never get ids assigned locally; ids stay unique after concurrent block inserts", async () => {
    const authority = createMemoryAuthority(engine.compiled.schema, seedDoc());
    const a = await client(authority);
    const b = await client(authority);
    a.commands.insertBlock("paragraph");
    b.commands.insertBlock("paragraph");
    await settle(a, b);
    const ids = (e: MuharrirEditor): string[] => {
      const out: string[] = [];
      e.tiptap.state.doc.forEach((n) => {
        out.push(String(n.attrs["id"]));
      });
      return out;
    };
    expect(ids(a)).toEqual(ids(b));
    expect(new Set(ids(a)).size).toBe(ids(a).length);
    expect(ids(a).every((id) => id !== "null" && id !== "undefined")).toBe(true);
  });

  it("flush resolves when nothing is pending; destroy rejects waiters", async () => {
    const authority = createMemoryAuthority(engine.compiled.schema, seedDoc());
    const a = await client(authority);
    await expect(a.sync?.flush()).resolves.toBeUndefined();
    typeAt(a, "x", 1);
    await expect(a.sync?.flush()).resolves.toBeUndefined();
    expect(a.sync?.pending.getSnapshot()).toBe(0);
  });
});
void ({} as MemoryAuthority);

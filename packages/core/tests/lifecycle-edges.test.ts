// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { build, createEditor, type Transport, type Uploader } from "../src/index.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const uploader: Uploader = {
  sign: async (meta, { id }) => ({
    url: `https://s3.test/${meta.key}?sig=${id}`,
    publicUrl: `https://cdn.test/${meta.key}`,
  }),
};
const tick = (ms = 20): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** A transport that never answers until released, and records aborts. */
function hangingTransport() {
  const aborted: string[] = [];
  const release: (() => void)[] = [];
  const transport: Transport = (req) =>
    new Promise((resolve, reject) => {
      release.push(() => resolve({ status: 200 }));
      req.signal.addEventListener("abort", () => {
        aborted.push(req.url);
        reject(new DOMException("aborted", "AbortError"));
      });
    });
  return { transport, aborted, release };
}

describe("EC-RCT-05 EC-RCT-08 · async callbacks after destroy (uploads abort with the editor)", () => {
  it("destroying the editor aborts uploads in flight; their late completion never throws or touches the dead editor", async () => {
    const t = hangingTransport();
    const el = document.createElement("div");
    document.body.append(el);
    const unhandled: unknown[] = [];
    const onUnhandled = (e: PromiseRejectionEvent | Event): void => void unhandled.push(e);
    window.addEventListener("unhandledrejection", onUnhandled);
    const e = createEditor({
      preset: "blocks",
      content: build.doc(build.p(build.text("x"))),
      uploader,
      uploads: { transport: t.transport },
    });
    e.mount(el);
    e.selection.set(1);
    await e.uploads.insertFiles([new File([PNG], "a.png", { type: "image/png" })]);
    await tick();
    expect(e.uploads.list().length).toBe(1);
    e.destroy();
    await tick();
    expect(t.aborted.length).toBe(1); // the in-flight request was aborted by destroy
    for (const r of t.release) r(); // a late answer from the network
    await tick();
    expect(e.isDestroyed).toBe(true);
    expect(() => e.getJSON()).not.toThrow();
    expect(unhandled).toEqual([]);
    window.removeEventListener("unhandledrejection", onUnhandled);
    el.remove();
  });

  it("timers and listeners of a destroyed editor do not write: change events stop, the journal gets only its final flush", async () => {
    const writes: string[] = [];
    const store = {
      get: async () => null,
      set: async (k: string) => void writes.push(k),
      delete: async () => undefined,
    };
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset: "blocks",
      content: build.doc(build.p(build.text("a"))),
      journal: { store: store as never, docId: "d", intervalMs: 5, minSnapshotMs: 5 },
      change: { idleMs: 5, maxWaitMs: 10 },
    });
    e.mount(el);
    let changes = 0;
    e.on("change", () => void changes++);
    e.tiptap.commands.insertContent("b");
    e.destroy();
    const before = changes;
    await tick(10);
    const flushed = [...writes]; // EC-STO-20: destroy flushes the last edits once, under this document's key
    expect(flushed.every((k) => k.startsWith("journal:d:"))).toBe(true);
    await tick(80);
    expect(changes).toBe(before);
    expect(writes).toEqual(flushed); // …and nothing writes after that
    el.remove();
  });
});

describe("EC-RCT-07 EC-RCT-09 · several editors on one page (no module-level state)", () => {
  it("three mounted editors keep independent content, ids and history while typing is interleaved", () => {
    const make = (text: string) => {
      const el = document.createElement("div");
      document.body.append(el);
      const e = createEditor({ preset: "blocks", content: build.doc(build.p(build.text(text))) });
      e.mount(el);
      return e;
    };
    const [a, b, c] = [make("alpha"), make("beta"), make("gamma")] as const;
    for (let i = 0; i < 5; i++) {
      for (const e of [a, b, c]) {
        e.selection.set(1);
        e.tiptap.commands.insertContent(String(i));
      }
    }
    expect(a.getText()).toBe("43210alpha");
    expect(b.getText()).toBe("43210beta");
    expect(c.getText()).toBe("43210gamma");
    a.commands.undo();
    expect(b.getText()).toBe("43210beta"); // history is per editor
    const idsOf = (e: typeof a): string[] =>
      (e.getJSON({ compact: false }) as { content: { attrs: { id: string } }[] }).content.map(
        (n) => n.attrs.id,
      );
    expect(new Set([...idsOf(a), ...idsOf(b), ...idsOf(c)]).size).toBe(3); // every editor has its own ids
    a.destroy();
    expect(b.isDestroyed).toBe(false);
    b.tiptap.commands.insertContent("!");
    expect(b.getText()).toContain("!");
    b.destroy();
    c.destroy();
    document.body.replaceChildren();
  });
});

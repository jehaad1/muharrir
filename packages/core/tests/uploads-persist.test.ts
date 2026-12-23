// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it } from "vitest";
import {
  type BlobStore,
  build,
  createEditor,
  indexedDbBlobStore,
  type JSONObject,
  type MuharrirEditor,
  memoryBlobStore,
  type Transport,
  type Uploader,
} from "../src/index.ts";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const png = (name = "a.png"): File => new File([new Uint8Array(PNG)], name, { type: "image/png" });

const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

/** A remote that can be held (the "page died while uploading" moment). */
function remote() {
  let hold = true;
  const sent: string[] = [];
  const waiting: (() => void)[] = [];
  const transport: Transport = async (req) => {
    sent.push(req.url);
    if (hold)
      await new Promise<void>((resolve, reject) => {
        waiting.push(resolve);
        req.signal.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      });
    return { status: 200 };
  };
  const uploader: Uploader = {
    sign: async (meta) => ({
      url: `https://s3.test/${meta.key}`,
      publicUrl: `https://cdn.test/${meta.key}`,
    }),
  };
  return {
    uploader,
    transport,
    sent,
    release() {
      hold = false;
      for (const w of waiting.splice(0)) w();
    },
    open() {
      hold = false;
    },
  };
}

function start(
  content: JSONObject,
  store: BlobStore,
  r: ReturnType<typeof remote>,
  maxBytes?: number,
) {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: "blocks",
    content,
    uploader: r.uploader,
    uploads: { transport: r.transport, persist: { store, ...(maxBytes ? { maxBytes } : {}) } },
  });
  e.mount(el);
  open.push(e);
  return e;
}
const until = async (cond: () => boolean): Promise<void> => {
  for (let i = 0; i < 400 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!cond()) throw new Error("timeout");
};
const images = (e: MuharrirEditor): { src: unknown; uploadId: unknown }[] =>
  (
    (
      e.getJSON({ compact: false }) as {
        content?: { type: string; attrs?: Record<string, unknown> }[];
      }
    ).content ?? []
  )
    .filter((n) => n.type === "image")
    .map((n) => ({ src: n.attrs?.["src"], uploadId: n.attrs?.["uploadId"] }));

describe("EC-STO-12 · unfinished uploads survive a reload", () => {
  it("the bytes are kept while uploading and resumed under the same placeholder after a reload; the copy is removed when done", async () => {
    const store = memoryBlobStore();
    const first = remote();
    const e1 = start(build.doc(build.p()), store, first);
    await e1.uploads.insertFiles([png()]);
    await until(() => e1.uploads.list()[0]?.persisted === true);
    const [placeholder] = images(e1);
    expect(placeholder?.uploadId).toEqual(expect.any(String));
    const saved = e1.getJSON(); // what the host stored: the document WITH its placeholder
    e1.destroy(); // reload: the in-memory bytes are gone, the transport never finished
    expect(await store.list()).toEqual([placeholder?.uploadId]);

    const second = remote();
    second.open();
    const e2 = start(saved, store, second);
    await until(() => images(e2)[0]?.src !== null && images(e2)[0]?.src !== undefined);
    expect(String(images(e2)[0]?.src)).toMatch(/^https:\/\/cdn\.test\//);
    expect(images(e2)[0]?.uploadId).toBeNull();
    expect(second.sent).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 20));
    expect(await store.list()).toEqual([]); // finished: the durable copy is gone
  });

  it("a file above the cap is not kept: the placeholder stays interrupted until the person picks the file again", async () => {
    const store = memoryBlobStore();
    const first = remote();
    const e1 = start(build.doc(build.p()), store, first, 4); // 4 bytes: nothing fits
    await e1.uploads.insertFiles([png()]);
    await new Promise((r) => setTimeout(r, 30));
    expect(e1.uploads.list()[0]?.persisted).toBeUndefined();
    const saved = e1.getJSON();
    const id = String(images(e1)[0]?.uploadId);
    e1.destroy();
    expect(await store.list()).toEqual([]);

    const second = remote();
    second.open();
    const e2 = start(saved, store, second);
    await new Promise((r) => setTimeout(r, 30));
    expect(e2.uploads.stateOf(id)).toBe("interrupted"); // nothing to resume
    expect(await e2.uploads.resume()).toEqual({ resumed: 0, missing: 1, discarded: 0 });
    // the wrong kind of file is refused; the right one completes the SAME placeholder
    expect(
      await e2.uploads.attachFile(id, new File(["%PDF-1.4"], "x.pdf", { type: "application/pdf" })),
    ).toBe(false);
    expect(await e2.uploads.attachFile(id, png("again.png"))).toBe(true);
    await until(() => String(images(e2)[0]?.src ?? "").startsWith("https://cdn.test/"));
    expect(images(e2)[0]?.uploadId).toBeNull();
  });

  it("while resuming the placeholder reads as uploading (not interrupted); orphaned copies expire, fresh ones stay", async () => {
    const store = memoryBlobStore();
    const meta = {
      name: "o.png",
      size: 12,
      mime: "image/png",
      kind: "image",
      key: "o-1.png",
    } as const;
    await store.put("old", {
      blob: new Blob([new Uint8Array(PNG)]),
      meta,
      savedAt: Date.now() - 8 * 24 * 3600 * 1000,
    });
    await store.put("new", { blob: new Blob([new Uint8Array(PNG)]), meta, savedAt: Date.now() });
    const r = remote();
    r.open();
    const e = start(build.doc(build.p()), store, r);
    const states: string[] = [];
    const result = e.uploads.resume();
    states.push(e.uploads.stateOf("nobody"));
    expect(states).toEqual(["uploading"]);
    expect(await result).toEqual({ resumed: 0, missing: 0, discarded: 1 });
    expect(await store.list()).toEqual(["new"]);
    expect(e.uploads.stateOf("nobody")).toBe("interrupted");
  });

  it("works on IndexedDB (structured-cloned Blobs); quota or open failures never break the upload", async () => {
    const store = indexedDbBlobStore({ name: "muharrir-uploads-test", factory: new IDBFactory() });
    const meta = {
      name: "a.png",
      size: 12,
      mime: "image/png",
      kind: "image",
      key: "a.png",
    } as const;
    await store.put("x", {
      blob: new NodeBlob([new Uint8Array(PNG)], { type: "image/png" }) as unknown as Blob,
      meta,
      savedAt: 1,
    });
    expect(await store.list()).toEqual(["x"]);
    const back = await store.get("x");
    expect(back?.meta).toEqual(meta);
    expect(back?.blob.size).toBe(PNG.length);
    await store.delete("x");
    expect(await store.get("x")).toBeNull();
    // a store that always refuses: the upload still completes
    const broken: BlobStore = {
      put: async () => {
        throw new Error("QuotaExceededError");
      },
      get: async () => null,
      delete: async () => undefined,
      list: async () => [],
    };
    const r = remote();
    r.open();
    const e = start(build.doc(build.p()), broken, r);
    await e.uploads.insertFiles([png()]);
    await until(() => String(images(e)[0]?.src ?? "").startsWith("https://cdn.test/"));
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createEditor,
  type MuharrirEditor,
  type Transport,
  type Uploader,
} from "../src/index.ts";

const T = build.text;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const png = (name = "x.png"): File => new File([new Uint8Array(PNG)], name, { type: "image/png" });

/** An object store whose uploads are held until the test releases them; it records aborts. */
function heldStore() {
  let hold = true;
  const gates: (() => void)[] = [];
  const aborted: string[] = [];
  const transport: Transport = async (req, progress) => {
    progress(1, 2);
    if (hold)
      await new Promise<void>((resolve, reject) => {
        gates.push(resolve);
        req.signal.addEventListener("abort", () => {
          aborted.push(req.url);
          reject(new DOMException("aborted", "AbortError"));
        });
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
    transport,
    uploader,
    aborted,
    release() {
      hold = false;
      for (const g of gates.splice(0)) g();
    },
  };
}

const open: MuharrirEditor[] = [];
function mk() {
  const store = heldStore();
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: "blocks",
    content: build.doc(build.p(T("first")), build.p(T("second")), build.p(T("third"))),
    uploader: store.uploader,
    uploads: { transport: store.transport },
  });
  e.mount(el);
  open.push(e);
  return { e, store };
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

interface Img {
  readonly index: number;
  readonly src: unknown;
  readonly uploadId: unknown;
}
const images = (e: MuharrirEditor): Img[] => {
  const out: Img[] = [];
  e.tiptap.state.doc.forEach((node, _offset, index) => {
    if (node.type.name === "image")
      out.push({ index, src: node.attrs["src"], uploadId: node.attrs["uploadId"] });
  });
  return out;
};
const until = async (cond: () => boolean): Promise<void> => {
  for (let i = 0; i < 300 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!cond()) throw new Error("timeout");
};

describe("EC-MED-13 · a block moved, removed or restored while it uploads", () => {
  it("a moved placeholder is completed where it now is: one image, the final URL, nothing left behind", async () => {
    const { e, store } = mk();
    e.selection.set(2);
    await e.uploads.insertFiles([png()]);
    const before = images(e);
    expect(before).toHaveLength(1);
    expect(before[0]?.uploadId).toBeTruthy();
    const id = e.blocks.list({ type: "image" })[0]?.id;
    expect(e.blocks.move(id as never, { endOf: "doc" })).toBe(true);
    expect(images(e)[0]?.index).toBe(e.tiptap.state.doc.childCount - 1);
    store.release();
    await until(() => e.uploads.pending() === 0);
    const after = images(e);
    expect(after).toHaveLength(1);
    expect(after[0]?.index).toBe(e.tiptap.state.doc.childCount - 1); // still where the user put it
    expect(String(after[0]?.src)).toMatch(/^https:\/\/cdn\.test\//);
    expect(after[0]?.uploadId).toBeFalsy();
  });

  it("removed while uploading, the upload is aborted; undo brings the placeholder back as interrupted and re-attaching the file completes it in place", async () => {
    const { e, store } = mk();
    e.selection.set(2);
    await e.uploads.insertFiles([png()]);
    const uploadId = String(images(e)[0]?.uploadId);
    const id = e.blocks.list({ type: "image" })[0]?.id;
    expect(e.blocks.remove(id as never)).toBe(true);
    await until(() => store.aborted.length === 1); // a deleted placeholder aborts its upload (EC-MED-11)
    expect(images(e)).toHaveLength(0);
    e.commands.undo();
    expect(images(e)).toHaveLength(1);
    expect(images(e)[0]?.uploadId).toBe(uploadId);
    expect(e.uploads.stateOf(uploadId)).toBe("interrupted"); // nobody is uploading for it (EC-MED-15)
    expect(await e.uploads.attachFile(uploadId, png())).toBe(true); // the person picks the file again
    store.release();
    await until(() => e.uploads.pending() === 0);
    const back = images(e);
    expect(back).toHaveLength(1);
    expect(String(back[0]?.src)).toMatch(/^https:\/\/cdn\.test\//);
    expect(back[0]?.uploadId).toBeFalsy();
  });
});

describe("EC-MED-16 · uploads in flight when the editor goes away", () => {
  it("destroying the editor aborts the requests and leaves nothing pending", async () => {
    const { e, store } = mk();
    e.selection.set(2);
    await e.uploads.insertFiles([png("a.png"), png("b.png")]);
    expect(e.uploads.pending()).toBe(2);
    e.destroy();
    await until(() => store.aborted.length === 2);
    await until(() => e.uploads.pending() === 0);
  });

  it("canceling an upload aborts it and removes its placeholder (one undo step)", async () => {
    const { e, store } = mk();
    e.selection.set(2);
    const r = await e.uploads.insertFiles([png()]);
    const uploadId = images(e)[0]?.uploadId;
    expect(r.inserted).toHaveLength(1);
    expect(e.uploads.cancel(String(uploadId))).toBe(true);
    await until(() => store.aborted.length === 1);
    expect(images(e)).toHaveLength(0);
    expect(e.uploads.pending()).toBe(0);
  });

  it("the pending count is the unsaved-work signal: it is non-zero while a request runs and zero when done", async () => {
    const { e, store } = mk();
    e.selection.set(2);
    await e.uploads.insertFiles([png()]);
    expect(e.uploads.pending()).toBe(1);
    store.release();
    await until(() => e.uploads.pending() === 0);
    expect(e.uploads.pending()).toBe(0);
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  type MuharrirEditor,
  sniff,
  type Uploader,
} from "../src/index.ts";

const PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const uploader: Uploader = {
  sign: async (meta, { id }) => ({
    url: `https://s3.test/${meta.key}?sig=${id}`,
    publicUrl: `https://cdn.test/${meta.key}`,
  }),
};
const open: MuharrirEditor[] = [];
function mk(content = build.doc(build.p(build.text("x"))), withUploader = true): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({ preset: "blocks", content, ...(withUploader ? { uploader } : {}) });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  vi.restoreAllMocks();
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
const images = (e: MuharrirEditor): Record<string, unknown>[] => {
  const out: Record<string, unknown>[] = [];
  e.tiptap.state.doc.descendants((n) => {
    if (n.type.name === "image") out.push(n.attrs);
  });
  return out;
};

describe("EC-MED-03 · pasted images (base64, blob, file://)", () => {
  it("a base64 image becomes an upload placeholder; no data: URL is ever stored", async () => {
    const e = mk();
    e.clipboard.paste({
      html: `<p>before</p><img src="data:image/png;base64,${PNG_B64}" alt="pic">`,
      text: "before",
    });
    for (let i = 0; i < 100 && images(e).length === 0; i++)
      await new Promise((r) => setTimeout(r, 5));
    const found = images(e);
    expect(found).toHaveLength(1);
    expect(typeof found[0]?.["uploadId"]).toBe("string"); // bound to an upload, not to a data: URL
    expect(JSON.stringify(e.getJSON())).not.toContain("data:image");
  });

  it("file: and blob: images are dropped with a notice and keep their alt text", () => {
    const e = mk();
    const notices: string[] = [];
    e.on("notice", (n) => notices.push(n.code));
    e.clipboard.paste({
      html: '<p>a</p><img src="file:///C:/x.png" alt="local"><img src="blob:https://x/1" alt="blobbed">',
      text: "a",
    });
    expect(images(e)).toHaveLength(0);
    expect(e.getText()).toContain("local");
    expect(notices).toContain("paste.imagesDropped");
  });

  it("without an uploader a base64 image is reported, not stored, and its alt text survives", async () => {
    const e = mk(undefined, false);
    const notices: string[] = [];
    e.on("notice", (n) => notices.push(n.code));
    e.clipboard.paste({
      html: `<p>t</p><img src="data:image/png;base64,${PNG_B64}" alt="chart">`,
      text: "t",
    });
    expect(JSON.stringify(e.getJSON())).not.toContain("data:image");
    expect(e.getText()).toContain("chart");
    await new Promise((r) => setTimeout(r, 50)); // the decoder is a lazy chunk
    expect(notices).toContain("upload.noUploader");
  });
});

describe("EC-MED-08 · SVG is only ever an image", () => {
  it("is recognized by its root element, not by a declared type, and a data: SVG source is refused", () => {
    expect(
      sniff(
        new TextEncoder().encode(
          '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        ),
      ),
    ).toMatchObject({ mime: "image/svg+xml", kind: "image" });
    expect(
      sniff(new TextEncoder().encode("<html><script>alert(1)</script></html>"))?.kind,
    ).not.toBe("image");
    const engine = createContentEngine({ preset: "blocks" });
    const json = engine.load(
      build.doc(
        build.node("image", { src: "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+" }),
      ),
    ).json;
    expect(JSON.stringify(json)).not.toContain("data:image/svg");
    const html = engine.toHTML(
      engine.load(build.doc(build.node("image", { src: "https://cdn.test/a.svg" }))).json,
    );
    expect(html).toContain("<img");
    expect(html).not.toMatch(/<svg|<script/i); // never inlined
  });
});

describe("EC-MED-14 · copying a placeholder while it uploads", () => {
  it("the copy carries no uploadId, so two nodes are never bound to one upload", async () => {
    const e = mk();
    e.selection.set(1);
    await e.uploads.insertFiles([new File([PNG], "a.png", { type: "image/png" })]);
    const original = images(e);
    expect(original).toHaveLength(1);
    const copied = e.clipboard.serialize("json");
    expect(copied).not.toBeNull();
    e.selection.set(e.tiptap.state.doc.content.size - 1);
    e.clipboard.paste({
      muharrir: JSON.stringify({ source: "other", slice: JSON.parse(copied ?? "{}") }),
      text: "",
    });
    const after = images(e);
    expect(after.filter((a) => typeof a["uploadId"] === "string")).toHaveLength(1);
  });
});

describe("EC-MED-30 · files dropped into a code or math block", () => {
  it("are inserted after the block, never inside it", async () => {
    const e = mk(
      build.doc(build.node("codeBlock", {}, build.text("code")), build.p(build.text("x"))),
    );
    e.selection.set(3); // inside the code
    const r = await e.uploads.insertFiles([new File([PNG], "a.png", { type: "image/png" })]);
    expect(r.inserted).toHaveLength(1);
    const names: string[] = [];
    e.tiptap.state.doc.forEach((n) => {
      names.push(n.type.name);
    });
    expect(names).toEqual(["codeBlock", "image", "paragraph"]);
    expect(e.tiptap.state.doc.child(0).textContent).toBe("code");
  });
});

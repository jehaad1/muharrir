// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type JSONObject, type MuharrirEditor } from "../src/index.ts";

/** Pictures and copy markers from real pages (EC-PST-05, EC-PST-01): what the person saw is what the note keeps. */
const fixture = (name: string): string =>
  readFileSync(resolve(import.meta.dirname, "../../../fixtures/clipboard", name), "utf8");
const open: MuharrirEditor[] = [];
function mk(): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: "blocks",
    content: build.doc(build.p()),
  });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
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
const blocks = (e: MuharrirEditor): string[] =>
  ((e.getJSON()["content"] ?? []) as JSONObject[]).map((b) => String(b["type"]));
const GIF = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";

describe("EC-PST-05 pictures from a web page", () => {
  it("a lazy picture behind a placeholder arrives as the picture it names, not as its alt text", () => {
    const e = mk();
    e.clipboard.paste({
      html: `<article><p>Before</p><img data-src="https://cdn.example/sea.jpg" src="${GIF}" alt="The sea" class="lazyload"></article>`,
    });
    expect(images(e).map((a) => [a["src"], a["alt"]])).toEqual([
      ["https://cdn.example/sea.jpg", "The sea"],
    ]);
    expect(e.getText()).not.toContain("The sea");
  });
  it("takes the largest copy a picture offers (its srcset or its <picture> source) over the small fallback", () => {
    const e = mk();
    e.clipboard.paste({
      html:
        "<p>Tides</p>" +
        '<figure><picture><source media="(max-width: 600px)" srcset="https://cdn.example/crop-2000.jpg 2000w">' +
        '<source type="image/webp" srcset="https://cdn.example/a-800.webp 800w, https://cdn.example/a-1600.webp 1600w">' +
        '<img src="https://cdn.example/a-400.jpg" alt="A"></picture></figure>' +
        '<img src="https://cdn.example/b-small.jpg" srcset="https://cdn.example/b-1x.jpg 1x, https://cdn.example/b-2x.jpg 2x" alt="B">',
    });
    // The art-directed crop for small screens is not the picture; the webp set's largest is.
    expect(images(e).map((a) => a["src"])).toEqual([
      "https://cdn.example/a-1600.webp",
      "https://cdn.example/b-2x.jpg",
    ]);
  });
  it("the recorded page fixture keeps its lazy diagram", () => {
    const e = mk();
    e.clipboard.paste({ html: fixture("web.html") });
    expect(images(e).map((a) => a["alt"])).toEqual(["Diagram"]);
    expect(String(images(e)[0]?.["src"])).toMatch(/^https:\/\/example\.com\/a-960\.webp$/);
  });
  it("a real base64 picture (no named source) still goes to the upload pipeline, never into the note", () => {
    const e = mk();
    e.clipboard.paste({ html: `<p>x</p><img src="${GIF}" alt="Pasted">` });
    expect(images(e)).toEqual([]);
    expect(JSON.stringify(e.getJSON())).not.toContain("data:image");
  });
});

describe("EC-PST-01 the copy marker at the end of a Google Docs selection", () => {
  it("leaves no empty line with a break after the pasted content", () => {
    const e = mk();
    e.clipboard.paste({ html: fixture("google-docs.html") });
    const all = blocks(e);
    expect(all.at(-1)).not.toBe("paragraph");
    expect(JSON.stringify(e.getJSON())).not.toContain("hardBreak");
  });
});

describe("EC-PST-05 remoteImages: drop", () => {
  it("leaves the alt text instead of a hot-linked picture", () => {
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset: "blocks",
      paste: { remoteImages: "drop" },
      content: build.doc(build.p()),
    });
    e.mount(el);
    open.push(e);
    e.clipboard.paste({
      html: `<p>Look</p><img src="https://cdn.example/sea.jpg" alt="The sea">`,
    });
    expect(images(e)).toEqual([]);
    expect(e.getText()).toContain("The sea");
  });
});

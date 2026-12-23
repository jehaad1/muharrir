// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type JSONObject, type MuharrirEditor } from "../src/index.ts";

const T = build.text;
const open: MuharrirEditor[] = [];
function mk(blocks: JSONObject[] = [build.p()], features: Record<string, unknown> = {}) {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: "blocks",
    content: build.doc(...blocks),
    features: features as never,
  });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

interface TNode {
  readonly type: string;
  readonly attrs?: Readonly<Record<string, unknown>>;
  readonly text?: string;
  readonly content?: readonly TNode[];
}
const json = (e: MuharrirEditor): TNode => e.getJSON({ compact: false }) as unknown as TNode; // as-ok: our schema
const first = (e: MuharrirEditor, type: string): TNode | undefined =>
  json(e).content?.find((n) => n.type === type);
const img = (attrs: JSONObject = {}, caption = ""): JSONObject => ({
  type: "image",
  attrs: { src: "https://example.com/a.png", ...attrs },
  ...(caption ? { content: [T(caption)] } : {}),
});

describe("media · schema & sanitizing", () => {
  it("EC-MED-26 image/video/audio/file load and keep their captions", () => {
    const e = mk([
      img({ alt: "A cat", align: "center", width: 60, aspectRatio: 1.5 }, "Caption"),
      { type: "video", attrs: { src: "https://example.com/v.mp4", controls: true } },
      { type: "audio", attrs: { src: "https://example.com/a.mp3", title: "Song" } },
      {
        type: "file",
        attrs: {
          src: "https://example.com/f.pdf",
          name: "Report.pdf",
          size: 1234,
          mime: "application/pdf",
        },
      },
    ]);
    const image = first(e, "image");
    expect(image?.attrs).toMatchObject({
      alt: "A cat",
      align: "center",
      width: 60,
      aspectRatio: 1.5,
    });
    expect(image?.content?.[0]?.type).toBe("text");
    expect(first(e, "video")?.attrs?.["src"]).toBe("https://example.com/v.mp4");
    expect(first(e, "file")?.attrs).toMatchObject({
      name: "Report.pdf",
      size: 1234,
      mime: "application/pdf",
    });
  });

  it("EC-SEC hostile src values are neutralised (javascript:, data: without opt-in, vbscript:)", () => {
    for (const src of [
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "vbscript:x",
      "  JaVa\tScript:alert(1)",
    ]) {
      const e = mk([img({ src })]);
      expect(first(e, "image")?.attrs?.["src"]).toBeNull();
      expect(e.getHTML()).not.toMatch(/javascript:|vbscript:|data:image/i);
    }
  });

  it("data: images are accepted only when the feature opts in, and never for video", () => {
    const e = mk([img({ src: "data:image/png;base64,AAAA" })], {
      image: { allowDataImages: true },
    });
    expect(first(e, "image")?.attrs?.["src"]).toBe("data:image/png;base64,AAAA");
    const v = mk([{ type: "video", attrs: { src: "data:image/png;base64,AAAA" } }], {
      video: { allowDataImages: true },
    });
    expect(first(v, "video")?.attrs?.["src"]).toBeNull();
  });

  it("numbers are clamped and junk is dropped", () => {
    const e = mk([
      img({ width: 900, aspectRatio: -1, align: "evil", naturalWidth: -5, uploadId: "x y z" }),
    ]);
    expect(first(e, "image")?.attrs).toMatchObject({
      width: 100,
      aspectRatio: null,
      align: null,
      naturalWidth: null,
      uploadId: null,
    });
  });

  it("autoplay is only honored with muted", () => {
    const e = mk([
      { type: "video", attrs: { src: "https://e.com/v.mp4", autoplay: true } },
      { type: "video", attrs: { src: "https://e.com/v.mp4", autoplay: true, muted: true } },
    ]);
    const videos = (json(e).content ?? []).filter((n) => n.type === "video");
    expect(videos[0]?.attrs?.["autoplay"]).toBeNull();
    expect(videos[1]?.attrs?.["autoplay"]).toBe(true);
  });

  it("a table cell may hold media (EC-MED-26)", () => {
    const e = mk([
      {
        type: "table",
        content: [{ type: "tableRow", content: [{ type: "tableCell", content: [img()] }] }],
      },
    ]);
    expect(e.getHTML()).toContain("muharrir-image");
  });

  it("disabling the feature removes the node type", () => {
    const e = mk([build.p(T("x"))], { image: false });
    expect(e.tiptap.state.schema.nodes["image"]).toBeUndefined();
  });
});

describe("media · HTML and Markdown", () => {
  it("HTML round-trips (figure, frame, caption, attrs)", () => {
    const e = mk([img({ alt: "A cat", align: "end", width: 40, aspectRatio: 2 }, "Cap")]);
    const html = e.getHTML();
    expect(html).toContain('class="muharrir-figure muharrir-image"');
    expect(html).toContain('data-align="end"');
    expect(html).toContain("--muharrir-media-width:40%");
    expect(html).toContain("<figcaption");
    const b = mk();
    b.setContent(html, { contentType: "html" });
    expect(first(b, "image")?.attrs).toMatchObject({
      src: "https://example.com/a.png",
      alt: "A cat",
      align: "end",
      width: 40,
      aspectRatio: 2,
    });
    expect(first(b, "image")?.content?.[0]?.text).toBe("Cap");
  });

  it("a foreign <figure><img> without a caption parses without crashing", () => {
    const e = mk();
    e.setContent('<figure><img src="https://example.com/x.jpg" alt="x"></figure><p>after</p>', {
      contentType: "html",
    });
    expect(first(e, "image")?.attrs?.["src"]).toBe("https://example.com/x.jpg");
  });

  it("uploadId never travels through HTML (a pasted copy of a placeholder is an orphan)", () => {
    const e = mk([{ type: "image", attrs: { src: null, uploadId: "abcdef123456" } }]);
    expect(e.getHTML()).toContain("data-upload");
    const b = mk();
    b.setContent(e.getHTML(), { contentType: "html" });
    expect(first(b, "image")?.attrs?.["uploadId"]).toBeNull();
  });

  it('Markdown: image → ![alt](src "title") with an italic caption; others → links; lossy parts are reported', () => {
    const e = mk([
      img({ alt: "A [cat]", title: 'say "hi"' }, "Cap"),
      { type: "file", attrs: { src: "https://example.com/f.pdf", name: "Report.pdf" } },
      { type: "video", attrs: { src: "https://example.com/v.mp4" } },
    ]);
    const { output, report } = e.getMarkdown();
    expect(output).toContain('![A \\[cat\\]](https://example.com/a.png "say \\"hi\\"")');
    expect(output).toContain("*Cap*");
    expect(output).toContain("[Report.pdf](https://example.com/f.pdf)");
    expect(output).toContain("[Video](https://example.com/v.mp4)");
    expect(report).toBeDefined();
  });

  it("Markdown: ![alt](url) becomes an image block", () => {
    const e = mk();
    e.setContent("Before\n\n![A cat](https://example.com/cat.png)\n\nAfter", {
      contentType: "markdown",
    });
    const types = (json(e).content ?? []).map((n) => n.type);
    expect(types).toEqual(["paragraph", "image", "paragraph"]);
    expect(first(e, "image")?.attrs).toMatchObject({
      alt: "A cat",
      src: "https://example.com/cat.png",
    });
  });

  it("an image in the middle of a paragraph splits it instead of corrupting the document", () => {
    const e = mk();
    e.setContent("one ![x](https://example.com/i.png) two", { contentType: "markdown" });
    const types = (json(e).content ?? []).map((n) => n.type);
    expect(types).toEqual(["paragraph", "image", "paragraph"]);
  });

  it("an upload placeholder (no src) exports nothing to Markdown", () => {
    const e = mk([{ type: "image", attrs: { src: null, uploadId: "abcdef123456" } }]);
    expect(e.getMarkdown().output.trim()).toBe("");
  });
});

describe("media · commands", () => {
  it("insertBlock(image) puts a placeholder at the caret and selects it", () => {
    const e = mk();
    expect(e.commands.insertBlock("image", { uploadId: "abcdef123456" })).toBe(true);
    expect(first(e, "image")?.attrs?.["uploadId"]).toBe("abcdef123456");
  });
});

describe("media · update commands and selection context", () => {
  const posOf = (e: MuharrirEditor, type: string): number => {
    let found = -1;
    e.tiptap.state.doc.descendants((n, pos) => {
      if (found < 0 && n.type.name === type) found = pos;
    });
    return found;
  };

  it("EC-MED-20 updateImage clamps width and runs values through the sanitizer", () => {
    const e = mk([img()]);
    const pos = posOf(e, "image");
    expect(
      e.commands.updateImage({
        pos,
        attrs: { width: 3, align: "center", src: "javascript:alert(1)" },
      }),
    ).toBe(true);
    expect(first(e, "image")?.attrs).toMatchObject({ width: 5, align: "center", src: null });
    e.commands.updateImage({ pos, attrs: { width: 50 } });
    expect(first(e, "image")?.attrs?.["width"]).toBe(50);
    expect(e.commands.updateImage({ pos: pos + 1, attrs: { width: 50 } })).toBe(false); // not an image
    e.commands.undo();
    expect(first(e, "image")?.attrs?.["width"]).toBe(5); // one gesture, one undo step
  });

  it("selection.media() describes the block at the selection and is null elsewhere", () => {
    const e = mk([build.p(T("text")), img({ alt: "A", width: 40 }, "cap")]);
    expect(e.selection.media()).toBeNull();
    e.tiptap.commands.setNodeSelection(posOf(e, "image"));
    expect(e.selection.media()).toMatchObject({
      kind: "image",
      alt: "A",
      width: 40,
      nodeSelected: true,
    });
    e.tiptap.commands.setTextSelection(posOf(e, "image") + 2); // caret in the caption
    expect(e.selection.media()).toMatchObject({ kind: "image", nodeSelected: false });
  });

  it("EC-MED-25 the file row shows a size formatted for the locale", () => {
    const e = mk([
      { type: "file", attrs: { src: "https://e.com/f.zip", name: "f.zip", size: 1536 } },
    ]);
    expect(e.getHTML()).toMatch(/muharrir-file__size">1\.5\s?kB/i);
  });

  it("table cell backgrounds only emit validated hex into style (commands bypass the load sanitizer)", () => {
    const e = mk([
      {
        type: "table",
        content: [
          { type: "tableRow", content: [{ type: "tableCell", content: [build.p(T("x"))] }] },
        ],
      },
    ]);
    e.commands.setCellSelection({ anchorCell: posOf(e, "tableCell") });
    e.commands.setCellAttribute("background", "#fff;position:fixed");
    expect(e.getHTML()).not.toContain("position:fixed");
    expect(e.getHTML()).not.toContain("data-bg");
  });
});

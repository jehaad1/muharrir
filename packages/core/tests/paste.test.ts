// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { caretIn, outline } from "@muharrir/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  build,
  type ClipboardPayload,
  createEditor,
  type JSONObject,
  looksLikeMarkdown,
  looksLikeTsv,
  type MuharrirEditor,
  type NoticeEvent,
  type PasteSettings,
  planPaste,
  urlsOnly,
} from "../src/index.ts";
import { ProseDOMParser } from "../src/kernel/index.ts";

const T = build.text;
const fixture = (name: string): string =>
  readFileSync(resolve(import.meta.dirname, "../../../fixtures/clipboard", name), "utf8");

const open: MuharrirEditor[] = [];
function mk(
  blocks: JSONObject[] = [build.p()],
  extra: { paste?: PasteSettings; mode?: "edit" | "readOnly"; preset?: "blocks" | "chat" } = {},
): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: extra.preset ?? "blocks",
    content: build.doc(...blocks),
    ...(extra.paste ? { paste: extra.paste } : {}),
    ...(extra.mode ? { mode: extra.mode } : {}),
  });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

/** Static HTML without the per-block ids (they are random). */
const html = (e: MuharrirEditor): string => e.getHTML().replace(/ (?:data-id|id)="[^"]*"/g, "");
/** Position of the first occurrence of `needle` in the document's text. */
function posOf(e: MuharrirEditor, needle: string): number {
  let found = -1;
  e.tiptap.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text?.includes(needle))
      found = pos + (node.text?.indexOf(needle) ?? 0);
  });
  if (found < 0) throw new Error(`"${needle}" not found`);
  return found;
}

const paste = (e: MuharrirEditor, payload: ClipboardPayload, literal = false) =>
  e.clipboard.paste(payload, { literal });
const notices = (e: MuharrirEditor): NoticeEvent[] => {
  const out: NoticeEvent[] = [];
  e.on("notice", (n) => out.push(n));
  return out;
};

describe("paste planner (pure) · stage order", () => {
  const target = {
    plainOnly: false,
    inlineOnly: false,
    hasSelection: false,
    features: new Set(["codeBlock", "link", "bulletList"]),
  };
  it("EC-PST-07 markdown text with trivial HTML is Markdown; ordinary text is not", () => {
    const md = "# Title\n\n- one\n- two";
    expect(planPaste({ text: md }, target).kind).toBe("markdown");
    expect(planPaste({ text: md, html: "<meta charset='utf-8'><span>x</span>" }, target).kind).toBe(
      "markdown",
    );
    expect(planPaste({ text: "just a sentence, nothing special." }, target).kind).toBe("text");
    expect(
      planPaste({ text: md }, target, {
        ...{
          markdown: "never" as const,
          lineBreaks: "break" as const,
          colors: "drop" as const,
          fonts: "drop" as const,
          maxBytes: 5e6,
          maxTableCells: 5000,
          maxElements: 2e5,
          imageUrls: "image" as const,
          rehostImages: false,
          remoteImages: "keep" as const,
        },
      }).kind,
    ).toBe("text");
    expect(looksLikeMarkdown("only **bold**")).toBe(false); // one signal is not enough
  });
  it("EC-PST-07 Mod-Shift-v pastes the literal text", () => {
    expect(planPaste({ text: "# a\n- b" }, target, undefined, true).kind).toBe("text");
  });
  it("EC-PST-06 VS Code metadata becomes a code block with its language", () => {
    const p = planPaste(
      { text: "const a = 1;\n", vscode: '{"version":1,"mode":"typescript"}' },
      target,
    );
    expect(p).toEqual({ kind: "code", code: "const a = 1;", language: "typescript" });
    expect(planPaste({ text: "x", vscode: '{"mode":"plaintext"}' }, target)).toMatchObject({
      language: null,
    });
  });
  it("EC-PST-09 URLs: one or many, never javascript:", () => {
    expect(planPaste({ text: "https://example.com/a" }, target).kind).toBe("links");
    expect(urlsOnly("https://a.dev\nhttps://b.dev")).toEqual(["https://a.dev", "https://b.dev"]);
    expect(urlsOnly("javascript:alert(1)")).toBeNull();
    expect(urlsOnly("see https://a.dev")).toBeNull();
    expect(
      planPaste({ uriList: "# c\nhttps://a.dev\nhttps://b.dev", text: "https://a.dev" }, target)
        .kind,
    ).toBe("links");
  });
  it("EC-PST-04/08 TSV is detected; an image next to table HTML loses to the table", () => {
    expect(looksLikeTsv("a\tb\n1\t2")).toBe(true);
    expect(looksLikeTsv("a\tb\n1")).toBe(false);
    expect(planPaste({ text: "a\tb\n1\t2" }, target)).toMatchObject({ kind: "text", tsv: true });
    const files = [{ name: "shot.png", type: "image/png", size: 10 }];
    expect(planPaste({ files, html: "<table><tr><td>1</td></tr></table>" }, target).kind).toBe(
      "html",
    );
    expect(planPaste({ files }, target).kind).toBe("files");
    expect(planPaste({ files, html: "<img src='x'>" }, target).kind).toBe("files");
  });
  it("EC-PST-10 plain-only targets always get plain text", () => {
    const code = { ...target, plainOnly: true };
    expect(planPaste({ html: "<b>x</b>", text: "x" }, code)).toMatchObject({
      kind: "text",
      text: "x",
    });
  });
  it("EC-PST-15 oversize pastes are refused before parsing", () => {
    const big = "x".repeat(6 * 1024 * 1024);
    expect(planPaste({ text: big }, target).kind).toBe("too-large");
  });
  it("editor-native JSON wins over everything", () => {
    expect(planPaste({ muharrir: "{}", html: "<p>a</p>", text: "a" }, target).kind).toBe(
      "muharrir",
    );
  });
});

describe("paste cleaners (real clipboard HTML)", () => {
  it("EC-PST-01 EC-LST-06 Google Docs: wrapper gone, styles → marks, aria-level lists nested, headings kept", () => {
    const e = mk();
    paste(e, { html: fixture("google-docs.html") });
    const out = outline(e);
    expect(out).toContain('h1"Quarterly plan"');
    expect(JSON.stringify(e.getJSON())).toContain('"type":"bold"');
    expect(JSON.stringify(e.getJSON())).toContain('"type":"italic"');
    expect(JSON.stringify(e.getJSON())).toContain('"type":"underline"');
    expect(html(e)).not.toMatch(/docs-internal-guid|font-size|font-family|style=/);
    // First + Second at level 1 (one list), Nested below First.
    expect(html(e)).toMatch(/<ul>.*First.*<ul>.*Nested.*<\/ul>.*Second.*<\/ul>/s);
  });
  it("EC-PST-02 Word: conditional comments/xml gone, MsoListParagraph rebuilt into nested lists, NBSP paragraph kept empty", () => {
    const e = mk();
    paste(e, { html: fixture("word.html") });
    const h = html(e);
    expect(h).not.toMatch(/mso-|<o:p|Mso|\[if/i);
    expect(h).toMatch(/<ul>.*Agenda.*<ul>.*Budget.*<\/ul>.*<\/ul>/s);
    expect(h).toMatch(/<ol>.*Decide.*<\/ol>/s);
    expect(e.getText()).not.toContain("·");
    expect(e.getText()).not.toContain("1.");
  });
  it("EC-PST-03 Notion: toggle + callout + div soup → paragraphs", () => {
    const e = mk();
    paste(e, { html: fixture("notion.html") });
    const h = html(e);
    expect(h).toContain("<details");
    expect(h).toContain("muharrir-callout");
    expect(h).toContain("<strong>deadline</strong>");
    expect(h).toContain("<p>Plain Notion text</p>");
  });
  it("EC-PST-03 Outlook/Gmail quotes become blockquotes", () => {
    const e = mk();
    paste(e, { html: fixture("outlook.html") });
    expect(html(e)).toContain("<blockquote");
    expect(e.getText()).toContain("Original message");
  });
  it("EC-PST-05 web page: script/style/tracking pixel/handlers dropped, link kept, nbsp → space, colors/fonts dropped", () => {
    const e = mk();
    paste(e, { html: fixture("web.html") });
    const h = html(e);
    expect(h).not.toMatch(/<script|<style|onclick|tracker\.example|font-family|rgb\(|alert\(1\)/);
    expect(h).toContain('href="https://example.com/changelog"');
    expect(e.getText()).toContain("— it matters.");
    expect(e.getText()).toContain("Smile 🙂"); // emoji <img alt> becomes text
  });
  it("EC-PST-04 Sheets/Excel tables are cleaned of data-sheets-*, styles and wrappers", () => {
    const e = mk();
    const out = paste(e, { html: fixture("sheets.html") });
    expect(out.handledBy).toBe("html:sheets");
    expect(html(e)).not.toMatch(/data-sheets|google-sheets|border-collapse/);
    expect(e.getText()).toContain("Apples"); // cell text must not be lost
    expect(paste(mk(), { html: fixture("excel.html") }).handledBy).toBe("html:excel");
  });
  it("EC-PST-06 GitHub <pre lang><code> becomes a code block", () => {
    const e = mk();
    paste(e, { html: fixture("github-code.html") });
    expect(outline(e)).toContain("code");
    expect(e.getText()).toContain("  run();");
  });
  it("EC-PST-18 CF_HTML fragment markers, BOM and NBSP are stripped; ZWJ/ZWNJ survive; code keeps NBSP", () => {
    const e = mk();
    paste(e, {
      html: "<html><body><!--StartFragment--><p>﻿a b ‍‌ c</p><pre><code>x y</code></pre><!--EndFragment--></body></html>",
    });
    const text = e.getText();
    expect(text).toContain("a b");
    expect(text).toContain("‍‌");
    expect(text).toContain("x y");
    expect(text).not.toContain("﻿");
  });
  it("EC-PST-14 dir attributes map to block direction; Arabic text keeps its letters", () => {
    const e = mk();
    paste(e, { html: '<p dir="rtl">مرحباً بالعالم</p><div style="direction:rtl">نص</div>' });
    expect(html(e)).toContain('dir="rtl"');
    expect(e.getText()).toContain("مرحباً بالعالم");
  });
});

describe("paste execution", () => {
  it("EC-PST-12 replaces the selection, lands the caret after the content, and is ONE undo step", () => {
    const e = mk([build.p(T("one TWO three"))]);
    const range = posOf(e, "TWO");
    e.selection.set(range, range + 3);
    paste(e, { html: "<p>2</p>", text: "2" });
    expect(e.getText()).toBe("one 2 three");
    expect(e.selection.get().from).toBe(range + 1);
    e.commands.undo();
    expect(e.getText()).toBe("one TWO three");
  });
  it("EC-PST-08 plain text: blank line → paragraph, single newline → hard break (or paragraph), tabs kept", () => {
    const e = mk();
    paste(e, { text: "a\tb\nc\n\nd" });
    expect(html(e)).toMatch(/<p>a\tb<br>c<\/p><p>d<\/p>/);
    const f = mk([build.p()], { paste: { lineBreaks: "paragraph" } });
    paste(f, { text: "a\nb" });
    expect(html(f)).toMatch(/<p>a<\/p><p>b<\/p>/);
  });
  it("EC-PST-07 Markdown text becomes blocks; literal paste keeps the characters", () => {
    const e = mk();
    paste(e, { text: "# Title\n\n- one\n- two\n\n**bold** and `code`" });
    const out = outline(e);
    expect(out).toContain("h1");
    expect(html(e)).toContain("<ul>");
    const f = mk();
    paste(f, { text: "# Title\n- one" }, true);
    expect(f.getText()).toContain("# Title");
    expect(html(f)).not.toContain("<h1");
  });
  it("EC-PST-09/EC-LNK-08 URLs: link text, bullet list for many, wraps a selection", () => {
    const e = mk([build.p(T("see docs now"))]);
    const at = posOf(e, "docs");
    e.selection.set(at, at + 4);
    paste(e, { text: "https://example.com/docs" });
    expect(html(e)).toContain('<a href="https://example.com/docs"');
    expect(e.getText()).toBe("see docs now");
    const f = mk();
    paste(f, { text: "https://a.dev\nhttps://b.dev" });
    expect(html(f)).toMatch(/<ul>.*a\.dev.*b\.dev.*<\/ul>/s);
    const g = mk();
    paste(g, { text: "javascript:alert(1)" });
    expect(html(g)).not.toMatch(/<a /);
  });
  it("EC-PST-06 VS Code copy becomes a code block with language and indentation", () => {
    const e = mk();
    paste(e, { text: "if (a) {\n  b();\n}\n", vscode: '{"version":1,"mode":"javascript"}' });
    expect(e.getJSON()).toMatchObject({
      content: [{ type: "codeBlock", attrs: { language: "javascript" } }],
    });
    expect(e.getText()).toContain("  b();");
  });
  it("EC-PST-10 pasting into a code block inserts plain text only", () => {
    const e = mk([build.code(null, "x")]);
    e.selection.set(2);
    paste(e, { html: "<h1>Head</h1><p><strong>bold</strong></p>", text: "Head\n\nbold" });
    expect(e.getText()).toBe("xHead\n\nbold");
    expect(e.getJSON()).toMatchObject({ content: [{ type: "codeBlock" }] });
  });
  it("EC-PST-11 pasting blocks into a heading flattens them to inline text with spaces", () => {
    const e = mk([build.h(2, T("Title"))]);
    e.selection.set(6);
    paste(e, { html: "<p>one</p><p>two</p>" });
    expect(outline(e)).toBe('doc[h2"Titleone two"]');
  });
  it("EC-PST-13 Muharrir → Muharrir keeps structure and regenerates block ids", () => {
    const src = mk([build.h(1, T("Hi")), build.callout("tip", build.p(T("note")))]);
    const slice = JSON.stringify({
      format: "muharrir-slice",
      version: 1,
      source: "other",
      cut: false,
      slice: src.tiptap.state.doc.slice(0, src.tiptap.state.doc.content.size).toJSON(),
    });
    const ids = (e: MuharrirEditor): string[] => {
      const out: string[] = [];
      e.tiptap.state.doc.descendants((n) => {
        if (typeof n.attrs["id"] === "string") out.push(n.attrs["id"]);
      });
      return out;
    };
    const dst = mk([build.p(T("x"))]);
    const before = new Set(ids(dst));
    paste(dst, { muharrir: slice, html: "<p>ignored</p>" });
    expect(dst.getHTML()).toContain("muharrir-callout");
    const after = ids(dst).filter((i) => !before.has(i));
    expect(after.length).toBeGreaterThanOrEqual(3);
    expect(after.some((i) => ids(src).includes(i))).toBe(false);
  });
  it("EC-LSS-27 Muharrir JSON the receiving schema cannot represent is neutralised through HTML with a notice", () => {
    const src = mk([build.callout("tip", build.p(T("note")))]);
    const slice = JSON.stringify({
      format: "muharrir-slice",
      version: 1,
      source: "other",
      cut: false,
      slice: src.tiptap.state.doc.slice(0, src.tiptap.state.doc.content.size).toJSON(),
    });
    const chat = mk([build.p()], { preset: "chat" });
    const got = notices(chat);
    paste(chat, {
      muharrir: slice,
      html: "<aside class='muharrir-callout'><p>note</p></aside>",
      text: "note",
    });
    expect(chat.getText()).toContain("note");
    expect(chat.getHTML()).not.toContain("muharrir-callout");
    expect(got.map((n) => n.code)).toContain("paste.neutralised");
  });
  it("EC-PST-16 read-only editors block pastes with a message; nothing changes", () => {
    const e = mk([build.p(T("keep"))], { mode: "readOnly" });
    const got = notices(e);
    const out = paste(e, { text: "x" });
    expect(out.handledBy).toBe("blocked");
    expect(e.getText()).toBe("keep");
    expect(got[0]?.code).toBe("paste.blocked");
  });
  it("EC-PST-20 hooks run in order; a throwing hook is isolated and the default pipeline continues", () => {
    const calls: string[] = [];
    const errors: unknown[] = [];
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset: "blocks",
      content: build.doc(build.p()),
      onError: (er) => errors.push(er),
      paste: {
        hooks: {
          transformPastedText: (t) => {
            calls.push("text");
            return t.toUpperCase();
          },
          transformPastedHTML: () => {
            calls.push("html");
            throw new Error("boom");
          },
          transformPastedSlice: (s) => {
            calls.push("slice");
            return s;
          },
        },
      },
    });
    e.mount(el);
    open.push(e);
    paste(e, { text: "hello", html: "<p>hello <b>world</b></p>" });
    expect(calls).toEqual(["text", "html", "slice"]);
    expect(errors).toHaveLength(1);
    expect(e.getText()).toBe("hello world");
  });
  it("EC-PST-15/EC-PST-19 oversize pastes are refused with a message; pathological nesting never overflows the stack", () => {
    const e = mk();
    const got = notices(e);
    expect(paste(e, { text: "y".repeat(11 * 1024 * 1024) }).handledBy).toBe("too-large");
    expect(got[0]?.code).toBe("paste.tooLarge");
    const deep = `${"<div>".repeat(20_000)}deep text${"</div>".repeat(20_000)}`;
    const t0 = performance.now();
    paste(e, { html: deep });
    expect(e.getText()).toContain("deep text");
    expect(performance.now() - t0).toBeLessThan(5000);
  });
  it("EC-CPY-01 EC-CPY-02 EC-CPY-04 copy writes Muharrir JSON + HTML + text; cut → paste moves (ids kept), copy → paste duplicates (new ids)", () => {
    const e = mk([build.p(T("alpha")), build.p(T("beta"))]);
    const store = new Map<string, string>();
    const dt = {
      files: [],
      setData: (k: string, v: string) => void store.set(k, v),
      getData: (k: string) => store.get(k) ?? "",
      clearData: () => store.clear(),
    };
    const fire = (type: "copy" | "cut"): Event => {
      const ev = Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
        clipboardData: dt,
      });
      e.tiptap.view.dom.dispatchEvent(ev);
      return ev;
    };
    const start = posOf(e, "alpha");
    e.selection.set(start, start + 5);
    expect(fire("copy").defaultPrevented).toBe(true);
    expect([...store.keys()].sort()).toEqual([
      "application/x-muharrir+json",
      "text/html",
      "text/plain",
    ]);
    expect(store.get("text/plain")).toBe("alpha");
    const firstId = e.tiptap.state.doc.child(0).attrs["id"];
    e.selection.set(e.tiptap.state.doc.content.size - 1);
    paste(e, { muharrir: store.get("application/x-muharrir+json") ?? "", text: "alpha" });
    const ids: unknown[] = [];
    e.tiptap.state.doc.forEach((n) => {
      ids.push(n.attrs["id"]);
    });
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((i) => i === firstId)).toHaveLength(1);
    // Cut keeps ids: the content is removed first, so the id is free again on paste.
    const cutId = e.tiptap.state.doc.child(1).attrs["id"];
    const s = e.tiptap.state.doc.child(0).nodeSize;
    e.selection.set(s + 1, s + 1 + e.tiptap.state.doc.child(1).content.size);
    fire("cut");
    expect(e.getText()).not.toContain("beta");
    e.selection.set(1);
    paste(e, { muharrir: store.get("application/x-muharrir+json") ?? "" });
    expect(e.getText()).toContain("beta");
    const ids2: unknown[] = [];
    e.tiptap.state.doc.forEach((n) => {
      ids2.push(n.attrs["id"]);
    });
    expect(ids2).toContain(cutId);
  });
  it("EC-CPY-03 copy-as Markdown/HTML/JSON/text serialize the selection (or the document) honestly", () => {
    const e = mk([build.h(1, T("Title")), build.p(T("body"))]);
    expect(e.clipboard.serialize("markdown")).toContain("# Title");
    expect(e.clipboard.serialize("html")).toContain("<h1");
    expect(e.clipboard.serialize("text")).toContain("body");
    expect(() => JSON.parse(e.clipboard.serialize("json") ?? "")).not.toThrow();
  });
  it("EC-BHV-23 copy with an empty selection copies nothing by default, the block when configured", () => {
    for (const [mode, expected] of [
      ["none", false],
      ["block", true],
    ] as const) {
      const e = mk([build.p(T("only"))], { paste: { emptySelectionCopy: mode } });
      const store = new Map<string, string>();
      const dt = {
        files: [],
        setData: (k: string, v: string) => void store.set(k, v),
        getData: () => "",
        clearData: () => store.clear(),
      };
      caretIn(e, "only");
      const ev = Object.assign(new Event("copy", { bubbles: true, cancelable: true }), {
        clipboardData: dt,
      });
      e.tiptap.view.dom.dispatchEvent(ev);
      expect(store.has("text/plain")).toBe(expected);
    }
  });
  it("policy can veto paste and copy; the denial is reported, nothing is written", () => {
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset: "blocks",
      content: build.doc(build.p(T("safe"))),
      policy: { decide: (c) => (c.action === "paste" ? { deny: "no pasting" } : true) },
    });
    e.mount(el);
    open.push(e);
    const got = notices(e);
    paste(e, { text: "leak" });
    expect(e.getText()).toBe("safe");
    expect(got[0]?.code).toBe("paste.denied");
  });
  it("a native paste event goes through the same pipeline (listener → one transaction), and is parsed once", () => {
    const e = mk([build.p()]);
    const store = new Map([
      ["text/html", "<h2>Hi</h2><p>there</p>"],
      ["text/plain", "Hi\n\nthere"],
    ]);
    const dt = {
      files: [],
      types: [...store.keys()],
      getData: (k: string) => store.get(k) ?? "",
      setData: () => undefined,
      clearData: () => undefined,
    };
    const ev = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), {
      clipboardData: dt,
    });
    const before = e.tiptap.view.state.doc;
    const parse = vi.spyOn(ProseDOMParser.prototype, "parseSlice");
    e.tiptap.view.dom.dispatchEvent(ev);
    expect(parse).toHaveBeenCalledTimes(1);
    parse.mockRestore();
    expect(e.tiptap.view.state.doc).not.toBe(before);
    expect(outline(e)).toContain('h2"Hi"');
    e.commands.undo();
    expect(e.getText()).toBe("");
  });
});

describe("EC-PST-09 lone URL", () => {
  it("EC-PST-09 a lone URL pasted without a selection becomes a link (in an empty paragraph and inside text)", () => {
    const e = mk([build.p(T("see ")), build.p()]);
    e.selection.set(e.tiptap.state.doc.content.size - 1);
    paste(e, { text: "https://example.com/article" });
    expect(html(e)).toContain('<a href="https://example.com/article"');
    e.selection.set(5);
    paste(e, { text: "https://a.dev" });
    expect(e.getText()).toContain("see https://a.dev");
  });
});

import { build, createEditor, type JSONObject, readZip, writeZip } from "@muharrir/core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fromDocx, toDocx } from "../src/index.ts";
import { elements, parseXml, type XmlElement } from "../src/xml.ts";
import { PNG_1PX, utf8 } from "./helpers.ts";

const RUNS = Number(process.env["MUHARRIR_FUZZ_RUNS"] ?? 60);
const { doc, p, h, ul, ol, quote, code, text } = build;

type Attrs = Record<string, unknown>;
const el = (type: string, attrs: Attrs, ...content: JSONObject[]): JSONObject =>
  ({ type, attrs, ...(content.length > 0 ? { content } : {}) }) as JSONObject; // as-ok: test JSON
const mark = (type: string, attrs?: Attrs): never =>
  ({ type, ...(attrs ? { attrs } : {}) }) as never; // as-ok: the builder takes marks of its own type
const item = (...content: JSONObject[]): JSONObject => el("listItem", {}, ...content);
const row = (...content: JSONObject[]): JSONObject => el("tableRow", {}, ...content);
const cell = (words: string, attrs: Attrs = {}): JSONObject =>
  el("tableCell", attrs, p(text(words)));

const editor = createEditor({
  preset: "document",
  features: { image: { allowDataImages: true } },
});
/** A document as the editor keeps it, without block ids (they are new after an import). */
function kept(json: JSONObject): JSONObject {
  editor.setContent(json);
  return strip(editor.getJSON()) as JSONObject; // as-ok: JSON in, JSON out
}
function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(strip);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).flatMap(([k, v]) => {
      if (k !== "attrs") return [[k, strip(v)]];
      const attrs = Object.entries(v as Attrs).filter(
        ([name, x]) => x !== null && !["id", "schemaVersion"].includes(name),
      );
      return attrs.length > 0 ? [[k, Object.fromEntries(attrs.sort())]] : [];
    }),
  );
}
/** Through Word and back, with both reports. */
async function through(
  json: JSONObject,
): Promise<{ back: JSONObject; lost: string[]; dropped: string[] }> {
  const out = toDocx(json);
  const back = await fromDocx(out.bytes, { images: "data-uri" });
  const names = (losses: typeof out.report.losses): string[] =>
    losses.flatMap((l) => l.attrs.map((a) => `${l.type}.${a}`));
  return {
    back: kept(back.json),
    lost: names(out.report.losses),
    dropped: names(back.report.losses),
  };
}
const survives = async (json: JSONObject): Promise<void> => {
  const { back, lost, dropped } = await through(json);
  expect(back).toEqual(kept(json));
  expect([...lost, ...dropped]).toEqual([]);
};

const ar = (words: string, attrs: Attrs = {}): JSONObject =>
  el("paragraph", { dir: "rtl", ...attrs }, text(words));

describe("EC-LSS-16 · through Word and back: what comes back is what went in", () => {
  it("mixed direction: Arabic with English in it, and a paragraph turned the other way by hand", () =>
    survives(
      doc(
        el(
          "paragraph",
          { dir: "rtl" },
          text("الإصدار 2.0 من "),
          text("React", mark("bold")),
          text(" جاهز."),
        ),
        el("paragraph", { dir: "ltr" }, text("مرحبا من اليسار")),
        el("heading", { level: 3, dir: "rtl", textAlign: "center" }, text("عنوان")),
      ),
    ));

  it("highlights keep their color, a custom one and the plain one too; so do named text colors", () =>
    survives(
      doc(
        p(
          text("yellow", mark("highlight", { color: "yellow" })),
          text("green", mark("highlight", { color: "green" })),
          text("own", mark("highlight", { color: "#abcdef" })),
          text("plain", mark("highlight")),
          text("both", mark("highlight", { color: "red" }), mark("textColor", { color: "blue" })),
          text("text", mark("textColor", { color: "purple" })),
        ),
      ),
    ));

  it("lists: numbers that start later, letters, two lists in a row, and everything an item can hold", () =>
    survives(
      doc(
        el("orderedList", { start: 4, type: "I" }, item(p(text("four")), ol([p(text("a"))]))),
        ul([p(text("one"))]),
        ul([p(text("another list"))]),
        ul(
          [
            p(text("first")),
            ul([p(text("inner"))]),
            p(text("goes on")),
            code(null, "x = 1"),
            quote(p(text("said")), ul([p(text("in the quote"))]), p(text("more"))),
            h(2, text("Heading")),
            el("table", {}, row(cell("in the item"))),
            p(text("after the table")),
          ],
          [p(text("last"))],
        ),
        el("paragraph", { indent: 1 }, text("not an item, only set in like one")),
      ),
    ));

  it("Arabic nested lists keep levels and direction", () =>
    survives(
      doc(ul([ar("أول"), ol([ar("فرعي")], [ar("فرعي ثانٍ"), ul([ar("ثالث")])])], [ar("ثانٍ")])),
    ));

  it("quotes and code blocks in a row stay apart; a list stays in its quote", () =>
    survives(
      doc(
        quote(p(text("one"))),
        quote(p(text("two")), ol([p(text("step"))]), p(text("end"))),
        code(null, "a\n\n\tb"),
        code(null, "c"),
      ),
    ));

  it("tables: cells merged both ways, header columns, colors, alignment, widths, right to left", () =>
    survives(
      doc(
        el(
          "table",
          { dir: "rtl" },
          row(
            el("tableHeader", { colspan: 2, rowspan: 2, align: "right" }, ar("أ")),
            el("tableHeader", { align: "center" }, ar("ب")),
          ),
          row(el("tableCell", {}, ar("ج"))),
          row(
            el("tableHeader", { colwidth: [120] }, ar("د")),
            el("tableCell", { rowspan: 2, background: "red-bg" }, ar("هـ")),
            cell("English", { align: "right", background: "#aabbcc" }),
          ),
          row(cell("G"), cell("H")),
        ),
        p(),
        p(text("after")),
      ),
    ));

  it("images keep caption, title, width, proportions and place; one of natural size stays that", () =>
    survives(
      doc(
        // First: under Arabic text a picture follows its direction, and Word has that written out.
        el("image", { src: PNG_1PX, alt: "" }),
        el(
          "image",
          {
            ...{ src: PNG_1PX, alt: "بديل", title: "T" },
            ...{ width: 33.333, aspectRatio: 1.5, align: "center", dir: "rtl" },
          },
          text("تعليق "),
          text("bold", mark("bold")),
        ),
      ),
    ));

  it("links keep their title; indents, justified text, colors behind text and dividers survive", () =>
    survives(
      doc(
        p(text("a", mark("link", { href: "https://e.com/?a=1&b=2", title: "Title" }))),
        el("paragraph", { indent: 2, textAlign: "justify" }, text("in")),
        el("paragraph", { backgroundColor: "blue-bg" }, text("behind")),
        el("divider", {}),
        p(text("a\u200Fب\u200Dج\u00A0d\u00ADe  f ")),
      ),
    ));
});

describe("EC-DCX-01 · properties are in the order the schema has them (Word repairs or refuses a file otherwise)", () => {
  const ORDER: Readonly<Record<string, string>> = {
    pPr: "pStyle keepNext numPr pBdr shd bidi spacing ind jc outlineLvl",
    rPr: "rStyle rFonts b bCs i iCs strike color sz szCs u shd vertAlign rtl lang",
    tblPr: "bidiVisual tblW tblInd tblBorders tblLayout",
    tcPr: "tcW gridSpan vMerge shd",
  };
  it("in paragraphs, runs, tables and cells", () => {
    const { bytes } = toDocx(
      doc(
        el(
          "paragraph",
          { dir: "rtl", textAlign: "center", indent: 1, backgroundColor: "red" },
          text(
            "كل شيء",
            ...["bold", "italic", "strike", "underline", "superscript"].map((m) => mark(m)),
            mark("highlight", { color: "red" }),
            mark("link", { href: "https://e.com/" }),
          ),
          text("code", mark("code")),
        ),
        quote(p(text("q"))),
        quote(ul([ar("بند")])),
        el(
          "table",
          { dir: "rtl" },
          row(el("tableHeader", { colspan: 2, rowspan: 2, align: "center" }, ar("أ")), cell("b")),
          row(cell("c")),
        ),
      ),
    );
    const parts = readZip(bytes).filter((f) => /document|styles/.test(f.path));
    let seen = 0;
    const visit = (e: XmlElement): void => {
      const order = ORDER[e.name]?.split(" ");
      if (order) {
        const names = elements(e).map((c) => c.name);
        expect(names, e.name).toEqual(order.filter((n) => names.includes(n)));
        seen++;
      }
      elements(e).forEach(visit);
    };
    for (const part of parts) visit(parseXml(new TextDecoder().decode(part.data)));
    expect(seen).toBeGreaterThan(20);
  });
});

describe("EC-DCX-01 · what Word cannot hold is in the report, every time", () => {
  it.each<[string, JSONObject, string]>([
    ["code language", code("ts", "1"), "codeBlock.language"],
    ["line height", el("paragraph", { lineHeight: "loose" }, text("x")), "paragraph.lineHeight"],
    ["a locked block", el("paragraph", { locked: true }, text("x")), "paragraph.locked"],
    ["who is mentioned", p(el("mention", { label: "سارة", targetId: "u1" })), "mention.*"],
    ["a date as a date", p(el("date", { value: "2026-01-02" })), "date.*"],
    ["a link inside the page", p(text("x", mark("link", { href: "#part" }))), "link.href"],
    ["font size", p(text("x", mark("fontSize", { size: "lg" }))), "fontSize.*"],
    ["a heading in a quote", quote(h(2, text("x"))), "blockquote.content"],
    ["an attribute nobody thought of", el("paragraph", { later: 1 }, text("x")), "paragraph.later"],
  ])("%s", (_name, block, loss) => {
    const { report } = toDocx(doc(block));
    expect(report.losses.flatMap((l) => l.attrs.map((a) => `${l.type}.${a}`))).toContain(loss);
  });

  it("a link that is not carried does not look like one", async () => {
    const { back } = await through(doc(p(text("words", mark("link", { href: "/page" })))));
    expect(back["content"]).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "words" }] },
    ]);
  });

  it("lists deeper than Word's nine levels keep their text, on the ninth", async () => {
    let deep: JSONObject = ul([p(text("level 11"))]);
    for (let i = 10; i >= 1; i--) deep = ul([p(text(`level ${i}`)), deep]);
    const { back, lost } = await through(doc(deep));
    expect(lost).toEqual(["bulletList.nesting"]);
    for (let i = 1; i <= 11; i++) expect(JSON.stringify(back)).toContain(`"level ${i}"`);
  });
});

describe("EC-LSS-16 · documents other programs wrote", () => {
  const W = 'xmlns:w="w" xmlns:r="r" xmlns:mc="mc"';
  const read = async (body: string, parts: Record<string, string> = {}): Promise<JSONObject> => {
    const result = await open(body, parts);
    return kept(result.json);
  };
  const open = (body: string, parts: Record<string, string> = {}): ReturnType<typeof fromDocx> =>
    fromDocx(
      writeZip([
        {
          path: "word/document.xml",
          data: utf8(`<w:document ${W}><w:body>${body}</w:body></w:document>`),
        },
        ...Object.entries(parts).map(([path, data]) => ({ path, data: utf8(data) })),
      ]),
    );
  const run = (words: string, props = ""): string =>
    `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${words}</w:t></w:r>`;
  const field = (kind: string): string => `<w:r><w:fldChar w:fldCharType="${kind}"/></w:r>`;

  it("text inside a change of direction is text", async () => {
    const json = await read(
      `<w:p><w:pPr><w:bidi/></w:pPr>${run("قبل ")}<w:dir w:val="ltr">${run("inside")}</w:dir><w:bdo w:val="rtl">${run(" بعد")}</w:bdo></w:p>`,
    );
    expect(JSON.stringify(json)).toContain("قبل inside بعد");
  });

  it("a link written as a field is a link, and a field without a result does not swallow what follows", async () => {
    const json = await read(
      `<w:p>${field("begin")}<w:r><w:instrText> HYPERLINK "https://e.com/" </w:instrText></w:r>${field("separate")}${run("site")}${field("end")}${field("begin")}<w:r><w:instrText>XE "index"</w:instrText></w:r>${field("end")}${run(" rest")}</w:p>`,
    );
    expect(json["content"]).toMatchObject([
      {
        content: [
          { text: "site", marks: [{ type: "link", attrs: { href: "https://e.com/" } }] },
          { text: " rest" },
        ],
      },
    ]);
  });

  it("lists and right-to-left text that only a style says", async () => {
    const styles = `<w:styles ${W}><w:style w:styleId="LB"><w:name w:val="List Bullet"/><w:pPr><w:numPr><w:numId w:val="7"/></w:numPr></w:pPr></w:style><w:style w:styleId="Ar"><w:name w:val="Arabic"/><w:pPr><w:bidi/></w:pPr></w:style><w:style w:styleId="S"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style></w:styles>`;
    const numbering = `<w:numbering ${W}><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;
    const json = await read(
      `<w:p><w:pPr><w:pStyle w:val="LB"/></w:pPr>${run("item")}</w:p><w:p><w:pPr><w:pStyle w:val="Ar"/></w:pPr>${run("نص")}</w:p><w:p>${run("strong", '<w:rStyle w:val="S"/>')}</w:p>`,
      { "word/styles.xml": styles, "word/numbering.xml": numbering },
    );
    expect(json["content"]).toMatchObject([
      { type: "bulletList" },
      { type: "paragraph", attrs: { dir: "rtl" } },
      { type: "paragraph", content: [{ marks: [{ type: "bold" }] }] },
    ]);
  });

  it("another number that goes on counting is the same list; one that starts again is another", async () => {
    const num = (id: string, more = ""): string =>
      `<w:num w:numId="${id}"><w:abstractNumId w:val="1"/>${more}</w:num>`;
    const numbering = `<w:numbering ${W}><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum>${num("1")}${num("2")}${num("3", '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>')}</w:numbering>`;
    const line = (id: string): string =>
      `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr></w:pPr>${run(id)}</w:p>`;
    const json = await read(line("1") + line("2") + line("3") + line("3"), {
      "word/numbering.xml": numbering,
    });
    const lists = json["content"] as { content: unknown[] }[]; // as-ok: a document of lists
    expect(lists.map((l) => l.content.length)).toEqual([2, 2]);
  });

  it("switched-off properties are off: no direction, no highlight, no shade", async () => {
    const json = await read(
      `<w:p><w:pPr><w:bidi w:val="0"/></w:pPr>${run("plain", '<w:highlight w:val="none"/><w:shd w:val="clear" w:color="auto" w:fill="auto"/>')}</w:p>`,
    );
    expect(json["content"]).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "plain" }] },
    ]);
  });

  it("text boxes, tables in tables, tracked changes and symbols are reported and their words stay", async () => {
    const { json, report } = await open(
      `<w:p>${run("a")}<w:r><mc:AlternateContent><mc:Choice><w:drawing><w:txbxContent><w:p>${run("boxed")}</w:p></w:txbxContent></w:drawing></mc:Choice></mc:AlternateContent></w:r><w:ins>${run("added")}</w:ins><w:r><w:sym w:font="Wingdings" w:char="F0FC"/></w:r></w:p>
       <w:tbl><w:tr><w:tc><w:tbl><w:tr><w:tc><w:p>${run("deep")}</w:p></w:tc></w:tr></w:tbl><w:p/></w:tc></w:tr></w:tbl>`,
    );
    const all = JSON.stringify(json);
    for (const words of ["boxed", "added", "deep"]) expect(all).toContain(words);
    expect(report.losses.map((l) => l.type)).toEqual(
      expect.arrayContaining(["nestedTable", "symbol", "textBox", "trackedChange"]),
    );
  });
});

describe("EC-LSS-16 · any document within the profile (random)", () => {
  const words = fc.constantFrom("note", "سطر", "React 19", "الإصدار 2", "a  b", "😀", "x\u00A0y");
  const styled = fc
    .tuple(
      words,
      fc.uniqueArray(
        fc.constantFrom<never>(
          mark("bold"),
          mark("italic"),
          mark("underline"),
          mark("highlight", { color: "green" }),
          mark("highlight"),
          mark("link", { href: "https://e.com/" }),
        ),
        { maxLength: 3, selector: (m: { readonly type: string }) => m.type },
      ),
    )
    .map(([w, marks]) => text(w, ...marks));
  const para = fc
    .record({
      content: fc.array(styled, { minLength: 1, maxLength: 3 }),
      textAlign: fc.constantFrom(undefined, "center", "end", "justify"),
      indent: fc.constantFrom(undefined, 1, 3),
      dir: fc.constantFrom("rtl", "ltr"),
    })
    .map(({ content, ...attrs }) =>
      el("paragraph", Object.fromEntries(Object.entries(attrs).filter(([, v]) => v)), ...content),
    );
  /** Text in an item or a cell: where a paragraph is set in is the list's business there. */
  const inner = fc
    .tuple(fc.array(styled, { minLength: 1, maxLength: 2 }), fc.constantFrom("rtl", "ltr"))
    .map(([content, dir]) => el("paragraph", { dir }, ...content));
  const { list } = fc.letrec<{ list: JSONObject; entry: JSONObject }>((tie) => ({
    entry: fc
      .tuple(
        inner,
        fc.array(fc.oneof({ depthSize: "small" }, inner, tie("list")), { maxLength: 2 }),
      )
      .map(([lead, rest]) => item(lead, ...rest)),
    list: fc
      .tuple(
        fc.constantFrom("bulletList", "orderedList"),
        fc.array(tie("entry"), { minLength: 1, maxLength: 3 }),
        fc.integer({ min: 1, max: 9 }),
      )
      .map(([type, items, start]) => el(type, type === "orderedList" ? { start } : {}, ...items)),
  }));
  const block = fc.oneof(
    para,
    list,
    fc.array(inner, { minLength: 1, maxLength: 2 }).map((ps) => quote(...ps)),
    fc.constantFrom("a = 1", "a\n\nb").map((src) => code(null, src)),
    fc
      .tuple(inner, inner, inner)
      .map(([a, b, c]) =>
        el(
          "table",
          {},
          row(el("tableCell", { rowspan: 2 }, a), el("tableCell", {}, b)),
          row(el("tableCell", {}, c)),
        ),
      ),
  );

  it("comes back the same, with nothing to report", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(block, { minLength: 1, maxLength: 6 }), async (blocks) => {
        // A direction that says what the letters say anyway is not kept by Word as a choice of its own.
        const { back, lost, dropped } = await through(doc(...blocks));
        expect(explicit(back)).toEqual(explicit(kept(doc(...blocks))));
        expect([...lost, ...dropped]).toEqual([]);
      }),
      { numRuns: RUNS },
    );
  }, 60_000);

  /** `dir` written out on every paragraph: absent means left to right here. */
  function explicit(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(explicit);
    if (typeof value !== "object" || value === null) return value;
    const n = value as { type?: string; attrs?: Attrs; content?: unknown }; // as-ok: document JSON
    return {
      ...n,
      ...(n.type === "paragraph" ? { attrs: { dir: "ltr", ...n.attrs } } : {}),
      ...(n.content ? { content: explicit(n.content) } : {}),
    };
  }
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  countGraphemes,
  countWords,
  createEditor,
  type JSONObject,
  type MuharrirEditor,
} from "../src/index.ts";

const T = build.text;
const open: MuharrirEditor[] = [];
function mk(blocks: JSONObject[], limits?: { maxCharacters: number }): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: "blocks",
    content: build.doc(...blocks),
    ...(limits ? { limits } : {}),
  });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
const FAMILY = "👨‍👩‍👧"; // one grapheme, 8 UTF-16 units

describe("EC-LIM-01 · character limit counts grapheme clusters; pasted text is cut to fit", () => {
  it("countGraphemes: ZWJ family, flags, skin tones and combining marks are single characters", () => {
    expect(countGraphemes(`${FAMILY}🇸🇦👍🏽é`)).toBe(4);
    expect(countGraphemes("é")).toBe(1);
    expect(countGraphemes("")).toBe(0);
  });

  it("typing stops at the limit measured in graphemes (five families fit a limit of 5)", () => {
    const e = mk([build.p()], { maxCharacters: 5 });
    e.selection.set(1);
    for (let i = 0; i < 7; i++) e.tiptap.commands.insertContent(FAMILY);
    expect(e.stats().characters).toBe(5);
    expect(e.getText()).toBe(FAMILY.repeat(5));
  });

  it("a paste that would exceed the limit is truncated at a grapheme boundary, reported once, and undoes in one step", () => {
    const e = mk([build.p(T("abc"))], { maxCharacters: 8 });
    const notices: string[] = [];
    e.on("notice", (n) => notices.push(n.code));
    e.selection.set(4);
    const html = `<p>${FAMILY.repeat(6)}</p>`;
    e.clipboard.paste({ html, text: FAMILY.repeat(6) });
    expect(e.stats().characters).toBe(8); // 3 + 5 that fit
    expect(e.getText()).toBe(`abc${FAMILY.repeat(5)}`);
    expect(notices).toEqual(["limit.pasteTruncated"]);
    e.commands.undo();
    expect(e.getText()).toBe("abc");
  });
});

describe("EC-LIM-02 · word counts for Arabic, CJK and Thai", () => {
  const cases: [string, string, number][] = [
    ["Arabic", "مرحبا بالعالم الجميل", 3],
    ["English", "one two  three\nfour", 4],
    ["Japanese", "今日は天気がいいです", 4],
    ["Thai", "สวัสดีครับ ยินดีต้อนรับ", 3],
    ["empty", "   ", 0],
  ];
  for (const [name, text, min] of cases) {
    it(`${name}: segmenter-based count`, () => {
      const n = countWords(text);
      if (name === "Arabic" || name === "English" || name === "empty") expect(n).toBe(min);
      else expect(n).toBeGreaterThanOrEqual(min - 1); // dictionary segmentation varies slightly by ICU version
      if (name === "Japanese" || name === "Thai") expect(n).toBeGreaterThan(1); // never "the whole sentence is one word"
    });
  }
});

describe("EC-LIM-04 · what the counters include", () => {
  const doc = [
    build.p(T("Hello world")),
    build.node("codeBlock", {}, T("const x = 1")),
    build.node("mathBlock", { latex: "e^{i\\pi}" }),
    build.p(
      T("see "),
      build.node("mention", { kind: "user", targetId: "u1", label: "Sara" }),
      T(" and "),
      T("inline", build.mark("code")),
    ),
  ];
  it("defaults: prose, code and mentions are counted; formulas are not", () => {
    const e = mk(doc);
    const s = e.stats();
    expect(s.blocks).toBe(3);
    expect(s.words).toBeGreaterThanOrEqual(9); // Hello world + const x = 1 (x is a word) + see Sara and inline
    expect(e.stats({ exclude: ["code"] }).words).toBeLessThan(s.words);
  });
  it("exclude/include options change exactly what they name", () => {
    const e = mk(doc);
    const all = e.stats();
    expect(e.stats({ exclude: ["mentions"] }).characters).toBeLessThan(all.characters);
    expect(e.stats({ include: ["math"] }).characters).toBeGreaterThan(all.characters);
    const noCode = e.stats({ exclude: ["code"] });
    expect(noCode.blocks).toBe(2); // the code block (and the inline-code-only text) no longer count as text
  });
});

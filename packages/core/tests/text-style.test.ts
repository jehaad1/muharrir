// @vitest-environment jsdom
import { caretIn, selectText } from "@muharrir/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  type JSONObject,
  type MuharrirEditor,
  type PasteSettings,
} from "../src/index.ts";

const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
function mk(
  preset: "document" | "blocks" | "chat" = "document",
  paste?: PasteSettings,
  options: Record<string, unknown> = {},
): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset,
    content: build.doc(build.p(build.text("hello world"))),
    ...(paste ? { paste } : {}),
    ...options,
  });
  e.mount(el);
  open.push(e);
  return e;
}
const marksOf = (e: MuharrirEditor): { text: string; marks: string[] }[] => {
  const out: { text: string; marks: string[] }[] = [];
  e.tiptap.state.doc.descendants((n) => {
    if (n.isText)
      out.push({
        text: n.text ?? "",
        marks: n.marks.map((m) => `${m.type.name}:${JSON.stringify(m.attrs)}`),
      });
  });
  return out;
};
/** Marks of the character run that contains `needle` (pasted runs may merge with the text around them). */
const marksAt = (e: MuharrirEditor, needle: string): string[] =>
  marksOf(e).find((x) => x.text.includes(needle))?.marks ?? [];
const pasteHtml = (e: MuharrirEditor, html: string): void =>
  void e.clipboard.paste({ html, text: html.replace(/<[^>]+>/g, "") }, { literal: false });

describe("M-07 · M-09 · M-10 text color, font family and font size marks", () => {
  it("commands set and unset each mark; the toolbar state reports the value", () => {
    const e = mk();
    selectText(e, "hello");
    expect(e.commands.setTextColor({ color: "red" })).toBe(true);
    expect(e.commands.setFontSize({ size: "lg" })).toBe(true);
    expect(e.commands.setFontFamily({ family: "serif" })).toBe(true);
    expect(e.activeState().textStyle).toEqual({ color: "red", size: "lg", family: "serif" });
    expect(e.getHTML()).toContain('<span data-color="red">');
    expect(e.getHTML()).toContain('data-size="lg"');
    expect(e.getHTML()).toContain('data-font="serif"');
    expect(e.commands.setTextColor({ color: "#12ab34" })).toBe(true); // replaces, never stacks
    expect(marksOf(e)[0]?.marks.filter((m) => m.startsWith("textColor"))).toHaveLength(1);
    expect(e.getHTML()).toContain('style="color:#12ab34"');
    e.commands.unsetTextColor();
    e.commands.unsetFontSize();
    e.commands.unsetFontFamily();
    expect(e.activeState().textStyle).toEqual({ color: null, size: null, family: null });
    e.commands.undo();
    expect(e.activeState().textStyle.family).toBe("serif");
  });

  it("invalid values are refused by the commands and dropped when content is loaded", () => {
    const e = mk();
    selectText(e, "hello");
    expect(e.commands.setTextColor({ color: "javascript:alert(1)" })).toBe(false);
    expect(e.commands.setTextColor({ color: "red-bg" })).toBe(false); // background tokens are for highlights
    expect(e.commands.setFontSize({ size: "9999px" })).toBe(false);
    expect(e.commands.setFontSize({ size: "7px" })).toBe(false);
    expect(e.commands.setFontFamily({ family: "comic sans" })).toBe(false);
    const doc: JSONObject = build.doc(
      build.p(
        build.text("a", { type: "textColor", attrs: { color: "expression(1)" } }),
        build.text("b", { type: "fontSize", attrs: { size: "90px" } }),
        build.text("c", { type: "fontFamily", attrs: { family: "serif" } }),
        build.text("d", { type: "fontSize", attrs: { size: "1000px" } }),
      ),
    );
    const loaded = createContentEngine({ preset: "document" }).load(doc).json;
    const text = JSON.stringify(loaded);
    expect(text).not.toContain("expression");
    expect(text).not.toContain("1000px");
    expect(text).toContain('"size":"90px"');
    expect(text).toContain('"family":"serif"');
  });

  it("options: custom size range and host font families", () => {
    const e = mk("document", undefined, {
      features: { fontSize: { min: 10, max: 40 }, fontFamily: { families: ["sans", "brand"] } },
    });
    selectText(e, "hello");
    expect(e.commands.setFontSize({ size: "60px" })).toBe(false);
    expect(e.commands.setFontSize({ size: "24px" })).toBe(true);
    expect(e.commands.setFontFamily({ family: "brand" })).toBe(true);
    expect(e.commands.setFontFamily({ family: "serif" })).toBe(false); // not allowed here
    expect(e.getHTML()).toContain('data-font="brand"');
  });

  it("presets: document has all three, blocks and article only color, chat none; each is switchable", () => {
    const has = (preset: string, f: string): boolean =>
      createContentEngine({ preset: preset as never }).compiled.features.has(f);
    expect(["textColor", "fontSize", "fontFamily"].every((f) => has("document", f))).toBe(true);
    expect(has("blocks", "textColor") && !has("blocks", "fontSize")).toBe(true);
    expect(has("article", "textColor")).toBe(true);
    expect(has("chat", "textColor")).toBe(false);
    const off = mk("document", undefined, { features: { textColor: false } });
    selectText(off, "hello");
    expect(off.features.has("textColor")).toBe(false);
  });

  it("HTML and JSON round trip exactly; Markdown reports the loss", () => {
    const e = mk();
    selectText(e, "hello");
    e.commands.setTextColor({ color: "blue" });
    e.commands.setFontSize({ size: "18px" });
    const json = e.getJSON();
    const back = createContentEngine({ preset: "document" });
    expect(JSON.stringify(back.canonical(back.load(json).json))).toBe(
      JSON.stringify(back.canonical(json)),
    );
    const html = e.getHTML();
    expect(back.canonical(back.load(html, "html").json)).toEqual(back.canonical(json));
    const losses = JSON.stringify(e.getMarkdown().report);
    expect(losses).toContain("textColor");
    expect(losses).toContain("fontSize");
  });

  it("EC-MRK-06 pasted colors: neutral dropped, others mapped to the nearest token (or kept as hex)", () => {
    const html =
      '<p><span style="color:#000000">black</span> <span style="color:#d93025">red</span> ' +
      '<span style="color:#fbbc04">yellow</span> <span style="color:#1a73e8">blue</span> ' +
      '<span style="color:#ffffff;background-color:#fff2cc">on cream</span></p>';
    const e = mk();
    caretIn(e, "hello world");
    pasteHtml(e, html);
    const m = marksOf(e);
    const of = (t: string): string[] => m.find((x) => x.text.includes(t))?.marks ?? [];
    expect(of("black")).toEqual([]);
    expect(of("red")).toEqual(['textColor:{"color":"red"}']);
    expect(of("yellow")).toEqual(['textColor:{"color":"yellow"}']);
    expect(of("blue")).toEqual(['textColor:{"color":"blue"}']);
    expect(of("on cream").some((x) => x.startsWith("highlight"))).toBe(true);
    const keep = mk("document", { colors: "keep" });
    caretIn(keep, "hello world");
    pasteHtml(keep, '<p><span style="color:rgb(217,48,37)">red</span></p>');
    expect(marksAt(keep, "red")).toEqual(['textColor:{"color":"#d93025"}']);
    const drop = mk("document", { colors: "drop" });
    caretIn(drop, "hello world");
    pasteHtml(drop, '<p><span style="color:#d93025">red</span></p>');
    expect(marksAt(drop, "red")).toEqual([]);
  });

  it("EC-MRK-07 pasted sizes and families: body size and sans are the default; others map to tokens", () => {
    const html =
      '<p><span style="font-size:11pt;font-family:Calibri">body</span> ' +
      '<span style="font-size:24pt">big</span> <span style="font-size:8pt">tiny</span> ' +
      '<span style="font-family:Georgia,serif">book</span> ' +
      '<span style="font-family:Consolas">mono</span></p>';
    const e = mk();
    caretIn(e, "hello world");
    pasteHtml(e, html);
    const of = (t: string): string[] => marksAt(e, t);
    expect(of("body")).toEqual([]);
    expect(of("big")).toEqual(['fontSize:{"size":"2xl"}']);
    expect(of("tiny")).toEqual(['fontSize:{"size":"xs"}']);
    expect(of("book")).toEqual(['fontFamily:{"family":"serif"}']);
    expect(of("mono")).toEqual(["code:{}"]);
    const drop = mk("document", { fonts: "drop" });
    caretIn(drop, "hello world");
    pasteHtml(drop, '<p><span style="font-size:24pt;font-family:Georgia">x</span></p>');
    expect(marksAt(drop, "x")).toEqual([]);
    const keep = mk("document", { fonts: "keep" });
    caretIn(keep, "hello world");
    pasteHtml(keep, '<p><span style="font-size:20px">px</span></p>');
    expect(marksAt(keep, "px")).toEqual(['fontSize:{"size":"20px"}']);
  });

  it("editors without the features ignore pasted colors and sizes (nothing leaks into the schema)", () => {
    const e = mk("chat");
    caretIn(e, "hello world");
    pasteHtml(e, '<p><span style="color:#d93025;font-size:24pt">plain</span></p>');
    expect(marksAt(e, "plain")).toEqual([]);
    expect(e.getHTML()).not.toContain("data-color");
  });
});

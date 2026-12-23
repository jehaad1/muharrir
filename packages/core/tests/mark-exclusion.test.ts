import { describe, expect, it } from "vitest";
import { createContentEngine, createEditor, type JSONObject } from "../src/index.ts";

const text = (t: string, ...marks: string[]): JSONObject => ({
  type: "text",
  text: t,
  marks: marks.map((type) => ({ type })),
});
const doc = (...inline: JSONObject[]): JSONObject => ({
  type: "doc",
  content: [{ type: "paragraph", content: inline }],
});

describe("EC-MRK-03 · mark exclusivity is repaired at load, never fatal", () => {
  const engine = createContentEngine({ preset: "document" });
  const marksOf = (json: unknown): string[][] =>
    (
      (json as { content: { content: { marks?: { type: string }[] }[] }[] }).content[0]?.content ??
      []
    ).map((n) => (n.marks ?? []).map((m) => m.type));

  it("bold + code keeps the code mark (it excludes every other mark) and reports it; the document survives", () => {
    const r = engine.load(doc(text("before "), text("x", "bold", "code"), text(" after")));
    expect(r.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(marksOf(r.json)).toEqual([[], ["code"], []]);
    expect(r.issues.some((i) => i.code === "mark-excluded")).toBe(true);
    expect(JSON.stringify(r.json)).toContain("before ");
  });

  it("the order of the marks does not matter", () => {
    expect(marksOf(engine.load(doc(text("x", "code", "bold"))).json)).toEqual([["code"]]);
  });

  it("subscript and superscript exclude each other (the later one wins); comment marks may stack", () => {
    expect(marksOf(engine.load(doc(text("x", "subscript", "superscript"))).json)).toEqual([
      ["superscript"],
    ]);
    expect(marksOf(engine.load(doc(text("y", "bold", "italic"))).json)).toEqual([
      ["bold", "italic"],
    ]);
  });

  it("Markdown with bold-wrapped inline code loads the whole document instead of failing validation", () => {
    const r = engine.load(
      "# Title\n\nSome **`bold code`** and *`italic code`* here.\n\n- item\n",
      "markdown",
    );
    expect(r.issues.filter((i) => i.severity === "error")).toEqual([]);
    const flat = JSON.stringify(r.json);
    expect(flat).toContain("Title");
    expect(flat).toContain("bold code");
    expect(flat).toContain("item");
  });

  it("an editor created from such content is intact and round-trips", () => {
    const editor = createEditor({
      preset: "document",
      content: doc(text("a", "bold", "code"), text(" b")),
    });
    expect(editor.getText()).toBe("a b");
    const again = engine.load(editor.getJSON());
    expect(again.issues.filter((i) => i.severity === "error")).toEqual([]);
  });
});

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createContentEngine, type JSONObject } from "../src/index.ts";

const engine = createContentEngine({ preset: "blocks" });
const doc = (text: string): JSONObject => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text, marks: [{ type: "code" }] }] }],
});
const textOf = (json: JSONObject): string => {
  const first = (json["content"] as JSONObject[] | undefined)?.[0];
  const run = (first?.["content"] as JSONObject[] | undefined)?.map((n) => String(n["text"] ?? ""));
  return (run ?? []).join("");
};
const through = (text: string): { md: string; back: string; code: boolean } => {
  const md = engine.toMarkdown(doc(text)).output;
  const back = engine.load(md, "markdown").json;
  const first = (
    (back["content"] as JSONObject[])[0]?.["content"] as JSONObject[] | undefined
  )?.[0];
  return { md, back: textOf(back), code: JSON.stringify(first?.["marks"] ?? []).includes("code") };
};

describe("EC-LSS-31 · inline code keeps its edge spaces through Markdown", () => {
  it.each([" a ", "a ", " a", "  a  ", "  ", " ", "`x`", "a`b", "` a", "x"])(
    "round-trips %j",
    (text) => {
      const r = through(text);
      expect(r.back).toBe(text);
      expect(r.code).toBe(true);
      expect(r.md).not.toContain("\u0000");
    },
  );

  it("pads like CommonMark so another reader agrees (one space stripped from each side)", () => {
    expect(engine.toMarkdown(doc(" a ")).output.trim()).toBe("`  a  `");
    expect(engine.toMarkdown(doc("  ")).output.trim()).toBe("`  `");
    expect(engine.toMarkdown(doc("x")).output.trim()).toBe("`x`");
  });

  it("property: any printable text in a code mark round-trips (spaces, backticks, tabs aside)", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z` ]{1,12}$/), (text) => {
        fc.pre(text.trim() !== "" || text.length > 0);
        const r = through(text);
        expect(r.back).toBe(text);
      }),
      { numRuns: 200 },
    );
  });
});

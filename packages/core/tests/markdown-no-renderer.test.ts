import { Mark, Node } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { createContentEngine, defineFeature, defineNestedEditorBlock } from "../src/index.ts";

const node = (name: string, config: object) => Node.create({ name, group: "block", ...config });
const html = (tag: string) => ({
  parseHTML: () => [{ tag }],
  renderHTML: () => [tag, 0] as [string, number],
});

/** A container, a text block and an atom, none of which says how it looks in Markdown. */
const recipe = defineFeature({
  id: "recipe",
  group: "structure",
  nodes: ["recipe", "recipeStep", "recipeTimer"],
  extensions: () => [
    node("recipe", { content: "block+", ...html("x-recipe") }),
    node("recipeStep", { content: "inline*", ...html("x-step") }),
    node("recipeTimer", {
      atom: true,
      addAttributes: () => ({ minutes: { default: 0 } }),
      parseHTML: () => [{ tag: "x-timer" }],
      renderHTML: () => ["x-timer"],
    }),
  ],
});
/** An inline atom that describes itself, and a mark: neither has a renderer. */
const inline = defineFeature({
  id: "ingredient",
  group: "inline",
  nodes: ["ingredient"],
  marks: ["spicy"],
  extensions: () => [
    Node.create({
      name: "ingredient",
      group: "inline",
      inline: true,
      atom: true,
      addAttributes: () => ({ name: { default: "" } }),
      extendNodeSchema: (ext: { name: string }) =>
        ext.name === "ingredient"
          ? { muharrirText: (n: { attrs: Record<string, unknown> }) => String(n.attrs["name"]) }
          : {},
      parseHTML: () => [{ tag: "x-ingredient" }],
      renderHTML: () => ["x-ingredient"],
    }),
    Mark.create({ name: "spicy", ...html("x-spicy") }),
  ],
});
const engine = createContentEngine({ preset: "blocks", extend: [recipe, inline] });
const text = (t: string, marks?: string[]) => ({
  type: "text",
  text: t,
  ...(marks ? { marks: marks.map((type) => ({ type })) } : {}),
});
const p = (...content: object[]) => ({ type: "paragraph", content });
const load = (...content: object[]) => engine.load({ type: "doc", content } as never).json;

describe("EC-LSS-02 · a node without a Markdown renderer keeps its text and is reported", () => {
  it("a text block becomes a paragraph of its own", () => {
    const out = engine.toMarkdown(
      load(
        p(text("Before")),
        { type: "recipeStep", content: [text("Mix "), text("well", ["bold"])] },
        p(text("After")),
      ),
    );
    expect(out.output).toBe("Before\n\nMix **well**\n\nAfter");
    expect(out.report.losses).toEqual([
      { kind: "node", type: "recipeStep", attrs: ["*"], count: 1 },
    ]);
  });

  it("a container keeps every block inside it, at any depth", () => {
    const step = (t: string) => ({ type: "recipeStep", content: [text(t)] });
    const out = engine.toMarkdown(
      load({
        type: "recipe",
        content: [
          p(text("One")),
          step("Two"),
          { type: "recipe", content: [step("Three"), p(text("Four"))] },
        ],
      }),
    );
    expect(out.output).toBe("One\n\nTwo\n\nThree\n\nFour");
    expect(out.report.losses).toEqual([
      { kind: "node", type: "recipe", attrs: ["*"], count: 2 },
      { kind: "node", type: "recipeStep", attrs: ["*"], count: 2 },
    ]);
  });

  it("works inside lists and quotes", () => {
    const out = engine.toMarkdown(
      load({
        type: "blockquote",
        content: [p(text("Said")), { type: "recipeStep", content: [text("Stir")] }],
      }),
    );
    expect(out.output).toBe("> Said\n>\n> Stir");
  });

  it("an atom with no text is reported; one that describes itself keeps its words", () => {
    const out = engine.toMarkdown(
      load(p(text("Add "), { type: "ingredient", attrs: { name: "salt" } }, text(" now")), {
        type: "recipeTimer",
        attrs: { minutes: 5 },
      }),
    );
    expect(out.output.trimEnd()).toBe("Add salt now");
    expect(out.report.losses).toEqual([
      { kind: "node", type: "ingredient", attrs: ["*"], count: 1 },
      { kind: "node", type: "recipeTimer", attrs: ["*"], count: 1 },
    ]);
  });

  it("a mark without a renderer is reported and its text stays", () => {
    const out = engine.toMarkdown(load(p(text("very "), text("hot", ["spicy"]))));
    expect(out.output).toBe("very hot");
    expect(out.report.losses).toEqual([{ kind: "mark", type: "spicy", attrs: ["*"], count: 1 }]);
  });

  it("`report` says the same without the output, and strict refuses", () => {
    const json = load({ type: "recipeStep", content: [text("Mix")] });
    expect(engine.report(json, "markdown")).toEqual(engine.toMarkdown(json).report);
    expect(() => engine.toMarkdown(json, { strict: true })).toThrow(/would lose data/);
    expect(engine.report(json, "html").losses).toEqual([]);
  });

  it("a node of a feature this engine does not have keeps its text too", () => {
    const plain = createContentEngine({ preset: "blocks" });
    const json = {
      type: "doc",
      content: [{ type: "elsewhere", content: [text("Kept")] }],
    } as never;
    expect(plain.toMarkdown(json).output).toBe("Kept");
    expect(plain.toMarkdown(json).report.losses).toEqual([
      { kind: "node", type: "elsewhere", attrs: ["*"], count: 1 },
    ]);
  });

  it("the built-in parts of a table, a list and a toggle are not losses", () => {
    const { json } = engine.load(
      "| a | b |\n| --- | --- |\n| 1 | 2 |\n\n- [ ] do\n- [x] did",
      "markdown",
    );
    expect(engine.toMarkdown(json).report.losses).toEqual([]);
  });

  it("the sidecar restores the block exactly, also after an edit elsewhere", () => {
    const json = load(p(text("First words here")), {
      type: "recipeStep",
      content: [text("Mix it well")],
    });
    const { output } = engine.toMarkdown(json, { sidecar: true });
    const exact = engine.load(output, "markdown");
    expect(exact.sidecar?.mode).toBe("exact");
    expect(engine.hash(exact.json)).toBe(engine.hash(json));
    const edited = engine.load(output.replace("First words here", "First words there"), "markdown");
    expect(edited.sidecar?.mode).toBe("reconciled");
    expect((edited.json["content"] as object[])[1]).toEqual((json["content"] as object[])[1]);
  });
});

describe("EC-LSS-02 · a nested editor block keeps all of its text", () => {
  const note = defineNestedEditorBlock({
    id: "sideNote",
    storage: { kind: "attr" },
    editor: { preset: "comment" },
  });
  const nested = createContentEngine({ preset: "blocks", extend: [note] });

  it("exports long content whole, in its own paragraphs, and reports the document and its name", () => {
    const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(" ");
    const { json } = nested.load({
      type: "doc",
      content: [
        {
          type: "sideNote",
          attrs: {
            label: "Aside",
            doc: { type: "doc", content: [p(text(long)), p(text("The end"))] },
          },
        },
      ],
    } as never);
    const { output, report } = nested.toMarkdown(json);
    expect(output).toContain("word199");
    expect(output).toContain("The end");
    expect(report.losses).toEqual([
      { kind: "node", type: "sideNote", attrs: ["doc", "label"], count: 1 },
    ]);
  });
});

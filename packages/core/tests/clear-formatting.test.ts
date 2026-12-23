import { describe, expect, it } from "vitest";
import { build, createEditor, type MuharrirEditor } from "../src/index.ts";

const link = { type: "link", attrs: { href: "https://example.com", title: null } };

function make(content: unknown): MuharrirEditor {
  return createEditor({ preset: "blocks", content: content as never });
}
interface Node {
  readonly attrs?: Readonly<Record<string, unknown>>;
  readonly marks?: readonly { readonly type: string }[];
  readonly content?: readonly Node[];
}
// as-ok: the serialized document, read for assertions only
const json = (e: MuharrirEditor): Node => e.getJSON() as unknown as Node;
const marksOf = (e: MuharrirEditor, ix = 0): string[] => {
  const first = json(e).content?.[ix]?.content ?? [];
  return first.flatMap((n) => (n.marks ?? []).map((m) => m.type)).sort();
};

describe("EC-MRK-04 · clear formatting", () => {
  it("removes marks of the selection but keeps links, one undo step", () => {
    const e = make(
      build.doc(
        build.p(
          build.text("Hello", { type: "bold" }, { type: "italic" }, link),
          build.text(" world", { type: "highlight", attrs: { color: "yellow" } }),
        ),
      ),
    );
    e.commands.selectAll();
    expect(e.commands.clearFormatting()).toBe(true);
    expect(marksOf(e)).toEqual(["link"]);
    e.commands.undo();
    expect(marksOf(e)).toEqual(["bold", "highlight", "italic", "link"]);
    e.destroy();
  });

  it("removes links when asked", () => {
    const e = make(build.doc(build.p(build.text("Hi", link))));
    e.commands.selectAll();
    e.commands.clearFormatting({ links: true });
    expect(marksOf(e)).toEqual([]);
    e.destroy();
  });

  it("block attributes are reset only with blocks:true", () => {
    const doc = build.doc({
      type: "paragraph",
      attrs: { textAlign: "center", textColor: "red", indent: 2 },
      content: [build.text("x", { type: "bold" })],
    });
    const e = make(doc);
    e.commands.selectAll();
    e.commands.clearFormatting();
    expect(json(e).content?.[0]?.attrs?.["textAlign"]).toBe("center");
    e.commands.clearFormatting({ blocks: true });
    const attrs = json(e).content?.[0]?.attrs ?? {};
    expect(attrs["textAlign"] ?? null).toBeNull();
    expect(attrs["textColor"] ?? null).toBeNull();
    expect(attrs["indent"] ?? 0).toBe(0);
    e.destroy();
  });

  it("returns false when there is nothing to clear", () => {
    const e = make(build.doc(build.p(build.text("plain"))));
    e.commands.selectAll();
    expect(e.commands.clearFormatting({ blocks: true })).toBe(false);
    e.destroy();
  });

  it("a caret clears the stored marks", () => {
    const e = make(build.doc(build.p(build.text("ab", { type: "bold" }))));
    e.tiptap.commands.setTextSelection(3);
    e.commands.clearFormatting();
    e.commands.insertText("c");
    expect(marksOf(e)).toEqual(["bold"]); // "ab" stays bold, "c" is plain
    const runs = json(e).content?.[0]?.content ?? [];
    expect(runs[1]?.marks ?? []).toEqual([]);
    e.destroy();
  });

  it("works on a block selection (the block menu path)", () => {
    const doc = build.doc({
      type: "paragraph",
      attrs: { textColor: "red" },
      content: [build.text("x", { type: "bold" })],
    });
    const e = make(doc);
    const id = e.blocks.list({ depth: 0 })[0]?.id;
    expect(id).toBeDefined();
    if (!id) return;
    e.blocks.select(id);
    expect(e.commands.clearFormatting({ blocks: true })).toBe(true);
    expect(marksOf(e)).toEqual([]);
    expect(json(e).content?.[0]?.attrs?.["textColor"] ?? null).toBeNull();
    e.destroy();
  });
});

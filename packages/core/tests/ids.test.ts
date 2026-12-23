import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createEditor } from "../src/index.ts";
import { seededRng } from "../src/internal/env.ts";

const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const blocks = (n: number) => ({
  type: "doc",
  content: Array.from({ length: n }, (_, i) => para(`block ${i}`)),
});
const idsOf = (ed: ReturnType<typeof createEditor>): string[] =>
  (ed.getJSON({ compact: false })["content"] as Array<{ attrs: { id: string } }>).map(
    (n) => n.attrs.id,
  );

describe("block ids", () => {
  it("10k blocks load with unique ids well under the budget", () => {
    const t0 = performance.now();
    const ed = createEditor({ content: blocks(10_000), rng: seededRng(7) });
    const ms = performance.now() - t0;
    const ids = idsOf(ed);
    expect(new Set(ids).size).toBe(10_000);
    // Ceilings here only catch complexity regressions (the quadratic UniqueID took 72 s); strict budgets run in the perf project.
    expect(ms).toBeLessThan(8000);
    ed.destroy();
  });

  it("typing in a 10k-block document does not rescan the document", () => {
    const ed = createEditor({ content: blocks(10_000), rng: seededRng(9) });
    ed.selection.set(5, 5);
    const t0 = performance.now();
    for (let i = 0; i < 50; i++) ed.tiptap.commands.insertContentAt(5, { type: "text", text: "x" });
    const perEdit = (performance.now() - t0) / 50;
    expect(perEdit).toBeLessThan(120);
    ed.destroy();
  });

  it("paste of duplicate ids repairs them (EC: duplicate id on paste)", () => {
    const ed = createEditor({ content: { type: "doc", content: [para("a")] } });
    const [first] = idsOf(ed);
    ed.tiptap.commands.insertContentAt(ed.tiptap.state.doc.content.size, {
      type: "paragraph",
      attrs: { id: first },
      content: [{ type: "text", text: "dup" }],
    });
    const ids = idsOf(ed);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    expect(ids[0]).toBe(first);
    ed.destroy();
  });

  it("ids are stable across no-op edits and survive undo/redo of splits", () => {
    const ed = createEditor({ content: { type: "doc", content: [para("abcd")] } });
    const [orig] = idsOf(ed);
    ed.selection.set(3, 3);
    ed.tiptap.commands.splitBlock();
    const afterSplit = idsOf(ed);
    ed.commands.undo();
    expect(idsOf(ed)).toEqual([orig]);
    ed.commands.redo();
    expect(idsOf(ed)).toEqual(afterSplit);
    ed.destroy();
  });

  it("property: ids stay unique and non-null across random structural edits", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom("split", "undo", "redo", "insert", "remove", "dup"), {
          minLength: 1,
          maxLength: 25,
        }),
        (ops) => {
          const ed = createEditor({ content: blocks(4), rng: seededRng(3) });
          for (const op of ops) {
            const list = ed.blocks.list();
            const pick = list[Math.floor(list.length / 2)];
            if (op === "split") {
              ed.selection.set(3, 3);
              ed.tiptap.commands.splitBlock();
            } else if (op === "undo") ed.commands.undo();
            else if (op === "redo") ed.commands.redo();
            else if (op === "insert" && pick)
              ed.blocks.insert({ type: "paragraph", text: "n" }, { after: pick.id });
            else if (op === "remove" && pick && list.length > 1) ed.blocks.remove(pick.id);
            else if (op === "dup" && pick) ed.blocks.duplicate(pick.id);
          }
          const all: string[] = [];
          ed.tiptap.state.doc.descendants((n) => {
            if (n.type.spec.attrs && "id" in n.type.spec.attrs) all.push(String(n.attrs["id"]));
            return true;
          });
          ed.destroy();
          return all.every((i) => /^[0-9A-Za-z]{12}$/.test(i)) && new Set(all).size === all.length;
        },
      ),
      { numRuns: 60 },
    );
  });
});

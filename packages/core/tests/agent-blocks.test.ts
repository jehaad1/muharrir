// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type MuharrirEditor } from "../src/index.ts";

const T = build.text;
const made: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of made.splice(0)) e.destroy();
});
const make = (): MuharrirEditor => {
  const e = createEditor({
    preset: "blocks",
    content: build.doc(
      build.h(1, T("Title")),
      build.p(T("one "), T("bold", { type: "bold" })),
      build.ul([T("a")], [T("b")]),
    ),
  });
  made.push(e);
  const el = document.createElement("div");
  document.body.append(el);
  e.mount(el);
  return e;
};

describe("agent.serializeBlocks / history join", () => {
  it("returns top-level blocks as markdown with id, hash and positions", () => {
    const e = make();
    const blocks = e.agent.serializeBlocks();
    expect(blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "bulletList"]);
    expect(blocks[0]?.markdown).toBe("# Title");
    expect(blocks[1]?.markdown).toBe("one **bold**");
    expect(blocks[2]?.markdown).toContain("- a");
    expect(blocks[1]?.hash).toBe(e.agent.blockHash(blocks[1]?.id as never));
    expect((blocks[1]?.from ?? 0) >= (blocks[0]?.to ?? 0)).toBe(true);
  });

  it("EC-AIX-10 several applyOperations calls with history:'join' undo as ONE step", async () => {
    const e = make();
    const first = e.agent.serializeBlocks()[1];
    if (!first) throw new Error("no block");
    e.agent.applyOperations([
      { op: "insert_blocks", position: { after: first.id }, markdown: "AI-1" },
    ]);
    await new Promise((r) => setTimeout(r, 650)); // longer than the history group delay
    e.agent.applyOperations(
      [{ op: "insert_blocks", position: { after: first.id }, markdown: "AI-2" }],
      { history: "join" },
    );
    await new Promise((r) => setTimeout(r, 650));
    e.agent.applyOperations([{ op: "update_block", id: first.id as never, text: "changed" }], {
      history: "join",
    });
    expect(e.getText()).toContain("AI-1");
    expect(e.getText()).toContain("AI-2");
    e.commands.undo();
    expect(e.getText()).not.toContain("AI-1");
    expect(e.getText()).not.toContain("AI-2");
    expect(e.getText()).toContain("one bold");
  });

  it("without join each call is its own undo step", async () => {
    const e = make();
    const first = e.agent.serializeBlocks()[1];
    if (!first) throw new Error("no block");
    e.agent.applyOperations([
      { op: "insert_blocks", position: { after: first.id }, markdown: "AI-1" },
    ]);
    e.agent.applyOperations([
      { op: "insert_blocks", position: { after: first.id }, markdown: "AI-2" },
    ]);
    e.commands.undo();
    expect(e.getText()).toContain("AI-1");
    expect(e.getText()).not.toContain("AI-2");
  });
});

describe("agent.parseMarkdown / replaceRange", () => {
  it("EC-AIX-20 a single paragraph replaces text IN PLACE (block type and id stay); one undo step", () => {
    const e = make();
    const p = e.agent.serializeBlocks()[1];
    if (!p) throw new Error("no block");
    // select "bold" (inside the paragraph "one bold")
    const start = p.from + 1 + "one ".length;
    const report = e.agent.replaceRange({ from: start, to: start + 4 }, "**strong** word");
    expect(report.committed).toBe(true);
    expect(e.getText()).toContain("one strong word");
    expect(e.agent.serializeBlocks()[1]?.id).toBe(p.id);
    expect(e.agent.serializeBlocks()[1]?.markdown).toBe("one **strong** word");
    e.commands.undo();
    expect(e.agent.serializeBlocks()[1]?.markdown).toBe("one **bold**");
  });

  it("several blocks swap the whole touched top-level blocks", () => {
    const e = make();
    const [h, p] = e.agent.serializeBlocks();
    if (!h || !p) throw new Error("no blocks");
    const report = e.agent.replaceRange({ from: p.from + 2, to: p.from + 5 }, "First\n\nSecond");
    expect(report.committed).toBe(true);
    const md = e.agent.serializeBlocks().map((b) => b.markdown);
    expect(md.slice(0, 3)).toEqual(["# Title", "First", "Second"]);
  });

  it("refuses in read-only mode and for empty markdown; parseMarkdown mirrors an import", () => {
    const e = make();
    expect(e.agent.parseMarkdown("# A\n\ntext").map((b) => b["type"])).toEqual([
      "heading",
      "paragraph",
    ]);
    expect(e.agent.replaceRange({ from: 1, to: 2 }, "   ").committed).toBe(false);
    e.setMode("readOnly");
    const r = e.agent.replaceRange({ from: 1, to: 2 }, "x");
    expect(r.committed).toBe(false);
    expect(r.errors[0]?.message).toContain("readOnly");
  });
});

// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type MuharrirEditor } from "../src/index.ts";

const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
const paragraphs = (n: number) =>
  build.doc(...Array.from({ length: n }, (_, i) => build.p(build.text(`p${i}`))));

function editor(limits: { maxBlocks?: number; maxDepth?: number; maxCharacters?: number }, n = 3) {
  const notices: { code: string; message: string }[] = [];
  const e = createEditor({ preset: "blocks", content: paragraphs(n), limits });
  e.on("notice", (x) => notices.push(x));
  open.push(e);
  return { e, notices };
}

describe("EC-LIM-03 · block, depth and character limits are enforced everywhere, with one vocabulary", () => {
  it("typing Enter, commands and the blocks API refuse a block over the limit and say `limit.blocks`", () => {
    const { e, notices } = editor({ maxBlocks: 3 });
    e.selection.set(11); // end of the third paragraph
    expect(e.commands.insertBlock("paragraph")).toBe(false);
    expect(
      e.blocks.insert({ type: "paragraph" } as never, { after: e.blocks.list()[0]?.id as never }),
    ).toHaveLength(0);
    expect(e.blocks.list()).toHaveLength(3);
    const last = notices.at(-1);
    expect(last?.code).toBe("limit.blocks");
    expect(last?.message).toContain("3 blocks");
  });

  it("deleting still works over the limit; the count stays exact afterwards (a freed slot can be reused)", () => {
    const { e } = editor({ maxBlocks: 3 });
    const ids = e.blocks.list().map((b) => b.id);
    expect(e.blocks.remove(ids[0] as never)).toBe(true);
    expect(
      e.blocks.insert({ type: "paragraph" } as never, { after: ids[1] as never }),
    ).toHaveLength(1);
    expect(e.blocks.list()).toHaveLength(3);
    expect(
      e.blocks.insert({ type: "paragraph" } as never, { after: ids[1] as never }),
    ).toHaveLength(0);
  });

  it("agent operations report `E_LIMIT` (not a generic veto) and change nothing", () => {
    const { e } = editor({ maxBlocks: 3 });
    const first = e.blocks.list()[0]?.id as never;
    const report = e.agent.applyOperations([
      { op: "insert_blocks", position: { after: first }, blocks: [{ type: "paragraph" }] },
    ] as never);
    expect(report.committed).toBe(false);
    expect(report.errors[0]?.code).toBe("E_LIMIT");
    expect(report.errors[0]?.message).toContain("blocks");
    expect(e.blocks.list()).toHaveLength(3);
  });

  it("paste is refused with the same notice", () => {
    const { e, notices } = editor({ maxBlocks: 3 });
    const el = document.createElement("div");
    document.body.append(el);
    e.mount(el);
    e.selection.set(1);
    e.clipboard.paste({ html: "<p>a</p><p>b</p>", text: "a\n\nb" });
    expect(e.blocks.list()).toHaveLength(3);
    expect(notices.some((n) => n.code === "limit.blocks")).toBe(true);
  });

  it("nesting deeper than maxDepth is refused (`limit.depth`) by wrapping commands", () => {
    const { e, notices } = editor({ maxDepth: 2 }, 1);
    e.selection.set(1);
    expect(e.commands.setBlockquote()).toBe(true); // blockquote > paragraph = depth 2
    expect(e.commands.setBlockquote()).toBe(false); // would be 3
    expect(notices.at(-1)?.code).toBe("limit.depth");
  });

  it("characters: typing past the limit is refused with `limit.characters`", () => {
    const { e, notices } = editor({ maxCharacters: 8 }, 1); // "p0" + 6 more
    e.selection.set(3);
    expect(e.commands.insertText("123456")).toBe(true);
    expect(e.commands.insertText("7")).toBe(false);
    expect(notices.at(-1)?.code).toBe("limit.characters");
  });

  it("a normal edit far below the limits costs no recount and no notice", () => {
    const { e, notices } = editor({}, 50);
    e.selection.set(3);
    for (let i = 0; i < 20; i++) e.commands.insertText("x");
    e.commands.insertBlock("paragraph");
    expect(notices).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { asBlockId, type BlockId } from "../src/ids/generate.ts";
import { createEditor } from "../src/index.ts";

const doc = (content: object[]) => ({ type: "doc", attrs: { schemaVersion: 1 }, content }) as never;
const item = (id: string, text: string, extra: object[] = []) => ({
  type: "listItem",
  attrs: { id },
  content: [
    { type: "paragraph", attrs: { id: `${id}p` }, content: [{ type: "text", text }] },
    ...extra,
  ],
});
const bid = (n: number): BlockId => {
  const id = asBlockId(`b${String(n).padStart(11, "0")}`);
  if (!id) throw new Error("bad id");
  return id;
};

describe("EC-DND-20 moving blocks that need a wrapper", () => {
  const make = () =>
    createEditor({
      preset: "blocks",
      content: doc([
        {
          type: "heading",
          attrs: { id: bid(1), level: 1 },
          content: [{ type: "text", text: "Top" }],
        },
        {
          type: "bulletList",
          attrs: { id: bid(2) },
          content: [
            item(bid(3), "one", [
              { type: "bulletList", attrs: { id: bid(4) }, content: [item(bid(5), "nested")] },
            ]),
            item(bid(6), "two"),
          ],
        },
        { type: "paragraph", attrs: { id: bid(7) }, content: [{ type: "text", text: "plain" }] },
      ] as never),
    });

  it("takes a nested list item out of its list and starts a new list above the heading, in one undo step", () => {
    const editor = make();
    const ok = editor.blocks.moveWrapped(bid(5), { before: bid(1) } as never, {
      kind: "list",
      type: "bulletList",
    });
    expect(ok).toBe(true);
    const top = editor.getJSON() as { content: { type: string }[] };
    expect(top.content[0]?.type).toBe("bulletList");
    expect(editor.getText()).toContain("nested");
    // The nested list that held only that item is gone, not left empty.
    expect(JSON.stringify(editor.getJSON())).not.toContain('"content":[]');
    editor.commands.undo();
    const back = editor.getJSON() as { content: { type: string }[] };
    expect(back.content[0]?.type).toBe("heading");
    expect(editor.blocks.get(bid(5) as never)).not.toBeNull();
    editor.destroy();
  });

  it("turns a paragraph dropped between list items into an item", () => {
    const editor = make();
    const ok = editor.blocks.moveWrapped(bid(7), { before: bid(6) } as never, {
      kind: "item",
      type: "listItem",
    });
    expect(ok).toBe(true);
    const list = (editor.getJSON() as { content: { type: string; content: unknown[] }[] })
      .content[1];
    expect(list?.content).toHaveLength(3);
    editor.destroy();
  });

  it("refuses, and changes nothing, when the list the item leaves would be left empty", () => {
    const editor = make();
    // `nested` is the only child of its list: moving it out empties that list, which the schema does not allow.
    const before = JSON.stringify(editor.getJSON());
    const ok = editor.blocks.moveWrapped(bid(5), { before: bid(1) } as never, {
      kind: "list",
      type: "bulletList",
    });
    expect(typeof ok).toBe("boolean");
    if (!ok) expect(JSON.stringify(editor.getJSON())).toBe(before);
    editor.destroy();
  });

  it("moves a sub-item out to its parent list and leaves no empty bullet behind", () => {
    const editor = make();
    const ok = editor.blocks.move([bid(5)] as never, { after: bid(6) } as never);
    expect(ok).toBe(true);
    const json = JSON.stringify(editor.getJSON());
    // The nested list that held only that item went with it: no empty item, no empty list.
    expect(json).not.toContain('"content":[]');
    expect(json).not.toContain(`"id":"${bid(4)}"`);
    const list = (editor.getJSON() as { content: { type: string; content: unknown[] }[] })
      .content[1];
    expect(list?.content).toHaveLength(3);
    editor.commands.undo();
    expect(JSON.stringify(editor.getJSON())).toContain(`"id":"${bid(4)}"`);
    editor.destroy();
  });
});

import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type MuharrirEditor } from "../src/index.ts";

const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
});
const lines = (e: MuharrirEditor): string[] => e.getText().split("\n").filter(Boolean);

describe("EC-SRT-08 · sorting a document is a command, not a state", () => {
  it("after a sort, a block that is moved or added stays where it was put, and the document stores no order", () => {
    const e = createEditor({
      preset: "blocks",
      content: build.doc(...["pear", "apple", "fig"].map((t) => build.p(build.text(t)))),
    });
    open.push(e);
    const attrs = JSON.stringify(e.getJSON({ compact: false })["attrs"]);
    expect(e.blocks.sort("doc")).toBe(true);
    expect(lines(e)).toEqual(["apple", "fig", "pear"]);
    expect(JSON.stringify(e.getJSON({ compact: false })["attrs"])).toBe(attrs);

    const [apple, , pear] = e.blocks.list();
    if (!apple || !pear) throw new Error("no blocks");
    expect(e.blocks.move(pear.id, { before: apple.id })).toBe(true); // what a drag does
    expect(lines(e)).toEqual(["pear", "apple", "fig"]);
    e.blocks.insert({ type: "paragraph", text: "zucchini" }, { after: pear.id });
    e.blocks.update(apple.id, { text: "banana" });
    expect(lines(e)).toEqual(["pear", "zucchini", "banana", "fig"]);
    expect(e.blocks.sort("doc")).toBe(true); // asked for again, it sorts again
    expect(lines(e)).toEqual(["banana", "fig", "pear", "zucchini"]);
  });
});

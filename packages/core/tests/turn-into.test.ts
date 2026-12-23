import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type JSONObject, type MuharrirEditor } from "../src/index.ts";

const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
});
const editor = (...blocks: JSONObject[]): MuharrirEditor => {
  const e = createEditor({ preset: "blocks", content: build.doc(...blocks) });
  open.push(e);
  return e;
};
const first = (e: MuharrirEditor): JSONObject =>
  (e.getJSON()["content"] as JSONObject[])[0] as JSONObject; // as-ok: our JSON
const styled = { dir: "rtl", textAlign: "center", textColor: "red", indent: 1, lang: "ar" };

describe("blocks.turnInto keeps what belongs to the block", () => {
  it("direction, alignment, color, indent and language survive, there and back", () => {
    const e = editor({ ...build.p(build.text("مرحبا")), attrs: styled });
    const id = e.blocks.list()[0]?.id as never;
    expect(e.blocks.turnInto(id, "heading", { level: 3 })).toBe(true);
    expect(first(e)).toMatchObject({ type: "heading", attrs: { ...styled, level: 3, id } });
    expect(e.blocks.turnInto(id, "paragraph")).toBe(true);
    expect(first(e)).toMatchObject({ type: "paragraph", attrs: { ...styled, id } });
    expect((first(e)["attrs"] as JSONObject)["level"]).toBeUndefined();
  });

  it("what the caller passes wins", () => {
    const e = editor({ ...build.p(build.text("one")), attrs: styled });
    const id = e.blocks.list()[0]?.id as never;
    e.blocks.turnInto(id, "heading", { level: 2, textAlign: "end" });
    expect(first(e)["attrs"]).toMatchObject({ ...styled, textAlign: "end", level: 2 });
  });
});

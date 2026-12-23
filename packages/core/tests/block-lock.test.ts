// @vitest-environment jsdom
import { caretIn, press, selectText, type as typeText } from "@muharrir/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  type BlockId,
  build,
  createEditor,
  isBlockId,
  type JSONObject,
  type MuharrirEditor,
} from "../src/index.ts";

const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
const id = (v: string): BlockId => {
  if (!isBlockId(v)) throw new Error(`bad test id ${v}`);
  return v;
};
const ID = {
  a: id("aaaaaaaaaaaa"),
  b: id("bbbbbbbbbbbb"),
  c: id("cccccccccccc"),
  box: id("boxboxboxbox"),
  inner: id("innerinnerin"),
};
function mk(options: Record<string, unknown> = {}): { e: MuharrirEditor; said: string[] } {
  const el = document.createElement("div");
  document.body.append(el);
  const doc: JSONObject = build.doc(
    build.node("paragraph", { id: ID.a }, build.text("alpha")),
    build.node("paragraph", { id: ID.b }, build.text("bravo")),
    build.node("paragraph", { id: ID.c }, build.text("charlie")),
    build.node(
      "callout",
      { id: ID.box },
      build.node("paragraph", { id: ID.inner }, build.text("inside")),
    ),
  );
  const e = createEditor({ preset: "blocks", content: doc, ...options });
  e.mount(el);
  open.push(e);
  const said: string[] = [];
  e.on("announce", (a) => said.push(a.message));
  return { e, said };
}
const texts = (e: MuharrirEditor): string[] => e.getText().split("\n").filter(Boolean);
const lock = (e: MuharrirEditor, id: BlockId, locked: boolean | null = true): boolean =>
  e.blocks.update(id, { attrs: { locked } });

describe("EC-MOD-04 · locked blocks", () => {
  it("lock and unlock persist in the document and survive JSON / HTML round trips", () => {
    const { e } = mk();
    expect(lock(e, ID.b)).toBe(true);
    const json = e.getJSON();
    expect(JSON.stringify(json)).toContain('"locked":true');
    const again = mk({ content: json }).e;
    expect(again.blocks.get(ID.b)?.attrs["locked"]).toBe(true);
    expect(e.getHTML()).toContain('data-locked="true"');
    expect(lock(e, ID.b, null)).toBe(true); // unlocking is allowed even though the block is locked
    expect(JSON.stringify(e.getJSON())).not.toContain("locked");
  });

  it("typing, Enter, marks and attributes inside a locked block are refused and announced", () => {
    const { e, said } = mk();
    lock(e, ID.b);
    caretIn(e, "bravo");
    typeText(e, "XYZ");
    expect(texts(e)).toContain("bravo");
    press(e, "Enter");
    expect(e.tiptap.state.doc.childCount).toBe(4);
    selectText(e, "bravo");
    expect(e.commands.toggleBold()).toBe(false);
    expect(e.blocks.update(ID.b, { attrs: { textAlign: "center" } })).toBe(false);
    expect(e.blocks.update(ID.b, { text: "changed" })).toBe(false);
    expect(said.length).toBeGreaterThan(0);
    expect(said[0]).toBe("This block is locked");
  });

  it("deleting, moving or cutting a locked block (also inside a bigger selection) is refused; neighbors stay editable", () => {
    const { e } = mk();
    lock(e, ID.b);
    expect(e.blocks.remove(ID.b)).toBe(false);
    expect(e.blocks.move(ID.b, { after: ID.c })).toBe(false);
    caretIn(e, "alpha");
    press(e, "a", { mod: true });
    press(e, "a", { mod: true });
    press(e, "Delete");
    expect(texts(e)).toContain("bravo");
    // an unlocked neighbor is unaffected
    caretIn(e, "charlie");
    typeText(e, "!");
    expect(texts(e)).toContain("charlie!");
    // joining the block after a locked one into it is a delete of its boundary
    caretIn(e, "charlie!");
    press(e, "Home");
    press(e, "Backspace");
    expect(texts(e)).toContain("bravo");
    expect(texts(e)).toContain("charlie!");
  });

  it("inserting next to a locked block is allowed; inside a locked container is not", () => {
    const { e } = mk();
    lock(e, ID.b);
    expect(e.blocks.insert({ type: "paragraph", text: "before" }, { before: ID.b }).length).toBe(1);
    expect(e.blocks.insert({ type: "paragraph", text: "after" }, { after: ID.b }).length).toBe(1);
    lock(e, ID.box);
    caretIn(e, "inside");
    typeText(e, "!");
    expect(texts(e)).toContain("inside");
    expect(e.blocks.update(ID.inner, { text: "nope" })).toBe(false);
  });

  it("unlocked again, the block edits normally; host-forced (remote) changes bypass the lock", () => {
    const { e } = mk();
    lock(e, ID.b);
    lock(e, ID.b, null);
    caretIn(e, "bravo");
    typeText(e, "!");
    expect(texts(e)).toContain("bravo!");
    lock(e, ID.b);
    const view = e.tiptap.view;
    const pos = e.blocks.get(ID.b)?.pos ?? 0;
    expect(
      view.dispatch(view.state.tr.insertText("remote ", pos + 1).setMeta("muharrir:force", true)),
    ).toBeUndefined();
    expect(texts(e)).toContain("remote bravo!");
  });

  it("Markdown export reports the lock as a loss (nothing is silently dropped)", () => {
    const { e } = mk();
    lock(e, ID.b);
    const report = e.getMarkdown().report;
    expect(JSON.stringify(report)).toContain("locked");
  });
});

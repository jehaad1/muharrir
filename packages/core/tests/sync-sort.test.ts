// @vitest-environment jsdom
import { seededRandom } from "@muharrir/testing";
import { describe, expect, it } from "vitest";
import { build, type JSONObject, type MuharrirEditor } from "../src/index.ts";
import { pass, room } from "./sync-room.ts";

const T = build.text;
const lines = (e: MuharrirEditor): string[] => e.getText().split("\n").filter(Boolean);
/** Put the caret `offset` characters into the text block that reads `text`. */
function caret(e: MuharrirEditor, text: string, offset: number): void {
  let target = -1;
  e.tiptap.state.doc.descendants((n, pos) => {
    if (n.isTextblock && n.textContent === text) target = pos + 1 + offset;
  });
  expect(target).toBeGreaterThan(0);
  e.selection.set(target);
}
const WORDS = ["delta", "bravo", "charlie", "alpha"];
const paragraphs = build.doc(...WORDS.map((w) => build.p(T(w))));
const list = build.doc(
  build.node("bulletList", {}, ...WORDS.map((w) => build.node("listItem", {}, build.p(T(w))))),
);

describe("EC-SRT-09 · a sort or a move while someone else types", () => {
  /** `first` = whose change reaches the server first: the other one is rebased over it. */
  for (const first of ["sort", "typing"] as const) {
    const meet = async (
      content: JSONObject,
      reorder: (e: MuharrirEditor) => boolean,
      type: (e: MuharrirEditor) => void,
    ): Promise<MuharrirEditor[]> => {
      const { editors, down, settle } = await room(content);
      const [a, b] = editors as [MuharrirEditor, MuharrirEditor];
      down.add(0).add(1);
      expect(reorder(a)).toBe(true);
      type(b);
      down.delete(first === "sort" ? 0 : 1);
      await pass(60);
      down.clear();
      await settle();
      expect(JSON.stringify(b.getJSON())).toBe(JSON.stringify(a.getJSON()));
      a.tiptap.state.doc.check();
      return [a, b];
    };
    const parentId = (e: MuharrirEditor): string =>
      String(e.blocks.list({ type: "bulletList" })[0]?.id);

    it(`${first} first: the text typed into a sorted paragraph stays in it`, async () => {
      const [a] = await meet(
        paragraphs,
        (e) => e.blocks.sort("doc"),
        (e) => {
          caret(e, "charlie", 4);
          e.commands.insertText("!!");
        },
      );
      expect(lines(a as MuharrirEditor)).toEqual(["alpha", "bravo", "char!!lie", "delta"]);
    });

    it(`${first} first: a sorted list keeps an edit and a new item`, async () => {
      const [a] = await meet(
        list,
        (e) => e.blocks.sort(parentId(e) as never),
        (e) => {
          caret(e, "bravo", 5);
          e.commands.insertText(" two");
          e.tiptap.commands.splitListItem("listItem");
          e.commands.insertText("new item");
        },
      );
      expect(lines(a as MuharrirEditor)).toEqual([
        "alpha",
        "bravo two",
        "new item",
        "charlie",
        "delta",
      ]);
    });

    it(`${first} first: a moved block takes the text typed in it along`, async () => {
      const [a] = await meet(
        paragraphs,
        (e) => {
          const ids = e.blocks.list().map((b) => b.id);
          return e.blocks.move(ids[3] as never, { before: ids[0] } as never);
        },
        (e) => {
          caret(e, "alpha", 0);
          e.commands.insertText("more ");
        },
      );
      expect(lines(a as MuharrirEditor)).toEqual(["more alpha", "delta", "bravo", "charlie"]);
    });
  }

  it("the caret goes with its block when someone else sorts, and typing continues there", async () => {
    const { editors, settle } = await room(paragraphs);
    const [a, b] = editors as [MuharrirEditor, MuharrirEditor];
    caret(b, "delta", 5);
    b.commands.insertText(" x");
    a.blocks.sort("doc");
    await settle();
    b.commands.insertText("y");
    await settle();
    expect(lines(a)).toEqual(["alpha", "bravo", "charlie", "delta xy"]);
    expect(lines(b)).toEqual(lines(a));
  });

  for (let seed = 1; seed <= Number(process.env["MUHARRIR_FUZZ_SEEDS"] ?? 30); seed++)
    it(`seed ${seed}: sorts, moves and typing on a bad network converge and lose no word`, async () => {
      const rand = seededRandom(seed * 6151);
      const pick = (n: number): number => Math.floor(rand() * n);
      const { editors, down, settle } = await room(paragraphs, 2 + pick(2), () => pick(4));
      const typed = [...WORDS];
      for (let step = 0; step < 24; step++) {
        if (rand() < 0.2) down.add(pick(editors.length));
        if (rand() < 0.3) down.clear();
        const e = editors[pick(editors.length)] as MuharrirEditor;
        const blocks = e.blocks.list({ type: "paragraph" });
        const block = blocks[pick(blocks.length)];
        const other = blocks[pick(blocks.length)];
        const r = rand();
        if (r < 0.2) e.blocks.sort("doc", { direction: rand() < 0.5 ? "asc" : "desc" });
        else if (r < 0.4 && block && other && block.id !== other.id)
          e.blocks.move(block.id, { after: other.id } as never);
        else if (block) {
          // At the end of a block, so no word is ever cut in two; sometimes on a new line.
          e.tiptap.state.doc.descendants((n, pos) => {
            if (n.attrs["id"] === block.id) e.selection.set(pos + 1 + n.content.size);
          });
          if (rand() < 0.3) e.tiptap.commands.splitBlock();
          const word = `w${typed.length}q`;
          typed.push(word);
          e.commands.insertText(` ${word}`);
        }
        await pass(pick(8));
      }
      down.clear();
      await settle();
      const docs = editors.map((e) => JSON.stringify(e.getJSON({ compact: false })));
      for (const d of docs) expect(d).toBe(docs[0]);
      const text = editors[0]?.getText() ?? "";
      expect(typed.filter((w) => text.split(/\s+/).filter((x) => x === w).length !== 1)).toEqual(
        [],
      );
      const ids: unknown[] = [];
      editors[0]?.tiptap.state.doc.descendants((n) => {
        if (n.attrs["id"]) ids.push(n.attrs["id"]);
      });
      expect(new Set(ids).size).toBe(ids.length);
    }, 20_000);
});

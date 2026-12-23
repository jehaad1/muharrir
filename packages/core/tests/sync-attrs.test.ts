// @vitest-environment jsdom
import { seededRandom } from "@muharrir/testing";
import { describe, expect, it } from "vitest";
import { build, type JSONObject, type MuharrirEditor } from "../src/index.ts";
import { pass, room } from "./sync-room.ts";

const T = build.text;
/** What node views do to change a few attributes of their node. */
function patchNode(e: MuharrirEditor, target: string, patch: JSONObject): void {
  const { state, view } = e.tiptap;
  let at = -1;
  state.doc.descendants((n, pos) => {
    if (n.type.name === target || n.attrs["id"] === target) at = pos;
  });
  const node = state.doc.nodeAt(at);
  expect(node).toBeTruthy();
  view.dispatch(state.tr.setNodeMarkup(at, undefined, { ...node?.attrs, ...patch }));
}
const blockOf = (e: MuharrirEditor): JSONObject =>
  (e.getJSON({ compact: false })["content"] as JSONObject[])[0] as JSONObject; // as-ok: our JSON

describe("LSS-21 (all but the `sync:conflict` event) · two people change attributes of one block at once", () => {
  for (const first of [0, 1] as const) {
    /** Both edit offline; client `first` reaches the server first. */
    const meet = async (
      block: JSONObject,
      a: (e: MuharrirEditor, id: never) => void,
      b: (e: MuharrirEditor, id: never) => void,
    ): Promise<JSONObject> => {
      const { editors, down, settle } = await room(build.doc(block, build.p(T("end"))));
      const [x, y] = editors as [MuharrirEditor, MuharrirEditor];
      const id = x.blocks.list()[0]?.id as never;
      down.add(0).add(1);
      a(x, id);
      b(y, id);
      down.delete(first);
      await pass(60);
      down.clear();
      await settle();
      expect(blockOf(y)).toEqual(blockOf(x));
      return blockOf(x);
    };
    const who = first === 0 ? "first" : "second";

    it(`different attributes are both kept (the ${who} one is sent first)`, async () => {
      const out = await meet(
        build.p(T("one")),
        (e, id) => e.blocks.update(id, { attrs: { textAlign: "center" } } as never),
        (e, id) => e.blocks.update(id, { attrs: { indent: 2 } } as never),
      );
      expect(out["attrs"]).toMatchObject({ textAlign: "center", indent: 2 });
    });

    it(`one attribute gets one of the two values, the same for everyone (the ${who} is sent first)`, async () => {
      const out = await meet(
        build.p(T("one")),
        (e, id) => e.blocks.update(id, { attrs: { textAlign: "center" } } as never),
        (e, id) => e.blocks.update(id, { attrs: { textAlign: "end" } } as never),
      );
      // The change the server got last wins.
      expect(out["attrs"]).toMatchObject({ textAlign: first === 0 ? "end" : "center" });
    });

    it(`a new block type keeps the other person's alignment (the ${who} is sent first)`, async () => {
      const out = await meet(
        build.p(T("one")),
        (e, id) => e.blocks.turnInto([id], "heading", { level: 2 }),
        (e, id) => e.blocks.update(id, { attrs: { textAlign: "center" } } as never),
      );
      expect(out).toMatchObject({ type: "heading", attrs: { level: 2, textAlign: "center" } });
    });

    it(`a view that rewrites its whole node keeps the other person's change (the ${who} is sent first)`, async () => {
      const out = await meet(
        build.node("callout", {}, build.p(T("note"))),
        (e) => patchNode(e, "callout", { icon: "🔥" }),
        (e) => patchNode(e, "callout", { textColor: "red" }),
      );
      expect(out["attrs"]).toMatchObject({ icon: "🔥", textColor: "red" });
    });
  }

  it("an embedded document that only its author changed is never set back to an old copy", async () => {
    const small = (text: string): JSONObject => build.doc(build.p(T(text)));
    const { editors, settle } = await room(
      build.doc(build.node("island", { doc: small("old") }), build.p(T("end"))),
    );
    const [a, b] = editors as [MuharrirEditor, MuharrirEditor];
    for (const text of ["one", "two", "three"]) {
      patchNode(a, "island", { doc: small(text) });
      patchNode(b, "island", { label: `for ${text}` });
      await pass(3);
    }
    await settle();
    expect(blockOf(b)).toEqual(blockOf(a));
    expect(blockOf(a)["attrs"]).toMatchObject({ doc: small("three"), label: "for three" });
  });

  for (let seed = 1; seed <= Number(process.env["MUHARRIR_FUZZ_SEEDS"] ?? 15); seed++)
    it(`seed ${seed}: each person's own attribute survives everyone else's changes`, async () => {
      const rand = seededRandom(seed * 7919);
      const pick = (n: number): number => Math.floor(rand() * n);
      const { editors, down, settle } = await room(
        build.doc(build.p(T("one")), build.p(T("two"))),
        3,
        () => pick(4),
      );
      const ids = editors[0]?.blocks.list().map((b) => b.id) ?? [];
      const keys = ["indent", "textColor", "lineHeight"] as const;
      const values = {
        indent: [1, 2, 3],
        textColor: ["red", "blue", "green"],
        lineHeight: [1.5, 2, 1],
      };
      const last = new Map<string, unknown>();
      for (let step = 0; step < 24; step++) {
        if (rand() < 0.2) down.add(pick(3));
        if (rand() < 0.3) down.clear();
        const who = pick(3);
        const e = editors[who] as MuharrirEditor;
        const at = pick(2);
        const id = ids[at] as never;
        const key = keys[who] as (typeof keys)[number];
        if (rand() < 0.25) e.blocks.turnInto([id], rand() < 0.5 ? "heading" : "paragraph");
        else {
          const value = values[key][pick(3)];
          const whole = rand() < 0.5; // a view that writes all attributes of its node, not only the changed one
          if (whole) patchNode(e, String(id), { [key]: value as number });
          if (whole || e.blocks.update(id, { attrs: { [key]: value } } as never))
            last.set(`${at} ${key}`, value);
        }
        await pass(pick(8));
      }
      down.clear();
      await settle();
      const docs = editors.map((e) => JSON.stringify(e.getJSON({ compact: false })));
      for (const d of docs) expect(d).toBe(docs[0]);
      const blocks = editors[0]?.getJSON({ compact: false })["content"] as JSONObject[]; // as-ok: our JSON
      const attrs = blocks.map((b) => b["attrs"] as JSONObject); // as-ok: our JSON
      const got = [...last.keys()].map((k) => {
        const [i, key] = k.split(" ");
        return [k, attrs[Number(i)]?.[String(key)]];
      });
      expect(Object.fromEntries(got)).toEqual(Object.fromEntries(last));
    }, 20_000);
});

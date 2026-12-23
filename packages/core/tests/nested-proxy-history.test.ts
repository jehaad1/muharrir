// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createEditor,
  defineNestedEditorBlock,
  type JSONObject,
  type MuharrirEditor,
} from "../src/index.ts";

const child = (s: string): JSONObject => build.doc(build.p(build.text(s)));
const proxied = defineNestedEditorBlock({
  id: "proxyCard",
  storage: { kind: "attr" },
  history: "proxy",
});
const isolated = defineNestedEditorBlock({ id: "plainCard", storage: { kind: "attr" } });
const editors: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of editors.splice(0)) e.destroy();
});
function mk(type: string): MuharrirEditor {
  const e = createEditor({
    preset: "blocks",
    extend: [proxied, isolated],
    content: build.doc(
      build.p(build.text("before")),
      build.node(type, { doc: child("v1") } as never),
    ),
  });
  e.mount(document.body.appendChild(document.createElement("div")));
  editors.push(e);
  return e;
}
const docText = (e: MuharrirEditor): string => JSON.stringify(e.getJSON());

describe("EC-NST-30 · nested history: proxy", () => {
  it("the block reports its history mode", async () => {
    const e = mk("proxyCard");
    await Promise.resolve();
    expect(e.islands.blocks().get("proxyCard")?.history).toBe("proxy");
    expect(e.islands.blocks().get("plainCard")?.history).toBe("isolated");
  });

  it("an undoable snapshot is one parent undo step that restores the previous child document", async () => {
    const e = mk("proxyCard");
    await Promise.resolve();
    const host = e.islands.list()[0];
    host?.setDoc(child("v2"), { undoable: true });
    host?.setDoc(child("v3"), { undoable: true });
    expect(docText(e)).toContain("v3");
    expect(e.can().undo()).toBe(true);
    e.commands.undo();
    expect(docText(e)).toContain("v2");
    e.commands.undo();
    expect(docText(e)).toContain("v1");
    e.commands.redo();
    expect(docText(e)).toContain("v2");
  });

  it("without `undoable` the parent history is untouched (isolated)", async () => {
    const e = mk("plainCard");
    await Promise.resolve();
    e.islands.list()[0]?.setDoc(child("typed"));
    expect(docText(e)).toContain("typed");
    expect(e.can().undo()).toBe(false);
  });

  it("reference storage ignores `history: proxy` (its store owns the history)", () => {
    const ref = defineNestedEditorBlock({
      id: "refCard",
      storage: { kind: "reference" },
      history: "proxy",
    });
    const e = createEditor({ preset: "blocks", extend: [ref] });
    editors.push(e);
    expect(e.islands.blocks().get("refCard")?.history).toBe("isolated");
  });
});

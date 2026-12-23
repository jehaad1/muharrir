// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  type CommentStore,
  createContentEngine,
  createEditor,
  createMemoryCommentStore,
  type JSONObject,
  type MuharrirEditor,
  type Thread,
} from "../src/index.ts";

const T = build.text;
const body = (text: string): JSONObject => build.doc(build.p(T(text)));
const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

function make(
  text = "hello brave new world",
  extra: { mode?: "edit" | "commentOnly" | "readOnly"; store?: CommentStore } = {},
): { editor: MuharrirEditor; store: CommentStore } {
  const store = extra.store ?? createMemoryCommentStore({ user: { id: "ada", name: "Ada" } });
  const editor = createEditor({
    preset: "blocks",
    comments: store,
    content: createContentEngine({ preset: "blocks" }).load(build.doc(build.p(T(text)))).json,
    ...(extra.mode ? { mode: extra.mode } : {}),
  });
  const el = document.createElement("div");
  document.body.append(el);
  editor.mount(el);
  open.push(editor);
  return { editor, store };
}
/** Selects `word` (first occurrence) and returns its range. */
function select(editor: MuharrirEditor, word: string): { from: number; to: number } {
  let found = -1;
  editor.tiptap.state.doc.descendants((node, pos) => {
    if (node.isText && found < 0) {
      const i = (node.text ?? "").indexOf(word);
      if (i >= 0) found = pos + i;
    }
    return found < 0;
  });
  if (found < 0) throw new Error(`"${word}" not found`);
  editor.selection.set(found, found + word.length);
  return { from: found, to: found + word.length };
}
const threadId = (t: { ok: boolean; value?: Thread }): string => {
  if (!t.ok || !t.value) throw new Error("expected a thread");
  return t.value.id;
};
const marksOf = (editor: MuharrirEditor): string[] => {
  const ids: string[] = [];
  editor.tiptap.state.doc.descendants((n) => {
    for (const m of n.marks) if (m.type.name === "comment") ids.push(String(m.attrs["threadId"]));
    return true;
  });
  return ids;
};

describe("EC-CMT comments", () => {
  it("EC-CMT-01 overlapping threads share text; threadsAt lists the innermost first", async () => {
    const { editor } = make();
    const outer = select(editor, "brave new");
    const a = threadId(await editor.comments.create(body("outer"), { range: outer }));
    const inner = select(editor, "brave");
    const b = threadId(await editor.comments.create(body("inner"), { range: inner }));
    const at = editor.comments.threadsAt(inner.from + 2);
    expect(at).toEqual([b, a]);
    expect(editor.comments.anchored().get(a)?.length).toBe(1);
  });

  it("EC-CMT-02 deleting the commented text orphans the thread and keeps its quote", async () => {
    const { editor } = make();
    const range = select(editor, "brave");
    const id = threadId(await editor.comments.create(body("hmm"), { range }));
    expect(editor.comments.orphans()).toHaveLength(0);
    editor.tiptap.view.dispatch(editor.tiptap.state.tr.delete(range.from, range.to));
    const orphans = editor.comments.orphans();
    expect(orphans.map((t) => t.id)).toEqual([id]);
    expect(orphans[0]?.anchor).toMatchObject({ kind: "text", quote: "brave" });
  });

  it("EC-CMT-03 Enter inside commented text leaves the mark on both halves", async () => {
    const { editor } = make();
    const range = select(editor, "brave new");
    const id = threadId(await editor.comments.create(body("x"), { range }));
    editor.selection.set(range.from + 3);
    editor.tiptap.commands.splitBlock();
    expect(marksOf(editor).filter((m) => m === id).length).toBeGreaterThanOrEqual(2);
    expect(editor.comments.anchored().get(id)?.length).toBe(2);
  });

  it("EC-CMT-04 copy → paste does not duplicate the thread; a cut that moves keeps it", async () => {
    const { editor } = make("alpha beta gamma");
    const range = select(editor, "beta");
    const id = threadId(await editor.comments.create(body("x"), { range }));
    const clip = (cut: boolean): string =>
      JSON.stringify({
        format: "muharrir-slice",
        version: 1,
        source: editor.id,
        cut,
        slice: editor.tiptap.state.doc.slice(range.from, range.to).toJSON(),
      });
    const end = (): void => editor.selection.set(editor.tiptap.state.doc.content.size - 1);
    // copy: the original keeps the only anchor
    end();
    expect(editor.clipboard.paste({ muharrir: clip(false), text: "beta" }).handled).toBe(true);
    expect(editor.getText().match(/beta/g)).toHaveLength(2);
    expect(editor.comments.anchored().get(id)).toHaveLength(1);
    // cut: delete the source text, then paste: the anchor moves with it
    const cut = clip(true);
    editor.tiptap.view.dispatch(editor.tiptap.state.tr.delete(range.from, range.to));
    expect(editor.comments.orphans()).toHaveLength(1);
    end();
    editor.clipboard.paste({ muharrir: cut, text: "beta" });
    expect(editor.comments.orphans()).toHaveLength(0);
    expect(editor.comments.anchored().get(id)).toHaveLength(1);
  });

  it("EC-CMT-05 pasted HTML carrying a foreign thread id loses the anchor", () => {
    const { editor } = make("start ");
    editor.selection.set(editor.tiptap.state.doc.content.size - 1);
    const out = editor.clipboard.paste({
      html: '<p>foreign <span data-comment-thread="th_other">text</span></p>',
      text: "foreign text",
    });
    expect(out.handled).toBe(true);
    expect(marksOf(editor)).toEqual([]);
    expect(editor.getText()).toContain("foreign text");
  });

  it("EC-CMT-06 commentOnly mode: anchoring works, typing is refused", async () => {
    const { editor } = make("read me please", { mode: "commentOnly" });
    const range = select(editor, "me");
    const before = editor.getText();
    editor.tiptap.view.dispatch(editor.tiptap.state.tr.insertText("X", range.from));
    expect(editor.getText()).toBe(before);
    const id = threadId(await editor.comments.create(body("note"), { range }));
    expect(marksOf(editor)).toContain(id);
    expect(editor.getText()).toBe(before);
    // other marks stay forbidden
    const bold = editor.tiptap.state.schema.marks["bold"];
    if (!bold) throw new Error("bold missing");
    editor.tiptap.view.dispatch(
      editor.tiptap.state.tr.addMark(range.from, range.to, bold.create()),
    );
    expect(editor.isActive("bold")).toBe(false);
  });

  it("EC-CMT-06 readOnly: commenting is not available", async () => {
    const { editor } = make("read me please", { mode: "readOnly" });
    expect(editor.comments.canComment()).toBe(false);
    const r = await editor.comments.create(body("x"), { range: select(editor, "me") });
    expect(r.ok).toBe(false);
  });

  it("EC-CMT-07 exports drop the anchors; canonical JSON keeps them", async () => {
    const { editor } = make();
    const id = threadId(
      await editor.comments.create(body("x"), { range: select(editor, "brave") }),
    );
    expect(editor.getHTML()).not.toContain("data-comment-thread");
    expect(editor.getMarkdown().output).not.toContain(id);
    expect(JSON.stringify(editor.getJSON())).toContain(id);
  });

  it("EC-CMT-08 a block-anchored thread is orphaned when its block disappears", async () => {
    const { editor } = make();
    const blockId = String(editor.tiptap.state.doc.firstChild?.attrs["id"]);
    const r = await editor.comments.create(body("block"), { blockId });
    expect(r.ok).toBe(true);
    expect(editor.comments.orphans()).toHaveLength(0);
    editor.setContent(build.doc(build.p(T("other"))));
    expect(editor.comments.orphans()).toHaveLength(1);
  });

  it("EC-CMT-09 a failing store yields an error Result and leaves the document alone", async () => {
    const base = createMemoryCommentStore({ user: { id: "ada", name: "Ada" } });
    const failing: CommentStore = {
      ...base,
      create: () => Promise.reject(new Error("offline")),
    };
    const { editor } = make("hello brave", { store: failing });
    const before = JSON.stringify(editor.getJSON());
    const r = await editor.comments.create(body("x"), { range: select(editor, "brave") });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("E_STORE");
    expect(JSON.stringify(editor.getJSON())).toBe(before);
  });

  it("EC-CMT-10 edits made while the store is working move the range with the text", async () => {
    const base = createMemoryCommentStore({ user: { id: "ada", name: "Ada" } });
    let release: () => void = () => undefined;
    const slow: CommentStore = {
      ...base,
      create: async (input) => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return base.create(input);
      },
    };
    const { editor } = make("hello brave new world", { store: slow });
    const range = select(editor, "brave");
    const pending = editor.comments.create(body("x"));
    editor.tiptap.view.dispatch(editor.tiptap.state.tr.insertText("INSERTED ", 1));
    release();
    const id = threadId(await pending);
    const at = editor.comments.rangeOf(id);
    expect(at).not.toBeNull();
    expect(editor.tiptap.state.doc.textBetween(at?.from ?? 0, at?.to ?? 0)).toBe("brave");
    expect(at?.from).toBe(range.from + "INSERTED ".length);
  });

  it("EC-CMT-11 anchoring is history-free: undo does not strip a live thread's mark", async () => {
    const { editor } = make();
    editor.selection.set(1);
    editor.tiptap.commands.insertContent("typed ");
    const id = threadId(
      await editor.comments.create(body("x"), { range: select(editor, "brave") }),
    );
    editor.commands.undo();
    expect(marksOf(editor)).toContain(id);
  });

  it("EC-CMT-12 a hostile thread id never reaches the schema", () => {
    const engine = createContentEngine({ preset: "blocks" });
    const hostile = (id: string): JSONObject =>
      build.doc(
        build.p({ type: "text", text: "x", marks: [{ type: "comment", attrs: { threadId: id } }] }),
      );
    for (const id of ['"><script>alert(1)</script>', "a".repeat(10_000), "", "has space"]) {
      expect(JSON.stringify(engine.load(hostile(id)).json)).not.toContain("comment");
    }
    expect(JSON.stringify(engine.load(hostile("th_ok-1.2:3")).json)).toContain("th_ok-1.2:3");
    const html = engine.load(
      '<p><span data-comment-thread="&quot;&gt;&lt;img onerror=x&gt;">t</span></p>',
      "html",
    );
    expect(JSON.stringify(html.json)).not.toContain("onerror");
  });

  it("Mod-Alt-m / comments.request() raises commentRequest with the selection", () => {
    const { editor } = make();
    const range = select(editor, "brave");
    const seen: { from: number; to: number }[] = [];
    editor.on("commentRequest", (e) => seen.push(e));
    editor.comments.request();
    editor.commands.requestComment();
    expect(seen).toEqual([range, range]);
    // an empty selection is a hint, not a composer
    const notices: string[] = [];
    editor.on("notice", (n) => notices.push(n.code));
    editor.selection.set(range.from);
    editor.comments.request();
    expect(notices).toEqual(["comment.noSelection"]);
    // nor is a space (a double click between two words): it could not be commented on once the text is written
    editor.selection.set(range.to, range.to + 1);
    expect(editor.selection.get().text).toBe(" ");
    editor.comments.request();
    expect(notices).toEqual(["comment.noSelection", "comment.noSelection"]);
    expect(seen).toHaveLength(2);
  });

  it("memory store: reply, edit, react, resolve, delete rules", async () => {
    const store = createMemoryCommentStore({ user: { id: "ada", name: "Ada" }, clock: () => 1 });
    const t = await store.create({ anchor: { kind: "page" }, body: body("one") });
    const reply = await store.reply(t.id, body("two"));
    await store.edit(t.id, reply.id, body("two!"));
    await store.react?.(t.id, reply.id, "👍", true);
    await store.resolve(t.id, true);
    let now = store.threads.getSnapshot()[0];
    expect(now?.resolved).toBe(true);
    expect(now?.comments[1]?.reactions).toEqual({ "👍": ["ada"] });
    await store.resolve(t.id, false);
    now = store.threads.getSnapshot()[0];
    expect(now?.resolved).toBe(false);
    expect(now?.resolvedBy).toBeUndefined();
    await store.delete(t.id, reply.id);
    expect(store.threads.getSnapshot()[0]?.comments).toHaveLength(1);
    await store.delete(t.id, now?.comments[0]?.id);
    expect(store.threads.getSnapshot()).toHaveLength(0);
    expect(store.can("create")).toBe(true);
  });
});

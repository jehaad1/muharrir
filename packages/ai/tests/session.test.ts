// @vitest-environment jsdom
import { build, createEditor, type MuharrirEditor } from "@muharrir/core";
import { afterEach, describe, expect, it } from "vitest";
import { createAIController, defaultActions, scriptedProvider } from "../src/index.ts";

const T = build.text;
const made: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of made.splice(0)) e.destroy();
  document.body.replaceChildren();
});
function make(extra: Record<string, unknown> = {}): MuharrirEditor {
  const e = createEditor({
    preset: "blocks",
    content: build.doc(build.p(T("The cat sat on the mat.")), build.p(T("Second block."))),
    ...extra,
  });
  made.push(e);
  const el = document.createElement("div");
  document.body.append(el);
  e.mount(el);
  return e;
}
const select = (e: MuharrirEditor, word: string): void => {
  let at = -1;
  e.tiptap.state.doc.descendants((n, pos) => {
    if (n.isText && at < 0 && (n.text ?? "").includes(word))
      at = pos + (n.text ?? "").indexOf(word);
    return at < 0;
  });
  e.selection.set(at, at + word.length);
};

describe("EC-AI AI actions (preview → commit)", () => {
  it("EC-AIX-25 actions follow the selection: a caret offers page actions, a range offers text actions", () => {
    const e = make();
    const c = createAIController(e, { provider: scriptedProvider([]) });
    e.selection.set(3);
    expect(c.available().map((a) => a.id)).toEqual(
      expect.arrayContaining(["generate", "continue", "summarize", "outline", "ask"]),
    );
    expect(c.available().map((a) => a.id)).not.toContain("rewrite");
    select(e, "cat sat");
    const ids = c.available().map((a) => a.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "rewrite",
        "shorter",
        "longer",
        "grammar",
        "tone",
        "translate",
        "explain",
        "ask",
      ]),
    );
    expect(ids).not.toContain("continue");
    expect(defaultActions.find((a) => a.id === "tone")?.params?.[0]?.options).toHaveLength(7);
  });

  it("EC-AIX-26 streams into the session, NEVER into the document; replace commits one undo step with a diff", async () => {
    const e = make();
    select(e, "cat sat on");
    const provider = scriptedProvider([{ text: "dog slept under" }]);
    const session = createAIController(e, { provider }).start("rewrite");
    expect(session.state.getSnapshot().status).toBe("streaming");
    await session.settled;
    const s = session.state.getSnapshot();
    expect(s.status).toBe("done");
    expect(s.text).toBe("dog slept under");
    expect(e.getText()).toContain("The cat sat on the mat."); // untouched while/after streaming
    expect(s.diff?.some((d) => d.op === "insert" && d.text.includes("dog"))).toBe(true);
    expect(s.diff?.some((d) => d.op === "delete" && d.text.includes("cat"))).toBe(true);
    // the request carries the selection and the document as data
    const user = provider.requests[0]?.messages[1]?.content ?? "";
    expect(user).toContain("cat sat on");
    expect(user).toContain("<document>");
    expect(session.commit().ok).toBe(true);
    expect(e.getText()).toContain("The dog slept under the mat.");
    expect(session.state.getSnapshot().status).toBe("committed");
    e.commands.undo();
    expect(e.getText()).toContain("The cat sat on the mat.");
  });

  it("insert actions land below the caret block as new blocks (markdown); one undo", async () => {
    const e = make();
    e.selection.set(3);
    const session = createAIController(e, {
      provider: scriptedProvider([{ text: "## Heading\n\nSome new text." }]),
    }).start("continue");
    await session.settled;
    expect(session.state.getSnapshot().preview.blocks.map((b) => b["type"])).toEqual([
      "heading",
      "paragraph",
    ]);
    expect(session.commit().ok).toBe(true);
    const md = e.agent.serializeBlocks().map((b) => b.markdown);
    expect(md).toEqual([
      "The cat sat on the mat.",
      "## Heading",
      "Some new text.",
      "Second block.",
    ]);
    e.commands.undo();
    expect(e.agent.serializeBlocks()).toHaveLength(2);
  });

  it("EC-AIX-27 a conflicting edit under the selection refuses `replace` (E_CONFLICT) instead of overwriting", async () => {
    const e = make();
    select(e, "cat sat on");
    const session = createAIController(e, { provider: scriptedProvider([{ text: "dog" }]) }).start(
      "rewrite",
    );
    await session.settled;
    select(e, "cat sat on");
    e.tiptap.view.dispatch(
      e.tiptap.state.tr.insertText(
        "CHANGED",
        e.tiptap.state.selection.from,
        e.tiptap.state.selection.to,
      ),
    );
    const r = session.commit();
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("E_CONFLICT");
    expect(e.getText()).toContain("CHANGED");
  });

  it("regenerate runs again; discard and abort leave the document alone; empty output cannot be committed", async () => {
    const e = make();
    select(e, "cat");
    const provider = scriptedProvider([
      { text: "first" },
      { text: "second" },
      { text: "slow", delayMs: 3000 },
    ]);
    const session = createAIController(e, { provider }).start("rewrite");
    await session.settled;
    expect(session.state.getSnapshot().text).toBe("first");
    session.regenerate();
    await session.settled;
    expect(session.state.getSnapshot().text).toBe("second");
    session.regenerate();
    session.abort();
    await session.settled;
    expect(session.state.getSnapshot().status).toBe("aborted");
    session.discard();
    expect(session.state.getSnapshot().status).toBe("discarded");
    expect(e.getText()).toContain("The cat sat");
    const empty = createAIController(e, { provider: scriptedProvider([{ text: "   " }]) }).start(
      "rewrite",
    );
    await empty.settled;
    expect(empty.commit().ok).toBe(false);
  });

  it("errors are typed (with retryAfter) and keep the partial text for copying; policy / beforeAI veto before any request", async () => {
    const e = make();
    select(e, "cat");
    const provider = scriptedProvider([
      { error: { code: "E_AI_RATE_LIMITED", message: "slow down" } },
    ]);
    const s1 = createAIController(e, { provider }).start("rewrite");
    await s1.settled;
    expect(s1.state.getSnapshot().status).toBe("error");
    expect(s1.state.getSnapshot().error?.code).toBe("E_AI_RATE_LIMITED");
    const p2 = scriptedProvider([{ text: "x" }]);
    const s2 = createAIController(e, { provider: p2, beforeAI: () => false }).start("rewrite");
    await s2.settled;
    expect(s2.state.getSnapshot().error?.code).toBe("E_POLICY");
    expect(p2.requests).toHaveLength(0);
    const denied = make({
      policy: { decide: (c: { action: string }) => (c.action === "ai" ? { deny: "no AI" } : true) },
    });
    select(denied, "cat");
    const p3 = scriptedProvider([{ text: "x" }]);
    const s3 = createAIController(denied, { provider: p3 }).start("rewrite");
    await s3.settled;
    expect(s3.state.getSnapshot().error?.message).toBe("no AI");
    expect(p3.requests).toHaveLength(0);
    expect(createAIController(e, { provider }).start("nope").state.getSnapshot().error?.code).toBe(
      "E_NOT_FOUND",
    );
  });

  it("parameters reach the prompt (tone, language) and free prompts carry the user's words", async () => {
    const e = make();
    select(e, "cat");
    const provider = scriptedProvider([{ text: "a" }, { text: "b" }]);
    const c = createAIController(e, { provider });
    await c.start("tone", { params: { tone: "friendly" } }).settled;
    await c.start("ask", { prompt: "make it rhyme" }).settled;
    expect(provider.requests[0]?.messages[1]?.content).toContain("friendly tone");
    expect(provider.requests[1]?.messages[1]?.content).toContain("make it rhyme");
  });
});

// @vitest-environment jsdom
import { build, createEditor, type MuharrirEditor } from "@muharrir/core";
import { afterEach, describe, expect, it } from "vitest";
import { cleanCompletion, createGhostController, scriptedProvider } from "../src/index.ts";

const T = build.text;
const made: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of made.splice(0)) e.destroy();
  document.body.replaceChildren();
});
function make(extra: Record<string, unknown> = {}): MuharrirEditor {
  const e = createEditor({
    preset: "blocks",
    content: build.doc(build.p(T("The weather today is quite nice"))),
    ...extra,
  });
  made.push(e);
  const el = document.createElement("div");
  document.body.append(el);
  e.mount(el);
  e.tiptap.view.dom.focus();
  e.selection.set((e.tiptap.state.doc.firstChild?.nodeSize ?? 2) - 1);
  return e;
}
/** Fake timers: nothing fires until `run()`. */
function timers() {
  let n = 1;
  const jobs = new Map<number, () => void>();
  return {
    timers: {
      setTimeout: (fn: () => void) => {
        const id = n++;
        jobs.set(id, fn);
        return id;
      },
      clearTimeout: (h: unknown) => void jobs.delete(h as number),
    },
    run: () => {
      const due = [...jobs.values()];
      jobs.clear();
      for (const j of due) j();
    },
    pending: () => jobs.size,
  };
}
const tick = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 5));
};
const type = (e: MuharrirEditor, text: string): void => {
  e.tiptap.view.dispatch(e.tiptap.state.tr.insertText(text));
};

describe("EC-AIX-21 ghost controller", () => {
  it("idle → asks the provider once → shows the suggestion; the request is small and typed as ghost", async () => {
    const e = make();
    const t = timers();
    const provider = scriptedProvider([{ text: " and the sun is shining.\nExtra line" }]);
    const g = createGhostController(e, { provider, timers: t.timers });
    type(e, " ");
    t.run();
    await tick();
    expect(e.ghost.current()?.text).toBe(" and the sun is shining."); // first line only
    expect(provider.requests).toHaveLength(1);
    expect(provider.requests[0]?.feature).toBe("ghost");
    expect(provider.requests[0]?.maxTokens).toBe(48);
    expect(e.getText()).not.toContain("sun");
    g.destroy();
  });

  it("an accepted suggestion that is undone does not come back; typing on asks again", async () => {
    const e = make();
    const t = timers();
    const provider = scriptedProvider([{ text: " and sunny" }, { text: " indeed" }]);
    const g = createGhostController(e, { provider, timers: t.timers });
    type(e, " now");
    t.run();
    await tick();
    expect(e.ghost.current()?.text).toBe(" and sunny");
    e.ghost.accept();
    expect(e.getText()).toContain("now and sunny");
    e.commands.undo();
    expect(e.getText()).not.toContain("and sunny");
    t.run();
    await tick();
    expect(e.ghost.current()).toBeNull();
    type(e, " and then");
    t.run();
    await tick();
    expect(e.ghost.current()?.text).toBe(" indeed");
    g.destroy();
  });

  it("any edit before the idle timer fires cancels the pending request (no call)", async () => {
    const e = make();
    const t = timers();
    const provider = scriptedProvider([{ text: "x" }]);
    createGhostController(e, { provider, timers: t.timers });
    type(e, "a");
    expect(t.pending()).toBe(1);
    type(e, "b");
    expect(t.pending()).toBe(1); // re-armed, not stacked
    t.run();
    await tick();
    expect(provider.requests).toHaveLength(1);
  });

  it("typing while the request is in flight drops its answer (the user moved on)", async () => {
    const e = make();
    const t = timers();
    const provider = scriptedProvider([{ text: " late answer", delayMs: 50 }]);
    createGhostController(e, { provider, timers: t.timers });
    type(e, "!");
    t.run();
    type(e, "?"); // aborts the request
    await new Promise((r) => setTimeout(r, 120));
    expect(e.ghost.current()).toBeNull();
  });

  it("EC-AIX-22 cost control: min chars, per-minute cap, per-session cap, LRU cache for the same prefix", async () => {
    const short = make();
    short.setContent(build.doc(build.p(T("Hi"))));
    short.selection.set(3);
    const t0 = timers();
    const p0 = scriptedProvider([{ text: "x" }]);
    createGhostController(short, { provider: p0, timers: t0.timers });
    type(short, "!");
    t0.run();
    await tick();
    expect(p0.requests).toHaveLength(0); // below minChars

    const e = make();
    const t = timers();
    let now = 0;
    const provider = scriptedProvider(Array.from({ length: 10 }, (_, i) => ({ text: ` s${i}` })));
    const g = createGhostController(e, {
      provider,
      timers: t.timers,
      clock: () => now,
      maxCallsPerMinute: 2,
      maxCallsPerSession: 3,
    });
    const attempt = async (ch: string): Promise<void> => {
      type(e, ch);
      t.run();
      await tick();
    };
    await attempt("a");
    await attempt("b");
    await attempt("c");
    expect(g.calls()).toBe(2); // third blocked by the per-minute cap
    now += 61_000;
    await attempt("d");
    expect(g.calls()).toBe(3);
    now += 61_000;
    await attempt("e");
    expect(g.calls()).toBe(3); // session cap
    // cache: same prefix again ⇒ answered without a call
    const e2 = make();
    const t2 = timers();
    const p2 = scriptedProvider([{ text: " cached" }]);
    createGhostController(e2, { provider: p2, timers: t2.timers });
    type(e2, "z");
    t2.run();
    await tick();
    e2.ghost.clear();
    e2.tiptap.view.dispatch(
      e2.tiptap.state.tr.delete(
        e2.tiptap.state.doc.content.size - 2,
        e2.tiptap.state.doc.content.size - 1,
      ),
    ); // back to the same prefix
    type(e2, "z");
    t2.run();
    await tick();
    expect(p2.requests).toHaveLength(1);
    expect(e2.ghost.current()?.text).toBe(" cached");
  });

  it("EC-AIX-23 privacy: the AI switch, the policy and beforeAI each stop the request", async () => {
    const e = make();
    const t = timers();
    const provider = scriptedProvider(Array.from({ length: 5 }, () => ({ text: " x" })));
    const g = createGhostController(e, { provider, timers: t.timers });
    g.setEnabled(false);
    type(e, "a");
    t.run();
    await tick();
    expect(provider.requests).toHaveLength(0);
    g.setEnabled(true);
    g.destroy();

    const denied = make({
      policy: {
        decide: (c: { action: string }) =>
          c.action === "ai" ? { deny: "AI is off for this workspace" } : true,
      },
    });
    const t2 = timers();
    const p2 = scriptedProvider([{ text: " x" }]);
    createGhostController(denied, { provider: p2, timers: t2.timers });
    type(denied, "a");
    t2.run();
    await tick();
    expect(p2.requests).toHaveLength(0);

    const vetoed = make();
    const t3 = timers();
    const p3 = scriptedProvider([{ text: " x" }]);
    createGhostController(vetoed, { provider: p3, timers: t3.timers, beforeAI: () => false });
    type(vetoed, "a");
    t3.run();
    await tick();
    expect(p3.requests).toHaveLength(0);
  });

  it("EC-AIX-24 the redaction policy is applied to the prompt (emails never leave)", async () => {
    const { createRedactor, PII_RULES } = await import("@muharrir/core");
    const e = createEditor({
      preset: "blocks",
      content: build.doc(build.p(T("Contact ada@example.com about the launch plan"))),
      policy: createRedactor(PII_RULES) as never,
    });
    made.push(e);
    const el = document.createElement("div");
    document.body.append(el);
    e.mount(el);
    e.tiptap.view.dom.focus();
    e.selection.set((e.tiptap.state.doc.firstChild?.nodeSize ?? 2) - 1);
    const t = timers();
    const provider = scriptedProvider([{ text: " x" }]);
    createGhostController(e, { provider, timers: t.timers });
    type(e, "!");
    t.run();
    await tick();
    const sent = JSON.stringify(provider.requests[0]?.messages);
    expect(sent).not.toContain("ada@example.com");
    expect(sent).toContain("redacted");
  });

  it("cleanCompletion keeps one plain line", () => {
    expect(cleanCompletion("```\nfoo\n```")).toBe("foo");
    expect(cleanCompletion(" a b\nsecond")).toBe(" a b");
    expect(cleanCompletion("x".repeat(500))).toHaveLength(240);
    expect(cleanCompletion("trail   \n")).toBe("trail");
  });
});

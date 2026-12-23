// @vitest-environment jsdom
import { build, createEditor, type MuharrirEditor, MuharrirError } from "@muharrir/core";
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Editor } from "../../react/src/index.ts";
import {
  AIAssistant,
  type AIProvider,
  type AIStreamEvent,
  createAIController,
  createGhostController,
  openRouter,
  runAgent,
  useAI,
} from "../src/index.ts";
import { chunk, DONE, finish, mockFetch, sseResponse } from "./mock-sse.ts";

const T = build.text;
const made: MuharrirEditor[] = [];
const roots: Root[] = [];
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; // as-ok: React's test switch
});
afterEach(async () => {
  for (const r of roots.splice(0)) await act(async () => r.unmount());
  for (const e of made.splice(0)) e.destroy();
  document.body.replaceChildren();
  vi.useRealTimers();
});
const CONTENT = build.doc(
  build.h(1, T("Secret title")),
  build.p(T("The cat sat on the mat.")),
  build.p(T("Second block.")),
);
function make(extra: Record<string, unknown> = {}): MuharrirEditor {
  const e = createEditor({ preset: "blocks", content: CONTENT, ...extra });
  made.push(e);
  const el = document.createElement("div");
  document.body.append(el);
  e.mount(el);
  return e;
}
const find = (e: MuharrirEditor, word: string): number => {
  let at = -1;
  e.tiptap.state.doc.descendants((n, pos) => {
    if (n.isText && at < 0 && (n.text ?? "").includes(word))
      at = pos + (n.text ?? "").indexOf(word);
    return at < 0;
  });
  return at;
};
const select = (e: MuharrirEditor, word: string): void => {
  const at = find(e, word);
  e.selection.set(at, at + word.length);
};
const type = (e: MuharrirEditor, at: number, text: string): void => {
  e.tiptap.view.dispatch(e.tiptap.state.tr.insertText(text, at));
};
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** A model whose words are handed out by the test. `deaf`: it does not care about the abort signal. */
function byHand(): AIProvider & {
  say(...events: AIStreamEvent[]): void;
  readonly requests: string[];
  readonly signals: AbortSignal[];
} {
  const queues: { events: AIStreamEvent[]; wake: () => void }[] = [];
  const requests: string[] = [];
  const signals: AbortSignal[] = [];
  return {
    requests,
    signals,
    say(...events) {
      const q = queues[queues.length - 1];
      q?.events.push(...events);
      q?.wake();
    },
    stream(req, { signal }) {
      requests.push(JSON.stringify(req));
      signals.push(signal);
      const q = { events: [] as AIStreamEvent[], wake: (): void => undefined };
      queues.push(q);
      return (async function* () {
        for (;;) {
          const next = q.events.shift();
          if (next) {
            yield next;
            if (next.type === "finish" || next.type === "error") return;
          } else
            await new Promise<void>((r) => {
              q.wake = r;
            });
        }
      })();
    },
  };
}
const says = (delta: string): AIStreamEvent => ({ type: "text", delta });
const ends = (reason: "stop" | "length" | "content_filter" | "tool_calls"): AIStreamEvent => ({
  type: "finish",
  reason,
});
const fails = (
  code: "E_AI_RATE_LIMITED" | "E_AI_FAILED",
  retryAfterMs?: number,
): AIStreamEvent => ({
  type: "error",
  error: new MuharrirError(code, "raw words of the server", { retryAfterMs }),
});

describe("EC-AI-05 · a request that is stopped, cut off or refused", () => {
  it("Stop ends it at once, also when the model does not listen, and later words change nothing", async () => {
    const e = make();
    select(e, "cat");
    const model = byHand();
    const s = createAIController(e, { provider: model }).start("rewrite");
    await tick();
    model.say(says("dog "));
    await tick();
    s.abort();
    expect(s.state.getSnapshot().status).toBe("aborted");
    await s.settled;
    model.say(says("late"), ends("stop"));
    await tick(5);
    expect(s.state.getSnapshot()).toMatchObject({ status: "aborted", text: "dog " });
  });

  it("a run that was replaced or thrown away cannot speak up again", async () => {
    const e = make();
    select(e, "cat");
    const model = byHand();
    const s = createAIController(e, { provider: model }).start("rewrite");
    await tick();
    model.say(says("old"));
    s.regenerate();
    await tick(5);
    expect(s.state.getSnapshot()).toMatchObject({ status: "streaming", text: "" });
    model.say(says("new"), ends("stop"));
    await s.settled;
    expect(s.state.getSnapshot()).toMatchObject({ status: "done", text: "new" });
    s.regenerate();
    await tick();
    s.discard();
    await tick(5);
    expect(s.state.getSnapshot().status).toBe("discarded");
  });

  it.each(["length", "content_filter"] as const)(
    "half an answer (%s) is never taken for a whole one: it can go beside the text, not in its place",
    async (reason) => {
      const e = make();
      select(e, "The cat sat on the mat.");
      const model = byHand();
      const s = createAIController(e, { provider: model }).start("rewrite");
      await tick();
      model.say(says("The dog"), ends(reason));
      await s.settled;
      expect(s.state.getSnapshot()).toMatchObject({ status: "error", text: "The dog" });
      expect(s.commit("replace").ok).toBe(false);
      expect(e.getText()).toContain("The cat sat on the mat.");
      expect(s.commit("insert").ok).toBe(true);
      expect(e.getText()).toMatch(/The cat sat on the mat\.\s+The dog/);
      e.commands.undo();
      expect(e.getText()).not.toContain("dog");
    },
  );

  it("a line that drops in the middle is an error, not the end of the answer", async () => {
    const { fetch } = mockFetch(() => sseResponse(chunk({ content: "The do" })));
    const events: AIStreamEvent[] = [];
    for await (const ev of openRouter({
      endpoint: "/api/ai",
      models: { default: "m" },
      fetch,
    }).stream(
      { requestId: "r", feature: "menu", messages: [{ role: "user", content: "x" }] },
      { signal: new AbortController().signal },
    ))
      events.push(ev);
    expect(events.map((x) => x.type)).toEqual(["start", "text", "error"]);
  });

  it("nothing leaves the editor when it is stopped while the host is still deciding", async () => {
    const e = make();
    select(e, "cat");
    const model = byHand();
    let allow: (yes: boolean) => void = () => undefined;
    const beforeAI = (): Promise<boolean> => new Promise((r) => (allow = r));
    const s = createAIController(e, { provider: model, beforeAI }).start("rewrite");
    s.discard();
    allow(true);
    const run = runAgent(e, { goal: "g", provider: model, beforeAI });
    run.abort();
    allow(true);
    expect((await run.done).finish).toBe("aborted");
    await tick(5);
    expect(model.requests).toEqual([]);
  });
});

describe("EC-AI-01 · while people go on writing", () => {
  it("writing before and after the selection does not get in the way: the answer lands where the words are now", async () => {
    const e = make();
    select(e, "cat sat");
    const model = byHand();
    const s = createAIController(e, { provider: model }).start("rewrite");
    await tick();
    type(e, find(e, "Secret"), "My ");
    type(e, find(e, "The cat"), "Look: ");
    type(e, find(e, "mat."), "red ");
    model.say(says("dog slept"), ends("stop"));
    await s.settled;
    expect(s.commit().ok).toBe(true);
    expect(e.getText()).toContain("Look: The dog slept on the red mat.");
    e.commands.undo();
    expect(e.getText()).toContain("Look: The cat sat on the red mat.");
  });

  it("writing in the selection is a conflict once; trying again works with what stands there now", async () => {
    const e = make();
    select(e, "cat sat");
    const model = byHand();
    const s = createAIController(e, { provider: model }).start("rewrite");
    await tick();
    type(e, find(e, "sat"), "quietly ");
    model.say(says("dog"), ends("stop"));
    await s.settled;
    const refused = s.commit();
    expect(refused.ok ? "" : refused.error.code).toBe("E_CONFLICT");
    s.regenerate();
    await tick();
    expect(model.requests[1]).toContain("cat quietly sat");
    model.say(says("dog"), ends("stop"));
    await s.settled;
    expect(s.commit().ok).toBe(true);
    expect(e.getText()).toContain("The dog on the mat.");
  });

  it("a suggestion cut off by the token limit does not end in half a word", async () => {
    const e = make();
    const model = byHand();
    const g = createGhostController(e, { provider: model, idleMs: 1, minChars: 3 });
    e.focus();
    type(e, find(e, "Second"), "a");
    e.selection.set(find(e, "Second block.") + "Second block.".length);
    await expect.poll(() => model.requests.length).toBe(1);
    model.say(says(" It goes on wonderf"), ends("length"));
    await tick(5);
    expect(e.ghost.current()?.text ?? e.ghost.current()).toBe(" It goes on");
    g.destroy();
  });

  it("suggestions rest after the server said no, instead of asking at every pause", async () => {
    const e = make();
    const model = byHand();
    let now = 0;
    const g = createGhostController(e, {
      provider: model,
      idleMs: 1,
      minChars: 3,
      clock: () => now,
    });
    e.focus();
    const pause = async (): Promise<void> => {
      type(e, find(e, "Second"), "a");
      e.selection.set(find(e, "Second block.") + "Second block.".length);
      await tick(20);
    };
    await pause();
    await expect.poll(() => model.requests.length).toBe(1);
    model.say(fails("E_AI_RATE_LIMITED", 90_000));
    await tick(5);
    now = 80_000;
    await pause();
    expect(model.requests).toHaveLength(1);
    now = 91_000;
    await pause();
    await expect.poll(() => model.requests.length).toBe(2);
    g.destroy();
  });
});

describe("EC-AIX-17 · the agent stops when it is told to", () => {
  it("the edits it had not made yet are not made, and what it did is one step back", async () => {
    const e = make();
    const model = byHand();
    const [, first, second] = e.agent.serializeBlocks();
    const edit = (id: string, block: string | undefined): AIStreamEvent => ({
      type: "tool_call",
      id,
      name: "update_block",
      args: { id: block, markdown: `changed ${id}` },
    });
    const run = runAgent(e, {
      goal: "g",
      provider: model,
      autoApply: true,
      onEvent: (ev) => {
        if (ev.type === "tool_result") run.abort();
      },
    });
    await tick();
    model.say(edit("one", first?.id), edit("two", second?.id), ends("tool_calls"));
    const result = await run.done;
    expect(result.finish).toBe("aborted");
    expect(e.getText()).toContain("changed one");
    expect(e.getText()).toContain("Second block.");
    e.commands.undo();
    expect(e.getText()).toContain("The cat sat on the mat.");
  });

  it("an answer cut off in the middle of its tool calls changes nothing", async () => {
    const e = make();
    const model = byHand();
    const run = runAgent(e, { goal: "g", provider: model, autoApply: true });
    await tick();
    model.say(
      {
        type: "tool_call",
        id: "1",
        name: "delete_blocks",
        args: { ids: [e.blocks.list()[1]?.id] },
      },
      ends("length"),
    );
    expect((await run.done).finish).toBe("limit");
    expect(e.getText()).toContain("The cat sat on the mat.");
  });
});

describe("EC-AIX-06 · what must never leave, or never arrive", () => {
  it.each([
    "https://openrouter.ai:443/api/v1",
    "https://me@openrouter.ai/api",
    "//openrouter.ai/api",
    "https://api.OpenRouter.ai./x",
  ])("%s is OpenRouter too", (endpoint) => {
    expect(() => openRouter({ endpoint, models: {} })).toThrow(/proxy/);
  });

  it("a key that found its way into the client is not sent anywhere", async () => {
    const { fetch, calls } = mockFetch(() =>
      sseResponse(chunk({ content: "x" }) + finish("stop") + DONE),
    );
    const options = { endpoint: "/api/ai", models: { default: "m" }, fetch };
    expect(() =>
      openRouter({ ...options, headers: { authorization: "Bearer sk-or-v1-abc" } }),
    ).toThrow(/proxy/);
    const events: AIStreamEvent[] = [];
    for await (const ev of openRouter({ ...options, getAuthToken: () => "sk-or-v1-abc" }).stream(
      { requestId: "r", feature: "menu", messages: [{ role: "user", content: "x" }] },
      { signal: new AbortController().signal },
    ))
      events.push(ev);
    expect(events.map((x) => x.type)).toEqual(["error"]);
    expect(JSON.stringify(events)).not.toContain("sk-or");
    expect(calls).toEqual([]);
  });

  it("everything a request carries went through the host's redaction: title, selection, document, outline", async () => {
    const policy = { redact: (text: string) => text.replaceAll(/Secret|cat/g, "") };
    const e = make({ policy });
    select(e, "cat");
    const model = byHand();
    createAIController(e, { provider: model }).start("rewrite");
    await tick();
    const run = runAgent(e, { goal: "g", provider: model });
    await tick();
    model.say({ type: "tool_call", id: "1", name: "get_outline", args: {} }, ends("tool_calls"));
    await tick(5);
    run.abort();
    expect(model.requests).toHaveLength(3);
    for (const sent of model.requests) expect(sent).not.toMatch(/Secret|cat/);
  });
});

describe("EC-AI-05 · what the panel shows", () => {
  let open: ReturnType<typeof useAI> | null = null;
  function Grab(): null {
    open = useAI();
    return null;
  }
  async function page(provider: AIProvider, locale = "en"): Promise<MuharrirEditor> {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    roots.push(root);
    let editor: MuharrirEditor | null = null;
    await act(async () =>
      root.render(
        <StrictMode>
          <Editor preset="blocks" locale={locale} content={CONTENT} onReady={(e) => (editor = e)}>
            <AIAssistant provider={provider} ghost={false}>
              <Grab />
            </AIAssistant>
          </Editor>
        </StrictMode>,
      ),
    );
    await act(() => tick(20));
    if (!editor) throw new Error("no editor");
    return editor;
  }
  const button = (name: RegExp): HTMLButtonElement | undefined =>
    [...document.querySelectorAll("button")].find((b) => name.test(b.textContent ?? ""));
  async function rewrite(e: MuharrirEditor, name = /^Rewrite$/): Promise<void> {
    select(e, "cat");
    await act(async () => open?.openMenu());
    const item = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((x) =>
      name.test(x.textContent ?? ""),
    );
    await act(async () => item?.click());
    await act(() => tick(5));
  }

  it("too many requests: says so in words, and Retry counts down before it works", async () => {
    const model = byHand();
    const e = await page(model);
    await rewrite(e);
    await act(async () => model.say(fails("E_AI_RATE_LIMITED", 1500)));
    await act(() => tick(5));
    expect(document.body.querySelector("[role=alert]")?.textContent).toBe(
      "Too many requests. Try again in a moment.",
    );
    const retry = button(/^Retry/);
    expect(retry?.textContent).toBe("Retry 2s");
    expect(retry?.getAttribute("aria-disabled")).toBe("true");
    await act(async () => retry?.click());
    expect(model.requests).toHaveLength(1);
    await act(() => tick(2100));
    expect(retry?.textContent).toBe("Retry");
    await act(async () => retry?.click());
    await act(() => tick(5));
    expect(model.requests).toHaveLength(2);
    expect(document.body.querySelector("[role=alert]")).toBeNull();
  });

  it("no server behind it, in Arabic: a sentence, never the raw error; the words that came can be kept", async () => {
    const model = byHand();
    const e = await page(model, "ar");
    await rewrite(e, /^إعادة صياغة|^أعد/);
    expect(model.requests).toHaveLength(1);
    await act(async () => model.say(says("كلب"), fails("E_AI_FAILED")));
    await act(() => tick(5));
    const panel = document.body.querySelector(".muharrir-ai-result");
    expect(panel?.querySelector("[role=alert]")?.textContent).toBe("فشل طلب الذكاء الاصطناعي.");
    expect(panel?.textContent).toContain("كلب");
    expect(panel?.textContent).not.toContain("raw words");
    const names = [...(panel?.querySelectorAll("button") ?? [])].map(
      (b) => b.getAttribute("aria-label") ?? b.textContent,
    );
    expect(names).toEqual(["المزيد", "تجاهل", "إعادة المحاولة"]);
    await act(async () => panel?.querySelector<HTMLElement>("[aria-haspopup=menu]")?.click());
    const rest = [...document.querySelectorAll("[role=menuitem]")].map((x) => x.textContent);
    expect(rest).toEqual(["إدراج أدناه", "نسخ"]);
  });

  it("an answer that was cut short says that, and closing the menu leaves the answer there", async () => {
    const model = byHand();
    const e = await page(model);
    await rewrite(e);
    await act(async () => model.say(says("dog"), ends("length")));
    await act(() => tick(5));
    expect(document.body.querySelector("[role=alert]")?.textContent).toBe(
      "The answer was cut short.",
    );
    const more = document.querySelector<HTMLElement>(".muharrir-ai-result [aria-haspopup=menu]");
    await act(async () => more?.click());
    expect(document.querySelectorAll("[role=menuitem]")).toHaveLength(2);
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(document.querySelectorAll("[role=menuitem]")).toHaveLength(0);
    expect(document.body.querySelector(".muharrir-ai-result")?.textContent).toContain("dog");
  });

  it("turned off by the host: says so and offers nothing that would only be refused again", async () => {
    const model = byHand();
    const e = await page(model);
    e.policy.check = () => ({ deny: "no" });
    await rewrite(e);
    expect(document.body.querySelector("[role=alert]")?.textContent).toBe(
      "AI is turned off for this content.",
    );
    expect(button(/^Retry/)).toBeUndefined();
    expect(model.requests).toEqual([]);
  });

  it("a panel that goes with its page takes the request with it", async () => {
    const model = byHand();
    const e = await page(model);
    await rewrite(e);
    expect(model.signals[0]?.aborted).toBe(false);
    await act(async () => roots.splice(0)[0]?.unmount());
    expect(model.signals[0]?.aborted).toBe(true);
  });

  it("the agent says why it stopped, and shows what it wants to change as it would look", async () => {
    const model = byHand();
    const e = await page(model);
    await act(async () => open?.openAgent());
    const goal = document.body.querySelector("textarea");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
        goal,
        "tidy",
      );
      goal?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button(/^Start$/)?.click());
    await act(() => tick(5));
    const [, second, third] = e.agent.serializeBlocks();
    await act(async () =>
      model.say(
        {
          type: "tool_call",
          id: "1",
          name: "update_block",
          args: { id: second?.id, markdown: "A **dog**." },
        },
        { type: "tool_call", id: "2", name: "delete_blocks", args: { ids: [third?.id] } },
        ends("tool_calls"),
      ),
    );
    await act(() => tick(10));
    const cards = [...document.querySelectorAll(".muharrir-agent__card")];
    expect(cards).toHaveLength(2);
    expect(cards[0]?.querySelector("strong")?.textContent).toBe("dog");
    expect(cards[1]?.querySelector("del")?.textContent).toBe("Second block.");
    const steps = (): (string | null)[] =>
      [...document.querySelectorAll(".muharrir-agent__log > li")].map((x) => x.textContent);
    expect(steps()).toEqual(["Editing a block", "Removing 1 block"]);
    await act(async () =>
      model.say(
        { type: "tool_call", id: "3", name: "update_block", args: { nonsense: true } },
        {
          type: "tool_call",
          id: "4",
          name: "insert_blocks",
          args: { position: { after: second?.id }, markdown: "one\n\ntwo" },
        },
        { type: "tool_call", id: "5", name: "look_up", args: {} },
        ends("tool_calls"),
      ),
    );
    await act(() => tick(10));
    expect(steps().slice(2)).toEqual([
      "Editing a block: did not work",
      "Writing 2 blocks",
      "look up: did not work",
    ]);
    expect(document.body.querySelector(".muharrir-agent")?.textContent).not.toMatch(
      /_|invalid|argument/i,
    );
    await act(async () => model.say(fails("E_AI_RATE_LIMITED", 12_000)));
    await act(() => tick(5));
    expect(document.body.querySelector(".muharrir-agent [role=alert]")?.textContent).toBe(
      "Too many requests. Try again in a moment. (12s)",
    );
  });
});

// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ChatComposerOptions,
  type ChatMessage,
  createChatComposer,
  createEditor,
  type JSONObject,
  type MuharrirEditor,
  memoryKeyValue,
  type Transport,
  type Uploader,
} from "../src/index.ts";

const para = (text: string): JSONObject => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const doc = (...blocks: JSONObject[]): JSONObject => ({ type: "doc", content: blocks });

function setup(options: Partial<ChatComposerOptions> = {}, content?: object) {
  const editor = createEditor({
    preset: "chat",
    ...(content ? { content: content as never } : {}),
  });
  const sent: ChatMessage[] = [];
  const composer = createChatComposer(editor, {
    onSubmit: (m) => {
      sent.push(m);
    },
    ...options,
  });
  return { editor, composer, sent };
}

const type = (editor: MuharrirEditor, text: string) => {
  editor.focus("end");
  editor.commands.insertText(text);
};
const enter = { key: "Enter" } as const;

afterEach(() => vi.useRealTimers());

describe("EC-CHT-01 · Enter sends, Shift+Enter is a newline", () => {
  it("submitOn 'enter': Enter sends, Shift+Enter and Alt+Enter are left to the editor", async () => {
    const { editor, composer, sent } = setup();
    type(editor, "hello");
    expect(composer.handleKeyDown({ ...enter, shiftKey: true })).toBe(false);
    expect(composer.handleKeyDown({ ...enter, altKey: true })).toBe(false);
    expect(sent).toHaveLength(0);
    expect(composer.handleKeyDown(enter)).toBe(true);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.text).toBe("hello");
    expect(editor.isEmpty()).toBe(true);
  });

  it("submitOn 'mod-enter': plain Enter is a newline, Ctrl/⌘+Enter sends", async () => {
    const { editor, composer, sent } = setup({ submitOn: "mod-enter" });
    type(editor, "hi");
    expect(composer.handleKeyDown(enter)).toBe(false);
    expect(composer.handleKeyDown({ ...enter, ctrlKey: true })).toBe(true);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    type(editor, "again");
    expect(composer.handleKeyDown({ ...enter, metaKey: true })).toBe(true);
    await vi.waitFor(() => expect(sent).toHaveLength(2));
  });

  it("inside a code block Enter stays a newline; Ctrl+Enter still sends", async () => {
    const { editor, composer, sent } = setup(
      {},
      doc({ type: "codeBlock", content: [{ type: "text", text: "x" }] }),
    );
    editor.focus("end");
    expect(composer.handleKeyDown(enter)).toBe(false);
    expect(composer.handleKeyDown({ ...enter, ctrlKey: true })).toBe(true);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
  });
});

describe("EC-CHT-02 · never sends during IME composition", () => {
  it("ignores Enter while composing (isComposing and keyCode 229)", () => {
    const { editor, composer, sent } = setup();
    type(editor, "こんにちは");
    expect(composer.handleKeyDown({ ...enter, isComposing: true })).toBe(false);
    expect(composer.handleKeyDown({ ...enter, keyCode: 229 })).toBe(false);
    expect(sent).toHaveLength(0);
    expect(editor.getText()).toBe("こんにちは");
  });
});

describe("EC-CHT-03 · send failure keeps everything and retries without duplicates", () => {
  it("keeps content, shows the error, reuses the idempotency key on retry, clears only on success", async () => {
    const keys: string[] = [];
    let fail = true;
    const { editor, composer } = setup({
      onSubmit: async (m) => {
        keys.push(m.idempotencyKey);
        if (fail) throw new Error("offline");
      },
    });
    type(editor, "important");
    const first = await composer.submit();
    expect(first).toMatchObject({ sent: false, reason: "failed", error: "offline" });
    expect(composer.state()).toMatchObject({ status: "error", error: "offline" });
    expect(editor.getText()).toBe("important");
    fail = false;
    const second = await composer.submit();
    expect(second.sent).toBe(true);
    expect(keys[1]).toBe(keys[0]);
    expect(editor.isEmpty()).toBe(true);
    // A different message gets a different key.
    type(editor, "next");
    await composer.submit();
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("editing after a failure starts a new attempt (new key) and clears the error", async () => {
    const keys: string[] = [];
    let fail = true;
    const { editor, composer } = setup({
      onSubmit: async (m) => {
        keys.push(m.idempotencyKey);
        if (fail) throw new Error("nope");
      },
    });
    type(editor, "a");
    await composer.submit();
    type(editor, "b");
    await vi.waitFor(() => expect(composer.state().status).toBe("idle"));
    fail = false;
    await composer.submit();
    expect(keys[1]).not.toBe(keys[0]);
  });
});

describe("EC-CHT-04 · double send", () => {
  it("a second submit while pending is refused; the composer is locked and the message goes out once", async () => {
    let release: () => void = () => undefined;
    const calls: string[] = [];
    const { editor, composer } = setup({
      onSubmit: (m) =>
        new Promise<void>((resolve) => {
          calls.push(m.text);
          release = resolve;
        }),
    });
    type(editor, "once");
    const a = composer.submit();
    const b = await composer.submit();
    expect(b).toEqual({ sent: false, reason: "pending" });
    expect(composer.handleKeyDown(enter)).toBe(true); // handled (swallowed), not re-sent
    expect(editor.mode).toBe("readOnly");
    release();
    expect((await a).sent).toBe(true);
    expect(calls).toEqual(["once"]);
    expect(editor.mode).toBe("edit");
  });
});

describe("EC-CHT-05 · drafts", () => {
  beforeEach(() => vi.useFakeTimers());

  it("saves debounced per conversation, restores on creation, clears on send, survives a failed send", async () => {
    const store = memoryKeyValue();
    const a = setup({ draft: { key: "c1", store, debounceMs: 500 } });
    type(a.editor, "half-written");
    await vi.advanceTimersByTimeAsync(499);
    expect(await store.get("c1")).toBeNull();
    await vi.advanceTimersByTimeAsync(2);
    expect(await store.get("c1")).not.toBeNull();
    a.composer.destroy();

    // "Reload": a fresh composer restores the draft…
    let fail = true;
    const b = setup({
      draft: { key: "c1", store, debounceMs: 500 },
      onSubmit: async () => {
        if (fail) throw new Error("x");
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(b.editor.getText()).toBe("half-written");
    // …a failed send keeps it…
    await b.composer.submit();
    expect(await store.get("c1")).not.toBeNull();
    // …a successful one deletes it.
    fail = false;
    await b.composer.submit();
    expect(await store.get("c1")).toBeNull();
  });

  it("switching conversation stores the old draft under its key and restores the new one", async () => {
    const store = memoryKeyValue();
    await store.set("c2", { v: 1, json: doc(para("for two")) });
    const { editor, composer } = setup({ draft: { key: "c1", store } });
    type(editor, "for one");
    await composer.setDraftKey("c2");
    expect(editor.getText()).toBe("for two");
    expect(JSON.stringify(await store.get("c1"))).toContain("for one");
    await composer.setDraftKey("c1");
    expect(editor.getText()).toBe("for one");
  });

  it("a restore never overwrites what the user typed meanwhile, and a broken store flags draftError", async () => {
    const slow = memoryKeyValue();
    await slow.set("c1", { v: 1, json: doc(para("old draft")) });
    const gate = new Promise<void>((r) => setTimeout(r, 50));
    const delayed = {
      ...slow,
      get: async <T extends never>(k: string) => (await gate, slow.get<T>(k)),
    };
    const { editor } = setup({ draft: { key: "c1", store: delayed as never } });
    type(editor, "typed first");
    await vi.advanceTimersByTimeAsync(100);
    expect(editor.getText()).toBe("typed first");

    const broken = { ...memoryKeyValue(), set: async () => Promise.reject(new Error("quota")) };
    const b = setup({ draft: { key: "c9", store: broken as never, debounceMs: 10 } });
    type(b.editor, "x");
    await vi.advanceTimersByTimeAsync(20);
    expect(b.composer.state().draftError).toBe(true);
    expect(b.editor.getText()).toBe("x");
  });

  it("edit mode never touches drafts", async () => {
    const store = memoryKeyValue();
    const { editor } = setup({ mode: "edit", draft: { key: "c1", store } });
    type(editor, "editing");
    await vi.advanceTimersByTimeAsync(2000);
    expect(await store.get("c1")).toBeNull();
  });
});

describe("EC-CHT-07 · attachments tray", () => {
  const uploader: Uploader = {
    sign: async (meta) => ({
      url: `https://up.example/${meta.key}`,
      publicUrl: `https://cdn.example/${meta.key}`,
    }),
  };
  const ok: Transport = async () => ({ status: 200 });
  const png = () =>
    new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])], "a.png", {
      type: "image/png",
    });

  it("uploads beside the message; submit waits for them and passes the final URLs", async () => {
    const { composer, sent, editor } = setup({ uploader, transport: ok });
    const added = await composer.addFiles([png()]);
    expect(added.added).toBe(1);
    type(editor, "see file");
    const out = await composer.submit();
    expect(out.sent).toBe(true);
    expect(sent[0]?.attachments).toHaveLength(1);
    expect(sent[0]?.attachments[0]).toMatchObject({ name: "a.png", kind: "image" });
    expect(sent[0]?.attachments[0]?.url).toContain("https://cdn.example/");
    expect(composer.state().attachments).toEqual([]);
  });

  it("an attachment alone is a message; limits and a missing uploader reject with a reason", async () => {
    const { composer, sent } = setup({ uploader, transport: ok, limits: { attachments: 1 } });
    const r = await composer.addFiles([png(), png()]);
    expect(r.added).toBe(1);
    expect(r.rejected).toEqual([{ name: "a.png", reason: "too-many" }]);
    expect((await composer.submit()).sent).toBe(true);
    expect(sent).toHaveLength(1);

    const none = setup();
    expect((await none.composer.addFiles([png()])).rejected[0]?.reason).toBe("unavailable");
  });

  it("a failed upload blocks sending until it is removed or retried; awaitUploads 'block' refuses while uploading", async () => {
    let fail = true;
    const flaky: Transport = async () => ({ status: fail ? 500 : 200 });
    const { composer, editor } = setup({ uploader, transport: flaky });
    await composer.addFiles([png()]);
    await vi.waitFor(() => expect(composer.state().attachments[0]?.status).toBe("failed"));
    type(editor, "text");
    expect(composer.state().canSend).toBe(false);
    expect(await composer.submit()).toMatchObject({ sent: false, reason: "failed" });
    fail = false;
    expect(composer.retryAttachment(composer.state().attachments[0]?.id ?? "")).toBe(true);
    await vi.waitFor(() => expect(composer.state().attachments[0]?.status).toBe("done"));
    expect(composer.state().canSend).toBe(true);

    const never: Transport = () => new Promise(() => undefined);
    const blocker = setup({ uploader, transport: never, awaitUploads: "block" });
    await blocker.composer.addFiles([png()]);
    type(blocker.editor, "t");
    expect(await blocker.composer.submit()).toEqual({ sent: false, reason: "uploading" });
  });
});

describe("EC-CHT-11 · quote / reply", () => {
  it("inserts a quoted block with attribution above the draft and keeps the draft", () => {
    const { editor, composer } = setup();
    type(editor, "my reply");
    composer.quote({ author: "Ada", text: "original\nsecond line" });
    const json = JSON.stringify(editor.getJSON());
    expect(json.indexOf("blockquote")).toBeLessThan(json.indexOf("my reply"));
    expect(editor.getText()).toContain("Ada");
    expect(editor.getText()).toContain("my reply");
    expect(editor.getMarkdown().output).toMatch(/^> \*\*Ada\*\*/);
  });
});

describe("EC-CHT-13 · typing indicator", () => {
  beforeEach(() => vi.useFakeTimers());

  it("emits true once per throttle window, false after silence or on send/blur, never carries content", async () => {
    const events: boolean[] = [];
    const { editor, composer } = setup({
      onTypingChange: (t) => events.push(t),
      typingThrottleMs: 3000,
    });
    for (let i = 0; i < 5; i++) {
      type(editor, "x");
      await vi.advanceTimersByTimeAsync(300);
    }
    expect(events).toEqual([true]);
    await vi.advanceTimersByTimeAsync(3100);
    expect(events).toEqual([true, false]);
    type(editor, "y");
    expect(events).toEqual([true, false, true]);
    await composer.submit();
    expect(events).toEqual([true, false, true, false]);
    type(editor, "z");
    composer.blur();
    expect(events.at(-1)).toBe(false);
  });
});

describe("EC-CHT-14 · one snapshot, every format", () => {
  it("json, markdown and text come from the same content; mentions are structured", async () => {
    const { composer, sent } = setup(
      {},
      doc({
        type: "paragraph",
        content: [
          { type: "text", text: "hi ", marks: [] },
          { type: "text", text: "bold", marks: [{ type: "bold" }] },
        ],
      }),
    );
    await composer.submit();
    const m = sent[0];
    expect(m?.text).toBe("hi bold");
    expect(m?.markdown).toContain("**bold**");
    expect(JSON.stringify(m?.json)).toContain('"bold"');
    expect(m?.mentions).toEqual([]);
    expect(m?.idempotencyKey).toMatch(/^[0-9A-Za-z]{12}$/);
  });
});

describe("EC-CHT-15 · limits and counters", () => {
  it("counts graphemes and words, flags over-limit, refuses to send, and shows the counter near the limit", async () => {
    const { editor, composer } = setup({ limits: { characters: 10, words: 3 } });
    type(editor, "👍 hello");
    // An emoji is one character but not a word (Intl.Segmenter): "👍 hello" is 7 characters, 1 word.
    expect(composer.state()).toMatchObject({ characters: 7, words: 1, nearLimit: false });
    type(editor, " wor");
    expect(composer.state().nearLimit).toBe(true);
    type(editor, "ld and more");
    const s = composer.state();
    expect(s.over.characters).toBe(true);
    expect(s.over.words).toBe(true);
    expect(s.canSend).toBe(false);
    expect(await composer.submit()).toEqual({ sent: false, reason: "over-limit" });
  });

  it("whitespace-only is empty; a composer without limits never counts until asked", () => {
    const { editor, composer } = setup();
    expect(composer.state().canSend).toBe(false);
    type(editor, "   ");
    expect(composer.state().empty).toBe(true);
    const spy = vi.spyOn(editor, "getText");
    type(editor, "x");
    spy.mockClear();
    const s = composer.state();
    expect(s.canSend).toBe(true);
    const callsForState = spy.mock.calls.length;
    expect(s.characters).toBe(4);
    expect(spy.mock.calls.length).toBeGreaterThan(callsForState); // counting happened on read, not on state()
  });
});

describe("EC-CHT-10 · edit mode (Enter saves, Esc cancels)", () => {
  it("Enter saves, Escape cancels, no draft, no attachments required", async () => {
    const cancelled = vi.fn();
    const { composer, sent } = setup({ mode: "edit", onCancel: cancelled }, doc(para("edit me")));
    expect(composer.handleKeyDown({ key: "Escape" })).toBe(true);
    expect(cancelled).toHaveBeenCalledOnce();
    expect(composer.handleKeyDown({ ...enter, shiftKey: false })).toBe(true);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.text).toBe("edit me");
  });
});

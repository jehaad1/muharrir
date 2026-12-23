import { describe, expect, it } from "vitest";
import { createEditor } from "../src/index.ts";
import { seededRng } from "../src/internal/env.ts";

const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

describe("editor (headless)", () => {
  it("creates headless in Node with ids assigned synchronously", () => {
    const ed = createEditor({
      content: { type: "doc", content: [para("a"), para("b")] },
      rng: seededRng(1),
    });
    const ids = (ed.getJSON({ compact: false })["content"] as Array<{ attrs: { id: string } }>).map(
      (n) => n.attrs.id,
    );
    expect(ids).toHaveLength(2);
    expect(ids.every((i) => /^[0-9A-Za-z]{12}$/.test(i))).toBe(true);
    expect(new Set(ids).size).toBe(2);
    ed.destroy();
  });

  it("runs commands, undo and redo headlessly", () => {
    const ed = createEditor({ content: { type: "doc", content: [para("hello")] } });
    ed.selection.set(1, 6);
    expect(ed.commands.toggleBold()).toBe(true);
    expect(ed.getHTML()).toContain("<strong>hello</strong>");
    expect(ed.commands.undo()).toBe(true);
    expect(ed.getHTML()).not.toContain("strong");
    expect(ed.commands.redo()).toBe(true);
    expect(ed.getHTML()).toContain("<strong>");
    ed.destroy();
  });

  it("splits a block keeping the first id and giving the second a new unique id", () => {
    const ed = createEditor({ content: { type: "doc", content: [para("abcd")] } });
    const before = (
      ed.getJSON({ compact: false })["content"] as Array<{ attrs: { id: string } }>
    )[0]?.attrs.id;
    ed.tiptap.commands.splitBlock();
    const after = (
      ed.getJSON({ compact: false })["content"] as Array<{ attrs: { id: string } }>
    ).map((n) => n.attrs.id);
    expect(after).toHaveLength(2);
    expect(after[0]).toBe(before);
    expect(after[1]).not.toBe(before);
    ed.destroy();
  });

  it("enforces read-only on programmatic transactions", () => {
    const ed = createEditor({ content: { type: "doc", content: [para("x")] }, mode: "readOnly" });
    ed.selection.set(1, 2);
    expect(ed.commands.toggleBold()).toBe(false);
    ed.setMode("edit");
    expect(ed.commands.toggleBold()).toBe(true);
    ed.destroy();
  });

  it("blocks API: insert, update, move, duplicate, remove each as one undo step", () => {
    const ed = createEditor({ content: { type: "doc", content: [para("one"), para("two")] } });
    const [a, b] = ed.blocks.list().map((r) => r.id);
    expect(a && b).toBeTruthy();
    if (!a || !b) return;
    const [c] = ed.blocks.insert(
      { type: "heading", attrs: { level: 2 }, text: "Title" },
      { before: a },
    );
    expect(c).toBeTruthy();
    expect(ed.blocks.list().map((r) => r.type)).toEqual(["heading", "paragraph", "paragraph"]);
    ed.blocks.update(b, { text: "TWO" });
    expect(ed.blocks.get(b)?.text).toBe("TWO");
    ed.blocks.move(b, { before: a });
    expect(ed.blocks.list().map((r) => r.id)).toEqual([c, b, a]);
    const [dup] = ed.blocks.duplicate(a);
    expect(dup && dup !== a).toBe(true);
    expect(ed.blocks.list()).toHaveLength(4);
    ed.blocks.remove(dup as never);
    expect(ed.blocks.list()).toHaveLength(3);
    ed.commands.undo();
    expect(ed.blocks.list()).toHaveLength(4);
    ed.destroy();
  });

  it("emits a debounced change event with lazy block changes", async () => {
    const events: unknown[] = [];
    const ed = createEditor({
      content: { type: "doc", content: [para("a")] },
      change: { idleMs: 5, maxWaitMs: 20 },
      onChange: (e) => events.push(e),
    });
    ed.blocks.insert({ type: "paragraph", text: "b" }, { endOf: "doc" });
    ed.flush();
    expect(events).toHaveLength(1);
    const ev = events[0] as {
      changes(): Array<{ kind: string }>;
      dirty: boolean;
      getText(): string;
    };
    expect(ev.changes().map((c) => c.kind)).toEqual(["insert"]);
    expect(ev.dirty).toBe(true);
    expect(ev.getText()).toBe("a\n\nb");
    ed.destroy();
  });

  it("delivers the last batch of typing when it is destroyed, instead of dropping it", () => {
    const texts: string[] = [];
    const ed = createEditor({
      content: { type: "doc", content: [para("a")] },
      change: { idleMs: 10_000, maxWaitMs: 60_000 },
      onChange: (e) => texts.push(e.getText()),
    });
    ed.blocks.insert({ type: "paragraph", text: "typed just now" }, { endOf: "doc" });
    expect(texts).toHaveLength(0);
    ed.destroy();
    expect(texts).toEqual(["a\n\ntyped just now"]);
    // Nothing pending: a second destroy, or a destroy with no edits, reports nothing.
    ed.destroy();
    expect(texts).toHaveLength(1);
  });

  it("sanitizes hostile content and reports issues", () => {
    const issues: unknown[] = [];
    const ed = createEditor({
      content: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "x",
                marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }, { type: "nope" }],
              },
            ],
          },
          {
            type: "mystery",
            content: [{ type: "paragraph", content: [{ type: "text", text: "kept" }] }],
          },
        ],
      },
      onLoadIssues: (i) => issues.push(...i),
    });
    expect(ed.getHTML()).not.toContain("javascript");
    expect(ed.getText()).toContain("kept");
    expect(issues.length).toBeGreaterThanOrEqual(2);
    ed.destroy();
  });
});

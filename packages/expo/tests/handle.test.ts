import { createEditor, type MuharrirEditor } from "@muharrir/core";
import { describe, expect, it } from "vitest";
import { createDomHandle, type DomEvent, isRunnableCommand } from "../src/index.ts";

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

function setup(text = "hello world"): {
  editor: MuharrirEditor;
  events: DomEvent[];
  handle: ReturnType<typeof createDomHandle>;
} {
  const editor = createEditor({ preset: "blocks", content: doc(text) });
  const events: DomEvent[] = [];
  const handle = createDomHandle(
    () => editor,
    (e) => events.push(e),
  );
  return { editor, events, handle };
}

describe("EC-EXP-03 · the native handle never throws", () => {
  it("answers requestSnapshot with the document as a snapshot event", () => {
    const { handle, events, editor } = setup();
    handle.requestSnapshot("r1");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ name: "snapshot", payload: { requestId: "r1" } });
    const payload = events[0]?.payload as { json: { content: unknown[] } };
    expect(JSON.stringify(payload.json)).toBe(JSON.stringify(editor.getJSON()));
  });

  it("runs allow-listed commands with JSON args and refuses everything else with an error event", () => {
    const { handle, events, editor } = setup();
    editor.selection.set(1, 6);
    handle.runCommand("toggleBold");
    expect(editor.activeState().marks).toContain("bold");
    handle.runCommand("insertText", ["!"]);
    expect(editor.getText()).toContain("!");
    expect(events).toEqual([]);
    handle.runCommand("destroy");
    handle.runCommand("constructor");
    expect(events.map((e) => (e.payload as { code: string }).code)).toEqual([
      "E_UNSUPPORTED",
      "E_UNSUPPORTED",
    ]);
    expect(isRunnableCommand("toggleBold")).toBe(true);
    expect(isRunnableCommand("__proto__")).toBe(false);
  });

  it("inserts blocks at the end and replaces content through the editor's own validation", () => {
    const { handle, events, editor } = setup("one");
    handle.insertBlock({ type: "paragraph", text: "two" });
    expect(editor.getText()).toContain("two");
    handle.insertBlock({ type: "noSuchBlock" });
    expect(events.at(-1)).toMatchObject({ name: "error", payload: { code: "E_INVALID_ARGUMENT" } });
    handle.setContent(doc("replaced"));
    expect(editor.getText()).toBe("replaced");
  });

  it("reports a missing or destroyed editor instead of throwing", () => {
    const events: DomEvent[] = [];
    const none = createDomHandle(
      () => null,
      (e) => events.push(e),
    );
    none.focus();
    none.requestSnapshot("x");
    expect(events.map((e) => (e.payload as { code: string }).code)).toEqual([
      "E_DESTROYED",
      "E_DESTROYED",
    ]);
    const editor = createEditor({ preset: "blocks", content: doc("a") });
    editor.destroy();
    const gone = createDomHandle(
      () => editor,
      (e) => events.push(e),
    );
    gone.blur();
    expect(events).toHaveLength(3);
  });
});

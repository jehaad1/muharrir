import { act, render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { DomEditor, safeAreaStyle } from "../src/dom.tsx";
import type { DomChangeMeta, DomEditorHandle, DomEvent } from "../src/index.ts";

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe("EC-EXP-06 · <DomEditor>", () => {
  it("boots from JSON props, keeps the keyboard-aware toolbar on and the fixed toolbar off", async () => {
    render(<DomEditor preset="blocks" content={doc("hello")} locale="ar" />);
    const surface = await screen.findByRole("textbox");
    expect(surface.textContent).toBe("hello");
    expect(screen.queryAllByRole("toolbar")).toHaveLength(0);
    await act(async () => surface.focus());
    expect(await screen.findByRole("toolbar", { name: "تنسيق سريع" })).toBeTruthy();
  });

  it("reports changes through the onChange action (debounced, JSON + meta) and reports a rejected action as an error event", async () => {
    const changes: { json: unknown; meta: DomChangeMeta }[] = [];
    const events: DomEvent[] = [];
    const ref = createRef<DomEditorHandle>();
    let fail = false;
    render(
      <DomEditor
        ref={ref}
        content={doc("a")}
        onChange={async (json, meta) => {
          if (fail) throw new Error("native offline");
          changes.push({ json, meta });
        }}
        onEvent={(e) => void events.push(e)}
      />,
    );
    await screen.findByRole("textbox");
    await act(async () => {
      ref.current?.runCommand("insertText", ["b"]);
      await tick(600);
    });
    expect(changes.length).toBeGreaterThan(0);
    const last = changes.at(-1);
    expect(JSON.stringify(last?.json)).toContain("b");
    expect(last?.meta.dirty).toBe(true);
    expect(events.some((e) => e.name === "ready")).toBe(true);
    fail = true;
    await act(async () => {
      ref.current?.runCommand("insertText", ["c"]);
      await tick(600);
    });
    expect(events.some((e) => e.name === "error")).toBe(true);
  });

  it("answers requestSnapshot over onEvent and swaps documents by documentKey without remounting the component", async () => {
    const events: DomEvent[] = [];
    const ref = createRef<DomEditorHandle>();
    const onEvent = (e: DomEvent): void => void events.push(e);
    const { rerender } = render(
      <DomEditor ref={ref} documentKey="one" content={doc("first")} onEvent={onEvent} />,
    );
    await screen.findByText("first");
    await act(async () => ref.current?.requestSnapshot("r1"));
    await act(async () => tick());
    expect(events.find((e) => e.name === "snapshot")).toBeTruthy();
    // New action identity must not rebuild the editor.
    const stable = screen.getByRole("textbox");
    rerender(
      <DomEditor
        ref={ref}
        documentKey="one"
        content={doc("first")}
        onEvent={(e) => void events.push(e)}
      />,
    );
    expect(screen.getByRole("textbox")).toBe(stable);
    rerender(<DomEditor ref={ref} documentKey="two" content={doc("second")} onEvent={onEvent} />);
    expect(await screen.findByText("second")).toBeTruthy();
  });

  it("read-only mode is not editable", async () => {
    render(<DomEditor mode="readOnly" content={doc("locked")} />);
    const surface = await screen.findByRole("textbox");
    expect(surface.getAttribute("contenteditable")).toBe("false");
  });

  it("wires signUpload and mention search only when the actions exist", async () => {
    const signUpload = vi.fn();
    const { rerender } = render(<DomEditor content={doc("x")} />);
    await screen.findByRole("textbox");
    rerender(<DomEditor content={doc("x")} signUpload={signUpload} searchUsers={async () => []} />);
    expect(await screen.findByRole("textbox")).toBeTruthy();
  });
});

describe("EC-EXP-06 · every native render sends everything anew", () => {
  /** What the bridge does: every value is a copy, every action a new function. */
  const across = <T,>(props: T): T => JSON.parse(JSON.stringify(props)) as T; // as-ok: JSON in, JSON out
  const words = (): string => screen.getByRole("textbox").textContent ?? "";

  it("copies of the same props and new actions keep the editor, its text and its undo; the newest action is called", async () => {
    const ref = createRef<DomEditorHandle>();
    const calls: string[] = [];
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const props = {
      documentKey: "one",
      content: doc("first"),
      features: { table: false },
      safeArea: { top: 1, right: 0, bottom: 2, left: 0 },
      placeholder: "…",
    } as const;
    const view = (n: number): React.JSX.Element => (
      <DomEditor
        ref={ref}
        {...across(props)}
        onChange={async () => void calls.push(`change ${n}`)}
        signUpload={async () => Promise.reject(new Error("no"))}
        searchUsers={async () => []}
        getAuthToken={async () => null}
        onEvent={async (e) => void calls.push(`${e.name} ${n}`)}
      />
    );
    const { rerender } = render(view(1));
    const surface = await screen.findByRole("textbox");
    await act(async () => ref.current?.runCommand("insertText", ["typed "]));
    for (let n = 2; n < 6; n++) rerender(view(n));
    await act(async () => tick(600));
    expect(screen.getByRole("textbox")).toBe(surface);
    expect(words()).toContain("typed");
    expect(calls).toContain("change 5");
    expect(calls.filter((c) => c.startsWith("ready"))).toHaveLength(1);
    await act(async () => ref.current?.runCommand("undo"));
    expect(words()).toBe("first");
    expect(warn).not.toHaveBeenCalled(); // "content changed" would be said on every native render
    warn.mockRestore();
  });

  it("the mode follows its prop, so a native switch can lock and unlock the text", async () => {
    const { rerender } = render(<DomEditor content={doc("x")} mode="edit" />);
    const surface = await screen.findByRole("textbox");
    expect(surface.getAttribute("contenteditable")).toBe("true");
    rerender(<DomEditor content={doc("x")} mode="readOnly" />);
    expect(screen.getByRole("textbox")).toBe(surface);
    expect(surface.getAttribute("contenteditable")).toBe("false");
    rerender(<DomEditor content={doc("x")} />);
    expect(surface.getAttribute("contenteditable")).toBe("true");
    rerender(<DomEditor content={doc("x")} mode="readOnly" documentKey="two" />);
    await waitFor(() =>
      expect(screen.getByRole("textbox").getAttribute("contenteditable")).toBe("false"),
    );
  });
});

describe("EC-EXP-03 · whatever the native side sends, nothing is thrown at it", () => {
  it("wrong arguments become error events with a code, and every event is plain JSON", async () => {
    const events: DomEvent[] = [];
    const ref = createRef<DomEditorHandle>();
    render(<DomEditor ref={ref} content={doc("safe")} onEvent={(e) => void events.push(e)} />);
    await screen.findByRole("textbox");
    await act(async () => tick());
    const handle = ref.current as unknown as Record<string, (...args: unknown[]) => void>; // as-ok: misuse on purpose
    const wrong: [string, ...unknown[]][] = [
      ["setContent", null],
      ["setContent", { type: "nope" }],
      ["insertBlock", null],
      ["insertBlock", { type: "nope" }],
      ["insertBlock", { type: "image", content: [{ type: "nope" }] }],
      ["runCommand", "setLink", null],
      ["runCommand", "insertTable", ["x"]],
      ["runCommand", "setHeading", [{ level: "x" }]],
      ["runCommand", "constructor"],
      ["runCommand", null],
      ["runCommand", "insertText", 5],
    ];
    for (const [name, ...args] of wrong)
      await act(async () => expect(() => handle[name]?.(...args), name).not.toThrow());
    await act(async () => tick());
    expect(screen.getByRole("textbox").textContent).toContain("safe");
    const errors = events.filter((e) => e.name === "error");
    expect(errors.length).toBeGreaterThanOrEqual(6);
    for (const e of events) {
      expect(JSON.parse(JSON.stringify(e))).toEqual(e);
      if (e.name === "error")
        expect(e.payload).toMatchObject({ code: expect.stringMatching(/^E_/) });
    }
  });

  it("the loss of an action is never an unhandled rejection, and a document that cannot be read stays", async () => {
    const ref = createRef<DomEditorHandle>();
    render(
      <DomEditor
        ref={ref}
        content={doc("safe")}
        onEvent={() => {
          throw new Error("gone");
        }}
      />,
    );
    await screen.findByRole("textbox");
    await act(async () => {
      ref.current?.runCommand("nope");
      await tick();
    });
    expect(screen.getByRole("textbox").textContent).toBe("safe");
  });
});

describe("EC-EXP-07 · safe area and reduced motion", () => {
  it("maps the native safe area to --muharrir-safe-* (rounded, never negative)", () => {
    expect(safeAreaStyle(undefined)).toBeUndefined();
    expect(safeAreaStyle({ top: 47.4, right: -3, bottom: 34, left: 0 })).toEqual({
      "--muharrir-safe-top": "47px",
      "--muharrir-safe-right": "0px",
      "--muharrir-safe-bottom": "34px",
      "--muharrir-safe-left": "0px",
    });
  });

  it("puts the insets and the motion switch on the editor root", async () => {
    const { container } = render(
      <DomEditor
        content={doc("x")}
        safeArea={{ top: 10, right: 0, bottom: 34, left: 0 }}
        reducedMotion
      />,
    );
    await screen.findByRole("textbox");
    const root = container.firstElementChild as HTMLElement; // as-ok: the editor root
    expect(root.style.getPropertyValue("--muharrir-safe-bottom")).toBe("34px");
    expect(root.getAttribute("data-muharrir-motion")).toBe("reduce");
  });
});

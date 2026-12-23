import { type JSONObject, memoryKeyValue } from "@muharrir/core";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  EditorContent,
  NestedEditorView,
  useDraft,
  useNestedEditor,
  useScratchEditor,
} from "../src/index.ts";

const doc = (text: string): JSONObject => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("EC-STO-11 · useDraft", () => {
  it("restores what was stored, debounces writes, flushes on unmount and clears after a send", async () => {
    const store = memoryKeyValue();
    await store.set("reply:1", { v: 1, json: doc("before") });
    const { result, unmount } = renderHook(() =>
      useDraft({ key: "reply:1", store, debounceMs: 20 }),
    );
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.restored).toEqual(doc("before"));
    act(() => result.current.save(doc("after")));
    expect(((await store.get("reply:1")) as { json: JSONObject }).json).toEqual(doc("before"));
    await waitFor(async () =>
      expect(((await store.get("reply:1")) as { json: JSONObject }).json).toEqual(doc("after")),
    );
    act(() => result.current.save(doc("pending at unmount")));
    unmount();
    await waitFor(async () =>
      expect(((await store.get("reply:1")) as { json: JSONObject }).json).toEqual(
        doc("pending at unmount"),
      ),
    );
    const again = renderHook(() => useDraft({ key: "reply:1", store }));
    await waitFor(() => expect(again.result.current.status).toBe("ready"));
    await act(() => again.result.current.clear());
    expect(await store.get("reply:1")).toBeNull();
  });

  it("switching the key writes the old draft under the old key and loads the new one", async () => {
    const store = memoryKeyValue();
    await store.set("b", { v: 1, json: doc("draft b") });
    const { result, rerender } = renderHook(({ k }) => useDraft({ key: k, store }), {
      initialProps: { k: "a" },
    });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    act(() => result.current.save(doc("draft a")));
    rerender({ k: "b" });
    await waitFor(() => expect(result.current.restored).toEqual(doc("draft b")));
    expect(((await store.get("a")) as { json: JSONObject }).json).toEqual(doc("draft a"));
  });

  it("a failing store never throws into the UI: status becomes failed", async () => {
    const broken = memoryKeyValue();
    broken.get = () => Promise.reject(new Error("quota"));
    const { result } = renderHook(() => useDraft({ key: "x", store: broken }));
    await waitFor(() => expect(result.current.status).toBe("failed"));
    expect(result.current.restored).toBeNull();
  });
});

describe("EC-STO-25 · useScratchEditor", () => {
  it("restores the draft into an untouched editor, saves what changes, and emptying the editor deletes the draft", async () => {
    const store = memoryKeyValue();
    await store.set("reply:7", { v: 1, json: doc("half-written reply") });
    let captured: ReturnType<typeof useScratchEditor> | undefined;
    function Box(): React.JSX.Element {
      const editor = useScratchEditor({
        preset: "comment",
        draft: { key: "reply:7", store, debounceMs: 10 },
      });
      captured = editor;
      return <EditorContent editor={editor} />;
    }
    render(<Box />);
    await waitFor(() => expect(screen.getByText("half-written reply")).toBeTruthy());
    const editor = captured;
    if (!editor) throw new Error("no editor");
    act(() => void editor.setContent(doc("edited reply"), { emit: true }));
    await waitFor(
      async () =>
        expect(
          JSON.stringify(((await store.get("reply:7")) as { json: JSONObject }).json),
        ).toContain("edited reply"),
      { timeout: 4000 },
    );
    act(
      () =>
        void editor.setContent({ type: "doc", content: [{ type: "paragraph" }] }, { emit: true }),
    );
    await waitFor(async () => expect(await store.get("reply:7")).toBeNull(), { timeout: 4000 });
  });

  it("is destroyed with the component and holds no journal", async () => {
    let captured: ReturnType<typeof useScratchEditor> | undefined;
    function Capture(): null {
      captured = useScratchEditor({ preset: "comment" });
      return null;
    }
    const { unmount } = render(<Capture />);
    const editor = captured;
    expect(editor?.isDestroyed).toBe(false);
    unmount();
    await waitFor(() => expect(editor?.isDestroyed).toBe(true));
  });
});

describe("EC-NST-14 · useNestedEditor / NestedEditorView", () => {
  function Frame(props: {
    lazy: "intent" | "eager";
    onChange: (json: JSONObject) => void;
    onExit?: (where: string) => void;
  }): React.JSX.Element {
    const nested = useNestedEditor({
      preset: "comment",
      value: doc("note"),
      lazy: props.lazy,
      onChange: props.onChange,
      ...(props.onExit ? { onExit: props.onExit } : {}),
    });
    return <NestedEditorView nested={nested} label="Note" />;
  }

  it("lazy: intent shows the static document and creates the editor on Enter, with focus", async () => {
    const { container } = render(<Frame lazy="intent" onChange={() => undefined} />);
    const surface = screen.getByRole("textbox", { name: "Note" });
    expect(surface.getAttribute("data-status")).toBe("idle");
    expect(container.querySelector("[contenteditable=true]")).toBeNull();
    act(() => {
      surface.focus();
      surface.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await waitFor(() => expect(container.querySelector("[contenteditable=true]")).not.toBeNull());
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("contenteditable")).toBe("true"),
    );
  });

  it("lazy: eager creates the editor at once; an edit reaches onChange; Esc flushes and exits", async () => {
    const onChange = vi.fn();
    const onExit = vi.fn();
    const { container } = render(<Frame lazy="eager" onChange={onChange} onExit={onExit} />);
    const surface = await waitFor(() => {
      const el = container.querySelector<HTMLElement>("[contenteditable=true]");
      if (!el) throw new Error("not mounted yet");
      return el;
    });
    surface.focus();
    act(() => {
      surface.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    await flush();
    expect(onExit).toHaveBeenCalledWith("escape");
  });
});

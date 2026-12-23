// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorView } from "../src/kernel/index.ts";
import { nativeCaretEvents } from "../src/kernel/native-caret.ts";

/** A view whose browser caret can be somewhere ProseMirror has not heard of. */
function fakeView() {
  const view = {
    dom: document.createElement("div"),
    focused: false,
    composing: false,
    isDestroyed: false,
    caretIsKnown: true,
    hasFocus: () => true,
    domSelectionRange: () => null,
    /** Writes the editor's caret over the browser's. */
    focus: vi.fn(),
    domObserver: {
      currentSelection: { eq: (): boolean => view.caretIsKnown },
      /** Reads the browser's caret. */
      flush: vi.fn(() => {
        view.caretIsKnown = true;
      }),
      stop: vi.fn(),
      start: vi.fn(),
    },
  };
  return view;
}
const asView = (view: unknown): EditorView => view as EditorView;

describe("EC-SEL-21 · the check 20 ms after the focus", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("takes the browser's caret once a key was pressed, and never writes over it", () => {
    const events = nativeCaretEvents();
    const view = fakeView();
    events.focus(asView(view));
    // ProseMirror's own check starts only while it does not know of the focus.
    expect(view.focused).toBe(true);
    expect(view.dom.className).toBe("ProseMirror-focused");
    vi.advanceTimersByTime(12);
    events.keydown(asView(view));
    view.caretIsKnown = false; // the browser moved the caret for the key; `selectionchange` is on its way
    view.domObserver.flush.mockClear();
    vi.advanceTimersByTime(10);
    expect(view.domObserver.flush).toHaveBeenCalledTimes(1);
    expect(view.focus).not.toHaveBeenCalled();
  });

  it("puts the editor's caret back when the browser moved it on focus alone", () => {
    const events = nativeCaretEvents();
    const view = fakeView();
    events.keydown(asView(view)); // a key before the focus does not count
    events.focus(asView(view));
    view.caretIsKnown = false;
    view.domObserver.flush.mockClear();
    vi.advanceTimersByTime(25);
    expect(view.focus).toHaveBeenCalledTimes(1);
    expect(view.domObserver.flush).not.toHaveBeenCalled();
  });

  it("does nothing when the caret is where the editor thinks, or the editor is gone", () => {
    for (const gone of [false, true]) {
      const events = nativeCaretEvents();
      const view = fakeView();
      events.focus(asView(view));
      view.isDestroyed = gone;
      view.caretIsKnown = !gone;
      vi.advanceTimersByTime(25);
      expect(view.focus).not.toHaveBeenCalled();
      expect(view.domObserver.flush).not.toHaveBeenCalled();
    }
  });
});

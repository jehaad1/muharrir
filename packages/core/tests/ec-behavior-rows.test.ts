// @vitest-environment jsdom
import { generateDoc, press, type as typeText } from "@muharrir/testing";
import { afterEach, describe, expect, it } from "vitest";
import { build, createEditor, type JSONObject, type MuharrirEditor } from "../src/index.ts";

const T = build.text;
const open: MuharrirEditor[] = [];
function mk(content: JSONObject, preset: "blocks" | "inline" = "blocks"): MuharrirEditor {
  const e = createEditor({ preset, content });
  const el = document.createElement("div");
  document.body.append(el);
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

const beforeInput = (e: MuharrirEditor, inputType: string): InputEvent => {
  const ev = new InputEvent("beforeinput", { inputType, bubbles: true, cancelable: true });
  e.tiptap.view.dom.dispatchEvent(ev);
  return ev;
};
describe("EC-INP-24 · native undo/redo inputs", () => {
  it("beforeinput historyUndo / historyRedo run the editor's undo and redo and are canceled", () => {
    const e = mk(build.doc(build.p(T("base"))));
    e.selection.set(5);
    typeText(e, " one");
    e.commands.insertText(" two");
    expect(e.getText()).toBe("base one two");
    const undo = beforeInput(e, "historyUndo");
    expect(undo.defaultPrevented).toBe(true);
    expect(e.getText()).not.toContain("two");
    const redo = beforeInput(e, "historyRedo");
    expect(redo.defaultPrevented).toBe(true);
    expect(e.getText()).toBe("base one two");
  });

  it("other input types are left alone", () => {
    const e = mk(build.doc(build.p(T("base"))));
    expect(beforeInput(e, "insertText").defaultPrevented).toBe(false);
    expect(beforeInput(e, "deleteContentBackward").defaultPrevented).toBe(false);
  });

  it("nothing to undo is harmless, and a read-only editor never changes", () => {
    const e = mk(build.doc(build.p(T("base"))));
    expect(beforeInput(e, "historyUndo").defaultPrevented).toBe(true);
    expect(e.getText()).toBe("base");
    e.setMode("readOnly");
    expect(beforeInput(e, "historyUndo").defaultPrevented).toBe(true);
    expect(e.getText()).toBe("base");
  });
});

describe("EC-INP-23 · undo during an IME composition", () => {
  it("Mod-z and a native history input do not undo while a composition is open", () => {
    const e = mk(build.doc(build.p(T("base"))));
    e.selection.set(5);
    e.commands.insertText("!");
    expect(e.getText()).toBe("base!");
    e.tiptap.view.dom.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    expect(e.tiptap.view.composing).toBe(true);
    press(e, "z", { mod: true });
    expect(beforeInput(e, "historyUndo").defaultPrevented).toBe(true);
    expect(e.getText()).toBe("base!"); // the composition is not torn down by an undo
    e.tiptap.view.dom.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    beforeInput(e, "historyUndo");
    expect(e.getText()).toBe("base");
  });
});

describe("EC-SEL-10 · selection spanning a closed toggle", () => {
  const doc = (): JSONObject =>
    build.doc(
      build.p(T("before")),
      build.node(
        "toggle",
        { open: false, id: "togtogtogtog" },
        build.node("toggleSummary", {}, T("summary")),
        build.node("toggleContent", {}, build.p(T("hidden body"))),
      ),
      build.p(T("after")),
    );
  const selectAcross = (e: MuharrirEditor): void =>
    e.selection.set(1, e.tiptap.state.doc.content.size - 1);

  it("copy (text, Markdown, JSON, HTML) includes the hidden content", () => {
    const e = mk(doc());
    selectAcross(e);
    for (const format of ["text", "markdown", "json", "html"] as const)
      expect(e.clipboard.serialize(format), format).toContain("hidden body");
  });

  it("an operation on the selection reaches the hidden content too: deleting it removes the body", () => {
    const e = mk(doc());
    selectAcross(e);
    e.tiptap.view.dispatch(e.tiptap.state.tr.deleteSelection());
    expect(e.getText()).not.toContain("hidden body");
    expect(e.getText()).not.toContain("summary");
    e.commands.undo();
    expect(e.getText()).toContain("hidden body"); // one undo step brings everything back
  });

  it("the ends of the selection stay visible: the toggle is not forced open", () => {
    const e = mk(doc());
    selectAcross(e);
    expect(e.tiptap.state.selection.from).toBe(1);
    expect(e.tiptap.view.dom.querySelector('[data-id="togtogtogtog"][data-open]')).toBeNull();
  });
});

describe("EC-LST-12 · a 10k-item list", () => {
  const list = (n: number): JSONObject =>
    build.doc(
      build.node(
        "bulletList",
        {},
        ...Array.from({ length: n }, (_, i) => build.node("listItem", {}, build.p(T(`item ${i}`)))),
      ),
    );
  const middle = (e: MuharrirEditor, n: number): number => {
    let target = -1;
    let seen = 0;
    e.tiptap.state.doc.descendants((node, pos) => {
      if (node.type.name === "paragraph" && seen++ === Math.floor(n / 2)) target = pos + 2;
    });
    return target;
  };

  it("indenting one item and outdenting it again costs the edit, not the list (model and plugins, DOM aside)", () => {
    // Unmounted editors: the transaction pipeline without ProseMirror's DOM reconciliation, which is browser work.
    const headless = (n: number): MuharrirEditor => {
      const e = createEditor({ preset: "blocks", content: list(n) });
      open.push(e);
      return e;
    };
    const small = headless(1000);
    const large = headless(10_000);
    small.selection.set(middle(small, 1000));
    large.selection.set(middle(large, 10_000));
    const cycle = (e: MuharrirEditor): number => {
      const started = performance.now();
      expect(e.commands.indentBlock()).toBe(true);
      expect(e.commands.outdentBlock()).toBe(true);
      return performance.now() - started;
    };
    // One step of each size in turn, after a warm-up, and the fastest of each: a busy machine only ever adds time, and
    // the medians of the two sizes do not suffer from it alike (measured: up to 13 with eight runs at once).
    const rounds = Array.from({ length: 80 }, () => [cycle(small), cycle(large)]).slice(20);
    const fastest = (i: number): number => Math.min(...rounds.map((r) => r[i] ?? Number.NaN));
    const ratio = fastest(1) / fastest(0);
    expect(ratio).toBeLessThan(8); // 10× the items: measured 3–6× (array copies); a whole-list rebuild is ≥ 10×
    expect(large.blocks.list({ type: "listItem" })).toHaveLength(10_000);
  }, 60_000);

  it("Tab and Shift-Tab in the mounted editor nest and restore exactly one item, one undo step each", () => {
    const e = mk(list(2000));
    e.selection.set(middle(e, 2000));
    const depth = (): number => e.tiptap.state.selection.$from.depth;
    const before = depth();
    expect(press(e, "Tab")).toBe(true);
    expect(depth()).toBeGreaterThan(before);
    expect(press(e, "Tab", { shift: true })).toBe(true);
    expect(depth()).toBe(before);
    e.commands.undo();
    expect(depth()).toBeGreaterThan(before); // undo steps back through the outdent only
  }, 60_000);
});

describe("EC-UND-01 · fast structural key presses are separate undo steps", () => {
  it("Tab, Tab, Tab on a paragraph and then undo once leaves two indent levels", () => {
    const e = mk(build.doc(build.p(T("indent me"))));
    e.selection.set(3);
    const indent = (): unknown => e.tiptap.state.selection.$from.parent.attrs["indent"] ?? 0;
    for (let i = 0; i < 3; i++) expect(press(e, "Tab")).toBe(true);
    expect(indent()).toBe(3);
    e.commands.undo();
    expect(indent()).toBe(2);
    e.commands.undo();
    expect(indent()).toBe(1);
  });

  it("a block-type shortcut straight after typing is its own undo step", () => {
    const e = mk(build.doc(build.p(T("title"))));
    e.selection.set(6);
    typeText(e, " more");
    press(e, "1", { mod: true, alt: true }); // Mod-Alt-1: heading 1
    expect(e.tiptap.state.doc.child(0).type.name).toBe("heading");
    e.commands.undo();
    expect(e.tiptap.state.doc.child(0).type.name).toBe("paragraph");
    expect(e.getText()).toBe("title more"); // the typing survived the undo of the heading
  });
});

describe("EC-INP-16 / EC-BHV-24 · very fast typing and key repeat in a 10k-block document", () => {
  it("1,000 typed characters arrive exactly, in order, and cost a bounded multiple of a tiny document", () => {
    const text = Array.from({ length: 1000 }, (_, i) => String.fromCharCode(97 + (i % 26))).join(
      "",
    );
    const run = (blocks: number): { ms: number; tail: string } => {
      const e = mk(generateDoc({ blocks, seed: 5, mix: "plain" }));
      e.selection.set(e.tiptap.state.doc.content.size - 1);
      const t0 = performance.now();
      typeText(e, text);
      const ms = performance.now() - t0;
      const all = e.getText();
      return { ms, tail: all.slice(all.length - text.length) };
    };
    const small = run(100);
    const large = run(10_000);
    expect(small.tail).toBe(text);
    expect(large.tail).toBe(text); // no dropped or reordered key
    expect(large.ms / small.ms).toBeLessThan(40); // 100× the blocks; per-keystroke work must not scale with them
  }, 120_000);

  it("a held Enter makes exactly one block per key, and undo steps back to the original in sane groups", () => {
    const e = mk(generateDoc({ blocks: 10_000, seed: 9, mix: "plain" }));
    e.selection.set(e.tiptap.state.doc.content.size - 1);
    const before = e.tiptap.state.doc.childCount;
    for (let i = 0; i < 100; i++) expect(press(e, "Enter")).toBe(true);
    expect(e.tiptap.state.doc.childCount).toBe(before + 100);
    let steps = 0;
    while (e.tiptap.state.doc.childCount > before && steps < 200) {
      if (!e.commands.undo()) break;
      steps++;
    }
    expect(e.tiptap.state.doc.childCount).toBe(before);
    expect(steps).toBeGreaterThanOrEqual(1);
    expect(steps).toBeLessThanOrEqual(100);
  }, 120_000);
});

describe("EC-NST-03 · the edge of a field is known at once, before ProseMirror hears of the move", () => {
  it("selection.edge() follows the browser's caret even when the state has not been told yet", () => {
    const e = mk(build.doc(build.p(T("hello world"))));
    e.selection.set(1); // state: at the start
    expect(e.selection.edge()).toBe("start");
    const text = e.tiptap.view.dom.querySelector("p")?.firstChild;
    if (!text) throw new Error("no text node");
    // The native End key moved the DOM caret; `selectionchange` has not been delivered yet.
    document.getSelection()?.collapse(text, "hello world".length);
    expect(e.tiptap.state.selection.from).toBe(1); // ProseMirror's state is still stale
    expect(e.selection.edge()).toBe("end"); // the answer does not wait for it
    document.getSelection()?.collapse(text, 3);
    expect(e.selection.edge()).toBeNull(); // in the middle
  });

  it("falls back to the state when the caret is not in the editor, and a range has no edge", () => {
    const e = mk(build.doc(build.p(T("hello world"))));
    e.selection.set(1);
    document.getSelection()?.removeAllRanges();
    expect(e.selection.edge()).toBe("start");
    e.selection.set(2, 5);
    expect(e.selection.edge()).toBeNull();
  });
});

describe("EC-SEL-21 · a key acts where the browser's caret is, before ProseMirror hears of the move", () => {
  const native = (e: MuharrirEditor, block: number, offset: number): void => {
    const text = e.tiptap.view.dom.children[block]?.firstChild;
    if (!text) throw new Error("no text node");
    e.tiptap.view.dom.focus();
    document.getSelection()?.collapse(text, offset);
  };
  const lines = (e: MuharrirEditor): string[] => {
    const out: string[] = [];
    e.tiptap.state.doc.forEach((n) => void out.push(n.textContent));
    return out;
  };

  it("End then Enter opens a line after the text, not before it", () => {
    const e = mk(build.doc(build.p(T("hello world"))));
    e.selection.set(1);
    native(e, 0, 11);
    expect(e.tiptap.state.selection.from).toBe(1); // no `selectionchange` yet
    expect(press(e, "Enter")).toBe(true);
    expect(lines(e)).toEqual(["hello world", ""]);
  });

  it("Enter splits the paragraph the caret moved to and leaves the other alone", () => {
    const e = mk(build.doc(build.p(T("first")), build.p(T("second"))));
    e.selection.set(1);
    native(e, 1, 3);
    press(e, "Enter");
    expect(lines(e)).toEqual(["first", "sec", "ond"]);
    e.commands.undo();
    expect(lines(e)).toEqual(["first", "second"]);
  });

  it("EC-TBL-20 a listener on the document sees the new caret too, only for the editor the key is for", () => {
    const e = mk(build.doc(build.p(T("first")), build.p(T("second"))));
    const other = mk(build.doc(build.p(T("other"))));
    e.selection.set(1);
    native(e, 1, 3);
    const seen: (number | undefined)[] = [];
    const listener = (): void => {
      seen.push(e.tiptap.state.selection.from);
    };
    const key = (target: EventTarget): void =>
      void target.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", altKey: true, bubbles: true }),
      );
    document.addEventListener("keydown", listener, true); // the column resize, the open menus
    try {
      key(e.tiptap.view.dom);
      native(e, 0, 2);
      other.tiptap.view.dom.focus();
      key(other.tiptap.view.dom); // not this editor's key
      e.tiptap.view.dom.focus();
      native(e, 1, 1);
      e.destroy();
      key(document.body); // a destroyed editor does not listen
    } finally {
      document.removeEventListener("keydown", listener, true);
    }
    expect(seen).toEqual([11, 11, 11]);
  });

  it("a caret that did not move costs no transaction", () => {
    const e = mk(build.doc(build.p(T("hello"))));
    e.tiptap.view.dom.focus();
    e.selection.set(3);
    let transactions = 0;
    e.tiptap.on("transaction", () => void transactions++);
    press(e, "Shift");
    expect(transactions).toBe(0);
  });
});

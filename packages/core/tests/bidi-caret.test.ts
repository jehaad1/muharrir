// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { build, createEditor, type MuharrirEditor } from "../src/index.ts";
import { repairCaretBoxes, waysOf } from "../src/kernel/bidi-caret.ts";

// ProseMirror knows Chromium and Safari by this property, once, when it is loaded: only those are asked for empty ranges.
vi.hoisted(() => {
  Object.defineProperty(document.documentElement.style, "webkitFontSmoothing", { value: "" });
});

const ways = (text: string, base: "ltr" | "rtl"): string =>
  waysOf(text, base)
    .map((way) => (way === "rtl" ? "<" : ">"))
    .join("");

describe("the way each character of a mixed line is drawn", () => {
  it.each([
    ["ab سل", "ltr", ">>><<"],
    ["ab سل", "rtl", ">><<<"],
    ["12س", "rtl", ">><"],
    ["س 5% س", "rtl", "<<><<<"], // after an Arabic letter the sign is not part of the number
    ["a 5% س", "rtl", ">>>><<"],
    ["س 3.5 س", "ltr", "<<>>><<"],
    ["س 3-5 س", "ltr", "<<><><<"],
    ["٥٪", "ltr", ">>"],
    ["، a", "rtl", "<<>"],
    ["(a)", "rtl", "<><"],
    ["س (ab) 5 س", "rtl", "<<<>><<><<"],
    ["س (ab) س", "ltr", "<>>>>>><"],
    ["ab (س) cd", "ltr", ">>>><>>>>"],
  ] as const)("%s in %s", (text, base, want) => {
    expect(ways(text, base)).toBe(want);
  });

  it("reads each character a fixed number of times, however many brackets, signs or digits stand in a row", () => {
    for (const piece of [")", "(", "()", "#", "5", "-", "(س[a"]) {
      const reads = (times: number): number => {
        let n = 0;
        const text = `س${piece.repeat(times)}`;
        const counted = new Proxy([...text] as unknown as string & object, {
          get: (target, key) => {
            if (typeof key === "string" && /^\d+$/.test(key)) n++;
            return Reflect.get(target, key) as unknown;
          },
        });
        waysOf(counted as unknown as string, "rtl");
        return n;
      };
      expect(reads(800), piece).toBeLessThan(reads(100) * 9);
    }
  });
});

/** A line 10 px per character, drawn in the order given (each number is an index of the text, from the left). */
function layOut(text: string, order: readonly number[], emptyRange: () => DOMRect[]): () => void {
  const box = (i: number): DOMRect => new DOMRect(100 + order.indexOf(i) * 10, 50, 10, 20);
  const { getClientRects, getBoundingClientRect } = Range.prototype;
  Range.prototype.getClientRects = function () {
    if (this.collapsed) return emptyRange() as unknown as DOMRectList;
    return Array.from({ length: this.endOffset - this.startOffset }, (_, k) =>
      box(this.startOffset + k),
    ) as unknown as DOMRectList;
  };
  Range.prototype.getBoundingClientRect = function () {
    return this.collapsed
      ? (emptyRange()[0] ?? new DOMRect())
      : box(Math.min(this.startOffset, text.length - 1));
  };
  return () => Object.assign(Range.prototype, { getClientRects, getBoundingClientRect });
}

describe("EC-POS-03 · a caret at a change of direction", () => {
  const open: MuharrirEditor[] = [];
  let restore = (): void => undefined;
  afterEach(() => {
    restore();
    for (const e of open.splice(0)) e.destroy();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });
  const mount = (text: string) => {
    const e = createEditor({
      preset: "blocks",
      content: build.doc(build.p({ dir: "rtl" }, build.text(text))),
    });
    const el = document.createElement("div");
    document.body.append(el);
    e.mount(el);
    open.push(e);
    repairCaretBoxes(e.tiptap.view);
    return e.tiptap.view;
  };

  it("has two places when the browser gives none, and never the corner of the window", () => {
    // "12س" in a right-to-left line: س on the left, then 12.
    restore = layOut("12س", [2, 0, 1], () => []);
    const view = mount("12س");
    expect(view.coordsAtPos(3, -1)).toMatchObject({ left: 130, top: 50, bottom: 70 }); // the end of 12
    expect(view.coordsAtPos(3, 1)).toMatchObject({ left: 110, top: 50 }); // the start of س
    expect(view.coordsAtPos(4, 1)).toMatchObject({ left: 100, top: 50 }); // the end of the line
    expect(view.coordsAtPos(1, -1)).toMatchObject({ left: 110, top: 50 }); // the start of 12
  });

  it("has two places when the browser gives one for both sides", () => {
    restore = layOut("12س", [2, 0, 1], () => [new DOMRect(110, 50, 0, 20)]);
    const view = mount("12س");
    expect(view.coordsAtPos(3, -1).left).toBe(130);
    expect(view.coordsAtPos(3, 1).left).toBe(110);
  });

  it("does not take an empty box at the turn for the character (Safari on a Mac)", () => {
    restore = layOut("12س", [2, 0, 1], () => [new DOMRect(110, 50, 0, 20)]);
    const { getClientRects } = Range.prototype;
    Range.prototype.getClientRects = function () {
      const boxes = [...getClientRects.call(this)];
      const turn = !this.collapsed && this.startOffset === 2;
      return (turn ? [new DOMRect(130, 50, 0, 20), ...boxes] : boxes) as unknown as DOMRectList;
    };
    const view = mount("12س");
    expect(view.coordsAtPos(3, -1).left).toBe(130);
    expect(view.coordsAtPos(3, 1).left).toBe(110);
  });

  it("keeps the browser's answer where it tells the two apart", () => {
    restore = layOut("12س", [2, 0, 1], () => [
      new DOMRect(111, 50, 0, 20),
      new DOMRect(129, 50, 0, 20),
    ]);
    const view = mount("12س");
    expect(view.coordsAtPos(3, -1).left).toBe(111);
    expect(view.coordsAtPos(3, 1).left).toBe(129);
  });
});

import { describe, expect, it } from "vitest";
import { handleAnchor, handleFit, pickHandleTarget } from "../src/geometry/handle-anchor.ts";

/**
 * jsdom has no layout, so the boxes are given by hand: the handle must sit at the block's start edge (the list's, for a
 * list item) and be centered on the first line of text, whatever the block's own box is.
 */
const box = (r: { left: number; top: number; width: number; height: number }) =>
  ({
    ...r,
    right: r.left + r.width,
    bottom: r.top + r.height,
    x: r.left,
    y: r.top,
    toJSON: () => ({}),
  }) as DOMRect;

const place = (el: Element, r: { left: number; top: number; width: number; height: number }) => {
  el.getBoundingClientRect = () => box(r);
};

const lineOf = (top: number, height: number) => {
  Range.prototype.getClientRects = () =>
    [box({ left: 0, top, width: 8, height })] as unknown as DOMRectList;
};

describe("EC-HND-01 block handle anchor", () => {
  it("centers on the first line of a heading, not on the box around it", () => {
    const h = document.createElement("h1");
    h.textContent = "Title";
    document.body.append(h);
    place(h, { left: 100, top: 200, width: 600, height: 60 });
    lineOf(212, 36);
    const r = handleAnchor(h, "heading", false).getBoundingClientRect();
    expect(r.left).toBe(100);
    expect(r.top).toBe(212);
    expect(r.height).toBe(36);
    h.remove();
  });

  it("skips a task's screen-reader-only checkbox name and centers on the task's words", () => {
    const ul = document.createElement("ul");
    const li = document.createElement("li");
    const label = document.createElement("label");
    const name = document.createElement("span");
    name.textContent = "Task item checkbox for Buy milk";
    name.style.cssText =
      "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0px, 0px, 0px, 0px)";
    label.append(name);
    const p = document.createElement("p");
    p.textContent = "Buy milk";
    li.append(label, p);
    ul.append(li);
    document.body.append(ul);
    place(ul, { left: 100, top: 300, width: 600, height: 30 });
    const real = Range.prototype.getClientRects;
    Range.prototype.getClientRects = function (this: Range) {
      const top = this.startContainer.parentElement === name ? 312 : 300;
      return [box({ left: 0, top, width: 8, height: 21 })] as unknown as DOMRectList;
    };
    expect(handleAnchor(li, "taskItem", false).getBoundingClientRect().top).toBe(300);
    Range.prototype.getClientRects = real;
    ul.remove();
  });

  it("sits at the list's edge for a list item, so it never lands on the bullet", () => {
    const ul = document.createElement("ul");
    const li = document.createElement("li");
    li.textContent = "item";
    ul.append(li);
    document.body.append(ul);
    place(ul, { left: 100, top: 300, width: 600, height: 80 });
    place(li, { left: 124, top: 300, width: 576, height: 26 });
    lineOf(300, 26);
    expect(handleAnchor(li, "listItem", false).getBoundingClientRect().left).toBe(100);
    ul.remove();
  });

  it("mirrors to the right edge in right to left", () => {
    const p = document.createElement("p");
    p.textContent = "مرحبا";
    document.body.append(p);
    place(p, { left: 100, top: 10, width: 400, height: 26 });
    lineOf(10, 26);
    expect(handleAnchor(p, "paragraph", true).getBoundingClientRect().left).toBe(500);
    p.remove();
  });

  it("uses one line of an empty block, and the block for media with no text", () => {
    const p = document.createElement("p");
    document.body.append(p);
    place(p, { left: 50, top: 400, width: 400, height: 26 });
    const empty = handleAnchor(p, "paragraph", false).getBoundingClientRect();
    expect(empty.top).toBe(400);
    expect(empty.height).toBeGreaterThan(0);
    expect(empty.height).toBeLessThanOrEqual(26);
    const img = document.createElement("figure");
    document.body.append(img);
    place(img, { left: 50, top: 500, width: 400, height: 300 });
    expect(handleAnchor(img, "image", false).getBoundingClientRect().height).toBeLessThanOrEqual(
      56,
    );
    p.remove();
    img.remove();
  });

  it("is measured when asked, so it follows scroll", () => {
    const p = document.createElement("p");
    p.textContent = "x";
    document.body.append(p);
    let top = 100;
    p.getBoundingClientRect = () => box({ left: 0, top, width: 100, height: 20 });
    Range.prototype.getClientRects = () =>
      [box({ left: 0, top, width: 8, height: 20 })] as unknown as DOMRectList;
    const a = handleAnchor(p, "paragraph", false);
    expect(a.getBoundingClientRect().top).toBe(100);
    top = 40;
    expect(a.getBoundingClientRect().top).toBe(40);
    p.remove();
  });
});

describe("EC-HND-02 which block a hover belongs to", () => {
  const at = (pos: number, name: string) => ({ pos, node: { type: { name } } });

  it("is the list item, not the paragraph inside it", () => {
    const chain = [at(11, "paragraph"), at(10, "listItem"), at(9, "bulletList")];
    expect(pickHandleTarget(chain)?.pos).toBe(10);
    expect(pickHandleTarget([at(21, "paragraph"), at(20, "taskItem")])?.pos).toBe(20);
  });

  it("keeps a later paragraph of a multi-paragraph item as itself", () => {
    expect(pickHandleTarget([at(30, "paragraph"), at(10, "listItem")])?.pos).toBe(30);
  });

  it("keeps a plain block, and says nothing for no block", () => {
    expect(pickHandleTarget([at(5, "paragraph"), at(0, "blockquote")])?.pos).toBe(5);
    expect(pickHandleTarget([])).toBeUndefined();
  });
});

describe("EC-HND-06 a pointer inside a table belongs to the table", () => {
  it("gives the handle to the whole table, never to the words of a cell", () => {
    const at = (pos: number, name: string) => ({ pos, node: { type: { name } } });
    expect(pickHandleTarget([at(44, "paragraph"), at(40, "table")])?.pos).toBe(40);
    expect(
      pickHandleTarget([
        at(60, "paragraph"),
        at(58, "listItem"),
        at(56, "bulletList"),
        at(40, "table"),
      ])?.pos,
    ).toBe(40);
  });
});

describe("EC-HND-03 touch handles share one column at the text start", () => {
  it("puts a list item's handle at the text column, not beside its marker, on a coarse pointer", () => {
    const real = window.matchMedia;
    window.matchMedia = ((q: string) => ({
      matches: q === "(pointer: coarse)",
    })) as unknown as typeof window.matchMedia;
    const prose = document.createElement("div");
    prose.className = "ProseMirror";
    prose.style.paddingLeft = "12px";
    const ol = document.createElement("ol");
    const li = document.createElement("li");
    li.textContent = "Read chapter four";
    ol.append(li);
    prose.append(ol);
    document.body.append(prose);
    place(prose, { left: 40, top: 0, width: 320, height: 400 });
    place(ol, { left: 80, top: 100, width: 280, height: 30 });
    place(li, { left: 80, top: 100, width: 280, height: 30 });
    lineOf(104, 22);
    const r = handleAnchor(li, "listItem", false).getBoundingClientRect();
    expect(r.left).toBe(52);
    expect(r.top).toBe(104);
    prose.remove();
    window.matchMedia = real;
  });
});

describe("EC-HND-03 the handle is drawn only where it has a place of its own", () => {
  const at = (left: number, right: number) => ({
    getBoundingClientRect: () => ({ left, right }),
  });
  const text = (bodyLeft: number, bodyRight: number): { el: HTMLElement; done: () => void } => {
    const body = document.createElement("div");
    body.className = "muharrir-editor-body";
    body.getBoundingClientRect = () =>
      box({ left: bodyLeft, top: 0, width: bodyRight - bodyLeft, height: 600 });
    const el = document.createElement("p");
    body.append(el);
    document.body.append(body);
    return { el, done: () => body.remove() };
  };

  it("fits the row, the grip alone or nothing, by the room at the start of the line", () => {
    const { el, done } = text(0, window.innerWidth);
    expect(handleFit(at(80, 400), el, 8, false)).toBe("row");
    expect(handleFit(at(40, 400), el, 8, false)).toBe("grip");
    expect(handleFit(at(17, 400), el, 8, false)).toBe("none");
    done();
  });

  it("measures from the right edge in a right-to-left block", () => {
    const { el, done } = text(0, window.innerWidth);
    const w = window.innerWidth;
    expect(handleFit(at(20, w - 80), el, 8, true)).toBe("row");
    expect(handleFit(at(200, w - 17), el, 8, true)).toBe("none");
    done();
  });

  it("hangs in the page beside an editor whose text is flush with its own edge", () => {
    const { el, done } = text(200, 800);
    expect(handleFit(at(200, 800), el, 8, false)).toBe("row");
    expect(handleFit(at(240, 800), el, 8, false)).toBe("grip");
    done();
  });
});

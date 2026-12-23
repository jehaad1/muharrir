// @vitest-environment jsdom
import { generateDoc } from "@muharrir/testing";
import { expect, it } from "vitest";
import { directionMarks } from "../src/features/block-attrs/dir-auto-marks.ts";
import { createEditor } from "../src/index.ts";
import { type Decoration, DecorationSet } from "../src/kernel/index.ts";

/** The parts ProseMirror draws from; they are not in its typings. */
interface Parts {
  local: readonly unknown[];
  children: readonly unknown[];
  localsInner(node: unknown): readonly Decoration[];
  eq(other: unknown): boolean;
}
const parts = (set: unknown): Parts => set as Parts;

it("EC-BID-04 the direction marks are the set ProseMirror would build, and the marks inside a block are looked up, not searched for", () => {
  const e = createEditor({ preset: "blocks", content: generateDoc({ blocks: 600, mix: "rich" }) });
  const el = document.createElement("div");
  e.mount(el);
  e.selection.set(e.tiptap.state.doc.content.size >> 1);
  const { doc } = e.tiptap.state;
  const marks = directionMarks(e.tiptap.view)(e.tiptap.state);
  const stock = DecorationSet.create(doc, marks.find());

  expect(parts(stock).local.length).toBeGreaterThan(3);
  expect(parts(stock).children.length).toBeGreaterThan(3);
  expect(parts(marks).eq(stock)).toBe(true);
  expect(parts(marks).localsInner(doc)).toEqual(parts(stock).localsInner(doc));

  // What drawing asks for, once per block of the page, on every key.
  let reads = 0;
  for (const name of ["local", "children"] as const) {
    const list = parts(marks)[name];
    Object.defineProperty(marks, name, { get: () => (reads++, list) });
  }
  let inside = 0;
  doc.forEach((node, offset) => {
    const got = marks.forChild(offset, node);
    expect(parts(got).eq(stock.forChild(offset, node))).toBe(true);
    if (got !== DecorationSet.empty) inside++;
  });
  expect(inside).toBe(parts(stock).children.length / 3);
  expect(reads).toBe(0);
  e.destroy();
});

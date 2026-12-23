// @vitest-environment jsdom
import { arbitraryDoc, press } from "@muharrir/testing";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createEditor, type MuharrirEditor } from "../src/index.ts";

interface Key {
  readonly name: string;
  readonly key: string;
  readonly mods?: { shift?: boolean; mod?: boolean };
  /** May legitimately remove text (a range/block selection is deleted, or characters are joined away). */
  readonly destructive?: boolean;
  /** May legitimately add text (duplicate). */
  readonly grows?: boolean;
  /** Replaces a non-empty selection (native Enter semantics). */
  readonly replacesRange?: boolean;
  /** Moves blocks: the characters are conserved but their order changes. */
  readonly reorders?: boolean;
}

const KEYS: readonly Key[] = [
  { name: "Enter", key: "Enter", replacesRange: true },
  { name: "Mod-Enter", key: "Enter", mods: { mod: true } },
  { name: "Shift-Enter", key: "Enter", mods: { shift: true }, replacesRange: true },
  { name: "Tab", key: "Tab" },
  { name: "Shift-Tab", key: "Tab", mods: { shift: true } },
  { name: "Escape", key: "Escape" },
  { name: "Mod-a", key: "a", mods: { mod: true } },
  { name: "ArrowUp", key: "ArrowUp" },
  { name: "ArrowDown", key: "ArrowDown" },
  { name: "Shift-ArrowUp", key: "ArrowUp", mods: { shift: true } },
  { name: "Shift-ArrowDown", key: "ArrowDown", mods: { shift: true } },
  { name: "Mod-Shift-ArrowUp", key: "ArrowUp", mods: { mod: true, shift: true }, reorders: true },
  {
    name: "Mod-Shift-ArrowDown",
    key: "ArrowDown",
    mods: { mod: true, shift: true },
    reorders: true,
  },
  { name: "Backspace", key: "Backspace", destructive: true },
  { name: "Delete", key: "Delete", destructive: true },
  { name: "Mod-d", key: "d", mods: { mod: true }, grows: true },
];

/** All visible characters in document order, block boundaries ignored (the text-conservation oracle). */
const chars = (e: MuharrirEditor): string =>
  e.tiptap.state.doc.textBetween(0, e.tiptap.state.doc.content.size, "", "").replaceAll(/\s+/g, "");

function assertValid(e: MuharrirEditor, context: string): void {
  const state = e.tiptap.state;
  expect(() => state.doc.check(), `doc invalid after ${context}`).not.toThrow();
  const sel = state.selection;
  expect(
    sel.from >= 0 && sel.to <= state.doc.content.size,
    `selection out of range after ${context}`,
  ).toBe(true);
  const type = (sel.toJSON() as { type: string }).type;
  if (type === "text")
    expect(
      sel.$from.parent.inlineContent && sel.$to.parent.inlineContent,
      `caret not in inline content after ${context}`,
    ).toBe(true);
  if (type === "muharrirBlockRange")
    expect(
      sel.$from.parent.inlineContent,
      `block range inside inline content after ${context}`,
    ).toBe(false);
  const ids = new Set<string>();
  state.doc.descendants((node) => {
    const id = node.attrs["id"];
    if (typeof id === "string") {
      expect(ids.has(id), `duplicate id ${id} after ${context}`).toBe(false);
      ids.add(id);
    }
  });
}

function startEditor(content: object, seed: number): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({ preset: "blocks", content: content as never });
  e.mount(el);
  // A deterministic pseudo-random caret position.
  const size = e.tiptap.state.doc.content.size;
  e.selection.set(size === 0 ? 0 : seed % size);
  return e;
}

describe("behavior fuzz: random key sequences on random documents", { timeout: 600_000 }, () => {
  it("EC-BHV-27 never throw, always leave a valid document and selection with unique ids, and conserve text", () => {
    fc.assert(
      fc.property(
        arbitraryDoc({ ids: true, maxBlocks: 6 }),
        fc.array(fc.constantFrom(...KEYS), { minLength: 1, maxLength: 24 }),
        fc.nat(10_000),
        (doc, keys, seed) => {
          const e = startEditor(doc, seed);
          try {
            let before = chars(e);
            const trail: string[] = [];
            for (const k of keys) {
              const sel = e.tiptap.state.selection;
              const selType = (sel.toJSON() as { type: string }).type;
              const rangeDelete =
                (k.destructive || k.replacesRange) &&
                (!sel.empty ||
                  selType === "muharrirBlockRange" ||
                  selType === "node" ||
                  selType === "all");
              press(e, k.key, k.mods ?? {});
              trail.push(k.name);
              assertValid(e, trail.join(" → "));
              const after = chars(e);
              if (!k.grows && !rangeDelete) {
                if (k.destructive) {
                  // Joining blocks / deleting one character never loses more than a character.
                  expect(
                    before.length - after.length,
                    `lost text after ${trail.join(" → ")}`,
                  ).toBeLessThanOrEqual(1);
                } else {
                  const norm = (x: string): string => (k.reorders ? [...x].sort().join("") : x);
                  expect(norm(after), `text changed after ${trail.join(" → ")}`).toBe(norm(before));
                }
              }
              before = after;
            }
            return true;
          } finally {
            e.destroy();
            document.body.replaceChildren();
          }
        },
      ),
      { numRuns: Number(process.env["MUHARRIR_FUZZ_RUNS"] ?? 200) },
    );
  }, 60_000);

  it("undo after any sequence returns to a valid document, and redo re-applies without errors", () => {
    fc.assert(
      fc.property(
        arbitraryDoc({ ids: true, maxBlocks: 5 }),
        fc.array(fc.constantFrom(...KEYS), { minLength: 1, maxLength: 15 }),
        fc.nat(10_000),
        (doc, keys, seed) => {
          const e = startEditor(doc, seed);
          try {
            for (const k of keys) press(e, k.key, k.mods ?? {});
            for (let i = 0; i < keys.length + 2; i++) e.commands.undo();
            assertValid(e, "undo");
            for (let i = 0; i < keys.length + 2; i++) e.commands.redo();
            assertValid(e, "redo");
            return true;
          } finally {
            e.destroy();
            document.body.replaceChildren();
          }
        },
      ),
      { numRuns: Math.round(Number(process.env["MUHARRIR_FUZZ_RUNS"] ?? 200) * 0.4) },
    );
  }, 60_000);
});

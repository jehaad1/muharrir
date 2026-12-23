import { expect, type Page, test } from "@playwright/test";
import { docSurface } from "./helpers.ts";

/**
 * EC-BID-04: caret movement across bidi run boundaries is the browser's own. The editor is compared with a plain
 * contenteditable holding the same line: the same keys leave the caret (and a Shift selection) at the same place, the
 * editor's selection follows, and no editor keymap takes a bare arrow, Home or End.
 */

type Side = "editor" | "native";
interface Step {
  readonly offset: number;
  readonly anchor: number;
  readonly text: string;
}

async function setUp(page: Page, line: string): Promise<void> {
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto("/");
  await expect(docSurface(page)).toBeVisible();
  await page.evaluate((text) => {
    window.__muharrir?.["doc"]?.setContent({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    } as never);
    // The baseline: the same line in a plain editable box with the editor paragraph's font and width.
    const p = window.__muharrir?.["doc"]?.tiptap.view.dom.firstElementChild;
    if (!(p instanceof HTMLElement)) throw new Error("no paragraph");
    const native = document.createElement("div");
    native.id = "native";
    native.contentEditable = "true";
    native.dir = "auto";
    native.textContent = text;
    const cs = getComputedStyle(p);
    Object.assign(native.style, {
      font: cs.font,
      inlineSize: `${p.getBoundingClientRect().width}px`,
      whiteSpace: "pre-wrap",
      outline: "none",
    });
    document.body.append(native);
    (window as unknown as { __keys: boolean[] }).__keys = [];
    document.addEventListener("keydown", (e) =>
      (window as unknown as { __keys: boolean[] }).__keys.push(e.defaultPrevented),
    );
  }, line);
}

/**
 * Let a selection set by script settle before a key goes to it: fonts loaded, two frames drawn, then a pause. A line
 * key sent within about 200 ms of a script-set selection can be lost (the browser's caret is not settled for it).
 */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  await page.waitForTimeout(300);
}

/** Put the caret at the line's logical start or end in one side, press the keys, and read where it went each time. */
async function walk(
  page: Page,
  side: Side,
  atStart: boolean,
  keys: readonly string[],
): Promise<Step[]> {
  await page.evaluate(
    ([which, start]) => {
      if (which === "editor") {
        // Through the editor: a DOM selection set by script while it takes focus is replaced by its own.
        const e = window.__muharrir?.["doc"];
        const size = e?.tiptap.state.doc.firstChild?.content.size ?? 0;
        e?.tiptap.view.focus();
        e?.tiptap.commands.setTextSelection(start ? 1 : 1 + size);
        return;
      }
      const host = document.getElementById("native");
      if (!host) throw new Error("no baseline");
      host.focus();
      const range = document.createRange();
      range.selectNodeContents(host);
      range.collapse(start);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    },
    [side, atStart] as const,
  );
  await settle(page);
  const out: Step[] = [];
  for (const key of keys) {
    await page.keyboard.press(key);
    out.push(
      await page.evaluate((which) => {
        const host =
          which === "native"
            ? document.getElementById("native")
            : window.__muharrir?.["doc"]?.tiptap.view.dom.firstElementChild;
        const s = window.getSelection();
        // Offsets in the line's text, whichever node the browser put the caret in.
        const at = (node: Node | null | undefined, offset: number): number => {
          if (!host || !node) return -1;
          const r = document.createRange();
          r.setStart(host, 0);
          r.setEnd(node, offset);
          return r.toString().length;
        };
        return {
          offset: at(s?.focusNode, s?.focusOffset ?? 0),
          anchor: at(s?.anchorNode, s?.anchorOffset ?? 0),
          text: s?.toString() ?? "",
        };
      }, side),
    );
  }
  return out;
}

/** The editor's own selection, in offsets of the paragraph's text, once it has read the browser's. */
async function editorSelection(page: Page): Promise<{ head: number; anchor: number }> {
  await settle(page); // ProseMirror reads the DOM selection on `selectionchange`
  return page.evaluate(() => {
    const s = window.__muharrir?.["doc"]?.tiptap.state.selection;
    return { head: (s?.head ?? 0) - 1, anchor: (s?.anchor ?? 0) - 1 };
  });
}

const RIGHT = Array.from({ length: 16 }, () => "ArrowRight");
const LEFT = Array.from({ length: 16 }, () => "ArrowLeft");
const SHIFT = Array.from({ length: 7 }, () => "Shift+ArrowRight");
// Line start and end: Home/End, and on macOS the platform's own Cmd+Arrow (Blink binds bare Home/End to scrolling there).
const MAC = process.platform === "darwin";
const [TO_RIGHT, TO_LEFT] = MAC ? ["Meta+ArrowRight", "Meta+ArrowLeft"] : ["End", "Home"];
/**
 * One line key per walk, each on a fresh page. ProseMirror asks the browser whether the caret is at a line edge by
 * moving the selection and putting it back, and in text with right-to-left letters a key that follows an earlier one
 * (a no-op at the edge, say) can find the old place restored; that is ProseMirror's, so each key is tested alone.
 */
const LINE_KEYS: readonly (readonly [boolean, readonly string[]])[] = [
  [true, [TO_RIGHT]],
  [true, [TO_LEFT]],
  [false, [TO_RIGHT]],
  [false, [TO_LEFT]],
];

const LINES = [
  ["an English line with an Arabic run", "abc مرحبا بكم def"],
  ["an Arabic line with an English run", "مرحبا abc def بكم"],
] as const;

/** Walk `keys` from each start in the editor and the baseline: same caret, and the editor's selection follows. */
async function same(
  page: Page,
  walks: readonly (readonly [boolean, readonly string[]])[],
  line?: string,
): Promise<number> {
  let visited = 0;
  for (const [start, keys] of walks) {
    if (line !== undefined) await setUp(page, line);
    const native = await walk(page, "native", start, keys);
    const editor = await walk(page, "editor", start, keys);
    expect(editor, `${keys[0]} from the ${start ? "start" : "end"}`).toEqual(native);
    visited = Math.max(visited, new Set(native.map((s) => s.offset)).size);
    const last = editor.at(-1);
    expect(await editorSelection(page)).toEqual({ head: last?.offset, anchor: last?.anchor });
  }
  return visited;
}

for (const [name, line] of LINES) {
  test(`EC-BID-04 ${name}: arrows move as in a plain editable; no keymap takes arrows, Home or End`, async ({
    page,
  }) => {
    await setUp(page, line);
    const visited = await same(page, [
      [true, RIGHT],
      [false, LEFT],
      [true, LEFT],
      [false, RIGHT],
    ]);
    // The caret crossed the run boundaries: a walk visits every position, not just the two ends.
    expect(visited).toBeGreaterThan(line.length - 2);
    // Bare Home and End go to the browser too (on macOS Blink scrolls with them; the line keys are tested below).
    await walk(page, "editor", true, ["End", "Home", TO_RIGHT, TO_LEFT]);
    const prevented = await page.evaluate(
      () => (window as unknown as { __keys: boolean[] }).__keys,
    );
    expect(prevented.length).toBeGreaterThan(80);
    expect(prevented.filter(Boolean)).toEqual([]);
  });
}

test("EC-BID-04 an English line with an Arabic run: Shift+Arrow and the line keys act as in a plain editable", async ({
  page,
}) => {
  await setUp(page, LINES[0][1]);
  await same(page, [
    [true, SHIFT],
    [false, SHIFT.map(() => "Shift+ArrowLeft")],
  ]);
  expect((await walk(page, "editor", true, SHIFT)).at(-1)?.text.length).toBe(7);
  await same(page, LINE_KEYS, LINES[0][1]);
});

test("EC-BID-04 an Arabic line with an English run: Shift+Arrow and the line keys act as in a plain editable", async ({
  page,
}) => {
  // The block under the caret carries `data-auto-dir` in the editor's DOM, so Blink knows the line runs right to left:
  // Shift+ArrowRight at the line start selects nothing, and the line keys go to the edge they name.
  await setUp(page, LINES[1][1]);
  await same(page, [
    [true, SHIFT],
    [false, SHIFT.map(() => "Shift+ArrowLeft")],
  ]);
  const shifted = await walk(page, "editor", true, SHIFT);
  expect(shifted.at(-1)?.text).toBe("");
  await same(page, LINE_KEYS, LINES[1][1]);
});

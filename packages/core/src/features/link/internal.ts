import { type EditorView, Selection } from "../../kernel/index.ts";
import { isToggleOpen, setToggleOpen } from "../toggle/state.ts";

/** Length of the flash animation (`muharrir-flash` in the styles). */
const FLASH_MS = 1200;

function decode(fragment: string): string {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

/**
 * Scroll to the block whose id is the (URI-encoded) `fragment` of a `#block-id` link, opening the closed toggles around it, move the caret there and flash it once.
 * One transaction (not added to history); returns `false` when no block has that id.
 */
export function goToBlock(view: EditorView, fragment: string): boolean {
  const id = decode(fragment);
  const { doc } = view.state;
  let found = -1;
  const ancestors: number[] = [];
  const walk = (parent: typeof doc, base: number, chain: number[]): void => {
    parent.forEach((node, offset) => {
      if (found >= 0) return;
      const pos = base + offset;
      if (node.attrs["id"] === id) {
        found = pos;
        ancestors.push(...chain);
        return;
      }
      // Text blocks cannot contain blocks: do not walk their inline content.
      if (!node.isTextblock && !node.isLeaf) {
        walk(node, pos + 1, node.type.name === "toggle" ? [...chain, pos] : chain);
      }
    });
  };
  walk(doc, 0, []);
  if (found < 0) return false;
  let tr = view.state.tr;
  for (const pos of ancestors) {
    const toggle = tr.doc.nodeAt(pos);
    if (toggle && !isToggleOpen(view.state, toggle)) tr = setToggleOpen(view.state, tr, pos, true);
  }
  tr = tr.setSelection(Selection.near(tr.doc.resolve(found + 1))).scrollIntoView();
  const size = tr.doc.nodeAt(found)?.nodeSize ?? 0;
  view.dispatch(
    tr.setMeta("addToHistory", false).setMeta("muharrir:flash", { from: found, to: found + size }),
  );
  view.focus();
  // The highlight is a decoration (ProseMirror owns the attribute); it is dropped once the CSS animation has run.
  setTimeout(() => {
    if (!view.isDestroyed)
      view.dispatch(
        view.state.tr.setMeta("addToHistory", false).setMeta("muharrir:flash", { from: 0, to: 0 }),
      );
  }, FLASH_MS);
  return true;
}

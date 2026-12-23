import type { VirtualElement } from "@floating-ui/dom";

/** A block taller than this keeps its menu by its first line; a shorter one stays whole above it. */
const SHORT = 120;

/**
 * Where the menu of a block hangs from: the margin at the block's start, where its handle is, so the menu opens under
 * the hand (never on the far side of a wide block) and the block it is about stays in sight above it.
 *
 * @param block The block's element.
 * @param rtl Whether the editor reads right to left (the handle's margin is on the right then).
 * @param margin How far into the margin the handle stands, in px.
 * @returns An anchor for a `bottom-start` overlay; it follows the block while the page scrolls.
 * @since 1.0.0
 */
export function blockEdge(block: Element, rtl: boolean, margin: number): VirtualElement {
  return {
    contextElement: block,
    getBoundingClientRect() {
      const r = block.getBoundingClientRect();
      const x = rtl ? r.right : r.left - margin;
      const height = r.height > SHORT ? Math.min(r.height, 32) : r.height;
      return DOMRect.fromRect({ x, y: r.top, width: margin, height });
    },
  };
}

/**
 * Shadow-DOM-aware DOM helpers. Inside a shadow tree `document.activeElement` is the host and event targets are
 * retargeted to it; these read the tree the node actually lives in.
 */

/** The `Document` or `ShadowRoot` that contains `node`. */
export function rootOf(node: Node): Document | ShadowRoot {
  const root = node.getRootNode();
  // Node types: 9 = Document, 11 = DocumentFragment (a ShadowRoot has a `host`). Cross-realm safe (no `instanceof`).
  if (root.nodeType === 11 && "host" in root) return root as ShadowRoot; // as-ok: checked above
  return root.nodeType === 9 ? (root as Document) : documentOf(node); // as-ok: checked above
}

/** The focused element in the tree `node` lives in (crosses no shadow boundary upward). */
export function activeElementOf(node: Node): Element | null {
  return rootOf(node).activeElement;
}

/** Is the (possibly retargeted) event path through `el`? Use instead of `el.contains(event.target)`. */
export function eventPassesThrough(event: Event, el: Node | null | undefined): boolean {
  return el ? event.composedPath().includes(el) : false;
}

/** The `Document` that owns `node`, or the ShadowRoot's owner (for global listeners and measuring). */
export function documentOf(node: Node): Document {
  return node.ownerDocument ?? (node as Document); // as-ok: a Document has no ownerDocument
}

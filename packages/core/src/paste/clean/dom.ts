/** Small DOM helpers shared by the paste cleaners (iterative: pasted HTML can be pathologically deep). */

/** Replace `el` with its children. */
export function unwrap(el: Element): void {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
}

/** Replace `el` by a new element named `name` that takes over its children and attributes. */
export function retag(el: Element, name: string): Element {
  const next = el.ownerDocument.createElement(name);
  for (const attr of Array.from(el.attributes)) next.setAttribute(attr.name, attr.value);
  while (el.firstChild) next.appendChild(el.firstChild);
  el.parentNode?.replaceChild(next, el);
  return next;
}

/** Wrap the children of `el` in a new `<name>` element (with `attrs`). */
export function wrapChildren(
  el: Element,
  name: string,
  attrs: Readonly<Record<string, string>> = {},
): Element {
  const wrapper = el.ownerDocument.createElement(name);
  for (const [k, v] of Object.entries(attrs)) wrapper.setAttribute(k, v);
  while (el.firstChild) wrapper.appendChild(el.firstChild);
  el.appendChild(wrapper);
  return wrapper;
}

/** A static snapshot of every element below `root` in document order. */
export const elementsOf = (root: ParentNode): Element[] => Array.from(root.querySelectorAll("*"));

// module-state-ok: immutable lookup table
const BLOCK_TAGS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "DETAILS",
  "DIV",
  "DL",
  "FIELDSET",
  "FIGURE",
  "FOOTER",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "SUMMARY",
  "TABLE",
  "UL",
  "TR",
  "TD",
  "TH",
  "TBODY",
  "THEAD",
  "TFOOT",
]);

/** True when `el` is a block-level element. */
export const isBlockTag = (el: Element): boolean => BLOCK_TAGS.has(el.tagName);

/** True when any direct child of `el` is a block-level element. */
export function hasBlockChild(el: Element): boolean {
  for (const child of Array.from(el.children)) if (isBlockTag(child)) return true;
  return false;
}

/** True for a Muharrir-authored element (its parse rules key on `muharrir-*` classes). */
export const isMuharrirMarkup = (el: Element): boolean =>
  /(^|\s)muharrir-/.test(el.getAttribute("class") ?? "");

/** Nesting depth of `el` below `root` (iterative walk up). */
export function depthOf(el: Element, root: Element): number {
  let depth = 0;
  for (let n: Element | null = el; n && n !== root; n = n.parentElement) depth++;
  return depth;
}

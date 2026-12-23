import { collectHeadings, tocHtml, tocRange } from "../features/toc/headings.ts";
import type { DOMOutputSpec, Fragment, ProseMark, ProseNode } from "../kernel/index.ts";
import { isActiveUrl } from "../schema/url-policy.ts";

// module-state-ok: immutable lookup table, never mutated
const VOID = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);
const HOLE = "\u0000";

function escapeText(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
function escapeAttr(text: string): string {
  return escapeText(text).replaceAll('"', "&quot;");
}

/** Render a DOMOutputSpec to HTML with `inner` placed at the `0` hole (no DOM required). */
function renderSpec(spec: DOMOutputSpec, inner: string): string {
  if (typeof spec === "string") return escapeText(spec);
  if (!Array.isArray(spec)) return inner;
  const [rawTag, ...rest] = spec as unknown as [string, ...unknown[]];
  const tag = rawTag.includes(" ") ? (rawTag.split(" ")[1] ?? rawTag) : rawTag;
  let i = 0;
  let attrs = "";
  const maybe = rest[0];
  if (maybe && typeof maybe === "object" && !Array.isArray(maybe)) {
    for (const [name, value] of Object.entries(maybe as Record<string, unknown>)) {
      if (value === null || value === undefined || value === false) continue;
      if (isActiveUrl(name, String(value))) continue;
      attrs += value === true ? ` ${name}=""` : ` ${name}="${escapeAttr(String(value))}"`;
    }
    i = 1;
  }
  if (VOID.has(tag)) return `<${tag}${attrs}>`;
  let body = "";
  for (; i < rest.length; i++) {
    const child = rest[i];
    body += child === 0 ? inner : renderSpec(child as DOMOutputSpec, inner);
  }
  return `<${tag}${attrs}>${body}</${tag}>`;
}

function markWrapper(mark: ProseMark): [string, string] {
  const toDOM = mark.type.spec.toDOM;
  if (!toDOM) return ["", ""];
  const html = renderSpec(toDOM(mark, true), HOLE);
  const at = html.indexOf(HOLE);
  return at < 0 ? [html, ""] : [html.slice(0, at), html.slice(at + 1)];
}

function serializeInline(fragment: Fragment): string {
  let out = "";
  let active: Array<{ mark: ProseMark; close: string }> = [];
  fragment.forEach((node) => {
    const marks = node.marks;
    let keep = 0;
    while (
      keep < active.length &&
      keep < marks.length &&
      active[keep]?.mark.eq(marks[keep] as ProseMark)
    )
      keep++;
    while (active.length > keep) out += active.pop()?.close ?? "";
    for (let i = keep; i < marks.length; i++) {
      const mark = marks[i] as ProseMark;
      const [open, close] = markWrapper(mark);
      out += open;
      active.push({ mark, close });
    }
    out += serializeNode(node);
  });
  while (active.length > 0) out += active.pop()?.close ?? "";
  active = [];
  return out;
}

function serializeContent(fragment: Fragment): string {
  let inline = false;
  fragment.forEach((n) => {
    if (n.isInline) inline = true;
  });
  if (inline) return serializeInline(fragment);
  let out = "";
  fragment.forEach((n) => {
    out += serializeNode(n);
  });
  return out;
}

/** Serialize one node (and its subtree) to HTML. */
export function serializeNode(node: ProseNode): string {
  if (node.isText) return escapeText(node.text ?? "");
  const toDOM = node.type.spec.toDOM;
  const inner = node.isLeaf ? "" : serializeContent(node.content);
  return toDOM ? renderSpec(toDOM(node), inner) : inner;
}

/** Serialize a fragment of blocks (a copied slice) to canonical HTML. DOM-free. */
export function serializeFragment(fragment: Fragment): string {
  return serializeContent(fragment);
}

/** Serialize a document's children (without the `doc` wrapper) to canonical HTML. DOM-free. */
export function docToHTML(doc: ProseNode): string {
  const html = serializeContent(doc.content);
  return doc.type.schema.nodes["toc"] && html.includes("muharrir-toc") ? fillTocs(doc, html) : html;
}

/** The toc node is an atom whose list is generated from the document: fill every `<nav class="muharrir-toc">`. */
function fillTocs(doc: ProseNode, html: string): string {
  const tocs: Record<string, unknown>[] = [];
  doc.descendants((node) => {
    if (node.type.name === "toc") tocs.push(node.attrs);
    return !node.isTextblock && !node.isLeaf;
  });
  let i = 0;
  return html.replace(/(<nav\b[^>]*class="muharrir-toc"[^>]*>)<\/nav>/g, (_all, open: string) => {
    const { min, max } = tocRange(tocs[i++] ?? {});
    return `${open}${tocHtml(collectHeadings(doc, min, max))}</nav>`;
  });
}

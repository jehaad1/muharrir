import type { ProseNode } from "../../kernel/index.ts";

/** One table-of-contents entry. */
export interface TocEntry {
  readonly level: number;
  readonly text: string;
  /** Block id of the heading (the anchor target). */
  readonly id: string | null;
}

/** Collect headings in document order (descends block structure only, never inline content). */
export function collectHeadings(doc: ProseNode, min = 1, max = 6): TocEntry[] {
  const out: TocEntry[] = [];
  doc.descendants((node) => {
    if (node.type.name === "heading") {
      const level = Number(node.attrs["level"]) || 1;
      if (level >= min && level <= max && node.textContent.trim() !== "") {
        const id = node.attrs["id"];
        out.push({ level, text: node.textContent.trim(), id: typeof id === "string" ? id : null });
      }
      return false;
    }
    if (node.type.name === "toggle" && Number(node.attrs["level"]) >= 1) {
      // A toggle heading (Notion-style) appears at its level; its summary is the text. Closed state is ignored.
      const level = Number(node.attrs["level"]);
      const text = (node.firstChild?.textContent ?? "").trim();
      if (level >= min && level <= max && text !== "") {
        const id = node.attrs["id"];
        out.push({ level, text, id: typeof id === "string" ? id : null });
      }
    }
    return !node.isTextblock && !node.isLeaf;
  });
  return out;
}

/** The inclusive level range of a toc node's attributes. */
export function tocRange(attrs: Readonly<Record<string, unknown>>): { min: number; max: number } {
  const min = Number(attrs["minLevel"]);
  const max = Number(attrs["maxLevel"]);
  return { min: min >= 1 && min <= 6 ? min : 1, max: max >= 1 && max <= 6 ? max : 6 };
}

/** Nested structure of entries: each item holds its sub-items (deeper levels). */
export interface TocNode {
  readonly entry: TocEntry;
  readonly children: TocNode[];
}

/** Arrange flat entries into a tree by level (a skipped level nests under the nearest shallower entry). */
export function nestHeadings(entries: readonly TocEntry[]): TocNode[] {
  const root: TocNode[] = [];
  const stack: { level: number; children: TocNode[] }[] = [{ level: 0, children: root }];
  for (const entry of entries) {
    while (stack.length > 1 && (stack[stack.length - 1]?.level ?? 0) >= entry.level) stack.pop();
    const node: TocNode = { entry, children: [] };
    stack[stack.length - 1]?.children.push(node);
    stack.push({ level: entry.level, children: node.children });
  }
  return root;
}

const esc = (s: string): string =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** Static HTML for a toc (no DOM needed): `<ol><li><a href="#id">…</a><ol>…</ol></li></ol>`. */
export function tocHtml(entries: readonly TocEntry[]): string {
  const render = (nodes: readonly TocNode[]): string =>
    nodes.length === 0
      ? ""
      : `<ol>${nodes
          .map((n) => {
            const label = esc(n.entry.text);
            const link = n.entry.id
              ? `<a href="#${esc(n.entry.id)}">${label}</a>`
              : `<span>${label}</span>`;
            return `<li>${link}${render(n.children)}</li>`;
          })
          .join("")}</ol>`;
  return render(nestHeadings(entries));
}

/** Build the live list DOM inside `nav` (clicks are handled by the node view). */
export function fillToc(nav: HTMLElement, entries: readonly TocEntry[], emptyText: string): void {
  const doc = nav.ownerDocument;
  const build = (nodes: readonly TocNode[]): HTMLElement => {
    const ol = doc.createElement("ol");
    for (const n of nodes) {
      const li = doc.createElement("li");
      const a = doc.createElement(n.entry.id ? "a" : "span");
      a.textContent = n.entry.text;
      if (n.entry.id) {
        (a as HTMLAnchorElement).href = `#${n.entry.id}`;
        a.dataset["headingId"] = n.entry.id;
      }
      li.append(a);
      if (n.children.length > 0) li.append(build(n.children));
      ol.append(li);
    }
    return ol;
  };
  const tree = nestHeadings(entries);
  if (tree.length === 0) {
    const p = doc.createElement("p");
    p.className = "muharrir-toc__empty";
    p.textContent = emptyText;
    nav.replaceChildren(p);
  } else nav.replaceChildren(build(tree));
}

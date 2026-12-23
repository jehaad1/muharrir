import { elementsOf } from "./dom.ts";

interface Item {
  readonly level: number;
  readonly ordered: boolean;
  readonly nodes: Node[];
  readonly start?: string;
}

/** Build properly nested `ul`/`ol` elements from flat, leveled items. */
export function buildNestedLists(doc: Document, items: readonly Item[]): Element[] {
  const roots: Element[] = [];
  const stack: { level: number; ordered: boolean; list: Element }[] = [];
  let previous = 0;
  for (const item of items) {
    const level = Math.max(1, Math.min(item.level, previous + 1));
    previous = level;
    while (stack.length > 0 && (stack.at(-1)?.level ?? 0) > level) stack.pop();
    const top = stack.at(-1);
    if (top && top.level === level && top.ordered !== item.ordered) stack.pop();
    let current = stack.at(-1);
    if (!current || current.level < level) {
      const list = doc.createElement(item.ordered ? "ol" : "ul");
      if (item.ordered && item.start && /^\d+$/.test(item.start) && item.start !== "1")
        list.setAttribute("start", item.start);
      const parentList = current?.list;
      if (parentList) {
        let host = parentList.lastElementChild;
        if (!host) {
          host = doc.createElement("li");
          parentList.appendChild(host);
        }
        host.appendChild(list);
      } else roots.push(list);
      current = { level, ordered: item.ordered, list };
      stack.push(current);
    }
    const li = doc.createElement("li");
    for (const n of item.nodes) li.appendChild(n);
    current.list.appendChild(li);
  }
  return roots;
}

const isBlank = (n: Node | null): boolean =>
  n !== null && n.nodeType === 3 && (n.textContent ?? "").trim() === "";

/** Group consecutive sibling elements satisfying `match` (whitespace-only text between them is allowed). */
function runsOf(root: Element, match: (el: Element) => boolean): Element[][] {
  const runs: Element[][] = [];
  const seen = new Set<Element>();
  for (const el of elementsOf(root)) {
    if (seen.has(el) || !match(el)) continue;
    const run: Element[] = [];
    for (let n: Node | null = el; n; n = n.nextSibling) {
      if (isBlank(n)) continue;
      if (n.nodeType === 1 && match(n as Element)) {
        run.push(n as Element);
        seen.add(n as Element);
      } else break;
    }
    runs.push(run);
  }
  return runs;
}

/**
 * Google Docs exports every list item as its own `<ul>`/`<ol>` whose `<li>` carries `aria-level`
 * (EC-LST-06): rebuild one nested list per run of such siblings.
 */
export function rebuildAriaLevelLists(doc: Document, root: Element): void {
  const isFlat = (el: Element): boolean =>
    /^(UL|OL)$/.test(el.tagName) &&
    el.children.length > 0 &&
    Array.from(el.children).every((c) => c.tagName === "LI" && c.hasAttribute("aria-level"));
  for (const run of runsOf(root, isFlat)) {
    const items: Item[] = run.flatMap((list) =>
      Array.from(list.children).map((li) => ({
        level: Number.parseInt(li.getAttribute("aria-level") ?? "1", 10) || 1,
        ordered: list.tagName === "OL",
        nodes: Array.from(li.childNodes),
        ...(list.getAttribute("start") ? { start: list.getAttribute("start") ?? "" } : {}),
      })),
    );
    const first = run[0];
    if (!first) continue;
    for (const list of buildNestedLists(doc, items)) first.parentNode?.insertBefore(list, first);
    for (const list of run) list.remove();
  }
}

/** First non-empty text node below `el` (iterative). */
function firstText(el: Element): Text | null {
  const walker = el.ownerDocument.createTreeWalker(el, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode())
    if ((n.textContent ?? "").trim() !== "") return n as Text;
  return null;
}

const ORDERED_MARKER = /^\s*(?:\(?\d+[.)]|\(?[a-zA-Z][.)]|\(?[ivxlcdmIVXLCDM]+[.)])/;

/** Remove and return the list marker Word put in front of an item (an `mso-list:Ignore` span or leading text). */
function takeMarker(p: Element): string {
  let marker = "";
  for (const span of Array.from(p.querySelectorAll("span"))) {
    if (/mso-list:\s*Ignore/i.test(span.getAttribute("style") ?? "")) {
      marker += span.textContent ?? "";
      span.remove();
    }
  }
  if (marker !== "") return marker;
  // Some Word versions inline the marker as leading text ("1.&nbsp;" / "·&nbsp;").
  const lead = firstText(p);
  const m = lead ? /^\s*([\d(]+[.)]|[a-zA-Z][.)]|[·•▪■o§Ø-])[\s\u00a0]+/.exec(lead.data) : null;
  if (!lead || !m) return "";
  lead.data = lead.data.slice(m[0].length);
  return m[1] ?? "";
}

function wordItem(doc: Document, p: Element): Item {
  const marker = takeMarker(p);
  const level = /level(\d+)/i.exec(p.getAttribute("style") ?? "");
  const para = doc.createElement("p");
  while (p.firstChild) para.appendChild(p.firstChild);
  const dir = p.getAttribute("dir");
  if (dir) para.setAttribute("dir", dir);
  return {
    level: level ? Number.parseInt(level[1] ?? "1", 10) : 1,
    ordered: ORDERED_MARKER.test(marker),
    nodes: [para],
  };
}

/** Word emits list items as `<p class=MsoListParagraph style="mso-list:l0 level2 lfo1">` (EC-PST-02): rebuild lists. */
export function rebuildWordLists(doc: Document, root: Element): void {
  const isWordItem = (el: Element): boolean =>
    el.tagName === "P" &&
    (/^MsoListParagraph/i.test(el.getAttribute("class") ?? "") ||
      /mso-list:\s*(?!none)\S/i.test(el.getAttribute("style") ?? ""));
  for (const run of runsOf(root, isWordItem)) {
    const items: Item[] = run.map((p) => wordItem(doc, p));
    const first = run[0];
    if (!first) continue;
    for (const list of buildNestedLists(doc, items)) first.parentNode?.insertBefore(list, first);
    for (const p of run) p.remove();
  }
}

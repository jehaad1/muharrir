import { isAllowedUrl } from "../../schema/url-policy.ts";
import type { PasteOptions, PasteSource } from "../types.ts";
import { elementsOf, isMuharrirMarkup, unwrap } from "./dom.ts";
import { cleanImages } from "./images.ts";
import { rebuildAriaLevelLists, rebuildWordLists } from "./lists.ts";
import { flattenSoup } from "./soup.ts";
import { detectSource } from "./source.ts";
import { semanticStyles } from "./styles.ts";

export { detectSource } from "./source.ts";

/** Result of {@link cleanPastedHtml}. */
export interface CleanedHtml {
  /** The cleaned content (a detached `<body>`); parse it with the schema's rules. */
  readonly body: HTMLElement;
  readonly source: PasteSource;
  /** Short machine-readable notes ("images-dropped", "truncated", "depth-flattened"). */
  readonly notes: readonly string[];
}

// module-state-ok: immutable lookup table
const DROP = new Set([
  "SCRIPT",
  "STYLE",
  "LINK",
  "META",
  "TITLE",
  "HEAD",
  "IFRAME",
  "FRAME",
  "FRAMESET",
  "OBJECT",
  "EMBED",
  "APPLET",
  "FORM",
  "INPUT",
  "BUTTON",
  "SELECT",
  "TEXTAREA",
  "NOSCRIPT",
  "TEMPLATE",
  "SVG",
  "CANVAS",
  "AUDIO",
  "VIDEO",
  "BASE",
  "XML",
  "DIALOG",
  "PORTAL",
  "SLOT",
]);
const MAX_DEPTH = 96;
const FOREIGN_DATA =
  /^data-(sheets|pm|stringify|block|contents|offset|notion|slate|lexical|ved|ctx)/i;

/** The CF_HTML fragment (`<!--StartFragment-->…<!--EndFragment-->`) when present, else the whole string. */
export function fragmentOf(html: string): string {
  const start = html.indexOf("<!--StartFragment-->");
  const end = html.lastIndexOf("<!--EndFragment-->");
  return start >= 0 && end > start ? html.slice(start + 20, end) : html;
}

function stripAttributes(root: Element): void {
  for (const el of elementsOf(root)) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (
        name.startsWith("on") ||
        name === "srcdoc" ||
        name === "formaction" ||
        name === "id" ||
        name === "data-id" ||
        name === "contenteditable" ||
        FOREIGN_DATA.test(name)
      )
        el.removeAttribute(attr.name);
    }
  }
}

function dropForbidden(root: Element): void {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 128 /* comments */);
  const comments: Node[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) comments.push(n);
  for (const c of comments) c.parentNode?.removeChild(c);
  for (const el of elementsOf(root)) {
    if (!el.isConnected) continue;
    if (
      DROP.has(el.tagName.toUpperCase()) ||
      (/^(V|W|M|X|O):/i.test(el.tagName) && !/^O:P$/i.test(el.tagName))
    )
      el.remove();
  }
}

function unsafeLinks(root: Element): void {
  for (const a of elementsOf(root).filter((e) => e.tagName === "A")) {
    const href = a.getAttribute("href");
    if (href !== null && !isAllowedUrl(href)) {
      a.removeAttribute("href");
      unwrap(a);
    }
  }
}

/** NBSP → space outside code, BOM removed, ZWJ/ZWNJ untouched (EC-PST-18). */
function normalizeText(root: Element): void {
  const walker = root.ownerDocument.createTreeWalker(root, 4);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  for (const t of nodes) {
    let inCode = false;
    for (let p = t.parentElement; p && p !== root; p = p.parentElement)
      if (p.tagName === "PRE" || p.tagName === "CODE") {
        inCode = true;
        break;
      }
    const next = t.data.replaceAll("﻿", "");
    t.data = inCode ? next : next.replaceAll(" ", " ");
  }
}

// Tags that are always closed explicitly (so a tag-level depth counter is exact; `p`/`li`/`td` close implicitly).
// module-state-ok: immutable lookup table
const EXPLICIT = new Set(
  "div span section article main aside header footer nav blockquote ul ol table font b i u s strong em a center form details figure pre code small big label".split(
    " ",
  ),
);

/**
 * Cap element nesting on the *string* before any DOM exists: a 100k-deep `<div>` chain would otherwise overflow the
 * stack inside the HTML parser/serializer itself (EC-PST-15). Beyond `max`, the extra open tags and their closers are
 * dropped (their content stays). Linear time; no recursion.
 */
export function capHtmlDepth(html: string, max: number): string {
  if (html.length < 2000 || !html.includes("<")) return html;
  const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*?(\/?)>/g;
  const stack: boolean[] = []; // true = kept
  let out = "";
  let last = 0;
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    const name = (m[2] ?? "").toLowerCase();
    if (!EXPLICIT.has(name) || m[3] === "/") continue;
    if (m[1] === "") {
      const keep = stack.length < max;
      stack.push(keep);
      if (!keep) {
        out += html.slice(last, m.index);
        last = m.index + m[0].length;
      }
    } else if (stack.length > 0) {
      const kept = stack.pop();
      if (!kept) {
        out += html.slice(last, m.index);
        last = m.index + m[0].length;
      }
    }
  }
  return out + html.slice(last);
}

/** Enforce element and depth caps iteratively (pathological nesting never reaches the schema parser). */
function capStructure(root: Element, maxElements: number, notes: string[]): void {
  const all = elementsOf(root);
  if (all.length > maxElements) {
    for (let i = all.length - 1; i >= maxElements; i--) all[i]?.remove();
    notes.push("truncated");
  }
  let flattened = false;
  const depths = new Map<Element, number>([[root, 0]]);
  for (const el of all) {
    const depth = (depths.get(el.parentElement ?? root) ?? 0) + 1;
    depths.set(el, depth);
    if (depth > MAX_DEPTH && !isMuharrirMarkup(el)) {
      unwrap(el);
      depths.set(el, depth - 1);
      flattened = true;
    }
  }
  if (flattened) notes.push("depth-flattened");
}

/**
 * Clean untrusted clipboard HTML into schema-friendly markup. Order matters: remove → attributes → semantics →
 * source-specific structure → images → soup → text. The schema is still the final allow-list; this stage makes
 * foreign HTML *parse well* and removes active content early (defense in depth, EC-SEC-01).
 * Needs a DOM (`document`); every pass is iterative, so 100k nested elements cannot overflow the stack.
 */
export function cleanPastedHtml(
  html: string,
  document: Document,
  options: PasteOptions,
): CleanedHtml {
  const view = document.defaultView;
  if (!view)
    throw new Error("cleanPastedHtml needs a Document with a window (jsdom/happy-dom/browser)");
  const source = detectSource(html);
  const parsed = new view.DOMParser().parseFromString(
    capHtmlDepth(fragmentOf(html), MAX_DEPTH),
    "text/html",
  );
  const body = parsed.body;
  const notes: string[] = [];
  capStructure(body, options.maxElements, notes);
  dropForbidden(body);
  // WebKit and Chromium end a copied selection with this break: it marks the copy, not a line of the content.
  for (const br of Array.from(body.querySelectorAll("br.Apple-interchange-newline"))) br.remove();
  if (source === "google-docs") {
    // Docs wraps the whole fragment in <b id="docs-internal-guid-…" style="font-weight:normal">.
    for (const b of elementsOf(body))
      if (b.tagName === "B" && /^docs-internal-guid/.test(b.getAttribute("id") ?? "")) unwrap(b);
  }
  stripAttributes(body);
  unsafeLinks(body);
  // Word's list structure lives in `style="mso-list:…"`: rebuild before styles are reduced to what the schema reads.
  if (source === "word") rebuildWordLists(parsed, body);
  semanticStyles(body, { colors: options.colors, fonts: options.fonts });
  rebuildAriaLevelLists(parsed, body);
  if (cleanImages(body, { remote: options.remoteImages }).dropped > 0) notes.push("images-dropped");
  flattenSoup(body);
  normalizeText(body);
  return { body, source, notes };
}

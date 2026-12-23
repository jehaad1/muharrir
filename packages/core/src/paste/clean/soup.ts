import { elementsOf, hasBlockChild, isMuharrirMarkup, retag, unwrap } from "./dom.ts";
import { isEmojiText } from "./images.ts";

// module-state-ok: immutable lookup table
const BLOCK_WRAPPERS = new Set([
  "ARTICLE",
  "SECTION",
  "MAIN",
  "HEADER",
  "FOOTER",
  "CENTER",
  "FORM",
  "FIELDSET",
]);
// module-state-ok: immutable lookup table
const ALWAYS_UNWRAP = new Set(["FONT", "BDI", "BDO", "WBR", "LABEL", "SMALL", "BIG", "TT"]);

const isWrapper = (el: Element): boolean =>
  el.tagName.includes(":") ||
  el.tagName.includes("-") ||
  ALWAYS_UNWRAP.has(el.tagName) ||
  BLOCK_WRAPPERS.has(el.tagName);

/** Notion `figure.callout` → Muharrir callout (icon cell → `data-icon`, the rest → `.muharrir-callout__body`). */
function notionCallout(el: Element): void {
  const aside = retag(el, "aside");
  aside.setAttribute("class", "muharrir-callout");
  aside.setAttribute("role", "note");
  aside.removeAttribute("style");
  const first = aside.firstElementChild;
  const glyph = first?.textContent?.trim() ?? "";
  if (first && isEmojiText(glyph)) {
    aside.setAttribute("data-icon-kind", "emoji");
    aside.setAttribute("data-icon", glyph);
    first.remove();
  }
  const body = aside.ownerDocument.createElement("div");
  body.className = "muharrir-callout__body";
  while (aside.firstChild) body.appendChild(aside.firstChild);
  aside.appendChild(body);
}

/** `div` handling: quotes, paragraphs for inline-only content, plain wrappers disappear. */
function flattenDiv(el: Element): void {
  const cls = el.getAttribute("class") ?? "";
  if (/gmail_quote/.test(cls)) retag(el, "blockquote");
  else if (/moz-cite-prefix|OutlookMessageHeader/.test(cls)) retag(el, "p");
  else if (hasBlockChild(el)) unwrap(el);
  else if ((el.textContent ?? "") === "" && el.querySelector("img,br") === null) el.remove();
  else {
    const p = retag(el, "p");
    for (const a of Array.from(p.attributes))
      if (a.name !== "dir" && a.name !== "style") p.removeAttribute(a.name);
  }
}

/** A `span` only survives when something in the schema can read it (language/direction, KaTeX, `data-*`). */
const spanMatters = (el: Element): boolean =>
  el.hasAttribute("dir") ||
  el.hasAttribute("lang") ||
  /(^|\s)katex(\s|$)/.test(el.getAttribute("class") ?? "") ||
  Array.from(el.attributes).some((a) => a.name.startsWith("data-"));

function flattenOne(el: Element): void {
  if (isWrapper(el)) unwrap(el);
  else if (el.tagName === "FIGURE" && /(^|\s)callout(\s|$)/.test(el.getAttribute("class") ?? ""))
    notionCallout(el);
  else if (el.tagName === "DIV") flattenDiv(el);
  else if (el.tagName === "SPAN" && !spanMatters(el)) unwrap(el);
}

/**
 * Generic "div soup" normalization (EC-PST-03): wrapper elements disappear, inline-only `div`s become paragraphs,
 * `div.gmail_quote` / Outlook quotes become blockquotes, Notion callouts become Muharrir callouts, custom elements
 * (`google-sheets-html-origin`) and namespaced Word tags (`o:p`) are unwrapped. Muharrir's own markup is left alone.
 */
export function flattenSoup(root: Element): void {
  for (const el of elementsOf(root)) if (el.isConnected && !isMuharrirMarkup(el)) flattenOne(el);
}

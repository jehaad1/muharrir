import { elementsOf, wrapChildren } from "./dom.ts";
import {
  familySlugOf,
  familyTokenOf,
  hexOf,
  pxOf,
  rgbOf,
  sizeTokenOf,
  tokenOf,
} from "./text-style.ts";

/** Parse an inline `style` attribute into lower-cased property → value (commas/semicolons inside `url()` safe). */
export function parseStyle(style: string): Map<string, string> {
  const out = new Map<string, string>();
  let depth = 0;
  let start = 0;
  const flush = (end: number): void => {
    const decl = style.slice(start, end);
    const at = decl.indexOf(":");
    if (at > 0) out.set(decl.slice(0, at).trim().toLowerCase(), decl.slice(at + 1).trim());
  };
  for (let i = 0; i < style.length; i++) {
    const ch = style[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === ";" && depth === 0) {
      flush(i);
      start = i + 1;
    }
  }
  flush(style.length);
  return out;
}

const KEEP_TAGS = /^(H[1-6]|TH|PRE|CODE|STRONG|B|EM|I|U|S|STRIKE|DEL|SUB|SUP)$/;
const BOLD = /^(bold(er)?|[6-9]\d{2})$/i;

function isNeutralColor(value: string): boolean {
  const v = value.replace(/\s+/g, "").toLowerCase();
  if (/^(inherit|initial|unset|transparent|windowtext|currentcolor|black|white|none)$/.test(v))
    return true;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
  if (hex) {
    const h = (hex[1] ?? "").length === 3 ? [...(hex[1] ?? "")].map((c) => c + c).join("") : hex[1];
    const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt((h ?? "").slice(i, i + 2), 16));
    const lum = ((r ?? 0) * 299 + (g ?? 0) * 587 + (b ?? 0) * 114) / 1000;
    return lum < 40 || lum > 235; // near-black / near-white = the page's own default text/background
  }
  const rgb = /^rgba?\((\d+),(\d+),(\d+)/.exec(v);
  if (rgb) {
    const lum = (Number(rgb[1]) * 299 + Number(rgb[2]) * 587 + Number(rgb[3]) * 114) / 1000;
    return lum < 40 || lum > 235;
  }
  return false;
}

/** Options for {@link semanticStyles}. */
export interface StyleOptions {
  /** `drop`: no colors; `map` (default): nearest color token; `keep`: the hex value. */
  readonly colors: "drop" | "map" | "keep";
  /** `drop`: no sizes/families; `map` (default): scale token / `serif`; `keep`: pixels and the family id. */
  readonly fonts: "drop" | "map" | "keep";
}

const MONO =
  /(^|,)\s*['"]?(courier( new)?|consolas|monaco|menlo|monospace|source code pro|fira (code|mono))/i;

/** A wrapper element implied by an inline style. */
interface Wrap {
  readonly name: string;
  readonly attrs?: Readonly<Record<string, string>>;
}

/** Color of one declaration as a `data-color` value under the policy (`null` = leave it out). */
function colorValue(
  value: string | undefined,
  policy: StyleOptions["colors"],
  background = false,
): string | null {
  if (!value || policy === "drop") return null;
  const rgb = rgbOf(value);
  // Text that is near-black/white is the page's own default; a background only counts as "none" when it is white-ish
  // (pale tints such as Docs' light yellow are real highlights).
  const lum = rgb ? (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 : 0;
  if (!rgb || (background ? lum > 250 : isNeutralColor(value))) return null;
  return policy === "keep" ? hexOf(rgb) : tokenOf(rgb);
}

/** Wrappers for color, background, size and family (the value marks), outer → inner. */
function valueWraps(css: Map<string, string>, options: StyleOptions): Wrap[] {
  const wraps: Wrap[] = [];
  const bg = colorValue(css.get("background-color"), options.colors, true);
  if (bg) wraps.push({ name: "mark", attrs: { "data-color": bg } });
  const color = colorValue(css.get("color"), options.colors);
  if (color) wraps.push({ name: "span", attrs: { "data-color": color } });
  const px = options.fonts === "drop" ? null : pxOf(css.get("font-size") ?? "");
  if (px !== null) {
    const size = options.fonts === "keep" ? `${Math.round(px * 2) / 2}px` : sizeTokenOf(px);
    if (size) wraps.push({ name: "span", attrs: { "data-size": size } });
  }
  const family = css.get("font-family") ?? "";
  if (options.fonts !== "drop" && family) {
    const id = options.fonts === "keep" ? familySlugOf(family) : familyTokenOf(family);
    if (id) wraps.push({ name: "span", attrs: { "data-font": id } });
  }
  return wraps;
}

/** Semantic wrapper elements implied by an element's inline style, outer → inner. */
function wrappersFor(el: Element, css: Map<string, string>, options: StyleOptions): Wrap[] {
  if (KEEP_TAGS.test(el.tagName)) return [];
  const wraps: Wrap[] = [];
  if (BOLD.test(css.get("font-weight") ?? "")) wraps.push({ name: "strong" });
  if (/italic|oblique/i.test(css.get("font-style") ?? "")) wraps.push({ name: "em" });
  const deco = `${css.get("text-decoration") ?? ""} ${css.get("text-decoration-line") ?? ""}`;
  if (/underline/i.test(deco) && el.tagName !== "A") wraps.push({ name: "u" });
  if (/line-through/i.test(deco)) wraps.push({ name: "s" });
  const va = css.get("vertical-align") ?? "";
  if (/^super$/i.test(va)) wraps.push({ name: "sup" });
  else if (/^sub$/i.test(va)) wraps.push({ name: "sub" });
  const mono = /^(SPAN|FONT)$/.test(el.tagName) && MONO.test(css.get("font-family") ?? "");
  if (mono) wraps.push({ name: "code" });
  // Monospace text is `code`, which carries no other marks; everything else may carry the value marks.
  return mono ? wraps : [...wraps, ...valueWraps(css, options)];
}

/** The style declarations worth keeping on `el`, and the `dir` implied by `direction`. */
function keptStyle(el: Element, css: Map<string, string>): string[] {
  const kept: string[] = [];
  const align = css.get("text-align");
  if (align && /^(left|right|center|justify|start|end)$/i.test(align))
    kept.push(`text-align:${align.toLowerCase()}`);
  const direction = css.get("direction");
  if (direction && /^(rtl|ltr)$/i.test(direction) && !el.hasAttribute("dir"))
    el.setAttribute("dir", direction.toLowerCase());
  return kept;
}

/**
 * Turn presentational inline styles (Docs/Word/web) into semantic elements (`strong`, `em`, `u`, `s`, `sub`, `sup`,
 * `code`, and under the `colors` / `fonts` policies the `textColor`, highlight, `fontSize` and `fontFamily` marks)
 * and keep only the style properties the schema understands (`text-align`, `direction`). Everything else
 * (margins, mso-*, unmapped fonts) is dropped: pasting never imports another app's look (docs/internals/edge-cases.md EC-MRK-06/07).
 */
export function semanticStyles(root: Element, options: StyleOptions): void {
  for (const el of elementsOf(root)) {
    const raw = el.getAttribute("style");
    if (raw === null) continue;
    const css = parseStyle(raw);
    let target: Element = el;
    for (const wrap of wrappersFor(el, css, options))
      target = wrapChildren(target, wrap.name, wrap.attrs);
    const kept = keptStyle(el, css);
    if (kept.length > 0) el.setAttribute("style", kept.join(";"));
    else el.removeAttribute("style");
  }
}

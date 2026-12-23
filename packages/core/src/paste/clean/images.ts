import { isAllowedUrl } from "../../schema/url-policy.ts";
import { elementsOf, unwrap } from "./dom.ts";

const PLACEHOLDER = /^data:image\/(gif|svg\+xml);base64,(R0lGOD|PHN2Zy)/i;
const EMOJI: RegExp =
  /^\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*$/u;

/** The best candidate of a `srcset` (largest `w`/`x` descriptor). */
export function bestSrcset(srcset: string): string | null {
  let best: { url: string; weight: number } | null = null;
  for (const part of srcset.split(/,\s+(?=\S)/)) {
    const [url, descriptor] = part.trim().split(/\s+/);
    if (!url) continue;
    const weight = descriptor ? Number.parseFloat(descriptor) || 1 : 1;
    if (!best || weight > best.weight) best = { url, weight };
  }
  return best?.url ?? null;
}

const tiny = (el: Element): boolean => {
  const w = Number.parseInt(el.getAttribute("width") ?? "", 10);
  const h = Number.parseInt(el.getAttribute("height") ?? "", 10);
  const hidden = /display\s*:\s*none|visibility\s*:\s*hidden/i.test(el.getAttribute("style") ?? "");
  return (w <= 1 && !Number.isNaN(w)) || (h <= 1 && !Number.isNaN(h)) || hidden;
};

const isEmojiImage = (img: Element, alt: string): boolean => {
  const w = Number.parseInt(img.getAttribute("width") ?? "999", 10);
  return (
    alt !== "" &&
    EMOJI.test(alt) &&
    (/emoji|twemoji/i.test(img.getAttribute("class") ?? "") ||
      img.hasAttribute("data-emoji") ||
      w <= 32)
  );
};

/** Formats every engine shows, so a `<picture>` source of one of these (or of no stated type) can stand in for the image. */
const SHOWN = /^image\/(webp|png|jpe?g|gif|avif)$/i;

/** The srcset of a `<picture>` source meant for every screen (no `media` art direction) in a format browsers show. */
const pictureSrcset = (picture: Element): string =>
  Array.from(picture.querySelectorAll("source[srcset]"))
    .find((s) => !s.hasAttribute("media") && SHOWN.test(s.getAttribute("type") ?? "image/png"))
    ?.getAttribute("srcset") ?? "";

/**
 * Resolve the real image URL (EC-PST-05): the largest candidate of the image's own `srcset` or of its `<picture>`
 * source, else the lazy-load attribute behind a placeholder, else `src`. A page's `src` is often only the smallest
 * fallback, so the note keeps the best copy the page offered.
 */
function resolveSource(img: Element): string {
  let src = img.getAttribute("src") ?? "";
  if (src === "" || PLACEHOLDER.test(src))
    src =
      img.getAttribute("data-src") ??
      img.getAttribute("data-lazy-src") ??
      img.getAttribute("data-original") ??
      "";
  const picture = img.parentElement?.tagName === "PICTURE" ? img.parentElement : null;
  return (
    bestSrcset(img.getAttribute("srcset") ?? img.getAttribute("data-srcset") ?? "") ??
    (picture ? bestSrcset(pictureSrcset(picture)) : null) ??
    src
  );
}

/**
 * Images (EC-PST-05, EC-MED-03): drop tracking pixels, turn emoji images into text, pick the best source from
 * `srcset`/`<picture>`/lazy-load attributes, and refuse `file:`/unsafe URLs. Returns the number of dropped images.
 */
export function cleanImages(
  root: Element,
  options: { readonly remote?: "keep" | "drop" } = {},
): { dropped: number } {
  let dropped = 0;
  for (const img of elementsOf(root).filter((e) => e.tagName === "IMG")) {
    if (tiny(img)) {
      img.remove();
      continue;
    }
    const alt = (img.getAttribute("alt") ?? "").trim();
    if (isEmojiImage(img, alt)) {
      img.replaceWith(img.ownerDocument.createTextNode(alt));
      continue;
    }
    const src = resolveSource(img);
    for (const attr of [
      "srcset",
      "sizes",
      "data-src",
      "data-lazy-src",
      "data-srcset",
      "data-original",
      "loading",
    ])
      img.removeAttribute(attr);
    const refused = options.remote === "drop" && /^https?:/i.test(src.trim());
    if (refused || /^file:/i.test(src.trim()) || !isAllowedUrl(src, { allowDataImages: true })) {
      // Inaccessible (`file://`) or unsafe: keep the alt text so nothing is silently lost.
      img.replaceWith(img.ownerDocument.createTextNode(alt));
      dropped++;
      continue;
    }
    img.setAttribute("src", src.trim());
  }
  for (const pic of elementsOf(root).filter((e) => e.tagName === "PICTURE")) {
    for (const s of Array.from(pic.querySelectorAll("source"))) s.remove();
    unwrap(pic);
  }
  return { dropped };
}

/** True for a single emoji (with optional variation selector, ZWJ sequence or skin tone). */
export function isEmojiText(text: string): boolean {
  return EMOJI.test(text);
}

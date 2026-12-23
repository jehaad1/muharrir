/** WCAG contrast of a custom color on the editor's background (the hint of EC-MRK-05): pure maths + one style read. */

/** `#rrggbb` as 0–255 channels, or `null`. */
function fromHex(hex: string): readonly [number, number, number] | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m
    ? [
        Number.parseInt(m[1] ?? "0", 16),
        Number.parseInt(m[2] ?? "0", 16),
        Number.parseInt(m[3] ?? "0", 16),
      ]
    : null;
}

/** `rgb(r, g, b)` / `rgba(r, g, b, a)` (what `getComputedStyle` returns) as channels + alpha, or `null`. */
function fromCss(css: string): { rgb: readonly [number, number, number]; alpha: number } | null {
  const m =
    /^rgba?\(\s*(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)(?:\s*[,/]\s*(\d*\.?\d+%?))?\s*\)$/.exec(
      css.trim(),
    );
  if (!m) return null;
  const a = m[4];
  const alpha =
    a === undefined ? 1 : a.endsWith("%") ? Number.parseFloat(a) / 100 : Number.parseFloat(a);
  return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], alpha };
}

const channel = (v: number): number => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: readonly [number, number, number]): number =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

/** WCAG contrast ratio (1–21) of two `#rrggbb` colors; `null` when either is not a hex color. */
export function hexContrast(a: string, b: string): number | null {
  const ca = fromHex(a);
  const cb = fromHex(b);
  if (!ca || !cb) return null;
  const [hi, lo] = [luminance(ca), luminance(cb)].sort((x, y) => y - x) as [number, number]; // as-ok: two numbers
  return (hi + 0.05) / (lo + 0.05);
}

/** The first opaque background color at or above `el` as `#rrggbb` (transparent layers are skipped; white if none). */
export function backgroundHexOf(el: Element): string {
  const view = el.ownerDocument.defaultView;
  for (let node: Element | null = el; node && view; node = node.parentElement) {
    const parsed = fromCss(view.getComputedStyle(node).backgroundColor);
    if (parsed && parsed.alpha >= 0.99) {
      const [r, g, b] = parsed.rgb;
      return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
    }
  }
  return "#ffffff";
}

/** The text color at `el` as `#rrggbb` (what a highlight has to stand out from); black when it cannot be read. */
export function textHexOf(el: Element): string {
  const parsed = fromCss(el.ownerDocument.defaultView?.getComputedStyle(el).color ?? "");
  const [r, g, b] = parsed?.rgb ?? [0, 0, 0];
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
}

/** Below the WCAG AA ratio for normal text. */
export const MIN_TEXT_CONTRAST = 4.5;

/** `true` when `hex` would be hard to read on `background` (both `#rrggbb`). */
export function lowContrast(hex: string, background: string): boolean {
  const ratio = hexContrast(hex, background);
  return ratio !== null && ratio < MIN_TEXT_CONTRAST;
}

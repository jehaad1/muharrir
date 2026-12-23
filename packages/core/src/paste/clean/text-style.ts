/** Mapping of another app's inline colors, sizes and fonts onto Muharrir's tokens (EC-MRK-06/07). */

/** `#rgb`, `#rrggbb`, `rgb()`/`rgba()` → `[r, g, b]`, or `null`. */
export function rgbOf(value: string): [number, number, number] | null {
  const v = value.replace(/\s+/g, "").toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
  if (hex?.[1]) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join("") : hex[1];
    return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as [number, number, number]; // as-ok: three channels
  }
  const rgb = /^rgba?\((\d{1,3}),(\d{1,3}),(\d{1,3})/.exec(v);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

/** Hex string of an `[r, g, b]` triple. */
export const hexOf = ([r, g, b]: readonly [number, number, number]): string =>
  `#${[r, g, b].map((c) => Math.min(255, c).toString(16).padStart(2, "0")).join("")}`;

/**
 * Nearest color token by hue: saturation under 0.18 is `gray`; browns are dark low-saturation oranges. Hue buckets
 * are deliberately coarse so a pasted bright yellow stays `yellow` and a navy stays `blue`.
 */
export function tokenOf([r, g, b]: readonly [number, number, number]): string {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.18) return "gray";
  const h =
    60 *
    (max === rn ? ((gn - bn) / d + 6) % 6 : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4);
  if (h < 15 || h >= 345) return "red";
  if (h < 40) return l < 0.4 && s < 0.7 ? "brown" : "orange";
  if (h < 70) return "yellow";
  if (h < 170) return "green";
  if (h < 250) return "blue";
  if (h < 310) return "purple";
  return "pink";
}

/** Pixel size of a CSS `font-size` (`11pt`, `14px`, `1.2em`, `120%`, keywords), or `null`. */
export function pxOf(value: string): number | null {
  const v = value.trim().toLowerCase();
  const KEYWORDS: Record<string, number> = {
    "xx-small": 9,
    "x-small": 10,
    small: 13,
    medium: 16,
    large: 18,
    "x-large": 24,
    "xx-large": 32,
    "xxx-large": 48,
  };
  if (v in KEYWORDS) return KEYWORDS[v] ?? null;
  const m = /^(\d+(?:\.\d+)?)(px|pt|em|rem|%)$/.exec(v);
  if (!m) return null;
  const n = Number(m[1]);
  switch (m[2]) {
    case "px":
      return n;
    case "pt":
      return (n * 96) / 72;
    case "%":
      return (n * 16) / 100;
    default:
      return n * 16; // em / rem against the 16 px body size
  }
}

const SCALE: readonly (readonly [string, number])[] = [
  ["xs", 0.75],
  ["sm", 0.875],
  ["lg", 1.25],
  ["xl", 1.5],
  ["2xl", 2],
  ["3xl", 3],
];

/** Body-sized text (11–12 pt) is the default and gets no mark; anything else maps to the nearest scale token. */
export function sizeTokenOf(px: number): string | null {
  const ratio = px / 16;
  if (ratio >= 0.9 && ratio <= 1.1) return null;
  let best = SCALE[0] as readonly [string, number]; // as-ok: SCALE is non-empty
  for (const entry of SCALE)
    if (Math.abs(Math.log(ratio / entry[1])) < Math.abs(Math.log(ratio / best[1]))) best = entry;
  return best[0];
}

const SERIF =
  /^(times( new roman)?|georgia|garamond|cambria|palatino( linotype)?|book antiqua|baskerville|constantia|didot|serif)$/;

/** First family name of a CSS `font-family`, lower-cased and unquoted. */
export function firstFamily(value: string): string {
  return (value.split(",")[0] ?? "").replace(/["']/g, "").trim().toLowerCase();
}

/** `serif` for serif families; sans families are the default (no mark), monospace becomes `code` elsewhere. */
export function familyTokenOf(value: string): string | null {
  return SERIF.test(firstFamily(value)) ? "serif" : null;
}

/** The family id kept verbatim under `fonts: "keep"` (`[a-z0-9-]`); the mark drops ids the host did not allow. */
export function familySlugOf(value: string): string | null {
  const slug = firstFamily(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug === "" ? null : slug;
}

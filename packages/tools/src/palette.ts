/** OKLCH → sRGB color maths, WCAG contrast, and the generated, contrast-gated Muharrir palette (`docs/internals/design-system.md §3.3`). */

export type RGB = readonly [number, number, number];

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/** OKLCH → linear sRGB (may be out of gamut). */
function oklchToLinear(l: number, c: number, hDeg: number): RGB {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

const encode = (v: number): number => {
  const c = clamp01(v);
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
};

/** OKLCH → sRGB 0..255, reducing chroma until the color is in gamut. */
export function oklch(l: number, c: number, h: number): RGB {
  let chroma = c;
  for (let i = 0; i < 40; i++) {
    const lin = oklchToLinear(l, chroma, h);
    if (lin.every((v) => v >= -0.0005 && v <= 1.0005)) {
      return [
        Math.round(encode(lin[0]) * 255),
        Math.round(encode(lin[1]) * 255),
        Math.round(encode(lin[2]) * 255),
      ];
    }
    chroma *= 0.94;
  }
  const g = Math.round(encode(l) * 255);
  return [g, g, g];
}

/** `#rrggbb`. */
export function hex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Parse `#rrggbb`. */
export function fromHex(value: string): RGB {
  const v = value.replace("#", "");
  return [
    Number.parseInt(v.slice(0, 2), 16),
    Number.parseInt(v.slice(2, 4), 16),
    Number.parseInt(v.slice(4, 6), 16),
  ];
}

/** WCAG relative luminance. */
export function luminance([r, g, b]: RGB): number {
  const f = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** WCAG contrast ratio (1..21). */
export function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The nine content hues. */
export const HUES = [
  "gray",
  "brown",
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
] as const;
export type Hue = (typeof HUES)[number];

/**
 * One content hue's tone in one mode, in OKLCH: the tint (`bg`) and the text color (`fg`) each have lightness `l`, chroma `c`
 * and hue `h`. Tints are calm and low in chroma, with no muddy brown, olive or
 * maroon: light tints sit at L .935 to .95 and C .025 to .04, dark tints at L .29 to .33 and C .03 to .05,
 * dark yellow leans soft amber-gold (higher L, not higher C) and brown is a cool taupe (C at most .02).
 */
export interface Tone {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}
interface HueTones {
  readonly bg: Tone;
  readonly fg: Tone;
}

/** The tone table. The text lightness is a starting point: `solveFg` only moves it if a contrast gate would fail. */
export const TONES: Readonly<Record<"light" | "dark", Readonly<Record<Hue, HueTones>>>> = {
  light: {
    gray: { bg: { l: 0.95, c: 0.004, h: 265 }, fg: { l: 0.5, c: 0.012, h: 265 } },
    brown: { bg: { l: 0.945, c: 0.018, h: 70 }, fg: { l: 0.5, c: 0.04, h: 60 } },
    red: { bg: { l: 0.94, c: 0.035, h: 20 }, fg: { l: 0.5, c: 0.1, h: 20 } },
    orange: { bg: { l: 0.945, c: 0.038, h: 50 }, fg: { l: 0.5, c: 0.1, h: 50 } },
    yellow: { bg: { l: 0.95, c: 0.04, h: 90 }, fg: { l: 0.5, c: 0.09, h: 80 } },
    green: { bg: { l: 0.94, c: 0.035, h: 155 }, fg: { l: 0.5, c: 0.1, h: 155 } },
    blue: { bg: { l: 0.94, c: 0.03, h: 245 }, fg: { l: 0.5, c: 0.1, h: 245 } },
    purple: { bg: { l: 0.94, c: 0.035, h: 300 }, fg: { l: 0.5, c: 0.1, h: 300 } },
    pink: { bg: { l: 0.94, c: 0.035, h: 350 }, fg: { l: 0.5, c: 0.1, h: 350 } },
  },
  dark: {
    gray: { bg: { l: 0.3, c: 0.005, h: 265 }, fg: { l: 0.8, c: 0.01, h: 265 } },
    brown: { bg: { l: 0.31, c: 0.018, h: 55 }, fg: { l: 0.8, c: 0.03, h: 55 } },
    red: { bg: { l: 0.31, c: 0.035, h: 22 }, fg: { l: 0.8, c: 0.08, h: 20 } },
    orange: { bg: { l: 0.32, c: 0.035, h: 42 }, fg: { l: 0.8, c: 0.08, h: 45 } },
    yellow: { bg: { l: 0.335, c: 0.03, h: 86 }, fg: { l: 0.82, c: 0.08, h: 85 } },
    green: { bg: { l: 0.31, c: 0.035, h: 155 }, fg: { l: 0.8, c: 0.08, h: 155 } },
    blue: { bg: { l: 0.31, c: 0.04, h: 245 }, fg: { l: 0.8, c: 0.08, h: 245 } },
    purple: { bg: { l: 0.31, c: 0.045, h: 300 }, fg: { l: 0.8, c: 0.08, h: 300 } },
    pink: { bg: { l: 0.31, c: 0.045, h: 350 }, fg: { l: 0.8, c: 0.08, h: 350 } },
  },
};

/** sRGB 0..255 to OKLCH (through OKLab). Chroma is exact for in-gamut colors. */
export function toOklch([r, g, b]: RGB): Tone {
  const lin = (v: number): number => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [lr, lg, lb] = [lin(r), lin(g), lin(b)] as const;
  const l_ = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m_ = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s_ = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const h = (Math.atan2(bb, a) * 180) / Math.PI;
  return { l: L, c: Math.hypot(a, bb), h: h < 0 ? h + 360 : h };
}

/** One theme's surfaces and neutrals. */
export interface Neutrals {
  readonly bg: string;
  readonly bgSubtle: string;
  readonly bgMuted: string;
  readonly bgElevated: string;
  readonly fg: string;
  readonly fgMuted: string;
  readonly fgSubtle: string;
  readonly border: string;
  readonly borderStrong: string;
  readonly accent: string;
  readonly accentHover: string;
  readonly accentSubtle: string;
  readonly fgOnAccent: string;
}

/** Generated palette for both themes. */
export interface Palette {
  readonly light: { neutrals: Neutrals; hues: Readonly<Record<Hue, { fg: string; bg: string }>> };
  readonly dark: { neutrals: Neutrals; hues: Readonly<Record<Hue, { fg: string; bg: string }>> };
}

/** Find the lightness (searching toward `direction`) at which `fg` reaches `target` against every backdrop. */
function solveFg(
  h: number,
  c: number,
  startL: number,
  direction: 1 | -1,
  backdrops: readonly RGB[],
  target: number,
): RGB {
  let l = startL;
  for (let i = 0; i < 80; i++) {
    const color = oklch(l, c, h);
    if (backdrops.every((b) => contrast(color, b) >= target)) return color;
    l += direction * 0.01;
  }
  return oklch(l, c, h);
}

function theme(mode: "light" | "dark"): Palette["light"] {
  const light = mode === "light";
  const bg: RGB = light ? [255, 255, 255] : [22, 22, 26];
  const subtle: RGB = light ? [247, 247, 249] : [28, 28, 33];
  const muted: RGB = light ? [239, 239, 243] : [38, 38, 45];
  const fg = light ? oklch(0.2, 0.01, 265) : oklch(0.95, 0.008, 265);
  const fgMuted = solveFg(265, 0.02, light ? 0.5 : 0.75, light ? -1 : 1, [bg, muted], 7);
  const fgSubtle = solveFg(265, 0.02, light ? 0.55 : 0.7, light ? -1 : 1, [bg, muted], 4.6);
  const border = light ? oklch(0.92, 0.008, 265) : oklch(0.32, 0.01, 265);
  const borderStrong = solveFg(265, 0.015, light ? 0.65 : 0.55, light ? -1 : 1, [bg], 3.1);
  const accentHover = light ? oklch(0.48, 0.2, 280) : oklch(0.82, 0.16, 280);
  const accentSubtle = light ? oklch(0.96, 0.03, 280) : oklch(0.3, 0.06, 280);
  const accent = solveFg(280, 0.2, light ? 0.55 : 0.78, light ? -1 : 1, [bg, muted], 4.6);
  const hues = {} as Record<Hue, { fg: string; bg: string }>;
  for (const hue of HUES) {
    const tone = TONES[mode][hue];
    const tint = oklch(tone.bg.l, tone.bg.c, tone.bg.h);
    const text = solveFg(tone.fg.h, tone.fg.c, tone.fg.l, light ? -1 : 1, [bg, tint, subtle], 4.6);
    hues[hue] = { fg: hex(text), bg: hex(tint) };
  }
  return {
    neutrals: {
      bg: hex(bg),
      bgSubtle: hex(subtle),
      bgMuted: hex(muted),
      bgElevated: light ? "#ffffff" : hex(oklch(0.24, 0.01, 265)),
      fg: hex(fg),
      fgMuted: hex(fgMuted),
      fgSubtle: hex(fgSubtle),
      border: hex(border),
      borderStrong: hex(borderStrong),
      accent: hex(accent),
      accentHover: hex(accentHover),
      accentSubtle: hex(accentSubtle),
      fgOnAccent: light ? "#ffffff" : "#101014",
    },
    hues,
  };
}

/** Generate the palette (pure; deterministic). */
export function generatePalette(): Palette {
  return { light: theme("light"), dark: theme("dark") };
}

/** A failed contrast requirement. */
export interface ContrastFailure {
  readonly theme: "light" | "dark";
  readonly pair: string;
  readonly ratio: number;
  readonly required: number;
}

/** The gate (docs/internals/design-system.md §3.3): hue text ≥ 4.5 on page and on its own tint; default fg ≥ 7 on every tint; accent ≥ 4.5; borders ≥ 3 where they delimit controls. */
export function contrastGate(palette: Palette): ContrastFailure[] {
  const failures: ContrastFailure[] = [];
  const check = (
    themeName: "light" | "dark",
    pair: string,
    a: string,
    b: string,
    required: number,
  ): void => {
    const ratio = contrast(fromHex(a), fromHex(b));
    if (ratio < required)
      failures.push({ theme: themeName, pair, ratio: Math.round(ratio * 100) / 100, required });
  };
  for (const name of ["light", "dark"] as const) {
    const { neutrals: n, hues } = palette[name];
    check(name, "fg/bg", n.fg, n.bg, 7);
    check(name, "fgMuted/bg", n.fgMuted, n.bg, 4.5);
    check(name, "fgSubtle/bg", n.fgSubtle, n.bg, 4.5);
    check(name, "accent/bg (links)", n.accent, n.bg, 4.5);
    check(name, "fgOnAccent/accent (buttons)", n.fgOnAccent, n.accent, 4.5);
    check(name, "borderStrong/bg (control borders)", n.borderStrong, n.bg, 3);
    for (const hue of HUES) {
      const h = hues[hue];
      check(name, `${hue}.fg/bg`, h.fg, n.bg, 4.5);
      check(name, `${hue}.fg/${hue}.bg`, h.fg, h.bg, 4.5);
      check(name, `fg/${hue}.bg`, n.fg, h.bg, 7);
    }
  }
  return failures;
}

const kebab = (s: string): string => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

/** Render the palette as CSS custom properties inside `@layer muharrir.tokens`. */
export function renderPaletteCss(palette: Palette): string {
  const block = (selector: string, p: Palette["light"]): string => {
    const lines: string[] = [];
    for (const [k, v] of Object.entries(p.neutrals))
      lines.push(`    --muharrir-${kebab(k)}: ${v};`);
    for (const hue of HUES) {
      lines.push(`    --muharrir-${hue}-fg: ${p.hues[hue].fg};`);
      lines.push(`    --muharrir-${hue}-bg: ${p.hues[hue].bg};`);
    }
    return `  ${selector} {\n${lines.join("\n")}\n  }`;
  };
  return `/* GENERATED by packages/tools/src/gen-palette.ts, do not edit. Contrast-gated (docs/internals/design-system.md §3.3). */
@layer muharrir.tokens {
${block(':where(.muharrir-root), :where(.muharrir-root[data-muharrir-theme="light"])', palette.light)}
${block(':where(.muharrir-root[data-muharrir-theme="dark"])', palette.dark)}
  @media (prefers-color-scheme: dark) {
${block(':where(.muharrir-root:not([data-muharrir-theme="light"]):not([data-muharrir-theme="dark"]))', palette.dark).replace(/^/gm, "  ")}
  }
}
`;
}

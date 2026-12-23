/** The editor's own palette in light, as print colors: `[text, background]` (`packages/styles/src/palette.generated.css`). */
const PALETTE: Readonly<Record<string, readonly [text: string, background: string]>> = {
  gray: ["60636A", "EDEEF1"],
  brown: ["755E4C", "F5EBE0"],
  red: ["944A4B", "FEE4E3"],
  orange: ["90502A", "FEE8DC"],
  yellow: ["7E5D1D", "F9EED1"],
  green: ["2A7449", "DAF3E1"],
  blue: ["296898", "DBEEFE"],
  purple: ["6C5594", "EEE7FF"],
  pink: ["8D4A6B", "FFE2EE"],
};

/** Word's fixed highlighter pens; the ones that have a color of their own in the editor are exact, the rest nearest. */
const PENS: Readonly<Record<string, string>> = {
  yellow: "yellow",
  green: "green",
  blue: "blue",
  red: "red",
  magenta: "pink",
  lightGray: "gray",
  cyan: "blue",
  darkBlue: "blue",
  darkCyan: "green",
  darkGreen: "green",
  darkMagenta: "purple",
  darkRed: "red",
  darkYellow: "orange",
  darkGray: "gray",
  black: "gray",
};
const EXACT = /^(yellow|green|blue|red|magenta|lightGray)$/;

/** Shade of a header cell that has no color of its own, and of inline code. */
export const HEADER_FILL = "F3F4F6";

/** A stored color as print colors: a palette name (`red`, `red-bg`) or `#hex`; `null` for none or an unknown one. */
export function printColor(value: unknown): {
  readonly text: string;
  readonly fill: string;
  /** Opacity has no place in Word. */
  readonly exact: boolean;
} | null {
  if (typeof value !== "string") return null;
  const named = PALETTE[value.replace(/-bg$/, "")];
  if (named) return { text: named[0], fill: named[1], exact: true };
  const m = /^#([0-9a-f]{3,8})$/i.exec(value)?.[1];
  if (!m || m.length === 5 || m.length === 7) return null;
  const long = m.length < 6 ? [...m].map((c) => c + c).join("") : m;
  const hex = long.slice(0, 6).toUpperCase();
  return { text: hex, fill: hex, exact: long.length === 6 || /ff$/i.test(long) };
}

/** The palette name whose background is `fill`. */
export function backgroundName(fill: string): string | null {
  return Object.entries(PALETTE).find(([, c]) => c[1] === fill.toUpperCase())?.[0] ?? null;
}

/** The palette name whose text color is `hex`. */
export function textName(hex: string): string | null {
  return Object.entries(PALETTE).find(([, c]) => c[0] === hex.toUpperCase())?.[0] ?? null;
}

/** A `w:shd` fill that is a color: not automatic, not white (what pasted web text carries). */
export function realFill(fill: string | undefined): string | null {
  return fill && /^[0-9a-f]{6}$/i.test(fill) && !/^ffffff$/i.test(fill) ? fill.toUpperCase() : null;
}

/** The editor's color for one of Word's highlighter pens, and whether it is the same color. */
export function penColor(pen: string): { readonly color: string; readonly exact: boolean } | null {
  const color = PENS[pen];
  return color ? { color, exact: EXACT.test(pen) } : null;
}

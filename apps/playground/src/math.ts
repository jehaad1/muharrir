import type katex from "katex";

let draw: typeof katex.render | null = null;

/** `?math` draws equations with KaTeX, which loads on its own: until it is here an equation shows its source. */
export const MATH = new URLSearchParams(window.location.search).has("math");

if (MATH)
  void Promise.all([import("katex"), import("katex/dist/katex.min.css")]).then(([module]) => {
    draw = module.default.render;
    document.dispatchEvent(new Event("muharrir:math-ready"));
  });

/** Half-typed TeX is shown in red instead of failing. */
export function renderMath(latex: string, display: boolean, target: HTMLElement): boolean {
  if (!draw) return false;
  draw(latex, target, { displayMode: display, throwOnError: false });
  return true;
}

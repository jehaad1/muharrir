// Turn the layered stylesheet into an UNLAYERED one for hosts whose resets are unlayered (Tailwind v3, normalize.css,
// "reset everything" sheets). Unlayered host rules beat every layered rule regardless of specificity, so the flat
// build (1) drops the `@layer` wrappers and (2) turns the zero-specificity `:where()` into `:is()`, which takes the
// specificity of its argument (`.muharrir-root .muharrir-prose h1` = 0,2,1 > a reset's `h1`). Import it AFTER the reset.

/** Remove every top-level `@layer name { … }` wrapper (and bare layer-order statements). */
function unwrapLayers(css) {
  let out = "";
  let i = 0;
  while (i < css.length) {
    const at = css.indexOf("@layer", i);
    if (at === -1) {
      out += css.slice(i);
      break;
    }
    out += css.slice(i, at);
    const brace = css.indexOf("{", at);
    const semi = css.indexOf(";", at);
    if (semi !== -1 && (brace === -1 || semi < brace)) {
      i = semi + 1; // `@layer a, b;`
      continue;
    }
    let depth = 1;
    let j = brace + 1;
    while (j < css.length && depth > 0) {
      const ch = css[j];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      j++;
    }
    out += css.slice(brace + 1, j - 1);
    i = j;
  }
  return out;
}

/** The unlayered build of the given sources (already comment-stripped and joined). */
export function flatten(css) {
  return unwrapLayers(css).replaceAll(":where(", ":is(");
}

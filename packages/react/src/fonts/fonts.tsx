import { createContext, useContext, useEffect, useMemo } from "react";

/** A font the host provides for `features.fontFamily.families` ids (EC-MRK-11). */
export interface FontSource {
  /** Label in the font menu (default: the id). */
  readonly label?: string;
  /** CSS family name of the loaded face (default: the id). */
  readonly name?: string;
  /** Font files (https or same-origin paths; `woff2` first). Loaded with the `FontFace` API, never blocking text. */
  readonly src: readonly string[];
  /** Stack shown while the font loads and when it fails, e.g. `Georgia, serif`. */
  readonly fallback?: string;
  /**
   * `FontFace` descriptors. `sizeAdjust` / `ascentOverride` / `descentOverride` / `lineGapOverride` make the fallback
   * occupy the same space as the real font, so the text does not jump when it arrives.
   */
  readonly descriptors?: {
    readonly weight?: string;
    readonly style?: string;
    readonly unicodeRange?: string;
    readonly sizeAdjust?: string;
    readonly ascentOverride?: string;
    readonly descentOverride?: string;
    readonly lineGapOverride?: string;
  };
}

/** Fonts by family id (the ids allowed by `features.fontFamily.families`). */
export type FontSources = Readonly<Record<string, FontSource>>;

/** The fonts of the nearest `<Editor fonts>`; the family menu lists them. */
export const FontsContext: React.Context<FontSources | null> = createContext<FontSources | null>(
  null,
);

/** The fonts provided by the editor above (`null` outside one). */
export function useFonts(): FontSources | null {
  return useContext(FontsContext);
}

const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$/;
const STACK = /^[A-Za-z0-9 ,_'"-]{1,200}$/;
const FORMAT: Readonly<Record<string, string>> = {
  woff2: "woff2",
  woff: "woff",
  ttf: "truetype",
  otf: "opentype",
};

/** `url("…") format("…")` for a font file URL, or `null` when it is not an http(s) / same-origin path. */
function source(url: string): string | null {
  if (/[\s"'()\\]/.test(url)) return null;
  if (!/^(?:https:\/\/|\/(?!\/)|\.\.?\/)/i.test(url)) return null;
  const ext = /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(url)?.[1]?.toLowerCase() ?? "";
  const format = FORMAT[ext];
  return `url("${url}")${format ? ` format("${format}")` : ""}`;
}

interface Resolved {
  readonly id: string;
  readonly name: string;
  readonly stack: string;
  readonly src: string;
  readonly descriptors: NonNullable<FontSource["descriptors"]>;
}

/** The valid entries of `fonts` (ids, names, stacks and URLs are checked: nothing unvalidated reaches CSS). */
export function resolveFonts(fonts: FontSources): Resolved[] {
  const out: Resolved[] = [];
  for (const [id, f] of Object.entries(fonts)) {
    const name = f.name ?? id;
    const files = f.src.map(source);
    if (!ID.test(id) || !NAME.test(name) || files.length === 0 || files.some((x) => x === null))
      continue;
    const fallback = f.fallback && STACK.test(f.fallback) ? f.fallback : "sans-serif";
    out.push({
      id,
      name,
      stack: `"${name}", ${fallback}`,
      src: files.join(", "),
      descriptors: f.descriptors ?? {},
    });
  }
  return out;
}

/** CSS that maps each `data-font` id to its stack; scoped to the editor so it works inside a shadow root too. */
export function fontCss(fonts: FontSources): string {
  return resolveFonts(fonts)
    .map((f) => `:where(.muharrir-root) [data-font="${f.id}"] { font-family: ${f.stack}; }`)
    .join("\n");
}

// module-state-ok: per-document record of the faces already added (WeakMap, keyed and never iterated)
const registered = new WeakMap<Document, Set<string>>();

/**
 * Register the fonts with `document.fonts` (the `FontFace` API: the text stays visible in the fallback while a file
 * loads, so there is no flash of invisible text). Once per document and font; failures leave the fallback in place.
 */
export function registerFontFaces(doc: Document, fonts: FontSources): void {
  const set = doc.fonts;
  const FontFaceCtor = (doc.defaultView as (Window & { FontFace?: typeof FontFace }) | null)
    ?.FontFace;
  if (!set || !FontFaceCtor) return;
  let done = registered.get(doc);
  if (!done) {
    done = new Set();
    registered.set(doc, done);
  }
  for (const f of resolveFonts(fonts)) {
    const key = `${f.name}|${f.src}|${JSON.stringify(f.descriptors)}`;
    if (done.has(key)) continue;
    done.add(key);
    try {
      const face = new FontFaceCtor(f.name, f.src, { display: "swap", ...f.descriptors });
      set.add(face);
      void face.load().catch(() => undefined);
    } catch {
      // an invalid descriptor: keep the fallback stack
    }
  }
}

/** Renders the `<style>` for the font ids and registers the faces. */
export function FontSourcesStyle({ fonts }: { readonly fonts: FontSources }): React.JSX.Element {
  const css = useMemo(() => fontCss(fonts), [fonts]);
  useEffect(() => {
    registerFontFaces(document, fonts);
  }, [fonts]);
  return <style data-muharrir-fonts="">{css}</style>;
}

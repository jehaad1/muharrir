import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { NAV } from "./docs-nav.ts";

/** Minimal shape of the headless content engine from `@muharrir/core` (dogfooded: the docs are rendered by the product). */
export interface Engine {
  load(content: string, type: "markdown"): { json: object };
  toHTML(json: object): string;
}

/** A heading of a page: where it links to, its text and level, and the text up to the next heading. */
export interface Heading {
  readonly id: string;
  readonly text: string;
  readonly level: number;
  readonly body: string;
}

/** One page in one language. */
export interface Article {
  readonly title: string;
  readonly html: string;
  readonly headings: readonly Heading[];
  readonly markdown: string;
}

/** One page of the site. `ar` is there when the guide has an Arabic text. */
export interface Page {
  readonly source: string;
  readonly slug: string;
  readonly section: string;
  readonly en: Article;
  readonly ar?: Article;
}

/** The pages, and every internal link that leads nowhere. */
export interface Docs {
  readonly pages: readonly Page[];
  readonly broken: readonly { page: string; href: string }[];
}

/** Where a link to a source file goes. */
export const REPOSITORY = "https://github.com/jehaad1/muharrir";

const esc = (s: string): string =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const textOf = (html: string): string =>
  html
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replaceAll(/\s+/g, " ")
    .trim();

/** Every Markdown file a page can be made from. */
function listMarkdown(root: string): string[] {
  const out: string[] = [];
  for (const dir of ["docs/guide", "docs/recipes", "docs/generated/reference"])
    if (existsSync(join(root, dir)))
      for (const f of readdirSync(join(root, dir))) if (f.endsWith(".md")) out.push(join(dir, f));
  for (const f of ["CONTRIBUTING.md", "INSTALL.md", "SECURITY.md"])
    if (existsSync(join(root, f))) out.push(f);
  for (const p of readdirSync(join(root, "packages")))
    if (existsSync(join(root, "packages", p, "README.md"))) out.push(`packages/${p}/README.md`);
  return out.sort();
}

/** `docs/guide/start.md` is `start`, `docs/recipes/tables.md` is `recipes/tables`, a package's README is `packages/core`. */
export const slugOf = (source: string): string =>
  source
    .replace(/\.md$/, "")
    .replace(/^docs\/(guide|generated)\//, "")
    .replace(/^docs\//, "")
    .replace(/\/README$/, "")
    .toLowerCase();

/** The Arabic text of a guide, when there is one. */
const arabicOf = (source: string): string | null =>
  source.startsWith("docs/guide/")
    ? source.replace("docs/guide/", "docs/guide/ar/")
    : source === "INSTALL.md"
      ? "docs/guide/ar/install.md"
      : null;

/** Give every heading the id GitHub gives it, so that links to a heading work in both places. */
function withHeadingIds(html: string): { html: string; headings: Heading[] } {
  const seen = new Map<string, number>();
  const headings: Heading[] = [];
  const out = html.split(/(?=<h[1-6][ >])/).map((part) => {
    const m = /^<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/.exec(part);
    if (!m) return part;
    const text = textOf(m[2] ?? "").replaceAll(/\s+([.,:;)])/g, "$1");
    const base = textOf((m[2] ?? "").replaceAll(/<[^>]+>/g, ""))
      .toLowerCase()
      .replaceAll(/[^\p{L}\p{N}\p{M}\s_-]/gu, "")
      .replaceAll(/\s/g, "-");
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    const id = n === 0 ? base : `${base}-${n}`;
    headings.push({ id, text, level: Number(m[1]), body: textOf(part.slice(m[0].length)) });
    return `<h${m[1]} id="${esc(id)}">${m[2]}</h${m[1]}>${part.slice(m[0].length)}`;
  });
  return { html: out.join(""), headings };
}

/** What the page does not need from the editor's HTML: block ids, and the paragraph inside a table cell or list item. */
const tidy = (html: string): string =>
  html
    .replaceAll(/ data-id="[^"]*"/g, "")
    .replaceAll(/<table[^>]*><colgroup>[\s\S]*?<\/colgroup>/g, '<div class="table"><table>')
    .replaceAll("</table>", "</table></div>")
    .replaceAll(/<(t[hd])([^>]*)><p>([\s\S]*?)<\/p><\/\1>/g, "<$1$2>$3</$1>")
    .replaceAll(' rel="noopener noreferrer nofollow"', "");

/** `<!-- demo: NAME -->` becomes a place for a live editor; every other comment is for tools, not for readers. */
const prepare = (text: string): string =>
  text
    .replaceAll(/^<!--\s*demo:\s*([\w-]+)\s*-->$/gm, "DEMO:$1")
    .replaceAll(/^<!--[\s\S]*?-->\n?/gm, "");

const demos = (html: string): string =>
  html.replaceAll(/<p>DEMO:([\w-]+)<\/p>/g, '<div data-demo="$1"></div>');

/** The English file of an Arabic one. */
const plain = (file: string): string =>
  file === "docs/guide/ar/install.md" ? "INSTALL.md" : file.replace("guide/ar/", "guide/");

/** Turn links between Markdown files into links between pages, and report those that lead nowhere. */
function relink(
  root: string,
  html: string,
  source: string,
  own: readonly Heading[],
  pages: ReadonlyMap<string, Page>,
  broken: { page: string; href: string }[],
): string {
  return html.replace(/href="([^"#]*)(?:#([^"]*))?"/g, (whole, href: string, hash?: string) => {
    if (/^[a-z]+:/i.test(href) || href.startsWith("/")) return whole;
    const miss = (): string => {
      broken.push({ page: source, href: `${href}${hash ? `#${hash}` : ""}` });
      return whole;
    };
    const known = (list: readonly Heading[]): boolean =>
      !hash || list.some((h) => h.id === decodeURIComponent(hash));
    if (href === "") return known(own) ? whole : miss();
    const target = resolve("/", dirname(source), href).slice(1);
    // A folder, a source file or a note that is not a page: it lives in the repository.
    const elsewhere =
      !target.endsWith(".md") || (!pages.has(plain(target)) && existsSync(join(root, target)));
    if (elsewhere) return `href="${REPOSITORY}/tree/main/${target}"`;
    const arabic = target.startsWith("docs/guide/ar/");
    const to = pages.get(plain(target));
    const list = arabic ? to?.ar?.headings : to?.en.headings;
    if (!to || !list || !known(list)) return miss();
    return `href="/docs/${to.slug}/${hash ? `#${hash}` : ""}"`;
  });
}

/**
 * Read the guides, the recipes, the generated reference and the package notes, and render them with the product's own
 * Markdown pipeline (`createContentEngine`). `highlight` colors a code block.
 */
export function buildDocs(options: {
  root: string;
  engine: Engine;
  highlight?: (code: string, lang: string) => string;
}): Docs {
  const { root, engine, highlight } = options;
  const article = (source: string): Article => {
    const markdown = readFileSync(join(root, source), "utf8");
    const raw = tidy(engine.toHTML(engine.load(prepare(markdown), "markdown").json));
    const { html, headings } = withHeadingIds(demos(raw));
    const title = headings.find((h) => h.level === 1)?.text ?? basename(source, ".md");
    return { title, html, headings, markdown: markdown.replaceAll(/^<!--[\s\S]*?-->\n?/gm, "") };
  };
  const pages: Page[] = [];
  const left = new Set(listMarkdown(root));
  for (const group of NAV)
    for (const source of [
      ...(group.files ?? []).filter((f) => left.has(f)),
      ...[...left].filter((f) => group.rest?.test(f) && !group.files?.includes(f)),
    ]) {
      left.delete(source);
      const ar = arabicOf(source);
      pages.push({
        source,
        slug: slugOf(source),
        section: group.title,
        en: article(source),
        ...(ar && existsSync(join(root, ar)) ? { ar: article(ar) } : {}),
      });
    }
  const bySource = new Map(pages.map((p) => [p.source, p]));
  const broken: { page: string; href: string }[] = [];
  const finish = (a: Article, source: string): Article => {
    const linked = relink(root, a.html, source, a.headings, bySource, broken);
    const html = highlight
      ? linked.replaceAll(
          /<pre><code(?: class="language-([\w-]+)")?>([\s\S]*?)<\/code><\/pre>/g,
          (_, lang: string | undefined, code: string) =>
            highlight(
              code
                .replaceAll("&lt;", "<")
                .replaceAll("&gt;", ">")
                .replaceAll("&quot;", '"')
                .replaceAll("&#39;", "'")
                .replaceAll("&amp;", "&"),
              lang ?? "text",
            ),
        )
      : linked;
    return { ...a, html };
  };
  return {
    pages: pages.map((p) => ({
      ...p,
      en: finish(p.en, p.source),
      ...(p.ar ? { ar: finish(p.ar, arabicOf(p.source) ?? p.source) } : {}),
    })),
    broken,
  };
}

/** The search index of a language: one row per heading (address, page, heading, text). */
export function searchRows(
  pages: readonly Page[],
  lang: "en" | "ar",
): readonly (readonly [string, string, string, string])[] {
  return pages.flatMap((p) => {
    const a = (lang === "ar" ? p.ar : undefined) ?? p.en;
    return a.headings.map(
      (h) =>
        [
          h.level === 1 ? `/docs/${p.slug}/` : `/docs/${p.slug}/#${h.id}`,
          a.title,
          h.level === 1 ? "" : h.text,
          h.body.slice(0, 600),
        ] as const,
    );
  });
}

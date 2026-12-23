import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHighlighter, type ThemeRegistration } from "shiki";
import { createContentEngine } from "../../../packages/core/dist/index.js";
import { buildDocs, searchRows } from "../../../packages/tools/src/docs-content.ts";
import { NAV } from "../../../packages/tools/src/docs-nav.ts";
import { HERO } from "../src/demos/_content.ts";
import { roomFor } from "../src/lib/room.ts";
import { SNIPPETS } from "../src/lib/snippets.ts";

/** Everything the site shows that is made from other files: pages, navigation, search, colored code. */
const site = join(import.meta.dirname, "..");
const root = join(site, "../..");
const generated = join(site, "src/generated");
const write = (file: string, data: string): void => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
};

for (const dir of [generated, join(site, "public/docs"), join(site, "public/search")])
  rmSync(dir, { recursive: true, force: true });

/** The two ends of the pencil, and ink: names and tags in blue, text in red, comments quiet. */
const theme = (
  name: string,
  v: Record<"fg" | "quiet" | "blue" | "red", string>,
): ThemeRegistration => ({
  name,
  type: name === "ink" ? "light" : "dark",
  fg: v.fg,
  bg: "transparent",
  settings: [
    { settings: { foreground: v.fg } },
    { scope: ["comment", "punctuation.definition.comment"], settings: { foreground: v.quiet } },
    { scope: ["string", "constant.numeric", "constant.language"], settings: { foreground: v.red } },
    {
      scope: ["keyword", "storage", "entity.name.tag", "support.class.component", "support.type"],
      settings: { foreground: v.blue },
    },
    { scope: ["markup.inserted"], settings: { foreground: v.blue } },
  ],
});
const highlighter = await createHighlighter({
  langs: ["tsx", "ts", "bash", "json", "css", "html", "markdown"],
  themes: [
    theme("ink", { fg: "#12172b", quiet: "#6a7188", blue: "#1d49d6", red: "#c9290f" }),
    theme("night", { fg: "#eef1ff", quiet: "#97a2c9", blue: "#9db3ff", red: "#ff9b88" }),
  ],
});
const LANGS: Record<string, string> = {
  sh: "bash",
  js: "ts",
  jsx: "tsx",
  md: "markdown",
  text: "text",
};
const highlight = (code: string, lang: string): string => {
  const known = LANGS[lang] ?? lang;
  const loaded = [...highlighter.getLoadedLanguages(), "text"].includes(known) ? known : "text";
  const html = highlighter.codeToHtml(code.trimEnd(), {
    lang: loaded,
    themes: { light: "ink", dark: "night" },
    defaultColor: false,
  });
  return `<div class="code" dir="ltr" translate="no">${html}</div>`;
};

const engine = createContentEngine({ preset: "document" });
const { pages, broken } = buildDocs({
  root,
  engine: { load: (c, t) => engine.load(c, t), toHTML: (j) => engine.toHTML(j as never) },
  highlight,
});
if (broken.length > 0) {
  for (const b of broken) console.error(`broken link in ${b.page}: ${b.href}`);
  process.exit(1);
}

/** The place of a demo has its height from the start. */
const withRoom = (html: string): string =>
  html.replaceAll(
    /<div data-demo="([\w-]+)">/g,
    (_, name: string) => `<div data-demo="${name}" style="${roomFor(name)}">`,
  );
const file = (slug: string): string => slug.replaceAll("/", "--");
const toc = (a: (typeof pages)[number]["en"]) =>
  a.headings
    .filter((h) => h.level === 2 || h.level === 3)
    .map(({ id, text, level }) => ({ id, text, level }));
const lead = (a: (typeof pages)[number]["en"]): string => (a.headings[0]?.body ?? "").slice(0, 160);
for (const [i, p] of pages.entries()) {
  const near = (q: (typeof pages)[number] | undefined) =>
    q ? { slug: q.slug, en: q.en.title, ar: q.ar?.title ?? q.en.title } : null;
  write(
    join(generated, "pages", `${file(p.slug)}.json`),
    JSON.stringify({
      slug: p.slug,
      source: p.source,
      description: lead(p.en),
      en: { title: p.en.title, html: withRoom(p.en.html), toc: toc(p.en) },
      ar: p.ar ? { title: p.ar.title, html: withRoom(p.ar.html), toc: toc(p.ar) } : null,
      previous: near(pages[i - 1]),
      next: near(pages[i + 1]),
    }),
  );
  // Every page as plain Markdown too, for people and for agents: `/docs/start.md`.
  write(join(site, "public/docs", `${p.slug}.md`), p.en.markdown);
}

write(
  join(generated, "nav.json"),
  JSON.stringify(
    NAV.map((g) => ({
      en: g.title,
      ar: g.titleAr,
      pages: pages
        .filter((p) => p.section === g.title)
        .map((p) => ({ slug: p.slug, en: p.en.title, ar: p.ar?.title ?? p.en.title })),
    })).filter((g) => g.pages.length > 0),
  ),
);
for (const lang of ["en", "ar"] as const)
  write(join(site, "public/search", `${lang}.json`), JSON.stringify(searchRows(pages, lang)));

// The first editor is readable before any script runs.
const still = (lang: "en" | "ar"): string => engine.toHTML(engine.load(HERO[lang], "json").json);
write(join(generated, "hero.json"), JSON.stringify({ en: still("en"), ar: still("ar") }));

// The source of each demo, shown next to it.
const demoDir = join(site, "src/demos");
const demoNames = readdirSync(demoDir)
  .filter((f) => f.endsWith(".tsx") && !f.startsWith("_"))
  .map((f) => f.replace(".tsx", ""));
for (const name of demoNames)
  write(
    join(generated, "demo-code", `${name}.json`),
    JSON.stringify(highlight(readFileSync(join(demoDir, `${name}.tsx`), "utf8"), "tsx")),
  );
write(
  join(generated, "snippets.json"),
  JSON.stringify(
    Object.fromEntries(
      Object.entries(SNIPPETS).map(([k, [lang, code]]) => [k, highlight(code, lang)]),
    ),
  ),
);
const unknown = pages.flatMap((p) =>
  [...`${p.en.html}${p.ar?.html ?? ""}`.matchAll(/data-demo="([\w-]+)"/g)]
    .map((m) => m[1] ?? "")
    .filter((n) => !demoNames.includes(n))
    .map((n) => `${p.source}: no demo "${n}"`),
);
if (unknown.length > 0) {
  console.error(unknown.join("\n"));
  process.exit(1);
}

copyFileSync(join(root, "skills/muharrir/SKILL.md"), join(site, "public/SKILL.md"));
for (const f of readdirSync(join(root, "brand")).filter((n) => n.endsWith(".svg"))) {
  mkdirSync(join(site, "public/brand"), { recursive: true });
  copyFileSync(join(root, "brand", f), join(site, "public/brand", f));
}
const paths = [
  "/404/",
  "/docs/",
  "/",
  "/demos/",
  "/brand/",
  "/compare/",
  "/privacy/",
  ...pages.map((p) => `/docs/${p.slug}/`),
];
write(join(generated, "paths.json"), JSON.stringify(paths));
console.log(
  `site: ${pages.length} pages, ${pages.filter((p) => p.ar).length} in Arabic, ${demoNames.length} demos`,
);

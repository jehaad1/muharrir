import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `virtual:muharrir-flat.css` for the host-CSS fixtures: built on the fly from the sources (no dist needed).
const flatCss = {
  name: "muharrir-flat-css",
  resolveId: (id: string) =>
    id === "virtual:muharrir-flat.css"
      ? "\0muharrir.flat.css"
      : id === "virtual:muharrir-css-text"
        ? "\0muharrir-css-text.js"
        : id === "virtual:muharrir-layered.css"
          ? "\0muharrir-layered.css"
          : null,
  async load(this: { addWatchFile(file: string): void }, id: string) {
    if (!id.startsWith("\0muharrir")) return null;
    const css = readParts()
      .map((name) => {
        const file = fileURLToPath(new URL(`../../packages/styles/src/${name}`, import.meta.url));
        this.addWatchFile(file); // an edited part reloads every page that imports the whole sheet
        return readFileSync(file, "utf8");
      })
      .join("\n");
    // `@muharrir/styles/muharrir.css` (the one-stylesheet import of a real app) straight from the sources.
    if (id === "\0muharrir-layered.css") return css;
    // The same as a string (for `<Editor shadow>`; Vite's `?inline` cannot go through the alias).
    if (id === "\0muharrir-css-text.js") return `export default ${JSON.stringify(css)};`;
    const { flatten } = (await import(
      fileURLToPath(new URL("../../packages/styles/scripts/flatten.mjs", import.meta.url))
    )) as { flatten(css: string): string };
    return flatten(css);
  },
};
function readParts(): string[] {
  const script = readFileSync(
    fileURLToPath(new URL("../../packages/styles/scripts/build-css.mjs", import.meta.url)),
    "utf8",
  );
  const list = /const parts = \[([\s\S]*?)\];/.exec(script)?.[1] ?? "";
  return [...list.matchAll(/"([^"]+\.css)"/g)].map((m) => m[1] as string);
}

const pkg = (name: string) => fileURLToPath(new URL(`../../packages/${name}/src`, import.meta.url));

export default defineConfig({
  plugins: [flatCss, react()],
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        perf: fileURLToPath(new URL("./perf.html", import.meta.url)),
        collab: fileURLToPath(new URL("./collab.html", import.meta.url)),
        ai: fileURLToPath(new URL("./ai.html", import.meta.url)),
        database: fileURLToPath(new URL("./database.html", import.meta.url)),
        mobile: fileURLToPath(new URL("./mobile.html", import.meta.url)),
        expo: fileURLToPath(new URL("./expo.html", import.meta.url)),
        hostcss: fileURLToPath(new URL("./hostcss.html", import.meta.url)),
        export: fileURLToPath(new URL("./export.html", import.meta.url)),
        workspace: fileURLToPath(new URL("./workspace.html", import.meta.url)),
        chat: fileURLToPath(new URL("./chat.html", import.meta.url)),
        lazy: fileURLToPath(new URL("./lazy.html", import.meta.url)),
        nested: fileURLToPath(new URL("./nested.html", import.meta.url)),
        primitives: fileURLToPath(new URL("./primitives.html", import.meta.url)),
        compliance: fileURLToPath(new URL("./compliance.html", import.meta.url)),
        versions: fileURLToPath(new URL("./versions.html", import.meta.url)),
        customize: fileURLToPath(new URL("./customize.html", import.meta.url)),
        geometry: fileURLToPath(new URL("./geometry.html", import.meta.url)),
        shadow: fileURLToPath(new URL("./shadow.html", import.meta.url)),
      },
    },
  },
  resolve: {
    alias: [
      { find: /^@muharrir\/core\/lean$/, replacement: `${pkg("core")}/lean.ts` },
      { find: /^@muharrir\/core\/profiles$/, replacement: `${pkg("core")}/profiles.ts` },
      { find: /^@muharrir\/core$/, replacement: `${pkg("core")}/index.ts` },
      { find: /^@muharrir\/ai$/, replacement: `${pkg("ai")}/index.ts` },
      { find: /^@muharrir\/database$/, replacement: `${pkg("database")}/index.ts` },
      { find: /^@muharrir\/collab$/, replacement: `${pkg("collab")}/index.ts` },
      { find: /^@muharrir\/export$/, replacement: `${pkg("export")}/index.ts` },
      { find: /^@muharrir\/expo\/dom$/, replacement: `${pkg("expo")}/dom.tsx` },
      { find: /^@muharrir\/expo$/, replacement: `${pkg("expo")}/index.ts` },
      { find: /^@muharrir\/react\/lean$/, replacement: `${pkg("react")}/lean.ts` },
      { find: /^@muharrir\/react\/profiles$/, replacement: `${pkg("react")}/profiles.tsx` },
      { find: /^@muharrir\/react\/ssr$/, replacement: `${pkg("react")}/ssr.ts` },
      { find: /^@muharrir\/react$/, replacement: `${pkg("react")}/index.ts` },
      { find: /^@muharrir\/styles\/muharrir\.css$/, replacement: "virtual:muharrir-layered.css" },
      { find: /^@muharrir\/styles\/(.*\.css)$/, replacement: `${pkg("styles")}/$1` },
    ],
  },
});

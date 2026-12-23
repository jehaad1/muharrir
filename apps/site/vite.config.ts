import { staticSite } from "@shadow-js/dusk/static";
import { dusk } from "@shadow-js/dusk/vite";
import { defineConfig, type Plugin, transformWithEsbuild } from "vite";
import paths from "./src/generated/paths.json" with { type: "json" };

const react: Plugin = {
  name: "demos-in-react",
  enforce: "pre",
  async transform(code, id) {
    if (!/\/src\/demos\/[^/]+\.tsx$/.test(id)) return null;
    const out = await transformWithEsbuild(code, id, {
      jsx: "automatic",
      jsxImportSource: "react",
    });
    return { code: out.code, map: null };
  },
};

/** The demos are React, like the editor they show; everything else is ShadowJS. */
export default defineConfig({
  plugins: [
    react,
    dusk({
      adapter: staticSite(),
      shadow: { exclude: /node_modules|\/src\/demos\// },
      prerender: { routes: paths, failOnError: true },
    }),
  ],
  build: { target: "es2022", chunkSizeWarningLimit: 1600 },
});

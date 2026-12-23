import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/lean.ts", "src/profiles.tsx", "src/ssr.ts"],
  format: "esm",
  dts: true,
  platform: "neutral",
  clean: true,
  sourcemap: true,
  treeshake: true,
  unbundle: true, // one file per module: a consumer drops whole unused components, and the lazy gates split on module boundaries
  // The main entry is a client module (hooks, contexts, effects); `@muharrir/react/ssr` stays server-safe.
  banner: (chunk) =>
    ["index.js", "lean.js", "profiles.js"].includes(chunk.fileName) ? '"use client";' : undefined,
});

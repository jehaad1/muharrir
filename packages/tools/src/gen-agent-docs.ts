import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type FeatureInfo,
  featuresPage,
  interfacesOf,
  propsPage,
  shortcutsPage,
  tokensPage,
} from "./gen-reference.ts";

/**
 * Generate the machine-readable documents agents read (`docs/generated/**`, never edited by hand):
 * JSON Schemas (document per preset, operations), the feature manifest and system-prompt fragment per preset, and the
 * reference pages.
 *
 *   npm run build -w @muharrir/core && npm run gen:agent            # write
 *   npm run build -w @muharrir/core && npm run gen:agent -- --check # CI: fail when committed output is stale
 *
 * Output is deterministic (no timestamps, sorted keys) so `--check` is meaningful.
 */
const root = process.cwd();
const check = process.argv.includes("--check");
const dist = join(root, "packages/core/dist/index.js");
if (!existsSync(dist)) {
  console.error("Build @muharrir/core first: npm run build -w @muharrir/core");
  process.exit(2);
}
const core = (await import(dist)) as typeof import("../../core/src/index.ts");

const PRESETS = ["article", "blocks", "document", "chat", "comment", "mini", "inline"] as const;
const out = join(root, "docs/generated");
const files = new Map<string, string>();

const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, sorted(v)]),
    );
  return value;
};
const json = (value: unknown): string => `${JSON.stringify(sorted(value), null, 2)}\n`;

for (const preset of PRESETS) {
  const editor = core.createEditor({ preset });
  files.set(`manifest/${preset}.json`, json(editor.agent.manifest()));
  files.set(`prompt/${preset}.txt`, `${editor.agent.prompt()}\n`);
  files.set(`schemas/document.${preset}.json`, json(editor.agent.documentSchema()));
  if (preset === "blocks")
    files.set("schemas/operations.json", json(editor.agent.operationSchemas()));
  editor.destroy();
}

// The reference pages of the documentation site, from the same source as the types and the manifest.
const read = (p: string): string => readFileSync(join(root, p), "utf8");
const all = core.createEditor({
  preset: "document",
  features: Object.fromEntries(core.builtinFeatureList.map((f) => [f.id, true])),
});
const on = new Map(
  PRESETS.map((preset) => {
    const editor = core.createEditor({ preset });
    const ids = new Set(editor.agent.manifest().features.map((f) => f.id));
    editor.destroy();
    return [preset, ids] as const;
  }),
);
const described = new Map(all.agent.manifest().features.map((f) => [f.id, f]));
const features: FeatureInfo[] = core.builtinFeatureList.map((f) => ({
  id: f.id,
  group: f.group,
  description: described.get(f.id)?.description ?? "",
  shortcuts: described.get(f.id)?.shortcuts ?? [],
  presets: PRESETS.filter((p) => on.get(p)?.has(f.id)),
  options: (f.options as Readonly<Record<string, unknown>> | undefined) ?? {},
}));
const ofCore = interfacesOf(root, "core");
files.set("reference/features.md", featuresPage(features, ofCore));
files.set(
  "reference/shortcuts.md",
  shortcutsPage(all.keymap.list().map((k) => ({ ...k, contexts: k.contexts ?? [] }))),
);
files.set(
  "reference/tokens.md",
  tokensPage(
    read("packages/styles/src/tokens.css"),
    read("packages/styles/src/palette.generated.css"),
  ),
);
files.set("reference/editor-props.md", propsPage(interfacesOf(root, "react"), ofCore));
all.destroy();

let stale = 0;
for (const [name, content] of files) {
  const path = join(out, name);
  if (check) {
    if (!existsSync(path) || readFileSync(path, "utf8") !== content) {
      console.error(`stale: docs/generated/${name}`);
      stale++;
    }
  } else {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, content);
  }
}
if (check) {
  if (stale > 0) {
    console.error(`${stale} generated file(s) are stale: run npm run gen:agent`);
    process.exit(1);
  }
  console.log(`docs/generated is up to date (${files.size} files).`);
} else console.log(`wrote ${files.size} files to docs/generated`);

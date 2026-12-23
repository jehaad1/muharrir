/**
 * Headless Muharrir in plain Node — no DOM, no browser, no React.
 * Run: `node examples/headless.ts` (Node >= 22.18 strips TypeScript types natively).
 */
import {
  applyOperations,
  build,
  createContentEngine,
  createEditor,
  exportPackage,
  importPackage,
  migrateDoc,
} from "../src/index.ts";

// 1) Convert: Markdown → canonical JSON → HTML / plain text, with a Fidelity Report for lossy targets.
const engine = createContentEngine({ preset: "blocks" });
const loaded = engine.load(
  "# Weekly notes\n\nShip **v1** — see [docs](https://example.com).\n\n- [x] plan\n- [ ] build",
  "markdown",
);
console.log(
  "issues:",
  loaded.issues.length,
  "| html:",
  engine.toHTML(loaded.json).slice(0, 60),
  "…",
);
const md = engine.toMarkdown(loaded.json);
console.log("markdown losses:", md.report.losses.length);

// 2) Migrate: an unversioned (v0) legacy document is upgraded, never silently altered.
const legacy = { type: "doc", attrs: { schemaVersion: 0 }, content: [{ type: "horizontalRule" }] };
const migrated = migrateDoc(legacy);
console.log(
  "migrated:",
  migrated.from,
  "→",
  migrated.to,
  "|",
  JSON.stringify(migrated.json).includes("divider"),
);

// 3) Agent operation: id-addressed, atomic, validated — the same executor the in-editor AI uses.
const editor = createEditor({ content: loaded.json });
const heading = editor.blocks.list({ type: "heading" })[0];
const result = applyOperations(editor.getJSON({ compact: false }), [
  { op: "update_block", id: heading?.id as never, text: "Weekly notes (updated)" },
  { op: "insert_blocks", position: { endOf: "doc" }, markdown: "> Remember to **ship**." },
  { op: "replace_text", find: "build", replace: "deploy" },
]);
console.log(
  "operations:",
  result.report.applied,
  "applied,",
  result.report.errors.length,
  "errors;",
  result.changes.length,
  "block changes",
);

// 4) Lossless: a .muharrir package round-trips exactly.
const bytes = exportPackage({ document: result.json, meta: { title: "demo" } });
const back = importPackage(bytes);
console.log(
  "package bytes:",
  bytes.length,
  "| exact:",
  JSON.stringify(back.document) === JSON.stringify(result.json),
);

// 5) Search: folding-aware, headless.
const ar = createEditor({ content: build.doc(build.p(build.text("قال مُحَمَّد: مرحبا"))) });
console.log("arabic search (محمد):", ar.search.setQuery({ term: "محمد" }).total, "match");
editor.destroy();
ar.destroy();
console.log(typeof document === "undefined" ? "no DOM was used ✔" : "unexpected DOM");

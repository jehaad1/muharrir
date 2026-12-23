// Concatenate the layered sources into dist/muharrir.css (one cacheable file) and ship each part too.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { flatten } from "./flatten.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src");
const out = join(root, "dist");
// One order everywhere: the text, then the controls every surface shares (ui, overlays), then what builds on them. Most
// rules have no specificity, so a later part wins.
const parts = [
  "layers.css",
  "tokens.css",
  "palette.generated.css",
  "base.css",
  "content.css",
  "text-styles.css",
  "blocks.css",
  "toggle.css",
  "island.css",
  "media.css",
  "media-player.css",
  "embed.css",
  "references.css",
  "scroll-edges.css",
  "presence.css",
  "interaction.css",
  "ui.css",
  "overlays.css",
  "mobile.css",
  "palette.css",
  "comments.css",
  "chat.css",
  "lazy.css",
  "versions.css",
  "ai.css",
  "database.css",
  "database-views.css",
  "database-direct.css",
  "database-time.css",
  "database-chart.css",
];
const splits = {
  "content.css": ["text-styles.css"],
  "blocks.css": ["toggle.css"],
  "ui.css": ["overlays.css"],
};
mkdirSync(out, { recursive: true });
const banner =
  "/*! @muharrir/styles — MIT. Layers: muharrir.tokens < muharrir.base < muharrir.content < muharrir.ui < muharrir.overrides */\n";
const css = parts
  .map((p) =>
    readFileSync(join(src, p), "utf8")
      .replace(/\/\*(?!!)[\s\S]*?\*\//g, "")
      .replace(/\n{2,}/g, "\n"),
  )
  .join("\n");
writeFileSync(join(out, "muharrir.css"), banner + css);
// Unlayered variant for hosts with unlayered resets (see flatten.mjs).
writeFileSync(
  join(out, "muharrir.flat.css"),
  "/*! @muharrir/styles flat build — MIT. No cascade layers: import AFTER the host reset. */\n" +
    flatten(css),
);
for (const p of parts) copyFileSync(join(src, p), join(out, p));
// A part a host imports by name keeps every rule it has always had: sources split off for size are joined back on.
for (const [part, more] of Object.entries(splits)) {
  writeFileSync(
    join(out, part),
    [part, ...more].map((p) => readFileSync(join(src, p), "utf8")).join("\n"),
  );
}
process.stdout.write(
  `muharrir.css: ${(Buffer.byteLength(css) / 1024).toFixed(1)} KB (unminified)\n`,
);

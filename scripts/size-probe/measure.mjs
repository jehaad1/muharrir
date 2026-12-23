// Bundle-size gate: builds the probe app for each preset and compares the INITIAL gzip JS with budget.json.
// Usage: node scripts/size-probe/measure.mjs [--update] [--breakdown]
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const budgetPath = join(here, "budget.json");
const budget = JSON.parse(readFileSync(budgetPath, "utf8"));
const update = process.argv.includes("--update");
const breakdown = process.argv.includes("--breakdown");
const SLACK_KB = 1; // measurement noise between machines/minifier runs

/** The probes: the full editor and the profile editors (each imports only its own features). */
const PROBES = {
  blocks: { html: "index.html", env: { VITE_PRESET: "blocks" } },
  comment: { html: "profile.html", env: { VITE_PROFILE: "comment" } },
  chat: { html: "profile.html", env: { VITE_PROFILE: "chat" } },
  mini: { html: "profile.html", env: { VITE_PROFILE: "mini" } },
  "core-chat": { html: "lean-core.html", env: {} },
};

/** @returns {Promise<{gz:number, groups:[string,number][]}>} */
async function measure(name) {
  const probe = PROBES[name];
  Object.assign(process.env, probe.env);
  const out = await build({
    root: here,
    configFile: join(here, "vite.config.ts"),
    build: { rollupOptions: { input: join(here, probe.html) } },
  });
  const bundle = (Array.isArray(out) ? out[0] : out).output;
  const byName = new Map(bundle.filter((c) => c.type === "chunk").map((c) => [c.fileName, c]));
  const entry = [...byName.values()].find((c) => c.isEntry);
  const seen = new Set();
  const visit = (c) => {
    if (!c || seen.has(c.fileName)) return;
    seen.add(c.fileName);
    for (const i of c.imports) visit(byName.get(i)); // static imports only; dynamic chunks load on demand
  };
  visit(entry);
  let gz = 0;
  const groups = new Map();
  for (const c of seen) {
    const chunk = byName.get(c);
    gz += gzipSync(chunk.code).length;
    for (const [id, m] of Object.entries(chunk.modules)) {
      const nm = id.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
      const ws = id.match(/packages\/([^/]+)\/(?:src|dist)\//);
      const key = nm ? nm[1] : ws ? `muharrir:${ws[1]}` : "other";
      groups.set(key, (groups.get(key) ?? 0) + m.renderedLength);
    }
  }
  return { gz: gz / 1024, groups: [...groups].sort((a, b) => b[1] - a[1]) };
}

let failed = false;
for (const preset of Object.keys(PROBES)) {
  const { gz, groups } = await measure(preset);
  const b = budget[preset];
  const over = gz > b.ceiling + SLACK_KB;
  const target =
    gz <= b.target ? "meets target" : `${(gz - b.target).toFixed(1)} KB over target ${b.target}`;
  console.log(
    `${over ? "✘" : "✔"} ${preset.padEnd(6)} ${gz.toFixed(2)} KB gz  (ceiling ${b.ceiling}, ${target})`,
  );
  if (breakdown)
    for (const [k, v] of groups.slice(0, 15))
      console.log(`      ${(v / 1024).toFixed(0).padStart(5)} KB raw  ${k}`);
  if (over) failed = true;
  if (update && gz < b.ceiling) b.ceiling = Math.ceil(gz);
}
if (update) writeFileSync(budgetPath, `${JSON.stringify(budget, null, 2)}\n`);
if (failed) {
  console.error(
    "Bundle grew past its ceiling. Reduce it, or raise the ceiling in scripts/size-probe/budget.json.",
  );
  process.exit(1);
}

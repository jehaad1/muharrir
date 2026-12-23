// Pack every publishable @muharrir/* package into ./.packs/ (the same tarballs a registry would receive) so another
// project can install Muharrir without a registry: `npm install /path/to/Editor/.packs/*.tgz`.
// Requires `npm ci` first; builds everything unless --no-build is given. Nothing is published.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, ".packs");
const PACKAGES = [
  "core",
  "react",
  "styles",
  "collab",
  "ai",
  "database",
  "expo",
  "export",
  "testing",
];

if (!process.argv.includes("--no-build"))
  execFileSync("npm", ["run", "build"], { cwd: root, stdio: "inherit" });
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const p of PACKAGES)
  execFileSync("npm", ["pack", "-w", `@muharrir/${p}`, "--pack-destination", out], {
    cwd: root,
    stdio: ["ignore", "ignore", "inherit"],
  });
process.stdout.write(`${readdirSync(out).sort().join("\n")}\n\npacked into ${out}\n`);

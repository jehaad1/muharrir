// Release dry run (`docs/internals/tooling.md §4`, release engineering): everything a release would check, with NO publish, tag or push.
//   npm run release:dry            build, package lint, type resolution, tarball content, changesets, notices
//   npm run release:dry -- --smoke also install the tarballs into a clean app (needs the npm registry)
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readPackInfo } from "./npm-pack-output.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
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
const problems = [];
const step = (title) => process.stdout.write(`\n▸ ${title}\n`);
const sh = (cmd, args, cwd = root, quiet = false) =>
  execFileSync(cmd, args, {
    cwd,
    encoding: "utf8",
    stdio: quiet ? ["ignore", "pipe", "pipe"] : "inherit",
  });

step("build");
sh("npx", ["turbo", "run", "build", "--filter=./packages/*"]);

step("package lint (publint) and type resolution (attw, ESM-only)");
for (const p of PACKAGES) {
  const cwd = join(root, "packages", p);
  try {
    const out = sh("npx", ["publint"], cwd, true);
    if (!/All good/.test(out))
      problems.push(`publint @muharrir/${p}: ${out.trim().split("\n").slice(-3).join(" ")}`);
  } catch (error) {
    problems.push(`publint @muharrir/${p}: ${String(error.stdout ?? error.message).slice(-300)}`);
  }
  if (p === "styles") continue; // CSS-only exports have no types to resolve
  try {
    sh("npx", ["attw", "--pack", ".", "--profile", "esm-only", "--format", "ascii"], cwd, true);
  } catch (error) {
    problems.push(`attw @muharrir/${p}: ${String(error.stdout ?? error.message).slice(-400)}`);
  }
}

step("tarball contents");
for (const p of PACKAGES) {
  const out = sh("npm", ["pack", "-w", `@muharrir/${p}`, "--dry-run", "--json"], root, true);
  const info = readPackInfo(out, `@muharrir/${p}`);
  const paths = info.files.map((f) => f.path);
  const bad = paths.filter(
    (f) =>
      /(^|\/)(tests?|src|\.env|node_modules)(\/|$)|\.test\.|\.spec\.|tsconfig/.test(f) &&
      !f.startsWith("dist/"),
  );
  if (bad.length > 0) problems.push(`@muharrir/${p} would publish: ${bad.slice(0, 5).join(", ")}`);
  for (const required of ["package.json", "README.md"])
    if (!paths.includes(required)) problems.push(`@muharrir/${p} lacks ${required}`);
  process.stdout.write(
    `  @muharrir/${p}: ${info.files.length} files, ${(info.size / 1024).toFixed(0)} KB packed, ${(info.unpackedSize / 1024).toFixed(0)} KB unpacked\n`,
  );
}

step("changesets");
// After `changeset version` the pending files are consumed: the proof is then that every package's CHANGELOG
// documents the version in its package.json. While changesets are pending, `changeset status` must accept them.
const pending = readdirSync(join(root, ".changeset")).filter(
  (f) => f.endsWith(".md") && f !== "README.md",
);
if (pending.length > 0) {
  // A fresh clone of a branch, and a pull request on the server, have no local `main` to compare with.
  const local = spawnSync("git", ["rev-parse", "--verify", "--quiet", "refs/heads/main"], {
    cwd: root,
  });
  const since = local.status === 0 ? [] : ["--since", "origin/main"];
  const status = sh("npx", ["changeset", "status", "--verbose", ...since], root, true);
  process.stdout.write(`${status.split("\n").slice(0, 12).join("\n")}\n`);
} else {
  process.stdout.write("  no pending changesets (already applied by `changeset version`)\n");
  for (const p of PACKAGES) {
    const dir = join(root, "packages", p);
    const { version } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    const log = existsSync(join(dir, "CHANGELOG.md"))
      ? readFileSync(join(dir, "CHANGELOG.md"), "utf8")
      : "";
    if (!log.includes(`## ${version}`))
      problems.push(`@muharrir/${p} CHANGELOG.md has no entry for ${version}`);
  }
}

step("third-party notices up to date");
try {
  sh("node", ["packages/tools/src/sbom.ts", "--check"]);
} catch {
  problems.push("THIRD_PARTY_NOTICES.md is stale (npm run sbom)");
}

step("version consistency");
const versions = new Set(
  PACKAGES.map(
    (p) => JSON.parse(readFileSync(join(root, "packages", p, "package.json"), "utf8")).version,
  ),
);
process.stdout.write(
  `  versions in the tree: ${[...versions].join(", ")} (Changesets decides the next one)\n`,
);
if (!existsSync(join(root, "LICENSE"))) problems.push("LICENSE missing at the repository root");

if (process.argv.includes("--smoke")) {
  step("install from tarballs (smoke)");
  sh("node", ["scripts/smoke-install.mjs"]);
}

if (problems.length > 0) {
  process.stdout.write(
    `\nrelease dry run FAILED (${problems.length}):\n${problems.map((p) => `  - ${p}`).join("\n")}\n`,
  );
  process.exit(1);
}
process.stdout.write("\nrelease dry run ok: nothing was published, tagged or pushed\n");

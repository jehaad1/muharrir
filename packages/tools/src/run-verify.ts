import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { checkApiReport } from "./api-report.ts";
import { checkSnippets } from "./check-snippets.ts";

const root = process.cwd();
const update = process.argv.includes("--update");
const failures: string[] = [];

/** Packages with a public entry point (the private tooling package is excluded). */
const packages = readdirSync(join(root, "packages"))
  .filter((p) => p !== "tools" && statSync(join(root, "packages", p)).isDirectory())
  .filter((p) => existsSync(join(root, "packages", p, "src", "index.ts")));

for (const pkg of packages) {
  const error = checkApiReport(root, `packages/${pkg}`, update);
  console.log(`${error ? "FAIL" : "ok  "} api-report ${pkg}`);
  if (error) failures.push(error);
}

// Package QA on built output (CI runs `turbo run build` first).
for (const pkg of packages) {
  const dir = join(root, "packages", pkg);
  if (!existsSync(join(dir, "dist"))) {
    console.log(`skip package-qa ${pkg} (not built)`);
    continue;
  }
  for (const [label, args] of [
    ["publint", ["publint"]],
    // CSS subpath exports are not JS/types entrypoints; attw only validates the JS/types surface.
    [
      "attw",
      [
        "attw",
        "--pack",
        ".",
        "--profile",
        "esm-only",
        "--no-emoji",
        "--exclude-entrypoints",
        "./muharrir.css",
        "./*.css",
      ],
    ],
  ] as const) {
    try {
      execFileSync("npx", [...args], { cwd: dir, stdio: "pipe" });
      console.log(`ok   ${label} ${pkg}`);
    } catch (error) {
      console.log(`FAIL ${label} ${pkg}`);
      failures.push(
        `${label} failed for ${pkg}: ${String((error as { stdout?: Buffer }).stdout ?? error)}`,
      );
    }
  }
}

// The guides' code, against the same built output.
if (packages.every((p) => existsSync(join(root, "packages", p, "dist")))) {
  const { problems, checked } = checkSnippets(root);
  console.log(`${problems.length > 0 ? "FAIL" : "ok  "} guides (${checked} code blocks)`);
  failures.push(...problems);
} else console.log("skip guides (not built)");

// The agent docs and the reference pages come from the source: `--update` writes them, otherwise they must match.
try {
  execFileSync(
    process.execPath,
    ["packages/tools/src/gen-agent-docs.ts", ...(update ? [] : ["--check"])],
    { cwd: root, stdio: "pipe" },
  );
  console.log("ok   docs/generated");
} catch (error) {
  console.log("FAIL docs/generated");
  failures.push(String((error as { stderr?: Buffer }).stderr ?? error));
}

if (failures.length > 0) {
  console.error(`\n${failures.join("\n\n")}`);
  process.exit(1);
}
console.log("\nverify: all checks passed");

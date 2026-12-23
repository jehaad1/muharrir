// Install-from-tarball smoke test (`docs/internals/tooling.md §4`, release engineering): pack every publishable package exactly as the
// registry would receive it, install the tarballs into a clean temp app (npm resolves the transitive third-party
// dependencies from the registry), then type-check, bundle with Vite and import headlessly in Node.
// Requires a prior `npm run build` and network access to the npm registry. No publishing, no tags.
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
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
const keep = process.argv.includes("--keep");
const work = mkdtempSync(join(tmpdir(), "muharrir-smoke-"));
const packs = join(work, "packs");
const app = join(work, "app");
mkdirSync(packs);
mkdirSync(app);
const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, { cwd, stdio: "inherit", env: { ...process.env, CI: "1" } });
// The versions the repository itself is tested with (read from the installed packages, not from the exports map).
const version = (name) =>
  JSON.parse(readFileSync(join(root, "node_modules", name, "package.json"), "utf8")).version;

try {
  const tarballs = {};
  for (const p of PACKAGES) {
    const out = execFileSync(
      "npm",
      ["pack", "-w", `@muharrir/${p}`, "--pack-destination", packs, "--json"],
      { cwd: root, encoding: "utf8" },
    );
    const file = readPackInfo(out, `@muharrir/${p}`).filename;
    tarballs[`@muharrir/${p}`] = `file:${join(packs, file)}`;
    process.stdout.write(`packed @muharrir/${p} → ${file}\n`);
  }
  const pkg = {
    name: "muharrir-smoke",
    private: true,
    type: "module",
    dependencies: { ...tarballs, react: version("react"), "react-dom": version("react-dom") },
    devDependencies: {
      vite: version("vite"),
      "@vitejs/plugin-react": version("@vitejs/plugin-react"),
      typescript: version("typescript"),
      "@types/react": version("@types/react"),
      "@types/react-dom": version("@types/react-dom"),
    },
    overrides: tarballs,
  };
  writeFileSync(join(app, "package.json"), JSON.stringify(pkg, null, 2));
  cpSync(join(root, "scripts", "smoke-app"), app, { recursive: true });
  run("npm", ["install", "--no-audit", "--no-fund"], app);
  run("npx", ["tsc", "--noEmit", "-p", "tsconfig.json"], app);
  run("node", ["check.mjs"], app);
  run("npx", ["vite", "build"], app);
  const dist = readdirSync(join(app, "dist", "assets"));
  if (!dist.some((f) => f.endsWith(".js")) || !dist.some((f) => f.endsWith(".css")))
    throw new Error("vite build produced no js+css");
  process.stdout.write(
    "\nsmoke:install ok: packed, installed, type-checked, bundled and imported from tarballs\n",
  );
} finally {
  if (keep) process.stdout.write(`kept ${work}\n`);
  else rmSync(work, { recursive: true, force: true });
}

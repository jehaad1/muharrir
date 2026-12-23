import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const example = join(root, "apps/examples/expo-dom");
const src = (pkg: string): string => join(root, "packages", pkg, "src");

/** Every `.ts`/`.tsx` of the example (the stubs included), without `node_modules`. */
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : files(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe("EC-EXP-10 · the Expo DOM example compiles against the current Muharrir types", () => {
  it("type-checks with stand-ins for Expo and React Native (the Expo parts themselves are unverified)", () => {
    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      allowImportingTsExtensions: true,
      exactOptionalPropertyTypes: true,
      noUncheckedIndexedAccess: true,
      types: [],
      baseUrl: root,
      paths: {
        "@muharrir/core": [join(src("core"), "index.ts")],
        "@muharrir/expo": [join(src("expo"), "index.ts")],
        "@muharrir/expo/dom": [join(src("expo"), "dom.tsx")],
        "@muharrir/react": [join(src("react"), "index.ts")],
        "@muharrir/styles/*": [join(root, "packages/styles/src/*")],
      },
    };
    const program = ts.createProgram(files(example), options);
    const errors = ts
      .getPreEmitDiagnostics(program)
      // Only the example's own files: the packages are checked by their own typecheck.
      .filter((d) => d.file?.fileName.startsWith(example))
      // CSS side-effect imports have no types.
      .filter(
        (d) =>
          !/Cannot find module '@muharrir\/styles\//.test(
            ts.flattenDiagnosticMessageText(d.messageText, "\n"),
          ),
      )
      .map(
        (d) =>
          `${d.file?.fileName.replace(root, "")}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`,
      );
    expect(errors).toEqual([]);
  }, 120_000);

  it("has no package.json (workspaces must not install Expo into the monorepo lockfile)", () => {
    expect(readdirSync(example)).not.toContain("package.json");
    expect(readdirSync(example)).toContain("package.example.json");
  });
});

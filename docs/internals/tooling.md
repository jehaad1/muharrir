# Tooling

## 1. Tools

npm workspaces, Turborepo for the task graph, Biome for lint and format, tsdown for builds, Vitest and fast-check for tests, Playwright for browsers, Changesets for versions, lefthook for git hooks. The lockfile decides: use `npm ci`.

## 2. Packages

Each package is built one file per module, so that an app drops the modules it does not use. Types come from `isolatedDeclarations`. `@muharrir/styles` is built by a small script that joins the parts, checks the layers and writes the flat version.

## 3. Continuous integration

| Workflow | Runs |
| --- | --- |
| `ci.yml` | Lint, types, unit tests on Node 22 and 24, build, package checks, size, docs, a release dry run, `npm audit` |
| `e2e.yml` | Browser tests in Chromium, WebKit, Firefox and two phone profiles, and the Next.js examples |
| `nightly.yml` | More fuzzing, and an install from packed files into a clean app |
| `perf.yml` | The browser budgets, at night or for a pull request with the label `perf` |

No workflow publishes or deploys, and none needs a secret.

## 4. Release checks

`npm run release:dry` does everything a release would check: package lint, type resolution, the contents of the packed files, changesets and license notices. `npm run smoke:install` installs the packed files into a clean app, checks its types, bundles it and imports it in Node. `npm run sbom` writes a CycloneDX list of the runtime dependencies and `THIRD_PARTY_NOTICES.md`.

All packages have the same version. [`versioning.md`](versioning.md) says what a version promises.

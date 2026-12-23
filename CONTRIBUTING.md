# Contributing

Thank you for helping. A small pull request with a test is the easiest to accept. For a large change, open an issue first.

## Set up

Node 22 (`.nvmrc`) and npm.

```sh
npm ci
npm run build
npm run doctor
npx playwright install chromium   # only for the browser tests
```

## Run

```sh
npm run dev
```

The playground opens at <http://localhost:5173>. Other pages: `/?table`, `/workspace.html`, `/database.html`, `/collab.html`, `/chat.html`, `/ai.html`, `/nested.html`, `/mobile.html`.

## Test

```sh
npm run check                                  # lint, types, unit tests
npm run test -w @muharrir/core -- <name>       # one file
npm run e2e -- --grep "<words from the title>" # one browser test
```

A bug fix starts with a test that fails. A test for a known edge case has its id in the name, for example `EC-TBL-01`. The list is in [`docs/internals/edge-cases.md`](docs/internals/edge-cases.md).

If you changed one of these, also run:

| Changed | Run |
| --- | --- |
| A public export | `npm run build && npm run verify -- --update`, and commit `etc/api` |
| Messages, features or props | `npm run gen:agent`, and commit `docs/generated` |
| Docs | `npm run docs:snippets` and `npm run docs:site` |
| Something that loads at start | `npm run build && npm run size` |
| `EC-*` tests | `node packages/tools/src/update-baseline.ts` |
| Dependencies | `npm run sbom` |

Look at a UI change in English and Arabic, in light and dark, and at the width of a phone. The browser tests write pictures to `.screenshots/`, which git ignores.

## Add a changeset

If users of the packages will notice the change:

```sh
npm run changeset
```

Say in one or two sentences what is different for them.

## Commit

`type(scope): subject`, for example `fix(table): keep the column width after a merge`. The scope is a package or a feature. A hook checks it.

## Rules

[`AGENTS.md`](AGENTS.md) §2 has the rules of the code, for people and for agents. The short form:

- Do not skip or loosen a test, and do not raise a limit to pass a check.
- Every visible word is in English and Arabic.
- No GPL, AGPL or MPL code. Do not copy from BlockNote.
- No secrets and no private data, also not in fixtures.

By contributing you agree that your work is under the [MIT license](LICENSE).

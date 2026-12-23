# Conventions

Most rules here are checked by a tool. If a rule matters, it should have a check.

## 1. Principles

1. Make wrong states impossible to write: discriminated unions, branded ids, typed registries.
2. Check at the boundary and trust inside. Data from outside is `unknown` until it is parsed.
3. Every export has an explicit type and a comment.
4. Small files with one subject each.

## 2. TypeScript

`tsconfig.base.json` is strict, with `isolatedDeclarations`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess` and `erasableSyntaxOnly`. That means no enums, no namespaces and no parameter properties. There is no `any`, no `!`, and no cast outside small audited helpers.

Features extend the public types by module augmentation, so that `features={{ table: { … } }}` is checked against the table's own options. Type tests cover what must compile and what must not.

## 3. Biome and guardrails

Biome formats and lints everything. `packages/tools/src/checks` adds what a linter cannot know:

| Check | Refuses |
| --- | --- |
| `css` | `!important`, physical directions, colors outside the token files, rules outside a layer, `content-visibility` on content |
| `module-state` | Mutable state at the top level of a module. Two editors on a page must not share it |
| `html-sinks` | `innerHTML` and other ways to turn a string into markup or code |
| `layering` | Imports against the package order, and TipTap outside `kernel/` |
| `file-size` | Files over 500 lines (a warning over 300) |
| `geometry` | Measuring layout outside `geometry/` |
| `tsdoc` | Exports without a comment |
| `licenses`, `deps-budget` | A license that is not allowed, or too many packages |
| `edge-cases` | Fewer covered rows in [`edge-cases.md`](edge-cases.md) than before |
| `i18n` | A missing translation or a wrong placeholder |

Exceptions are written next to the code with a reason: `module-state-ok:`, `html-sink-ok:`, `muharrir-allow:`.

## 4. Public API reports

`etc/api/*.api.txt` lists every export with its type. `npm run verify` compares them with the source. After an intended change, run `npm run verify -- --update` and commit the result.

## 5. Code

| Topic | Rule |
| --- | --- |
| Files | `kebab-case`, named exports only, at most 300 lines and never more than 500 |
| Names | Types and components in `PascalCase`, the rest in `camelCase`. CSS classes start with `muharrir-` |
| Comments | Say why, not what. A comment on every export |
| Errors | `MuharrirError` with a code and a hint. `Result` for failures that are expected |
| Logging | The `logger` option, never `console` |
| Async | Work that can be canceled takes an `AbortSignal`. No floating promises |
| Time and chance | `clock` and `rng` are passed in, so that tests are stable |
| DOM | `core` has no DOM globals. React code uses refs and the root of the node, so that it works in a shadow root |
| CSS | Tokens, logical properties, layers. No global selectors |
| Text | No visible text in the code. Every string is a key in `en` and `ar` |
| Commits | Conventional Commits. The scope is a package or a feature |

## 6. Feature folders

`packages/core/src/features/<id>/index.ts` defines the feature: its node or mark, attributes and their sanitizer, commands, keys, input rules, Markdown and HTML, menu rows, and its description for agents. More files are added beside it when it grows. The view is in `packages/react/src`, the styles are in `packages/styles/src`, and the words are in `packages/core/src/i18n/locales`.

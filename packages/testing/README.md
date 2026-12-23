# @muharrir/testing

Helpers for testing editors and stores of Muharrir (محرّر). Install it as a development dependency, next to `vitest` 4 and `fast-check` 4. They are optional peers, so npm does not install them for you.

```ts
import { arbitraryDoc, generateDoc, press, type as typeText, caretIn, fakeClock, HOSTILE_DOCS } from "@muharrir/testing";
```

- **Documents**: `docOf`, `para`, `text`, `blocksDoc`, `generateDoc` for large ones, `arbitraryDoc` for random ones, `HOSTILE_DOCS` for broken and unsafe ones.
- **Typing**: `press`, `type`, `caretIn`, `selectText`, `backspace`, `where`, `outline`.
- **Time and chance**: `fakeClock`, `seededRandom`.
- **Checks for your own stores**: `keyValueStoreContract`, `documentStoreContract`, `nestedStoreContract`. `memoryNestedStore` is a stand-in that can fail and be slow on purpose.

[Installing](../../INSTALL.md) shows how to add the packages to your app. The guide is [Testing your integration](../../docs/guide/testing.md).

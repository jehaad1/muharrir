# Convex reference backend for `convexSync`

The server half of `@muharrir/collab`'s Convex binding: an append-only **step log**, a **snapshot** for fast joins, and an
**access list** checked on every call. The server is blind: steps are opaque JSON strings, so schema changes never
need a server deploy (they need a client migration: `docs/internals/schema.md §8`).

| File | What it is | Verified here |
| --- | --- | --- |
| `convex/model.ts` | The sync rules as pure functions over `SyncStore` (idempotent `create`, append-only-on-head `submitSteps`, forward-only `submitSnapshot`, input limits) | ✔ unit tests + real `convexSync` clients (`tests/model.test.ts`) |
| `convex/schema.ts` | `documents`, `steps`, `members` tables and indexes | ✘ needs a Convex project |
| `convex/sync.ts` | Convex `query`/`mutation` wrappers: Clerk identity → role check → model | ✘ needs a Convex project |

**Not verified**: a live Convex deployment (nothing here ran against one),
Clerk token wiring, query-subscription latency, table limits under load.

## Set it up

1. `npm create convex@latest` (or `npx convex dev` in your app), then copy `convex/model.ts`, `convex/schema.ts` and
   `convex/sync.ts` into your project's `convex/` folder.
2. Clerk: create the `convex` JWT template, add `convex/auth.config.ts` with the Clerk issuer domain, wrap the app in
   `ConvexProviderWithClerk`.
3. Create documents from a **server-issued id** (a mutation of yours that inserts the `documents` + owner `members` rows),
   not from a client-chosen string: `create` is idempotent but the first caller of an unused id becomes its owner.
4. Bind the generated `api` to `ConvexSyncApi` in the browser:

```tsx
import { convexSync, type ConvexSyncApi } from "@muharrir/collab";
import { useConvex } from "convex/react";
import { api } from "../convex/_generated/api";

function useSyncApi(docId: string): ConvexSyncApi {
  const convex = useConvex();
  return {
    create: (content) => convex.mutation(api.sync.create, { docId, content }),
    getSnapshot: () => convex.query(api.sync.getSnapshot, { docId }),
    submitSnapshot: (version, content) => convex.mutation(api.sync.submitSnapshot, { docId, version, content }),
    getSteps: (version) => convex.query(api.sync.getSteps, { docId, version }),
    submitSteps: (version, steps, clientId) => convex.mutation(api.sync.submitSteps, { docId, version, steps: [...steps], clientId }),
    watch: (onChange) => convex.watchQuery(api.sync.latestVersion, { docId }).onUpdate(onChange),
  };
}
// const sync = await convexSync({ api: useSyncApi(id) });  then  <Editor sync={sync} content={sync.initial} />
```

## Semantics worth knowing

- **Version = number of steps.** A submit is accepted only when the client's `version` equals the log length; otherwise
  `needs-rebase` and the client pulls, rebases, resubmits. There is no server-side merge.
- **Snapshots are compaction, not truth.** The log is the truth; a snapshot at version `n` only lets joiners skip `n` steps. The
  model ignores snapshots that move backwards or claim a version the log has not reached.
- **Retention**: this reference never deletes steps (history/audit). Add a scheduled function that prunes steps `< snapshot.version - K`
  if table size matters: joiners only need steps after the snapshot.
- **Limits** (`DEFAULT_LIMITS`): 200 steps per submit, 256 KB per step, 8 MB per snapshot. `SyncRejected` → map to `ConvexError`.
- **Viewers and commenters cannot write** here. Comment-only editing needs its own mutation path (comments are not steps).

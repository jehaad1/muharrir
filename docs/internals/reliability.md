# Reliability and policy

What the editor promises about a person's work, how it keeps the promise, and how a host can restrict what leaves the editor.

When goals collide, the order is: data first, then the people who use it, then correctness, then speed, then flexibility.

## 1. Invariants

1. **Durability.** A change that was reported as saved can be read back. A change that was not saved yet can be recovered from the local journal after a crash or a reload, unless the browser has removed its storage.
2. **Atomicity.** One operation is one transaction and one undo step: a paste, a replace-all, a finished upload, an agent run.
3. **Validity.** After every transaction the document matches the schema and block ids are unique.
4. **Convergence.** Everyone who edits together ends with the same document.
5. **Honesty.** No import, export or merge loses information in silence. It keeps everything, or it reports what it could not keep.
6. **Containment.** A failure in one feature, block view or adapter stays there. The rest of the document can still be edited.
7. **Determinism.** The same document, options and input give the same result. Clocks and random numbers are injected.

## 2. Mechanisms

| Mechanism | What it does |
| --- | --- |
| Journal | Writes snapshots, or deltas for long documents, to local storage when the editor is idle. Torn writes are detected. It is off while a `sync` adapter owns saving |
| Recovery | On load, a journal that is newer than the content is offered to the person. It never overwrites by itself |
| Outbox | Keeps commands in order while offline and sends each one once |
| Compare-and-set saves | A save names the version it is based on. A stale save is refused, and the two versions are merged by block |
| Version gate | A document from a newer schema opens read-only |
| Safe mode | Content that cannot be loaded opens read-only with its raw data available |
| Error boundary | A block view that fails shows a placeholder. The block stays in the document |
| `diagnostics.diagnose()` | Checks the schema, the ids and the services, and returns a report |
| Flight recorder | The last transactions without their text, so that a bug can be replayed |

Details of the stores are in [`stores.md`](stores.md).

## 3. What happens when something fails

A block view fails: a placeholder with the raw data. An adapter fails: editing continues on this device. Loading fails: safe mode. Local storage fails: the journal moves to memory and says so.

## 4. Policy hooks

A `Policy` has three optional parts:

- `decide(ctx)` allows an action or refuses it with a reason: `copy`, `cut`, `paste`, `drop`, `export`, `upload`, `embed`, `ai`. The context has a format, a type or an address, never the text.
- `redact(text, purpose)` changes text before it leaves: for AI, for exports and for logs.
- `audit(event)` receives a record of each decision, without content.

`composePolicies(a, b)` joins policies: any refusal wins, and the redactions run in order. A refusal is shown to the person and raised as an event.

`<Editor watermark>` draws a label over a read-only document. It is a label and not access control. The same is true of locked blocks and of `mode`: they guide the interface. Real permissions belong on your server.

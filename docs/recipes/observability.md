# Observability

See how the editor behaves in the hands of real people: events, counts and times. All of it is off until you ask.

<!-- host:
import type { MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
declare const span: { addEvent(name: string, attributes: Record<string, string>): void };
-->

## Events

`onEvent` receives every event with its data. Send on the ones you need:

```ts
import { createEditor } from "@muharrir/core";

const editor = createEditor({
  preset: "blocks",
  onEvent: (name, payload) => {
    if (name === "error" || name === "notice") span.addEvent(name, { payload: JSON.stringify(payload) });
  },
});
```

It also runs for each move of the caret, so filter by name first. Do not log the text of a document, and do not change the object you get.

## Counts and times

```ts
const metrics = editor.diagnostics.metrics();
console.log(metrics.readyMs, metrics.blocks, metrics.errors, metrics.uploads.failed);
```

It is cheap to call. `memoryEstimateBytes` shows a trend and is not an exact number.

## The browser's timeline

The editor writes marks that the developer tools and monitoring libraries can read:

```ts
performance.getEntriesByName("muharrir:ready", "mark");
performance.getEntriesByName("muharrir:mount", "measure");
```

There are also `muharrir:change`, `muharrir:search`, `muharrir:mode` and `muharrir:upload:done`.

## A log for a bug report

The editor keeps the last events in memory, without any text:

```ts
const log = editor.diagnostics.exportLog();
```

Attach it to a report. With `{ includeContent: true }` it holds the text too, so ask the person first.

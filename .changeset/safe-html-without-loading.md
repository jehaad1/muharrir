---
"@muharrir/core": patch
---

`engine.toHTML`, `toHTMLLossless` and `toText` are now safe with a document that was never loaded. Attributes go through the same checks as on load, so no `javascript:` or other address that runs code can come out, for every node and mark. A node the engine does not know leaves its text instead of throwing. The same last check covers blocks of your own that have no `sanitize`. The output of a good document is unchanged.

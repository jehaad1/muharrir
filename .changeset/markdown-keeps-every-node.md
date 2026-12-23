---
"@muharrir/core": patch
---

A block or an inline element that does not say how it looks in Markdown no longer disappears from the file. Its text is written in its place, and the report lists it like every other loss. This covers your own features, nodes the engine does not know, and marks without a renderer. A nested editor block now writes all of its text, not the first 500 characters, and its label is reported.

Markdown with the hidden copy (`sidecar: true`) still opens exactly as it was, and such a block also survives an edit elsewhere in the file.

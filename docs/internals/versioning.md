# Versioning

All `@muharrir/*` packages share one version and follow semantic versioning.

## What is public

- Everything exported from a package entry point, unless its comment says `@experimental` or `@internal`.
- The document schema.
- The style variables, class names and `data-*` attributes in [style variables](../generated/reference/tokens.md) and [`design-system.md`](design-system.md).
- Message keys and the JSON Schemas of the agent operations.

A breaking change to any of these is a major version. `@muharrir/expo` is experimental and may change in a minor version.

## Deprecation

Something is marked `@deprecated` in a minor version, with what to use instead. It is removed in the next major version at the earliest.

## Documents

- Every version of a document that was ever written can be opened by later versions. There is one schema version today, version 1.
- A new optional attribute or block type is a minor version. A change that needs a migration is a major version.
- A document from a newer schema opens read-only in an older editor. The option `allowNewer` controls this. Someone with an older schema cannot join a live session.

## Dependencies

TipTap and ProseMirror are pinned to exact versions. Dropping a version of React, Node or a browser is a major version.

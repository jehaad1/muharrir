/** The document schema version this build writes and fully understands. */
export const CURRENT_SCHEMA_VERSION = 1;

/** Names of the root document attributes (`docs/internals/schema.md §2`). */
export const DOC_ATTRS = ["schemaVersion", "dir", "lang"] as const;

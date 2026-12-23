import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Tables of the reference backend. `documents` holds the latest snapshot, `steps` the append-only OT log (the document's
 * latest version is the number of steps), `members` is the access list the functions check on every call.
 */
export default defineSchema({
  documents: defineTable({
    docId: v.string(),
    content: v.string(), // snapshot JSON
    version: v.number(), // the log length the snapshot reflects
    ownerId: v.string(),
  }).index("by_doc", ["docId"]),
  steps: defineTable({
    docId: v.string(),
    index: v.number(), // 0-based position in the log
    step: v.string(), // opaque ProseMirror step JSON
    clientId: v.string(),
  }).index("by_doc_index", ["docId", "index"]),
  members: defineTable({
    docId: v.string(),
    userId: v.string(), // Clerk subject
    role: v.union(
      v.literal("viewer"),
      v.literal("commenter"),
      v.literal("editor"),
      v.literal("owner"),
    ),
  }).index("by_doc_user", ["docId", "userId"]),
});

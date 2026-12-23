/**
 * Convex functions behind `convexSync` (bind them with `useConvex()` / `ConvexHttpClient`, see README). Not compiled by
 * this repository's checks (they need the `convex` package and generated types): the logic lives in `model.ts`, which is
 * tested; this file only maps tables and identity onto it.
 */
import { ConvexError, v } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { createSyncModel, type SyncStore } from "./model";

type Role = "viewer" | "commenter" | "editor" | "owner";
const CAN_WRITE: ReadonlySet<Role> = new Set(["editor", "owner"]);

/** The signed-in user (Clerk `subject`) or a `ConvexError`. Authorization lives HERE, never in the client. */
async function identity(ctx: QueryCtx | MutationCtx): Promise<string> {
  const who = await ctx.auth.getUserIdentity();
  if (!who) throw new ConvexError({ code: "unauthenticated" });
  return who.subject;
}

async function roleOf(
  ctx: QueryCtx | MutationCtx,
  docId: string,
  userId: string,
): Promise<Role | null> {
  const row = await ctx.db
    .query("members")
    .withIndex("by_doc_user", (q) => q.eq("docId", docId).eq("userId", userId))
    .unique();
  return row?.role ?? null;
}

async function authorise(
  ctx: QueryCtx | MutationCtx,
  docId: string,
  write: boolean,
): Promise<string> {
  const user = await identity(ctx);
  const role = await roleOf(ctx, docId, user);
  if (!role || (write && !CAN_WRITE.has(role))) throw new ConvexError({ code: "forbidden" });
  return user;
}

/** Bind the pure model to this document's rows. */
function storeFor(ctx: MutationCtx | QueryCtx, docId: string, ownerId: string): SyncStore {
  const doc = () =>
    ctx.db
      .query("documents")
      .withIndex("by_doc", (q) => q.eq("docId", docId))
      .unique();
  const writable = ctx as MutationCtx;
  return {
    async getSnapshot() {
      const d = await doc();
      return d ? { content: d.content, version: d.version } : null;
    },
    async insertSnapshot(content) {
      await writable.db.insert("documents", { docId, content, version: 0, ownerId });
      await writable.db.insert("members", { docId, userId: ownerId, role: "owner" });
    },
    async putSnapshot(version, content) {
      const d = await doc();
      if (d) await writable.db.patch(d._id, { version, content });
    },
    async latestVersion() {
      const last = await ctx.db
        .query("steps")
        .withIndex("by_doc_index", (q) => q.eq("docId", docId))
        .order("desc")
        .first();
      return last ? last.index + 1 : 0;
    },
    async readSteps(from) {
      const rows = await ctx.db
        .query("steps")
        .withIndex("by_doc_index", (q) => q.eq("docId", docId).gte("index", from))
        .take(1000);
      return rows.map((r) => ({ step: r.step, clientId: r.clientId }));
    },
    async appendSteps(latest, steps, clientId) {
      for (const [i, step] of steps.entries())
        await writable.db.insert("steps", { docId, index: latest + i, step, clientId });
    },
  };
}

export const create = mutation({
  args: { docId: v.string(), content: v.string() },
  handler: async (ctx, { docId, content }) => {
    const user = await identity(ctx);
    await createSyncModel(storeFor(ctx, docId, user)).create(content);
  },
});

export const getSnapshot = query({
  args: { docId: v.string() },
  handler: async (ctx, { docId }) => {
    const user = await authorise(ctx, docId, false);
    return createSyncModel(storeFor(ctx, docId, user)).getSnapshot();
  },
});

export const submitSnapshot = mutation({
  args: { docId: v.string(), version: v.number(), content: v.string() },
  handler: async (ctx, { docId, version, content }) => {
    const user = await authorise(ctx, docId, true);
    await createSyncModel(storeFor(ctx, docId, user)).submitSnapshot(version, content);
  },
});

export const getSteps = query({
  args: { docId: v.string(), version: v.number() },
  handler: async (ctx, { docId, version }) => {
    const user = await authorise(ctx, docId, false);
    return createSyncModel(storeFor(ctx, docId, user)).getSteps(version);
  },
});

export const submitSteps = mutation({
  args: {
    docId: v.string(),
    version: v.number(),
    steps: v.array(v.string()),
    clientId: v.string(),
  },
  handler: async (ctx, { docId, version, steps, clientId }) => {
    const user = await authorise(ctx, docId, true);
    return createSyncModel(storeFor(ctx, docId, user)).submitSteps(version, steps, clientId);
  },
});

/** `watch`: subscribe to this query with `useQuery`; the client re-pulls whenever the number changes. */
export const latestVersion = query({
  args: { docId: v.string() },
  handler: async (ctx, { docId }) => {
    const user = await authorise(ctx, docId, false);
    return createSyncModel(storeFor(ctx, docId, user)).latestVersion();
  },
});

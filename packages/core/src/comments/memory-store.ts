import type { JSONObject } from "../internal/json.ts";
import { createStore, type UserRef } from "../sync/types.ts";
import type { Comment, CommentAction, CommentStore, Thread, ThreadAnchor } from "./types.ts";

/** Options of {@link createMemoryCommentStore}. */
export interface MemoryCommentStoreOptions {
  /** The acting user (author of new comments). */
  readonly user: UserRef;
  /** Initial threads (e.g. a fixture). */
  readonly threads?: readonly Thread[];
  /** Permission gate (default: everything allowed; authors may edit/delete only their own comments). */
  readonly can?: (action: CommentAction, thread: Thread | undefined, user: UserRef) => boolean;
  readonly clock?: () => number;
  /** Id source (default: monotonic counter + random suffix). */
  readonly newId?: () => string;
}

/**
 * An in-memory {@link CommentStore}: the reference implementation, used by tests, demos and the playground.
 * @example
 * ```tsx
 * import { createEditor, createMemoryCommentStore } from "@muharrir/core";
 *
 * const comments = createMemoryCommentStore({ user: { id: "1", name: "Sara" } });
 * createEditor({ preset: "blocks", comments });
 * ```
 */
export function createMemoryCommentStore(options: MemoryCommentStoreOptions): CommentStore {
  const clock = options.clock ?? Date.now;
  let seq = 0;
  const newId =
    options.newId ??
    ((): string => `th_${(++seq).toString(36)}${Math.random().toString(36).slice(2, 8)}`);
  const store = createStore<readonly Thread[]>(options.threads ?? []);
  const update = (id: string, change: (thread: Thread) => Thread | null): void => {
    store.set(
      store
        .getSnapshot()
        .flatMap((thread) => (thread.id === id ? (change(thread) ?? []) : [thread])),
    );
  };
  const comment = (body: JSONObject): Comment => ({
    id: newId(),
    authorId: options.user.id,
    body,
    createdAt: clock(),
  });
  const find = (id: string): Thread => {
    const thread = store.getSnapshot().find((t) => t.id === id);
    if (!thread) throw new Error(`Unknown thread ${id}`);
    return thread;
  };
  const can: CommentStore["can"] = (action, thread) => {
    if (options.can) return options.can(action, thread, options.user);
    if ((action === "edit" || action === "delete") && thread) {
      return thread.comments.every((c) => c.authorId === options.user.id);
    }
    return true;
  };
  return {
    threads: store,
    can,
    async create({ anchor, body }: { anchor: ThreadAnchor; body: JSONObject }) {
      const thread: Thread = {
        id: newId(),
        anchor,
        comments: [comment(body)],
        resolved: false,
        createdAt: clock(),
      };
      store.set([...store.getSnapshot(), thread]);
      return thread;
    },
    async reply(threadId, body) {
      const next = comment(body);
      find(threadId);
      update(threadId, (t) => ({ ...t, comments: [...t.comments, next] }));
      return next;
    },
    async edit(threadId, commentId, body) {
      find(threadId);
      update(threadId, (t) => ({
        ...t,
        comments: t.comments.map((c) =>
          c.id === commentId ? { ...c, body, editedAt: clock() } : c,
        ),
      }));
    },
    async delete(threadId, commentId) {
      const thread = find(threadId);
      const remaining = commentId ? thread.comments.filter((c) => c.id !== commentId) : [];
      update(threadId, (t) => (remaining.length === 0 ? null : { ...t, comments: remaining }));
    },
    async resolve(threadId, resolved) {
      find(threadId);
      update(threadId, (t) => {
        const { resolvedBy: _by, resolvedAt: _at, ...rest } = t;
        return resolved
          ? { ...rest, resolved: true, resolvedBy: options.user.id, resolvedAt: clock() }
          : { ...rest, resolved: false };
      });
    },
    async react(threadId, commentId, emoji, on) {
      find(threadId);
      update(threadId, (t) => ({
        ...t,
        comments: t.comments.map((c) => {
          if (c.id !== commentId) return c;
          const reactions = { ...(c.reactions ?? {}) };
          const users = new Set(reactions[emoji] ?? []);
          if (on) users.add(options.user.id);
          else users.delete(options.user.id);
          if (users.size === 0) delete reactions[emoji];
          else reactions[emoji] = [...users];
          return { ...c, reactions };
        }),
      }));
    },
  };
}

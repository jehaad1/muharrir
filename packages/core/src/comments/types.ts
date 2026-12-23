import type { JSONObject } from "../internal/json.ts";
import type { Store } from "../sync/types.ts";

/** Identifier of a comment thread (opaque to the editor; a store decides its shape). */
export type ThreadId = string;

/** What a thread is attached to (`docs/internals/collaboration.md §6.1`). */
export type ThreadAnchor =
  /** Text range: carried by a `comment` mark in the document; `quote` is a snapshot for the orphan list. */
  | { readonly kind: "text"; readonly blockId: string; readonly quote: string }
  /** A whole block (image, table, embed): shown as a badge. */
  | { readonly kind: "block"; readonly blockId: string }
  /** The page itself: sidebar only. */
  | { readonly kind: "page" };

/** One message in a thread; `body` is a document of the `comment` preset. */
export interface Comment {
  readonly id: string;
  readonly authorId: string;
  readonly body: JSONObject;
  readonly createdAt: number;
  readonly editedAt?: number;
  /** Emoji → user ids. */
  readonly reactions?: Readonly<Record<string, readonly string[]>>;
}

/** A conversation anchored to the document. */
export interface Thread {
  readonly id: ThreadId;
  readonly anchor: ThreadAnchor;
  readonly comments: readonly Comment[];
  readonly resolved: boolean;
  readonly resolvedBy?: string;
  readonly resolvedAt?: number;
  readonly createdAt: number;
}

/** Actions {@link CommentStore.can} gates (UX only: the server must re-check). */
export type CommentAction = "create" | "reply" | "edit" | "delete" | "resolve" | "react";

/**
 * Async comment persistence. The editor never talks to a server itself: implement this over Convex, REST, … or use
 * `createMemoryCommentStore` for tests and demos.
 */
export interface CommentStore {
  /** All threads of the document (the UI subscribes; the editor derives orphans from it). */
  readonly threads: Store<readonly Thread[]>;
  /** The editor applies the mark AFTER this resolves (an optimistic id is fine). */
  create(input: { readonly anchor: ThreadAnchor; readonly body: JSONObject }): Promise<Thread>;
  reply(threadId: ThreadId, body: JSONObject): Promise<Comment>;
  edit(threadId: ThreadId, commentId: string, body: JSONObject): Promise<void>;
  /** Deleting the last comment (or omitting `commentId`) removes the thread. */
  delete(threadId: ThreadId, commentId?: string): Promise<void>;
  resolve(threadId: ThreadId, resolved: boolean): Promise<void>;
  react?(threadId: ThreadId, commentId: string, emoji: string, on: boolean): Promise<void>;
  can(action: CommentAction, thread?: Thread): boolean;
}

/** A document range carrying a thread. */
export interface ThreadRange {
  readonly from: number;
  readonly to: number;
}

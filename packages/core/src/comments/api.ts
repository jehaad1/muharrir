import type { Emitter } from "../events/emitter.ts";
import type { EventMap } from "../events/types.ts";
import type { Translator } from "../i18n/translator.ts";
import { blockIdKey } from "../ids/block-id-plugin.ts";
import { MuharrirError } from "../internal/errors.ts";
import type { JSONObject } from "../internal/json.ts";
import { err, ok, type Result } from "../internal/result.ts";
import type { Kernel } from "../kernel/index.ts";
import { createStore, type Store } from "../sync/types.ts";
import {
  blockIdAt,
  COMMENT_CLICK_META,
  COMMENT_MARK,
  COMMENT_REQUEST_META,
  quoteOf,
  scanThreads,
  threadsAt,
} from "./anchors.ts";
import type { CommentStore, Thread, ThreadAnchor, ThreadId, ThreadRange } from "./types.ts";

/** Where a new thread attaches. */
export type CommentTarget =
  | "selection"
  | "page"
  | { readonly range: ThreadRange }
  | { readonly blockId: string };

/** `editor.comments` — the document side of comments: anchors, orphans, creation, removal. */
export interface CommentsApi {
  /** The `comment` feature is on (otherwise everything here is inert). */
  readonly enabled: boolean;
  /** The host's store, if one was given (`options.comments`). */
  readonly store: CommentStore | null;
  /** All threads (empty without a store). */
  readonly threads: Store<readonly Thread[]>;
  /** Can the user comment right now (feature + store permission + a mode that allows it)? */
  canComment(): boolean;
  /** Ranges each thread covers, memoized per document value. */
  anchored(): ReadonlyMap<ThreadId, readonly ThreadRange[]>;
  /** Thread ids at a position (default: the caret), innermost first. */
  threadsAt(pos?: number): readonly ThreadId[];
  /** First range of a thread, or `null` (orphaned / page / block anchor). */
  rangeOf(threadId: ThreadId): ThreadRange | null;
  /** Threads whose anchor no longer exists in the document (text deleted, block removed). */
  orphans(): readonly Thread[];
  /** Create a thread and anchor it: store first, then the mark (docs/internals/collaboration.md §6.1). */
  create(body: JSONObject, target?: CommentTarget): Promise<Result<Thread>>;
  /** Add the mark for an existing thread (re-attach an orphan to new text). */
  attach(threadId: ThreadId, range: ThreadRange): boolean;
  /** Remove a thread's mark everywhere (the thread itself stays in the store: it becomes an orphan). */
  detach(threadId: ThreadId): boolean;
  /** Delete the thread from the store and remove its mark. */
  remove(threadId: ThreadId): Promise<Result<true>>;
  /** Ask the UI to open the composer for the current selection (`commentRequest` event). */
  request(): void;
}

/** Everything {@link createCommentsApi} needs. */
export interface CommentsDeps {
  readonly kernel: () => Kernel | null;
  readonly features: ReadonlySet<string>;
  readonly store: CommentStore | undefined;
  readonly emitter: Emitter<EventMap>;
  readonly mode: () => string;
  readonly t: Translator;
  readonly sourceMeta: string;
}

const EMPTY: Store<readonly Thread[]> = createStore<readonly Thread[]>([]);

/** Build `editor.comments`. Marks are written as history-free API transactions that the `commentOnly` guard lets through. */
export function createCommentsApi(deps: CommentsDeps): { api: CommentsApi; dispose(): void } {
  const enabled = deps.features.has(COMMENT_MARK);
  const store = deps.store ?? null;
  const live = (): Kernel | null => {
    const kernel = deps.kernel();
    return kernel?.isDestroyed === false ? kernel : null;
  };
  const modeAllows = (): boolean => deps.mode() === "edit" || deps.mode() === "commentOnly";
  const canComment = (): boolean =>
    enabled && store !== null && live() !== null && modeAllows() && store.can("create");

  const addMark = (threadId: ThreadId, range: ThreadRange): boolean => {
    const kernel = live();
    const type = kernel?.state.schema.marks[COMMENT_MARK];
    if (!kernel || !type || !modeAllows() || range.from >= range.to) return false;
    const size = kernel.state.doc.content.size;
    const tr = kernel.state.tr
      .addMark(Math.max(0, range.from), Math.min(size, range.to), type.create({ threadId }))
      .setMeta("addToHistory", false)
      .setMeta(deps.sourceMeta, "api");
    return tr.docChanged ? kernel.dispatch(tr) !== false : false;
  };

  const anchored = (): ReadonlyMap<ThreadId, readonly ThreadRange[]> => {
    const kernel = live();
    return kernel && enabled ? scanThreads(kernel.state.doc) : new Map();
  };

  const orphans = (): readonly Thread[] => {
    const kernel = live();
    if (!kernel || !store) return [];
    const marks = anchored();
    const index = blockIdKey.getState(kernel.state);
    return store.threads.getSnapshot().filter((thread) => {
      const { anchor } = thread;
      if (anchor.kind === "text") return !marks.has(thread.id);
      if (anchor.kind === "block") return (index?.get(anchor.blockId) ?? 0) === 0;
      return false;
    });
  };

  const anchorFor = (kernel: Kernel, target: CommentTarget): ThreadAnchor | ThreadRange | null => {
    const { doc, selection } = kernel.state;
    if (target === "page") return { kind: "page" };
    if (typeof target === "object" && "blockId" in target)
      return { kind: "block", blockId: target.blockId };
    const range =
      typeof target === "object" ? target.range : { from: selection.from, to: selection.to };
    return range.from < range.to && doc.textBetween(range.from, range.to).trim() !== ""
      ? range
      : null;
  };

  const api: CommentsApi = {
    enabled,
    store,
    threads: store?.threads ?? EMPTY,
    canComment,
    anchored,
    threadsAt(pos) {
      const kernel = live();
      if (!kernel || !enabled) return [];
      return threadsAt(kernel.state.doc, pos ?? kernel.state.selection.head);
    },
    rangeOf: (threadId) => anchored().get(threadId)?.[0] ?? null,
    orphans,
    async create(body, target = "selection") {
      const kernel = live();
      if (!store)
        return err(
          new MuharrirError("E_UNSUPPORTED", "No comment store: pass `comments` to createEditor."),
        );
      if (!kernel || !canComment())
        return err(new MuharrirError("E_POLICY", "Commenting is not allowed right now."));
      const picked = anchorFor(kernel, target);
      if (!picked)
        return err(new MuharrirError("E_INVALID_ARGUMENT", "Select some text to comment on."));
      const textRange = "from" in picked ? picked : null;
      const anchor: ThreadAnchor = textRange
        ? {
            kind: "text",
            blockId: blockIdAt(kernel.state.doc, textRange.from) ?? "",
            quote: quoteOf(kernel.state.doc, textRange.from, textRange.to),
          }
        : (picked as ThreadAnchor); // as-ok: `picked` without `from` is an anchor
      // The document keeps changing while the store works: carry the range along.
      let range = textRange;
      const stop = kernel.onTransaction(({ transaction, appended }) => {
        if (!range) return;
        let { from, to } = range;
        for (const tr of [transaction, ...appended]) {
          from = tr.mapping.map(from, 1);
          to = tr.mapping.map(to, -1);
        }
        range = { from, to };
      });
      try {
        const thread = await store.create({ anchor, body });
        if (range) addMark(thread.id, range);
        deps.emitter.emit("comment", { type: "created", threadId: thread.id });
        return ok(thread);
      } catch (error) {
        return err(
          new MuharrirError("E_STORE", "The comment could not be saved.", undefined, {
            cause: error,
          }),
        );
      } finally {
        stop();
      }
    },
    attach: addMark,
    detach(threadId) {
      const kernel = live();
      const type = kernel?.state.schema.marks[COMMENT_MARK];
      const ranges = anchored().get(threadId);
      if (!kernel || !type || !ranges || !modeAllows()) return false;
      const tr = kernel.state.tr.setMeta("addToHistory", false).setMeta(deps.sourceMeta, "api");
      for (const r of ranges) tr.removeMark(r.from, r.to, type.create({ threadId }));
      const done = tr.docChanged && kernel.dispatch(tr) !== false;
      if (done) deps.emitter.emit("comment", { type: "detached", threadId });
      return done;
    },
    async remove(threadId) {
      if (!store) return err(new MuharrirError("E_UNSUPPORTED", "No comment store."));
      try {
        await store.delete(threadId);
      } catch (error) {
        return err(
          new MuharrirError("E_STORE", "The thread could not be deleted.", undefined, {
            cause: error,
          }),
        );
      }
      api.detach(threadId);
      deps.emitter.emit("comment", { type: "removed", threadId });
      return ok(true);
    },
    request() {
      const kernel = live();
      if (!kernel || !canComment()) return;
      kernel.dispatch(kernel.state.tr.setMeta(COMMENT_REQUEST_META, true));
    },
  };
  // `Mod-Alt-m` / `requestComment` raise the request through transaction meta; turn it into the typed event.
  const stop = deps.kernel()?.onTransaction(({ transaction }) => {
    const clicked = transaction.getMeta(COMMENT_CLICK_META);
    if (typeof clicked === "number") {
      const threadIds = api.threadsAt(clicked);
      if (threadIds.length > 0) deps.emitter.emit("commentClick", { threadIds });
    }
    if (transaction.getMeta(COMMENT_REQUEST_META) !== true) return;
    const { from, to } = transaction.selection;
    if (!modeAllows()) return;
    const kernel = live();
    // What `create` would refuse (a caret, only a space) opens no composer: the words typed there could not be saved.
    if (!kernel || !anchorFor(kernel, "selection"))
      deps.emitter.emit("notice", {
        code: "comment.noSelection",
        message: deps.t.t("comment.noSelection"),
        level: "info",
      });
    else deps.emitter.emit("commentRequest", { from, to });
  });
  return { api, dispose: () => stop?.() };
}

import type { Comment, JSONObject, MuharrirEditor, Thread } from "@muharrir/core";
import { useState } from "react";
import { ContentClient as Content } from "../components/content-client.tsx";
import { Button } from "../ui/primitives.tsx";
import { CommentComposer } from "./comment-composer.tsx";

/** How to show a comment's author (default: the raw user id). */
export type UserLookup = (
  id: string,
) => { readonly name: string; readonly avatarUrl?: string } | undefined;

/** Props of {@link ThreadCard}. */
export interface ThreadCardProps {
  readonly editor: MuharrirEditor;
  readonly thread: Thread;
  readonly orphaned: boolean;
  readonly active: boolean;
  readonly users?: UserLookup;
  readonly onJump: (thread: Thread) => void;
}

const initials = (name: string): string =>
  [...name.trim()].slice(0, 1).join("").toLocaleUpperCase();

function when(editor: MuharrirEditor, at: number): string {
  try {
    return new Intl.DateTimeFormat(editor.locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(at);
  } catch {
    return new Date(at).toISOString();
  }
}

function CommentView({
  editor,
  thread,
  comment,
  users,
}: {
  editor: MuharrirEditor;
  thread: Thread;
  comment: Comment;
  users: UserLookup | undefined;
}): React.JSX.Element {
  const store = editor.comments.store;
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState(false);
  const author = users?.(comment.authorId)?.name ?? comment.authorId;
  const t = editor.t;
  const guard = async (run: () => Promise<unknown>): Promise<boolean> => {
    setError(false);
    try {
      await run();
      return true;
    } catch {
      setError(true);
      return false;
    }
  };
  return (
    <li className="muharrir-comment-item">
      <div className="muharrir-comment-item__head">
        <span className="muharrir-avatar" aria-hidden="true">
          {initials(author)}
        </span>
        <span className="muharrir-comment-item__author">{author}</span>
        <time dateTime={new Date(comment.createdAt).toISOString()}>
          {when(editor, comment.createdAt)}
        </time>
        {comment.editedAt ? (
          <span className="muharrir-comment-item__edited">{t.t("comment.edited")}</span>
        ) : null}
      </div>
      {editing ? (
        <CommentComposer
          host={editor}
          initial={comment.body}
          submitLabel={t.t("comment.save")}
          onCancel={() => setEditing(false)}
          onSubmit={async (body) => {
            const ok = await guard(
              () => store?.edit(thread.id, comment.id, body) ?? Promise.resolve(),
            );
            if (ok) setEditing(false);
            return ok;
          }}
        />
      ) : (
        <Content
          content={comment.body as JSONObject}
          preset="comment"
          lang={editor.locale}
          className="muharrir-comment-item__body"
        />
      )}
      {!editing && store ? (
        <div className="muharrir-comment-item__actions">
          {store.can("edit", thread) && thread.comments.some((c) => c.id === comment.id) ? (
            <Button onClick={() => setEditing(true)}>{t.t("comment.edit")}</Button>
          ) : null}
          {store.can("delete", thread) ? (
            <Button
              onClick={() =>
                void guard(() =>
                  thread.comments.length <= 1
                    ? editor.comments.remove(thread.id)
                    : store.delete(thread.id, comment.id),
                )
              }
            >
              {t.t("comment.delete")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="muharrir-comment-item__error">
          {t.t("comment.failed")}
        </p>
      ) : null}
    </li>
  );
}

/** One thread: its comments, a reply composer, resolve / reopen, and (for orphans) re-attach. */
export function ThreadCard({
  editor,
  thread,
  orphaned,
  active,
  users,
  onJump,
}: ThreadCardProps): React.JSX.Element {
  const store = editor.comments.store;
  const t = editor.t;
  const [failed, setFailed] = useState(false);
  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    setFailed(false);
    try {
      await fn();
    } catch {
      setFailed(true);
    }
  };
  const quote = thread.anchor.kind === "text" ? thread.anchor.quote : null;
  const selection = editor.isMounted ? editor.selection.range() : null;
  return (
    <article
      className="muharrir-thread"
      data-active={active ? "" : undefined}
      data-resolved={thread.resolved ? "" : undefined}
      data-orphaned={orphaned ? "" : undefined}
      aria-label={t.t("comment.thread")}
      data-thread={thread.id}
    >
      <button
        type="button"
        className="muharrir-thread__anchor"
        onClick={() => onJump(thread)}
        disabled={orphaned}
        title={t.t("comment.jump")}
      >
        {quote ? (
          <q>{quote}</q>
        ) : (
          <span>{thread.anchor.kind === "page" ? t.t("comment.page") : t.t("comment.block")}</span>
        )}
      </button>
      {orphaned ? <p className="muharrir-thread__hint">{t.t("comment.orphanHint")}</p> : null}
      <ol className="muharrir-thread__comments">
        {thread.comments.map((c) => (
          <CommentView key={c.id} editor={editor} thread={thread} comment={c} users={users} />
        ))}
      </ol>
      {store?.can("reply", thread) && !thread.resolved ? (
        <CommentComposer
          host={editor}
          autoFocus={false}
          placeholder={t.t("comment.replyPlaceholder")}
          submitLabel={t.t("comment.reply")}
          onSubmit={async (body) => {
            try {
              await store.reply(thread.id, body);
              setFailed(false);
              return true;
            } catch {
              setFailed(true);
              return false;
            }
          }}
        />
      ) : null}
      <div className="muharrir-thread__actions">
        {store?.can("resolve", thread) ? (
          <Button onClick={() => void run(() => store.resolve(thread.id, !thread.resolved))}>
            {thread.resolved ? t.t("comment.reopen") : t.t("comment.resolve")}
          </Button>
        ) : null}
        {orphaned && selection && !selection.empty ? (
          <Button
            onClick={() => {
              editor.comments.attach(thread.id, { from: selection.from, to: selection.to });
            }}
          >
            {t.t("comment.reattach")}
          </Button>
        ) : null}
        {orphaned && store?.can("delete", thread) ? (
          <Button onClick={() => void run(() => editor.comments.remove(thread.id))}>
            {t.t("comment.delete")}
          </Button>
        ) : null}
      </div>
      {failed ? (
        <p role="alert" className="muharrir-thread__error">
          {t.t("comment.failed")}
        </p>
      ) : null}
    </article>
  );
}

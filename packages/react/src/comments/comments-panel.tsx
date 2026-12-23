import type { MuharrirEditor, Thread } from "@muharrir/core";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { EditorContext } from "../context/editor-context.tsx";
import { ThreadCard, type UserLookup } from "./thread-card.tsx";
import { useAnchoredThreads, useThreads } from "./use-comments.ts";

type Tab = "open" | "resolved" | "orphaned";

/** Props of {@link CommentsPanel}. */
export interface CommentsPanelProps {
  /** Defaults to the surrounding `<Editor>` / `<EditorProvider>`. */
  readonly editor?: MuharrirEditor;
  /** Resolve author ids to names (default: show the id). */
  readonly users?: UserLookup;
  readonly className?: string;
  /** Accessible name of the landmark (default: "Comments"); make it unique when several panels share a page. */
  readonly label?: string;
}

/**
 * The comments sidebar: Open / Resolved / Orphaned tabs, threads with replies, click-through to the anchored text.
 * Clicking commented text in the document activates its thread (repeated clicks cycle overlapping threads).
 * @example
 * ```tsx
 * import { CommentsPanel, Editor } from "@muharrir/react";
 *
 * export const Page = () => (
 *   <Editor preset="blocks" slots={{ footer: (editor) => <CommentsPanel editor={editor} /> }} />
 * );
 * ```
 */
export function CommentsPanel({
  editor: given,
  users,
  className,
  label,
}: CommentsPanelProps): React.JSX.Element | null {
  const ctx = useContext(EditorContext);
  const editor = given ?? ctx?.editor;
  if (!editor) throw new Error("CommentsPanel needs an `editor` prop or an <EditorProvider>.");
  return editor.comments.store ? (
    <Panel
      editor={editor}
      {...(users ? { users } : {})}
      {...(className ? { className } : {})}
      {...(label ? { landmark: label } : {})}
    />
  ) : null;
}

function Panel({
  editor,
  users,
  className,
  landmark,
}: {
  editor: MuharrirEditor;
  users?: UserLookup;
  className?: string;
  landmark?: string;
}): React.JSX.Element {
  const threads = useThreads(editor);
  const { orphaned } = useAnchoredThreads(editor);
  const [tab, setTab] = useState<Tab>("open");
  const [active, setActive] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const t = editor.t;

  useEffect(
    () =>
      editor.on("commentClick", ({ threadIds }) => {
        setActive((cur) => {
          const at = cur ? threadIds.indexOf(cur) : -1;
          const next = threadIds[(at + 1) % threadIds.length] ?? null;
          const thread = editor.comments.store?.threads.getSnapshot().find((x) => x.id === next);
          if (thread) setTab(thread.resolved ? "resolved" : "open");
          return next;
        });
      }),
    [editor],
  );
  useEffect(() => {
    if (!active) return;
    listRef.current
      ?.querySelector(`[data-thread="${CSS.escape(active)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const groups = useMemo(() => {
    const open: Thread[] = [];
    const resolved: Thread[] = [];
    const lost: Thread[] = [];
    for (const th of threads) (orphaned.has(th.id) ? lost : th.resolved ? resolved : open).push(th);
    return { open, resolved, orphaned: lost };
  }, [threads, orphaned]);
  const shown = groups[tab];
  const jump = (thread: Thread): void => {
    setActive(thread.id);
    const range = editor.comments.rangeOf(thread.id);
    if (range && editor.isMounted) {
      editor.selection.set(range.from, range.to);
      editor.tiptap.commands.scrollIntoView();
      editor.focus();
    }
  };
  const label = (k: Tab): string =>
    k === "open"
      ? t.t("comment.tabOpen")
      : k === "resolved"
        ? t.t("comment.tabResolved")
        : t.t("comment.tabOrphaned");
  return (
    <aside
      className={["muharrir-comments", className].filter(Boolean).join(" ")}
      aria-label={landmark ?? t.t("comment.title")}
    >
      <h2 className="muharrir-comments__title">{t.t("comment.title")}</h2>
      <div role="tablist" className="muharrir-comments__tabs" aria-label={t.t("comment.title")}>
        {(["open", "resolved", "orphaned"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            id={`muharrir-ctab-${k}`}
            aria-selected={tab === k}
            aria-controls="muharrir-cpanel"
            tabIndex={tab === k ? 0 : -1}
            className="muharrir-comments__tab"
            onClick={() => setTab(k)}
            onKeyDown={(e) => {
              const order: Tab[] = ["open", "resolved", "orphaned"];
              const at = order.indexOf(k);
              const next = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              if (next === 0) return;
              // Arrow keys follow the reading direction, like the toolbar.
              const dir = editor.dir === "rtl" ? -next : next;
              const target = order[(at + dir + order.length) % order.length];
              if (target) {
                setTab(target);
                document.getElementById(`muharrir-ctab-${target}`)?.focus();
              }
            }}
          >
            {label(k)} <span className="muharrir-comments__count">{groups[k].length}</span>
          </button>
        ))}
      </div>
      <div
        ref={listRef}
        role="tabpanel"
        id="muharrir-cpanel"
        aria-labelledby={`muharrir-ctab-${tab}`}
        className="muharrir-comments__list"
      >
        {shown.length === 0 ? (
          <p className="muharrir-comments__empty">{t.t("comment.empty")}</p>
        ) : null}
        {shown.map((thread) => (
          <ThreadCard
            key={thread.id}
            editor={editor}
            thread={thread}
            orphaned={orphaned.has(thread.id)}
            active={active === thread.id}
            {...(users ? { users } : {})}
            onJump={jump}
          />
        ))}
      </div>
    </aside>
  );
}

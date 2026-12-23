import {
  emojiLabel,
  formatDateValue,
  parseDateText,
  searchEmoji,
  type TriggerInfo,
} from "@muharrir/core";
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { createPositionService } from "../geometry/position-service.ts";
import { useEditorState } from "../hooks/use-editor-state.ts";
import { Overlay } from "../ui/overlay.tsx";
import { dueHere, useDueRows } from "./due-items.ts";
import { type NoteLinkDirectory, noteItems, useNoteResults } from "./note-items.ts";

export type { NoteLinkDirectory, NoteLinkRef } from "./note-items.ts";

/** One result of a mention directory. */
export interface MentionRef {
  readonly id: string;
  readonly label: string;
  readonly href?: string;
}
/** Host adapter for `@` mentions (`UserDirectory` / `PageDirectory`, `docs/internals/api.md §6`): async, abortable, JSON-safe. */
export interface MentionDirectory {
  search(query: string, ctx: { readonly signal: AbortSignal }): Promise<readonly MentionRef[]>;
}
/** Directories behind the `@` menu, and the notes behind the `[[` picker. */
export interface MentionDirectories {
  readonly users?: MentionDirectory;
  readonly pages?: MentionDirectory;
  readonly notes?: NoteLinkDirectory;
}

interface Item {
  readonly id: string;
  readonly glyph: string;
  /** A drawn mark instead of a glyph: people, pages, notes, dates. */
  readonly drawn?: "note" | "new" | "due" | "date" | "person";
  /** The heading it stands under. */
  readonly group?: "dates" | "people" | "pages";
  readonly label: string;
  readonly hint?: string;
  readonly run: () => void;
}

const same = (a: TriggerInfo | null, b: TriggerInfo | null): boolean =>
  a === b ||
  (a !== null && b !== null && a.trigger === b.trigger && a.from === b.from && a.query === b.query);

/** Mention results for a query, debounced and abortable; stale answers never overwrite newer ones. */
function useDirectory(
  directories: MentionDirectories | undefined,
  query: string,
  active: boolean,
): { users: readonly MentionRef[]; pages: readonly MentionRef[] } {
  const [found, setFound] = useState<{
    users: readonly MentionRef[];
    pages: readonly MentionRef[];
  }>({ users: [], pages: [] });
  useEffect(() => {
    if (!active || !directories) {
      setFound({ users: [], pages: [] });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const ask = (d?: MentionDirectory): Promise<readonly MentionRef[]> =>
        d ? d.search(query, { signal: controller.signal }).catch(() => []) : Promise.resolve([]);
      void Promise.all([ask(directories.users), ask(directories.pages)]).then(([users, pages]) => {
        if (!controller.signal.aborted)
          setFound({ users: users.slice(0, 6), pages: pages.slice(0, 6) });
      });
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [directories, query, active]);
  return found;
}

/**
 * The `@` menu (people, pages, dates) and the `:` menu (emoji): one listbox, owned by the editor's trigger state
 * like the slash menu. Dates are previewed before commit and never guessed (EC-DAT-03).
 */
export function InlineMenu({
  directories,
}: {
  readonly directories?: MentionDirectories;
}): React.JSX.Element | null {
  const { editor, announce } = useEditorContext();
  const trigger = useEditorState(editor, (e) => e.trigger.current(), same);
  const raw = trigger?.query ?? "";
  const kind =
    trigger?.trigger === "@"
      ? "@"
      : trigger?.trigger === ":"
        ? ":"
        : trigger?.trigger === "[" && raw.startsWith("[") && !raw.includes("]")
          ? "[["
          : null;
  const query = kind === "[[" ? raw.slice(1) : raw;
  const open = kind !== null && (kind !== ":" || query.length > 0);
  const found = useDirectory(directories, query, open && kind === "@");
  const notes = useNoteResults(directories?.notes, query, open && kind === "[[");
  // On a checklist item the dates are due dates: a live preview of the words, then quick picks.
  const task = open && kind === "@" && dueHere(editor);
  const dues = useDueRows(editor, query, task);
  const lang = editor.locale;

  const consume = useCallback(
    (fn: () => void): void => {
      editor.trigger.consume();
      fn();
      editor.focus();
    },
    [editor],
  );

  const items = useMemo<readonly Item[]>(() => {
    if (!open) return [];
    if (kind === "[[")
      return noteItems(editor, directories?.notes, query, notes, consume).map((n) => ({
        ...n,
        glyph: "",
      }));
    if (kind === ":") {
      return searchEmoji(query, 8).map((x) => ({
        id: `emoji-${x.name}`,
        glyph: x.char,
        label: emojiLabel(x, editor.locale),
        run: () => consume(() => editor.commands.insertEmoji(x.name)),
      }));
    }
    const out: Item[] = (dues ?? []).map((row) => ({
      id: row.id,
      glyph: "",
      drawn: "due",
      label: row.label,
      hint: row.detail,
      run: () => consume(() => editor.commands.insertDue({ date: row.value, text: row.raw })),
    }));
    const now = new Date();
    const dates = task ? [] : query === "" ? ["today", "tomorrow"] : [query];
    for (const text of dates) {
      const c = parseDateText(text, now, lang);
      if (!c) continue;
      const shown = formatDateValue(c.value, c.hasTime, { locale: lang });
      if (shown)
        out.push({
          id: `date-${text}`,
          glyph: "",
          drawn: "date",
          group: "dates",
          // The two on offer go by name, with the day they stand for; typed words show the day they were read as.
          label:
            query === "" ? editor.t.t(text === "today" ? "date.today" : "date.tomorrow") : shown,
          hint: query === "" ? shown : text,
          run: () =>
            consume(() => editor.commands.insertDate({ value: c.value, hasTime: c.hasTime })),
        });
    }
    for (const [list, mentionKind] of [
      [found.users, "user"],
      [found.pages, "page"],
    ] as const)
      for (const r of list)
        out.push({
          id: `${mentionKind}-${r.id}`,
          glyph: "",
          drawn: mentionKind === "user" ? "person" : "note",
          group: mentionKind === "user" ? "people" : "pages",
          label: r.label,
          run: () =>
            consume(() =>
              editor.commands.insertMention({
                kind: mentionKind,
                targetId: r.id,
                label: r.label,
                href: r.href ?? null,
              }),
            ),
        });
    return out;
  }, [open, kind, query, found, notes, directories, editor, consume, lang, task, dues]);

  const [active, setActive] = useState(0);
  const [seen, setSeen] = useState(query);
  if (seen !== query) {
    setSeen(query);
    setActive(0);
  }
  const listId = useId();
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const activeRef = useRef(active);
  activeRef.current = active;
  const service = useMemo(
    () => createPositionService(() => (editor.isMounted ? editor.tiptap.view : null)),
    [editor],
  );
  const from = trigger?.from ?? -1;
  const anchor = useMemo(
    () => (open && from >= 0 && editor.isMounted ? service.anchorFor(from, from + 1) : null),
    [open, from, editor, service],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      // The trigger may have ended before this render caught up ("@tomorrow " became a chip): keys are the editor's.
      if (!editor.trigger.current()) return;
      const list = itemsRef.current;
      const swallow = (): void => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (e.key === "ArrowDown" && list.length > 0) {
        swallow();
        setActive((i) => (i + 1) % list.length);
      } else if (e.key === "ArrowUp" && list.length > 0) {
        swallow();
        setActive((i) => (i - 1 + list.length) % list.length);
      } else if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) {
        const item = list[activeRef.current];
        if (item) {
          swallow();
          item.run();
        } else editor.trigger.close(); // nothing matched: Enter is an ordinary Enter
      } else if (e.key === "Escape") {
        swallow();
        editor.trigger.close();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, editor]);

  useEffect(() => {
    if (open) announce(editor.t.t("slash.results", { count: items.length }));
  }, [open, items.length, editor, announce]);

  if (!open || items.length === 0) return null;
  return (
    <Overlay
      open
      anchor={anchor}
      className="muharrir-menu muharrir-slash"
      placement="bottom-start"
      beside
      onDismiss={() => editor.trigger.close()}
    >
      <div
        id={listId}
        role="listbox"
        // A list that scrolls must be reachable by itself (axe); a press on it leaves the focus in the text.
        tabIndex={0}
        onMouseDown={(e) => e.preventDefault()}
        aria-label={editor.t.t(
          kind === ":" ? "emoji.search" : kind === "[[" ? "noteLink.search" : "mention.search",
        )}
      >
        {items.map((item, i) => {
          const headed = item.group !== undefined && item.group !== items[i - 1]?.group;
          return (
            <Fragment key={item.id}>
              {headed && item.group ? (
                <div className="muharrir-menu-heading" role="presentation">
                  {editor.t.t(`mention.${item.group}`)}
                </div>
              ) : null}
              <div
                id={`${listId}-${item.id}`}
                role="option"
                aria-selected={i === active}
                tabIndex={-1}
                ref={(el) => {
                  if (i === active) el?.scrollIntoView?.({ block: "nearest" });
                }}
                className="muharrir-menu-item"
                data-highlighted={i === active}
                onMouseDown={(e) => e.preventDefault()}
                // Only a pointer that moves picks a row: a menu that opens under a resting pointer keeps its first row.
                onMouseMove={() => {
                  if (activeRef.current !== i) setActive(i);
                }}
                onClick={item.run}
                onKeyDown={undefined}
              >
                {item.drawn ? (
                  <span
                    aria-hidden="true"
                    className="muharrir-inline-note"
                    data-kind={item.drawn}
                  />
                ) : (
                  <span aria-hidden="true">{item.glyph}</span>
                )}
                {/* A name in another script reads its own way, at the same side as the others. */}
                <span className="muharrir-menu-label" dir="auto">
                  {item.label}
                </span>
                {/* Typed words and dates read in their own direction, never mirrored. */}
                {item.hint ? (
                  <span className="muharrir-menu-hint" dir="auto">
                    {item.hint}
                  </span>
                ) : null}
              </div>
            </Fragment>
          );
        })}
      </div>
    </Overlay>
  );
}

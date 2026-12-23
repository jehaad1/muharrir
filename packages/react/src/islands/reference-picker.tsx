import type { NestedDocumentStore, NestedDocumentSummary, Translator } from "@muharrir/core";
import { useEffect, useId, useRef, useState } from "react";

const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] } as const;
const LIMIT = 20;
const DEBOUNCE_MS = 150;

/** A fresh document id (the host's store may rewrite it; ids are opaque to the editor). */
function newId(): string {
  const c = globalThis.crypto;
  return typeof c?.randomUUID === "function"
    ? `doc_${c.randomUUID()}`
    : `doc_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

/** Props of {@link ReferencePicker}. */
export interface ReferencePickerProps {
  readonly store: NestedDocumentStore;
  readonly t: Translator;
  /** A document was chosen (or created). */
  readonly onPick: (doc: { readonly id: string; readonly title: string | null }) => void;
  /** `Esc` while a document is already chosen: keep it. Absent when there is nothing to go back to. */
  readonly onCancel?: (() => void) | undefined;
  /**
   * Focus the search box when it appears. Only for a picker the user asked for ("Change document", a just-inserted
   * block): one that mounts because it scrolled into view must never take the focus away from the page.
   */
  readonly autoFocus?: boolean;
}

type Row =
  | { readonly kind: "doc"; readonly doc: NestedDocumentSummary }
  | { readonly kind: "create"; readonly title: string };

/**
 * Chooses the document of a reference block: a search box over `store.list`, arrow keys / Enter to pick, and — when
 * the store can `save` — "Create “…”" for a title that does not exist yet. Combobox + listbox semantics; `Esc` cancels
 * a change without leaving the block.
 */
export function ReferencePicker({
  store,
  t,
  onPick,
  onCancel,
  autoFocus = false,
}: ReferencePickerProps): React.JSX.Element {
  const [search, setSearch] = useState("");
  const [docs, setDocs] = useState<readonly NestedDocumentSummary[] | null>(null);
  /** The search the current `docs` answer (a pending search must not offer "Create" from stale results). */
  const [answered, setAnswered] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState(false);
  const listId = useId();
  const input = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (autoFocus) input.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  useEffect(() => {
    const abort = new AbortController();
    const asked = search.trim();
    const timer = setTimeout(() => {
      void store.list?.({ search: asked, limit: LIMIT }, { signal: abort.signal }).then((r) => {
        if (abort.signal.aborted) return;
        setFailed(!r.ok);
        setDocs(r.ok ? r.value : []);
        setAnswered(asked);
        setActive(0);
      });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [store, search]);

  const title = search.trim();
  const exact = docs?.some((d) => (d.title ?? "").toLowerCase() === title.toLowerCase()) ?? false;
  const rows: readonly Row[] = [
    ...(docs ?? []).map((doc): Row => ({ kind: "doc", doc })),
    ...(title !== "" && answered === title && !exact ? [{ kind: "create", title } as const] : []),
  ];

  const choose = async (row: Row | undefined): Promise<void> => {
    if (!row || creating) return;
    if (row.kind === "doc") return onPick({ id: row.doc.id, title: row.doc.title });
    setCreating(true);
    const id = newId();
    const saved = await store.save(id, { doc: EMPTY_DOC as never, title: row.title });
    setCreating(false);
    if (saved.ok) onPick({ id, title: row.title });
    else setFailed(true);
  };

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (rows.length > 0)
        setActive((a) => (a + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      void choose(rows[active]);
    } else if (e.key === "Escape" && onCancel) {
      e.preventDefault();
      e.stopPropagation(); // cancels the change only; it must not also leave the block (docs/internals/behaviors.md Esc ladder)
      onCancel();
    }
  };

  const label = (row: Row): string =>
    row.kind === "create"
      ? t.t("nested.pick.create", { title: row.title })
      : (row.doc.title ?? t.t("nested.pick.untitled"));

  return (
    <div className="muharrir-island__picker">
      <input
        ref={input}
        type="text"
        className="muharrir-island__picker-input"
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={rows[active] ? `${listId}-${active}` : undefined}
        aria-label={t.t("nested.pick.search")}
        placeholder={t.t("nested.pick.label")}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={onKeyDown}
        dir="auto"
      />
      <div
        id={listId}
        role="listbox"
        aria-label={t.t("nested.pick.label")}
        className="muharrir-island__picker-list"
      >
        {rows.map((row, i) => (
          // biome-ignore lint/a11y/useFocusableInteractive lint/a11y/useKeyWithClickEvents: focus stays in the input (activedescendant); keys are handled there
          <div
            key={row.kind === "doc" ? row.doc.id : "create"}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            data-active={i === active ? "" : undefined}
            data-kind={row.kind}
            className="muharrir-island__picker-option"
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void choose(row)}
          >
            {label(row)}
          </div>
        ))}
        {rows.length === 0 && docs !== null ? (
          <div className="muharrir-island__picker-note" role="status">
            {failed ? t.t("nested.pick.failed") : t.t("nested.pick.empty")}
          </div>
        ) : null}
      </div>
    </div>
  );
}

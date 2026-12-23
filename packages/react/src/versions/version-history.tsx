import {
  type BlockDiff,
  type DocVersion,
  type DocVersionMeta,
  diffDocs,
  type MuharrirEditor,
  restoreVersion,
  saveVersion,
  type VersionStore,
} from "@muharrir/core";
import { useContext, useEffect, useMemo, useState } from "react";
import type { UserLookup } from "../comments/thread-card.tsx";
import { EditorContext } from "../context/editor-context.tsx";
import { Button } from "../ui/primitives.tsx";
import { DiffRow } from "./diff-view.tsx";

/** Props of {@link VersionHistory}. */
export interface VersionHistoryProps {
  /** Where versions live (Convex/REST adapter or `createMemoryVersionStore()`). */
  readonly store: VersionStore;
  /** Defaults to the surrounding `<Editor>` / `<EditorProvider>`. */
  readonly editor?: MuharrirEditor;
  /** Id recorded as the author of versions saved/restored from this panel. */
  readonly authorId?: string;
  readonly users?: UserLookup;
  readonly className?: string;
  readonly label?: string;
  /** Called after a restore (the host may want to flush its save queue). */
  readonly onRestored?: (version: DocVersion) => void;
}

/**
 * Version history: save a named version, browse snapshots, see **what changed since** each one (block diff with word
 * level text), restore one. A restore is a single undoable transaction and snapshots the current content first, so
 * it is never destructive (`restoreVersion`).
 * @example
 * ```tsx
 * import { createMemoryVersionStore } from "@muharrir/core";
 * import { VersionHistory } from "@muharrir/react";
 *
 * const store = createMemoryVersionStore();
 * export const History = () => <VersionHistory editor={editor} store={store} />;
 * ```
 */
export function VersionHistory({
  store,
  editor: given,
  authorId,
  users,
  className,
  label,
  onRestored,
}: VersionHistoryProps): React.JSX.Element {
  const ctx = useContext(EditorContext);
  const editor = given ?? ctx?.editor;
  if (!editor) throw new Error("VersionHistory needs an `editor` prop or an <EditorProvider>.");
  const t = editor.t;
  const [versions, setVersions] = useState<readonly DocVersionMeta[] | null>(null);
  const [selected, setSelected] = useState<DocVersion | null>(null);
  /** Diff of the selected version against the document at the moment it was picked (not recomputed per keystroke). */
  const [changes, setChanges] = useState<readonly BlockDiff[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const refresh = async (): Promise<void> => {
    try {
      setVersions(await store.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: reload when the store changes
  useEffect(() => {
    void refresh();
  }, [store]);

  const fmt = useMemo(
    () => new Intl.DateTimeFormat(editor.locale, { dateStyle: "medium", timeStyle: "short" }),
    [editor.locale],
  );
  const authorName = (id: string | null): string | null =>
    id === null ? null : (users?.(id)?.name ?? id);

  const labels = {
    added: t.t("version.added"),
    removed: t.t("version.removed"),
    changed: t.t("version.changed"),
    moved: t.t("version.moved"),
  } as const;

  const guarded = async (fn: () => Promise<void>): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      // Inside an <EditorProvider> the panel inherits its theme and direction; standalone it is its own root.
      className={[ctx ? undefined : "muharrir-root", "muharrir-versions", className]
        .filter(Boolean)
        .join(" ")}
      aria-label={label ?? t.t("version.title")}
    >
      <h2 className="muharrir-versions__title">{t.t("version.title")}</h2>
      <form
        className="muharrir-versions__save"
        onSubmit={(e) => {
          e.preventDefault();
          void guarded(async () => {
            const trimmed = name.trim();
            await saveVersion(editor, store, {
              ...(trimmed ? { label: trimmed } : {}),
              ...(authorId ? { authorId } : {}),
            });
            setName("");
            await refresh();
          });
        }}
      >
        <input
          className="muharrir-input"
          value={name}
          aria-label={t.t("version.name")}
          placeholder={t.t("version.name")}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" variant="primary" aria-disabled={busy}>
          {t.t("version.save")}
        </Button>
      </form>
      {error ? (
        <p className="muharrir-versions__error" role="alert">
          {error}
        </p>
      ) : null}
      {versions === null ? (
        <p className="muharrir-versions__empty">{t.t("version.loading")}</p>
      ) : versions.length === 0 ? (
        <p className="muharrir-versions__empty">{t.t("version.empty")}</p>
      ) : (
        <ul className="muharrir-versions__list" aria-label={t.t("version.title")}>
          {versions.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                className="muharrir-versions__item"
                aria-pressed={selected?.id === v.id}
                onClick={() =>
                  void guarded(async () => {
                    const version = await store.get(v.id);
                    setSelected(version);
                    setChanges(
                      version ? diffDocs(version.json, editor.getJSON({ compact: false })) : null,
                    );
                  })
                }
              >
                <span className="muharrir-versions__label">{v.label ?? t.t("version.auto")}</span>
                <span className="muharrir-versions__meta">
                  {fmt.format(v.createdAt)}
                  {authorName(v.authorId) ? ` · ${authorName(v.authorId)}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {selected && changes ? (
        <div className="muharrir-versions__detail">
          <h3 className="muharrir-versions__subtitle">{t.t("version.compare")}</h3>
          {changes.length === 0 ? (
            <p>{t.t("version.noChanges")}</p>
          ) : (
            <ul className="muharrir-diff" aria-label={t.t("version.compare")}>
              {changes.map((c, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a diff is a fixed snapshot, never reordered
                <DiffRow key={`${c.kind}:${c.id ?? i}:${i}`} change={c} labels={labels} />
              ))}
            </ul>
          )}
          <Button
            variant="primary"
            aria-disabled={busy || !editor.isEditable || changes.length === 0}
            onClick={() => {
              if (!editor.isEditable || changes.length === 0) return;
              void guarded(async () => {
                const restored = await restoreVersion(editor, store, selected.id, {
                  ...(authorId ? { authorId } : {}),
                  label: t.t("version.beforeRestore"),
                });
                if (!restored.ok) throw restored.error;
                setMessage(t.t("version.restored"));
                setSelected(null);
                setChanges(null);
                await refresh();
                onRestored?.(restored.value);
              });
            }}
          >
            {t.t("version.restore")}
          </Button>
        </div>
      ) : null}
      <p className="muharrir-sr-only" role="status" aria-live="polite">
        {message}
      </p>
    </section>
  );
}

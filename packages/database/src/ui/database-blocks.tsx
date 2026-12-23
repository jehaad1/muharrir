import type { DatabaseHost } from "@muharrir/core";
import { BlockErrorBoundary, useEditorContext } from "@muharrir/react";
import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { DatabaseAdapter } from "../adapter.ts";
import { ensureDatabaseMessages } from "../i18n/index.ts";
import { newView } from "../view/model.ts";
import type { DatabaseCapabilities } from "./capabilities.ts";
import type { UserLookup } from "./context.tsx";
import { DatabaseView } from "./database-view.tsx";

/** Props of {@link DatabaseBlocks}. */
export interface DatabaseBlocksProps {
  readonly adapter: DatabaseAdapter;
  /** Open a row page (host routing). */
  readonly onOpenRow?: (databaseId: string, rowId: string) => void;
  readonly users?: UserLookup;
  /** "Now" in epoch ms for every database (default: the real clock). */
  readonly now?: number;
  /** Switch direct-manipulation features off for every database block (all on by default). */
  readonly capabilities?: DatabaseCapabilities;
}

/**
 * Renders the views of every `database` block of the surrounding `<Editor>` and installs the creation provider, so the
 * slash items (`/database`, `/board`, …) work. Mount it once as a child of `<Editor>`. Implements the block protocol
 * (docs/internals/database.md §6): events inside the block never reach ProseMirror, `Esc` returns to a node selection of the block,
 * `Enter` on a selected block moves into it, views are created lazily with the block.
 */
export function DatabaseBlocks({
  adapter,
  onOpenRow,
  users,
  now,
  capabilities,
}: DatabaseBlocksProps): React.JSX.Element | null {
  const { editor } = useEditorContext();
  ensureDatabaseMessages(editor.t);
  const hosts = useSyncExternalStore(
    (cb) => editor.databases.subscribe(cb),
    () => editor.databases.list(),
    () => editor.databases.list(),
  );
  // Slash items need a way to make databases; without `createDatabase` they stay hidden.
  useEffect(() => {
    if (!adapter.createDatabase) return;
    const provider = {
      async create(init: { template?: "tasks" | "crm" | "blank"; view?: string }) {
        const create = adapter.createDatabase;
        if (!create) throw new Error("This adapter cannot create databases.");
        const databaseId = await create.call(adapter, {
          name: editor.t.t("database.untitled"),
          template: init.template ?? "tasks",
        });
        const schema = adapter.schema(databaseId).getSnapshot();
        if (typeof schema === "string") return { databaseId, viewId: null };
        const wanted = init.view ?? "table";
        let view = schema.views.find((v) => v.type === wanted);
        if (!view) {
          view = newView(
            `v${Date.now().toString(36)}`,
            editor.t.t(`database.type.${wanted}` as "database.type.table"),
            wanted as never,
            schema.fields,
          ); // as-ok: view kinds match
          await adapter.saveView(databaseId, view);
        }
        return { databaseId, viewId: view.id };
      },
    };
    editor.databases.provider = provider;
    return () => {
      if (editor.databases.provider === provider) editor.databases.provider = null;
    };
  }, [adapter, editor]);
  // `Enter` on a node-selected block moves into it (docs/internals/database.md §6), like islands.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-attach once a host exists (the view is mounted by then)
  useEffect(() => {
    if (!editor.isMounted) return;
    const dom = editor.tiptap.view.dom;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing)
        return;
      const host = editor.databases.list().find((h) => h.selected);
      if (!host?.editable || !host.onEnter) return;
      e.preventDefault();
      e.stopPropagation();
      host.onEnter();
    };
    dom.addEventListener("keydown", onKey, true);
    return () => dom.removeEventListener("keydown", onKey, true);
  }, [editor, hosts.length]);
  if (hosts.length === 0) return null;
  return (
    <>
      {hosts.map((host) =>
        createPortal(
          <BlockErrorBoundary key={host.id} editor={editor} data={() => host.attrs()}>
            <Block
              host={host}
              adapter={adapter}
              onOpenRow={onOpenRow}
              users={users}
              now={now}
              capabilities={capabilities}
            />
          </BlockErrorBoundary>,
          host.element,
        ),
      )}
    </>
  );
}

function Block({
  host,
  adapter,
  onOpenRow,
  users,
  now,
  capabilities,
}: {
  now: number | undefined;
  capabilities: DatabaseCapabilities | undefined;
  host: DatabaseHost;
  adapter: DatabaseAdapter;
  onOpenRow: DatabaseBlocksProps["onOpenRow"];
  users: UserLookup | undefined;
}): React.JSX.Element {
  const attrs = host.attrs();
  // Esc inside the block (not consumed by an editor / menu) returns to the page; Enter on a selected block enters it.
  useEffect(() => {
    const el = host.element;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        host.select();
      }
    };
    host.onEnter = () => {
      host.element.inert = false;
      el.querySelector<HTMLElement>("[tabindex='0'], button, input")?.focus();
    };
    el.addEventListener("keydown", onKey);
    return () => {
      el.removeEventListener("keydown", onKey);
      host.onEnter = null;
    };
  }, [host]);
  if (!attrs.databaseId)
    return (
      <div className="muharrir-db muharrir-db--unavailable">
        <DatabaseView adapter={adapter} databaseId="" onRemove={() => host.remove()} />
      </div>
    );
  return (
    <DatabaseView
      adapter={adapter}
      databaseId={attrs.databaseId}
      viewId={attrs.viewId}
      showTitle={attrs.showTitle}
      height={attrs.height}
      {...(users ? { users } : {})}
      {...(now !== undefined ? { now } : {})}
      {...(capabilities ? { capabilities } : {})}
      onViewChange={(id) => host.setAttrs({ viewId: id })}
      onRemove={() => host.remove()}
      {...(onOpenRow
        ? { onOpenRow: (rowId: string) => onOpenRow(attrs.databaseId as string, rowId) }
        : {})} // as-ok: checked above
    />
  );
}

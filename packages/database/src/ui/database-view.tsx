import { useEditorContext, useEditorState } from "@muharrir/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { DatabaseAdapter } from "../adapter.ts";
import { computeFormulas } from "../formula/index.ts";
import { ensureDatabaseMessages } from "../i18n/index.ts";
import type { View } from "../model.ts";
import { groupRows } from "../query.ts";
import { mergeComputed } from "../relations.ts";
import { createDatabaseHistory, type DatabaseHistory } from "../undo.ts";
import type { Computed } from "../values.ts";
import { applyViewEdit, isDirty } from "../view/edit.ts";
import { queryOf, type ViewOverlay, visibleFieldsOf } from "../view/model.ts";
import { ViewBoundary } from "./boundary.tsx";
import { type DatabaseCapabilities, resolveCapabilities } from "./capabilities.ts";
import { type DatabaseUI, DatabaseUIContext, type UserLookup } from "./context.tsx";
import { handleHistoryKey } from "./history-keys.ts";
import {
  type TitleCache,
  useMinuteClock,
  useRows,
  useSchemaState,
  useTitleCache,
} from "./hooks.ts";
import { TableView } from "./table/table-view.tsx";
import { DatabaseToolbar } from "./toolbar/toolbar.tsx";
import { VIEW_COMPONENTS } from "./view-registry.tsx";

/** Rows fetched per page (the table loads more as you scroll). */
const PAGE = 200;
/** Views that need every row at once (calendar, timeline, chart) fetch up to this many. */
const ALL = 5000;

/** Props of {@link DatabaseView}. */
export interface DatabaseViewProps {
  readonly adapter: DatabaseAdapter;
  readonly databaseId: string;
  /** Active view (controlled: the block stores it). `null` / unknown = the database's first view. */
  readonly viewId?: string | null;
  readonly onViewChange?: (viewId: string) => void;
  /** Open a row page (host routing). */
  readonly onOpenRow?: (rowId: string) => void;
  readonly users?: UserLookup;
  /** Show the database title above the views (default true). */
  readonly showTitle?: boolean | null;
  /** Fixed block height in px. */
  readonly height?: number | null;
  /** "Remove block" for the unavailable state. */
  readonly onRemove?: () => void;
  readonly className?: string;
  /** "Now" in epoch ms (relative filters, today marker); default: the real clock. Inject it for deterministic demos and tests. */
  readonly now?: number;
  /** Turn direct-manipulation features off (drag to reorder, "+" handles, drag to create). All on by default. */
  readonly capabilities?: DatabaseCapabilities;
}

/**
 * One database: toolbar (view tabs, search, filter, sort, group, fields) and the active view. Renders inside an
 * `<Editor>` / `<EditorProvider>` (it uses the editor's popovers, locale and live region). Viewer-private filters and
 * sorts are a draft until "Save to view"; layout settings are saved when the host lets this viewer edit views.
 */
export function DatabaseView(props: DatabaseViewProps): React.JSX.Element {
  const { editor, announce } = useEditorContext();
  const { adapter, databaseId } = props;
  ensureDatabaseMessages(editor.t);
  const state = useSchemaState(adapter, databaseId);
  const t = editor.t.t;
  if (state === "loading")
    return (
      <div className="muharrir-db" aria-busy="true">
        <div className="muharrir-db-skeleton" role="status">
          {t("database.loading")}
        </div>
      </div>
    );
  if (state === "notFound")
    return (
      <div className="muharrir-db muharrir-db--unavailable" role="alert">
        <p>{t("database.unavailable")}</p>
        {props.onRemove && editor.isEditable ? (
          <button type="button" className="muharrir-btn" onClick={props.onRemove}>
            {t("database.removeBlock")}
          </button>
        ) : null}
      </div>
    );
  return <Loaded {...props} schema={state} announce={announce} />;
}

function Loaded({
  schema,
  announce,
  ...props
}: DatabaseViewProps & {
  schema: import("../model.ts").DatabaseSchema;
  announce: (m: string) => void;
}): React.JSX.Element {
  const { editor } = useEditorContext();
  const { adapter, databaseId } = props;
  const t = editor.t.t;
  const editable = useEditorState(editor, (e) => e.isEditable, Object.is);
  const clock = useMinuteClock();
  const now = props.now ?? clock;
  const history = useMemo<DatabaseHistory>(
    () => createDatabaseHistory(adapter, databaseId),
    [adapter, databaseId],
  );
  const [activeId, setActiveId] = useState<string | null>(props.viewId ?? null);
  useEffect(() => setActiveId(props.viewId ?? null), [props.viewId]);
  const savedView: View = schema.views.find((v) => v.id === activeId) ?? (schema.views[0] as View); // as-ok: a database always has a view
  const [drafts, setDrafts] = useState<Readonly<Record<string, View>>>({});
  const working = drafts[savedView.id] ?? savedView;
  const [overlay, setOverlay] = useState<ViewOverlay>({});
  const [limit, setLimit] = useState(PAGE);
  const [pendingRow, setPendingRow] = useState<string | null>(null);
  const can = useCallback(
    (action: Parameters<DatabaseAdapter["can"]>[0]) => adapter.can(action, databaseId) && editable,
    [adapter, databaseId, editable],
  );
  const cap = useMemo(
    () => resolveCapabilities(props.capabilities, can),
    [props.capabilities, can],
  );
  const wantsAll =
    working.type === "calendar" || working.type === "timeline" || working.type === "chart";
  const groupSpec =
    working.type === "table" || working.type === "board" ? working.group : undefined;
  const query = useMemo(
    () => queryOf(working, overlay, wantsAll ? ALL : limit, groupSpec),
    [working, overlay, wantsAll, limit, groupSpec],
  );
  const { page, loading } = useRows(adapter, databaseId, query);
  const rows = page?.rows ?? [];
  const titles = useTitleCache(adapter);
  const computed = useMemo<Computed>(() => {
    // Rollups come from the adapter (they read other databases); formulas run here and may read them by name.
    const rollups: Computed = new Map(Object.entries(page?.computed ?? {}));
    return mergeComputed(
      rollups,
      computeFormulas(rows, schema.fields, { locale: editor.t.locale, now, base: rollups }),
    );
  }, [rows, page?.computed, schema.fields, editor.t.locale, now]);
  // `titles.version` changes when titles arrive: a new function then, so that whatever shows one reads it again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: version is the invalidation signal for titleOf
  const titleOf = useCallback<TitleCache["titleOf"]>(
    (id, row) => titles.titleOf(id, row),
    [titles.titleOf, titles.version],
  );
  const ctx = useMemo(
    () => ({ locale: editor.t.locale, now, computed, titleOf }),
    [editor.t.locale, now, computed, titleOf],
  );
  const groups = useMemo(
    () => (groupSpec ? groupRows(rows, schema.fields, groupSpec, ctx) : null),
    [groupSpec, rows, schema.fields, ctx],
  );
  const fieldMap = useMemo(() => new Map(schema.fields.map((f) => [f.id, f])), [schema.fields]);

  const editView = useCallback(
    (next: View): void => {
      const plan = applyViewEdit(savedView, working, next, can("editView"));
      setDrafts((d) => {
        const { [savedView.id]: _drop, ...rest } = d;
        return plan.draft ? { ...rest, [savedView.id]: plan.draft } : rest;
      });
      if (plan.persist) void adapter.saveView(databaseId, plan.persist);
    },
    [adapter, databaseId, savedView, working, can],
  );
  const selectView = useCallback(
    (id: string): void => {
      setActiveId(id);
      setOverlay({});
      setLimit(PAGE);
      props.onViewChange?.(id);
    },
    [props.onViewChange],
  ); // eslint-disable-line

  const ui: DatabaseUI = {
    editor,
    adapter,
    databaseId,
    schema,
    view: working,
    savedView,
    fields: schema.fields,
    fieldMap,
    ctx,
    titles,
    history,
    overlay,
    setOverlay,
    editView,
    can,
    t,
    dir: editor.dir,
    announce,
    onOpenRow: props.onOpenRow,
    users: props.users,
    selectView,
    pendingRow,
    setPendingRow,
    readOnly: !editable,
    cap,
  };
  const Active = VIEW_COMPONENTS[working.type] ?? TableView;
  const total = page?.totalCount ?? 0;
  const dirty = isDirty(savedView, working, can("editView"));
  const showTitle = props.showTitle !== false;
  return (
    <DatabaseUIContext.Provider value={ui}>
      <section
        onKeyDown={(e) => handleHistoryKey(e, ui)}
        className={["muharrir-db", props.className].filter(Boolean).join(" ")}
        aria-label={schema.name || t("database.untitled")}
        data-view={working.type}
        style={props.height ? { blockSize: props.height } : undefined}
      >
        {showTitle ? (
          <div className="muharrir-db__title">
            {schema.name || t("database.untitled")}
            {page ? (
              // The count is announced (and named) by the toolbar's status; here it is only the number.
              <span className="muharrir-db__count" aria-hidden="true">
                {new Intl.NumberFormat(ctx.locale).format(total)}
              </span>
            ) : null}
          </div>
        ) : null}
        <DatabaseToolbar
          dirty={dirty}
          onSave={() => {
            void adapter.saveView(databaseId, working);
            setDrafts((d) => {
              const { [savedView.id]: _x, ...rest } = d;
              return rest;
            });
          }}
          onReset={() =>
            setDrafts((d) => {
              const { [savedView.id]: _x, ...rest } = d;
              return rest;
            })
          }
          rows={rows}
          total={total}
          showTotal={!showTitle}
          visibleFields={visibleFieldsOf(working, schema.fields)}
          onNewRow={() =>
            void history.createRow({}).then((id) => {
              setPendingRow(id);
              announce(t("database.row.added"));
            })
          }
        />
        <ViewBoundary
          resetKey={savedView.id}
          message={t("database.error")}
          retryLabel={t("database.retry")}
        >
          {rows.length === 0 && !loading && working.type !== "board" ? (
            <div className="muharrir-db-empty" role="status">
              {overlay.search || (working.filter?.items.length ?? 0) > 0
                ? t("database.noMatches")
                : t("database.noRows")}
            </div>
          ) : (
            <Active
              rows={rows}
              groups={groups}
              total={total}
              hasMore={!wantsAll && page?.nextCursor !== null && page !== null}
              loadMore={() => setLimit((l) => l + PAGE)}
              loading={loading}
            />
          )}
        </ViewBoundary>
      </section>
    </DatabaseUIContext.Provider>
  );
}

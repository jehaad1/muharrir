import { Icon, IconButton, Menu, type MenuEntry } from "@muharrir/react";
import { useRef, useState } from "react";
import type { Field, View } from "../../model.ts";
import { countConditions, emptyGroup } from "../../view/filter-ui.ts";
import { newView } from "../../view/model.ts";
import { useDatabaseUI } from "../context.tsx";
import { FieldEditorDialog } from "../field-editor.tsx";
import { useSize } from "../hooks.ts";
import { downloadText, exportView, importCsv, pickCsv } from "../import-export.ts";
import { FilterPopover } from "./filter-popover.tsx";
import { FieldsPopover, GroupPopover, SortPopover } from "./popovers.tsx";
import { ViewTabs } from "./view-tabs.tsx";

type Open = "filter" | "sort" | "group" | "fields" | "more" | "field" | null;

/** Props of {@link DatabaseToolbar}. */
export interface DatabaseToolbarProps {
  readonly dirty: boolean;
  readonly onSave: () => void;
  readonly onReset: () => void;
  readonly rows: readonly import("../../model.ts").Row[];
  readonly total: number;
  /** Show the row count as text (the title carries it as a number when there is one; it is always announced). */
  readonly showTotal: boolean;
  readonly visibleFields: readonly Field[];
  readonly onNewRow: () => void;
}

/** Under this toolbar width the tools do not fit in one row: grouping and fields move into the "more" menu. */
const CRAMPED = 340;

/** View tabs, search, filter / sort / group / fields popovers, "Save to view", CSV import / export and "New". */
export function DatabaseToolbar({
  dirty,
  onSave,
  onReset,
  rows,
  total,
  showTotal,
  visibleFields,
  onNewRow,
}: DatabaseToolbarProps): React.JSX.Element {
  const ui = useDatabaseUI();
  const { t, view, overlay, setOverlay, editView, can, announce, dir } = ui;
  const [open, setOpen] = useState<Open>(null);
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  const { width } = useSize(bar);
  const cramped = width > 0 && width < CRAMPED;
  const groups = view.type === "table" || view.type === "board" || view.type === "timeline";
  const anchors = useRef<Record<string, HTMLElement | null>>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const filter = view.filter ?? emptyGroup();
  const conditions = countConditions(view.filter);
  const set =
    (key: string) =>
    (el: HTMLElement | null): void => {
      anchors.current[key] = el;
    };
  const close = (): void => setOpen(null);
  const apply = (next: View): void => editView(next);
  const doImport = async (): Promise<void> => {
    const doc = anchors.current["more"]?.ownerDocument ?? document;
    const file = await pickCsv(doc);
    if (!file) return;
    abort.current = new AbortController();
    const result = await importCsv(
      ui,
      await file.text(),
      (done, all) => setProgress({ done, total: all }),
      abort.current.signal,
    );
    setProgress(null);
    announce(
      t(result.truncated ? "database.importTruncated" : "database.imported", {
        count: result.imported,
      }),
    );
  };
  const moreItems: MenuEntry[] = [
    ...(cramped
      ? [
          ...(groups ? [{ id: "group", label: t("database.group") }] : []),
          { id: "fields", label: t("database.fields") },
          { kind: "separator", id: "sep" } as const,
        ]
      : []),
    { id: "export", label: t("database.exportCsv") },
    ...(can("createRow") && !ui.readOnly ? [{ id: "import", label: t("database.importCsv") }] : []),
  ];

  return (
    <div
      ref={setBar}
      className="muharrir-db-toolbar"
      role="toolbar"
      aria-label={ui.schema.name || t("database.untitled")}
      dir={dir}
    >
      <ViewTabs
        onAddView={(type) => {
          const id = `v${Date.now().toString(36)}`;
          void ui.adapter.saveView(
            ui.databaseId,
            newView(id, t(`database.type.${type}` as "database.type.table"), type, ui.fields),
          );
        }}
      />
      <div className="muharrir-db-toolbar__tools">
        <label className="muharrir-db-search">
          <Icon name="search" />
          <input
            type="search"
            className="muharrir-db-search__input"
            dir="auto"
            aria-label={t("database.search")}
            placeholder={t("database.searchPlaceholder")}
            value={overlay.search ?? ""}
            onChange={(e) => setOverlay({ ...overlay, search: e.target.value })}
          />
        </label>
        <button
          type="button"
          ref={set("filter")}
          className="muharrir-btn"
          data-variant="ghost"
          aria-haspopup="dialog"
          aria-expanded={open === "filter"}
          data-active={conditions > 0 ? "" : undefined}
          onClick={() => setOpen(open === "filter" ? null : "filter")}
        >
          <Icon name="filter" />
          <span className="muharrir-db-tool__label">{t("database.filter")}</span>
          {conditions > 0 ? <span className="muharrir-db-tool__count">{conditions}</span> : null}
        </button>
        <button
          type="button"
          ref={set("sort")}
          className="muharrir-btn"
          data-variant="ghost"
          aria-haspopup="dialog"
          aria-expanded={open === "sort"}
          data-active={(view.sort?.length ?? 0) > 0 ? "" : undefined}
          onClick={() => setOpen(open === "sort" ? null : "sort")}
        >
          <Icon name="sort" />
          <span className="muharrir-db-tool__label">{t("database.sort")}</span>
          {(view.sort?.length ?? 0) > 0 ? (
            <span className="muharrir-db-tool__count">{view.sort?.length}</span>
          ) : null}
        </button>
        {groups && !cramped ? (
          <button
            type="button"
            ref={set("group")}
            className="muharrir-btn"
            data-variant="ghost"
            aria-haspopup="dialog"
            aria-expanded={open === "group"}
            data-active={view.group ? "" : undefined}
            onClick={() => setOpen(open === "group" ? null : "group")}
          >
            <Icon name="rows" />
            <span className="muharrir-db-tool__label">{t("database.group")}</span>
          </button>
        ) : null}
        {cramped ? null : (
          <button
            type="button"
            ref={set("fields")}
            className="muharrir-btn"
            data-variant="ghost"
            aria-haspopup="dialog"
            aria-expanded={open === "fields"}
            onClick={() => setOpen(open === "fields" ? null : "fields")}
          >
            <Icon name="eye" />
            <span className="muharrir-db-tool__label">{t("database.fields")}</span>
          </button>
        )}
        <IconButton
          ref={set("more")}
          icon="more"
          label={t("database.more")}
          aria-haspopup="menu"
          aria-expanded={open === "more"}
          onClick={() => setOpen(open === "more" ? null : "more")}
        />
        {can("createRow") && !ui.readOnly ? (
          <button
            type="button"
            className="muharrir-btn muharrir-db-new"
            data-variant="primary"
            aria-label={t("database.newRowAria")}
            onClick={onNewRow}
          >
            {t("database.newRow")}
          </button>
        ) : null}
      </div>
      <div
        className="muharrir-db-toolbar__status"
        role="status"
        data-quiet={showTotal || dirty || progress ? undefined : ""}
      >
        <span className={showTotal ? undefined : "muharrir-sr-only"}>
          {t("database.rows", { count: total })}
        </span>
        {dirty ? (
          <span className="muharrir-db-dirty">
            {t("database.unsaved")}
            {can("editView") ? (
              <button type="button" className="muharrir-btn" onClick={onSave}>
                {t("database.saveView")}
              </button>
            ) : null}
            <button type="button" className="muharrir-btn" onClick={onReset}>
              {t("database.resetView")}
            </button>
          </span>
        ) : null}
        {progress ? (
          <span>
            {t("database.importProgress", progress)}{" "}
            <button type="button" className="muharrir-btn" onClick={() => abort.current?.abort()}>
              {t("database.cancel")}
            </button>
          </span>
        ) : null}
      </div>
      {open === "filter" ? (
        <FilterPopover
          anchor={anchors.current["filter"] ?? null}
          filter={filter}
          onChange={(f) => apply({ ...view, filter: f })}
          onClose={close}
        />
      ) : null}
      {open === "sort" ? (
        <SortPopover
          anchor={anchors.current["sort"] ?? null}
          sort={view.sort ?? []}
          onChange={(s) => apply({ ...view, sort: s })}
          onClose={close}
        />
      ) : null}
      {open === "group" ? (
        <GroupPopover
          anchor={anchors.current["group"] ?? anchors.current["more"] ?? null}
          group={view.group}
          onChange={(g) => {
            const { group: _g, ...rest } = view;
            apply(g ? { ...rest, group: g } : rest);
          }}
          onClose={close}
        />
      ) : null}
      {open === "fields" ? (
        <FieldsPopover
          anchor={anchors.current["fields"] ?? anchors.current["more"] ?? null}
          view={view}
          onChange={apply}
          onAdd={() => setOpen("field")}
          onClose={close}
        />
      ) : null}
      {open === "field" ? (
        <FieldEditorDialog
          fieldId="new"
          mode="edit"
          anchor={anchors.current["fields"] ?? anchors.current["more"] ?? null}
          onClose={close}
        />
      ) : null}
      {open === "more" ? (
        <Menu
          open
          anchor={anchors.current["more"] ?? null}
          dir={dir}
          label={t("database.more")}
          itemRole="menuitem"
          items={moreItems}
          onSelect={(id) => {
            setOpen(null);
            if (id === "group" || id === "fields") setOpen(id);
            else if (id === "export")
              downloadText(
                anchors.current["more"]?.ownerDocument ?? document,
                `${ui.schema.name || "database"}.csv`,
                exportView(ui, visibleFields, rows),
              );
            else void doImport();
          }}
          onDismiss={close}
        />
      ) : null}
    </div>
  );
}

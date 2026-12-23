import { Icon, IconButton, Menu } from "@muharrir/react";
import { useEffect, useMemo, useState } from "react";
import type { Field, Row } from "../model.ts";
import { groupRows, type RowGroup } from "../query.ts";
import { neighbourColumn, planBoardMove, reorderWithin } from "../view/board.ts";
import { isManualOrder, titleFieldOf, visibleFieldsOf } from "../view/model.ts";
import { useColumnReorder } from "./board-columns.ts";
import { type BoardDrop, useCardDrag } from "./board-dnd.ts";
import { Card, coverOf } from "./card.tsx";
import { Chip } from "./cell-view.tsx";
import { Choice } from "./choice.tsx";
import { useDatabaseUI } from "./context.tsx";
import { groupLabel } from "./group-label.ts";
import type { ViewProps } from "./view-props.ts";

const groupable = (type: string): boolean =>
  type === "select" || type === "multiSelect" || type === "checkbox";
const NONE = "\u0000";

/**
 * The board: one column per option of the group field, draggable cards (pointer, with Alt+Arrow keys and a "Move to…"
 * menu as non-drag alternatives), quick add, empty columns kept so cards can be dropped on them. Arrow keys move
 * focus between cards.
 */
export function BoardView({ rows, groups, hasMore, loadMore }: ViewProps): React.JSX.Element {
  const ui = useDatabaseUI();
  const { view, fields, t, ctx, history, can, announce, editView, dir, onOpenRow } = ui;
  const groupField = fields.find((f) => f.id === view.group?.field);
  const [board, setBoard] = useState<HTMLDivElement | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [moveMenu, setMoveMenu] = useState<{
    row: Row;
    from: string | null;
    anchor: HTMLElement;
  } | null>(null);
  const { pendingRow: pending, setPendingRow: setPending } = ui;
  const columns = useMemo<readonly RowGroup[]>(
    () => (groupField && view.group ? (groups ?? groupRows(rows, fields, view.group, ctx)) : []),
    [groupField, view.group, groups, rows, fields, ctx],
  );
  const title = titleFieldOf(fields);
  const shown = useMemo(
    () =>
      visibleFieldsOf(view, fields).filter((f) => f.id !== title?.id && f.id !== groupField?.id),
    [view, fields, title, groupField],
  );
  const coverField = fields.find((f) => f.id === view.config?.["coverField"]);
  const manual = isManualOrder(view);
  const editable = can("updateRow") && !ui.readOnly;
  const keyOf = (k: string | null): string => (k === null ? NONE : k);
  const ordered = columns.flatMap((c) => c.rows.map((r) => ({ row: r, key: c.key })));
  const firstId = focused ?? ordered[0]?.row.id ?? null;

  const move = async (row: Row, from: string | null, to: BoardDrop): Promise<void> => {
    if (!groupField) return;
    const plan = planBoardMove({
      row,
      field: groupField,
      from,
      to: to.column,
      index: to.index,
      columns,
      manual,
      ctx,
    });
    if (plan.noop) return;
    await history.batch(async () => {
      if (plan.patch) await history.updateRow(row, plan.patch);
      if (plan.at) await history.moveRow(row, plan.at, previousOf(columns, from, row.id));
    });
    announce(t("database.board.moved", { column: groupLabel(groupField, to.column, t) }));
  };
  const keys = columns.flatMap((c) => (c.key === null ? [] : [c.key]));
  /** Persist a new column order: the view's explicit group order lists the keys (the empty column always stays last). */
  const moveColumn = (key: string, to: number): void => {
    if (!view.group) return;
    const rest = keys.filter((k) => k !== key);
    const at = Math.max(0, Math.min(rest.length, to));
    const next = [...rest.slice(0, at), key, ...rest.slice(at)];
    if (next.join("\u0000") === keys.join("\u0000")) return;
    editView({ ...view, group: { ...view.group, order: next } });
    const label = groupField ? groupLabel(groupField, key, t) : key;
    announce(t("database.board.columnMoved", { name: label, n: to + 1 }));
  };
  const columnDrag = useColumnReorder({
    board,
    dir,
    enabled: ui.cap.reorderColumns && groupField?.type !== "checkbox",
    onMove: (key, to) => moveColumn(key, to),
  });
  const drag = useCardDrag({
    board,
    enabled: editable && ui.cap.reorderRows,
    onDrop: (id, from, to) => {
      const row = rows.find((r) => r.id === id);
      if (row) void move(row, from, to);
    },
  });

  const focusCard = (id: string): void => {
    setFocused(id);
    board?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)?.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>, row: Row, from: string | null): void => {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    const col = columns.findIndex((c) => c.key === from);
    const here = columns[col]?.rows.findIndex((r) => r.id === row.id) ?? 0;
    const rtl = dir === "rtl" ? -1 : 1;
    if (e.altKey && editable && groupField) {
      e.preventDefault();
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const next = neighbourColumn(
          columns,
          from,
          ((e.key === "ArrowRight" ? 1 : -1) * rtl) as 1 | -1,
        );
        if (next !== undefined)
          void move(row, from, {
            column: next,
            index: columns.find((c) => c.key === next)?.rows.length ?? 0,
          }).then(() => requestAnimationFrame(() => focusCard(row.id)));
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        const at = reorderWithin(columns[col]?.rows ?? [], row.id, e.key === "ArrowUp" ? -1 : 1);
        if (at)
          void history
            .moveRow(row, at, previousOf(columns, from, row.id))
            .then(() => requestAnimationFrame(() => focusCard(row.id)));
      }
      return;
    }
    const go = (c: number, i: number): void => {
      const target = columns[c]?.rows[Math.min(i, (columns[c]?.rows.length ?? 1) - 1)];
      if (target) {
        e.preventDefault();
        focusCard(target.id);
      }
    };
    if (e.key === "ArrowDown") go(col, here + 1);
    else if (e.key === "ArrowUp") go(col, here - 1);
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const step = (e.key === "ArrowRight" ? 1 : -1) * rtl;
      for (let c = col + step; c >= 0 && c < columns.length; c += step)
        if ((columns[c]?.rows.length ?? 0) > 0) {
          go(c, here);
          return;
        }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (onOpenRow) onOpenRow(row.id);
      else if (editable) setEditing(row.id);
    } else if (e.key === "F2" && editable) {
      e.preventDefault();
      setEditing(row.id);
    } else if (e.key === "Delete" && can("deleteRow")) {
      e.preventDefault();
      void history.deleteRows([row]).then(() => announce(t("database.row.deleted", { count: 1 })));
    } else if ((e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) && editable) {
      e.preventDefault();
      setMoveMenu({ row, from, anchor: e.currentTarget });
    }
  };
  const addCard = async (key: string | null): Promise<void> => {
    if (!groupField) return;
    const values =
      key === null
        ? {}
        : groupField.type === "multiSelect"
          ? { [groupField.id]: [key] }
          : groupField.type === "checkbox"
            ? { [groupField.id]: key === "true" }
            : { [groupField.id]: key };
    setPending(await history.createRow(values));
    announce(t("database.row.added"));
  };
  const addColumn = async (field: SelectField): Promise<void> => {
    const name = t("database.board.newColumnName");
    const option = { id: `o${Date.now().toString(36)}`, label: name, color: "gray" as const };
    await ui.adapter.updateSchema(ui.databaseId, [
      { op: "updateField", field: { ...field, options: [...field.options, option] } },
    ]);
    announce(t("database.board.columnAdded", { name }));
  };
  // A just-added card: focus it and start editing its title once it renders.
  useEffect(() => {
    if (pending && rows.some((r) => r.id === pending)) {
      setPending(null);
      setFocused(pending);
      setEditing(pending);
    }
  }, [pending, rows, setPending]);

  if (!groupField || !groupable(groupField.type))
    return (
      <div className="muharrir-db-empty">
        <p>{t("database.board.chooseField")}</p>
        {can("editView") ? (
          <Choice
            label={t("database.group.title")}
            value=""
            placeholder={t("database.group.title")}
            options={fields
              .filter((f) => groupable(f.type))
              .map((f) => ({ id: f.id, label: f.name }))}
            onChange={(field) => editView({ ...view, group: { field } })}
          />
        ) : null}
      </div>
    );

  return (
    <div
      ref={setBoard}
      className="muharrir-db-board"
      role="group"
      aria-label={ui.schema.name || t("database.untitled")}
      data-dragging={drag.dragging ? "" : undefined}
      data-reordering={columnDrag.reorder ? "" : undefined}
    >
      {columns.map((c) => {
        const k = keyOf(c.key);
        const open = !collapsed.has(k);
        const option =
          groupField.type === "select" || groupField.type === "multiSelect"
            ? groupField.options.find((o) => o.id === c.key)
            : undefined;
        const drop = drag.dragging?.drop?.column === c.key ? drag.dragging.drop.index : null;
        return (
          <section
            key={k}
            className="muharrir-db-column"
            data-column={k}
            aria-label={t("database.board.column", {
              name: groupLabel(groupField, c.key, t),
              count: c.rows.length,
            })}
            data-collapsed={open ? undefined : ""}
            data-column-dragging={columnDrag.reorder?.key === k ? "" : undefined}
            data-column-drop={
              columnDrag.reorder && columnDrag.reorder.key !== k
                ? dropSide(columns, columnDrag.reorder, k)
                : undefined
            }
          >
            <header className="muharrir-db-column__head">
              {columnDrag.reorder !== null || (ui.cap.reorderColumns && c.key !== null) ? (
                <button
                  type="button"
                  className="muharrir-db-column__grip"
                  disabled={c.key === null}
                  aria-label={`${t("database.board.dragColumn")}: ${groupLabel(groupField, c.key, t)}`}
                  title={t("database.board.dragColumn")}
                  onPointerDown={(e) => columnDrag.start(k, e)}
                  onKeyDown={(e) => {
                    if (!e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
                    e.preventDefault();
                    const step = (e.key === "ArrowRight" ? 1 : -1) * (dir === "rtl" ? -1 : 1);
                    const at = columns.findIndex((x) => x.key === c.key);
                    if (columns[at + step]) moveColumn(k, at + step);
                  }}
                >
                  <Icon name="grip" />
                </button>
              ) : null}
              <button
                type="button"
                className="muharrir-db-column__toggle"
                aria-expanded={open}
                aria-label={`${open ? t("database.group.collapse") : t("database.group.expand")}: ${groupLabel(groupField, c.key, t)}`}
                onClick={() =>
                  setCollapsed((s) => {
                    const n = new Set(s);
                    if (n.has(k)) n.delete(k);
                    else n.add(k);
                    return n;
                  })
                }
              >
                {c.key === null ? (
                  <span className="muharrir-db-muted">{groupLabel(groupField, c.key, t)}</span>
                ) : option ? (
                  <Chip option={option} label={option.label} />
                ) : (
                  <Chip label={groupLabel(groupField, c.key, t)} />
                )}
                <span className="muharrir-db-group__count">{c.rows.length}</span>
              </button>
              {can("createRow") && !ui.readOnly ? (
                <IconButton
                  icon="plus"
                  label={`${t("database.board.addCard")}: ${groupLabel(groupField, c.key, t)}`}
                  onClick={() => void addCard(c.key)}
                />
              ) : null}
            </header>
            {open ? (
              <div
                className="muharrir-db-column__cards"
                role="list"
                aria-label={groupLabel(groupField, c.key, t)}
              >
                {c.rows.map((row, i) => (
                  <div
                    key={row.id}
                    role="listitem"
                    className="muharrir-db-slot"
                    data-dragging={drag.dragging?.rowId === row.id ? "" : undefined}
                  >
                    {drop === i ? (
                      <div className="muharrir-db-drop muharrir-db-drop--card" aria-hidden="true" />
                    ) : null}
                    <Card
                      row={row}
                      title={title}
                      fields={shown}
                      cover={coverField ? coverOf(row, coverField) : null}
                      focused={firstId === row.id}
                      draggable={editable}
                      editingTitle={editing === row.id}
                      onFocusCard={() => setFocused(row.id)}
                      onEditTitle={(on) => setEditing(on ? row.id : null)}
                      onPointerDown={(e) => drag.start(row.id, c.key, e)}
                      onKeyDown={(e) => onKeyDown(e, row, c.key)}
                      onOpen={onOpenRow && !drag.wasDragged() ? () => onOpenRow(row.id) : undefined}
                      menu={
                        editable ? (
                          <button
                            type="button"
                            className="muharrir-db-card__more"
                            tabIndex={-1}
                            aria-label={t("database.board.moveTo")}
                            data-grip=""
                            onClick={(e) => {
                              e.stopPropagation();
                              setMoveMenu({ row, from: c.key, anchor: e.currentTarget });
                            }}
                          >
                            <Icon name="more" />
                          </button>
                        ) : null
                      }
                    />
                  </div>
                ))}
                {drop !== null && drop >= c.rows.length ? (
                  <div className="muharrir-db-drop muharrir-db-drop--card" aria-hidden="true" />
                ) : null}
              </div>
            ) : null}
          </section>
        );
      })}
      {ui.cap.addColumns && (groupField.type === "select" || groupField.type === "multiSelect") ? (
        <button
          type="button"
          className="muharrir-btn muharrir-db-addcolumn"
          data-variant="ghost"
          onClick={() => void addColumn(groupField)}
        >
          <Icon name="plus" /> {t("database.board.addColumn")}
        </button>
      ) : null}
      {hasMore ? (
        <button type="button" className="muharrir-btn" onClick={loadMore}>
          {t("database.loadMore")}
        </button>
      ) : null}
      {moveMenu ? (
        <Menu
          open
          anchor={moveMenu.anchor}
          dir={dir}
          label={t("database.board.moveTo")}
          itemRole="menuitem"
          items={columns.map((c) => ({
            id: keyOf(c.key),
            label: groupLabel(groupField, c.key, t),
            checked: c.key === moveMenu.from,
          }))}
          onSelect={(to) => {
            const m = moveMenu;
            setMoveMenu(null);
            void move(m.row, m.from, {
              column: to === NONE ? null : to,
              index: columns.find((c) => keyOf(c.key) === to)?.rows.length ?? 0,
            });
          }}
          onDismiss={() => setMoveMenu(null)}
        />
      ) : null}
    </div>
  );
}

/** The neighbor a row had in its column before a move (for the undo entry). */
function previousOf(
  columns: readonly RowGroup[],
  from: string | null,
  id: string,
): { before?: string; after?: string } {
  const list = columns.find((c) => c.key === from)?.rows ?? [];
  const i = list.findIndex((r) => r.id === id);
  const next = list[i + 1];
  const prev = list[i - 1];
  return next ? { before: next.id } : prev ? { after: prev.id } : {};
}

type SelectField = Extract<Field, { type: "select" | "multiSelect" }>;

/** Which side of column `k` the dragged column would land on (drives the drop line). */
function dropSide(
  columns: readonly RowGroup[],
  drag: { readonly key: string; readonly to: number },
  k: string,
): "before" | "after" | undefined {
  const others = columns.filter((c) => (c.key === null ? "\u0000" : c.key) !== drag.key);
  const at = others.findIndex((c) => (c.key === null ? "\u0000" : c.key) === k);
  if (at === drag.to) return "before";
  if (at === drag.to - 1 && at === others.length - 1) return "after";
  return undefined;
}

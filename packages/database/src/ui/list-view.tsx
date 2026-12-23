import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Row } from "../model.ts";
import { cellOf, cellText } from "../values.ts";
import { reorderWithin } from "../view/board.ts";
import { isManualOrder, titleFieldOf, visibleFieldsOf } from "../view/model.ts";
import { planRowMove } from "../view/row-move.ts";
import { scrollTopFor, windowRange } from "../view/window.ts";
import { useDatabaseUI } from "./context.tsx";
import { useCoarsePointer, useSize } from "./hooks.ts";
import { PropView } from "./prop-view.tsx";
import { useRowStructure } from "./row-structure.ts";
import { AddRowHandle } from "./table/add-handles.tsx";
import { useReorderDrag } from "./use-reorder-drag.ts";
import type { ViewProps } from "./view-props.ts";

/** Row heights: one line; one line for a finger; and two lines (title over properties) where a row is narrow. */
const LINE = { fine: 40, coarse: 44, narrow: 64 } as const;
/** Under this width the properties move below the title instead of squeezing it. */
const NARROW = 560;

/**
 * The list view: compact rows (title + chosen properties, on a second line where the block is narrow), windowed. One tab stop with Arrow / Home / End
 * navigation; Enter opens the row (or edits the title when the host gave no `onOpenRow`), F2 edits, Delete removes,
 * Alt+Up / Alt+Down reorder when the order is manual.
 */
export function ListView({
  rows,
  total,
  hasMore,
  loadMore,
  loading,
}: ViewProps): React.JSX.Element {
  const ui = useDatabaseUI();
  const { view, fields, t, ctx, history, can, announce, onOpenRow } = ui;
  const title = titleFieldOf(fields);
  const props = useMemo(
    () => visibleFieldsOf(view, fields).filter((f) => f.id !== title?.id),
    [view, fields, title],
  );
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const size = useSize(scroller);
  const coarse = useCoarsePointer();
  const narrow = size.width > 0 && size.width < NARROW && props.length > 0;
  const ROW = narrow ? LINE.narrow : coarse ? LINE.coarse : LINE.fine;
  const [active, setActive] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const focusNext = useRef(false);
  const { pendingRow: pending, setPendingRow: setPending } = ui;
  const editable = can("updateRow") && !ui.readOnly;
  const range = windowRange({ scrollTop, viewport: size.height, rowSize: ROW, count: rows.length });
  const manual = isManualOrder(view);
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const structure = useRowStructure(ui, rows, true, setPending);
  const reorder = useReorderDrag({
    body,
    scroller,
    dir: ui.dir,
    enabled: editable && manual && ui.cap.reorderRows,
    gapAt: ({ y }) => Math.max(0, Math.min(rows.length, Math.round(y / ROW))),
    onDrop: (from, gap) => {
      const row = rows[from];
      const plan = planRowMove(rows, from, gap);
      if (row && plan.at)
        void history
          .moveRow(row, plan.at, plan.previous)
          .then(() => announce(t("database.row.moved")));
    },
  });

  useEffect(() => {
    if (hasMore && !loading && range.end >= rows.length - 20) loadMore();
  }, [hasMore, loading, range.end, rows.length, loadMore]);
  useEffect(() => {
    if (!focusNext.current) return;
    const el = scroller?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (el) {
      el.focus({ preventScroll: true });
      focusNext.current = false;
    }
  });
  useEffect(() => {
    const at = pending ? rows.findIndex((r) => r.id === pending) : -1;
    const row = rows[at];
    if (pending && row && title && editable) {
      setPending(null);
      setActive(at);
      setDraft(cellText(title, cellOf(row, title, ctx), ctx));
      setEditing(row.id);
    }
  }, [pending, rows, title, editable, ctx, setPending]);

  const beginEdit = (row: Row): void => {
    if (!title || !editable) return;
    setDraft(cellText(title, cellOf(row, title, ctx), ctx));
    setEditing(row.id);
  };
  const commit = (row: Row): void => {
    setEditing(null);
    focusNext.current = true;
    if (title && draft !== cellText(title, cellOf(row, title, ctx), ctx))
      void history.updateRow(row, { [title.id]: draft === "" ? null : draft });
  };
  const goto = useCallback(
    (i: number): void => {
      const next = Math.max(0, Math.min(rows.length - 1, i));
      focusNext.current = true;
      setActive(next);
      if (scroller)
        scroller.scrollTop = scrollTopFor(next, {
          scrollTop: scroller.scrollTop,
          viewport: size.height,
          rowSize: ROW,
        });
    },
    [rows.length, scroller, size.height, ROW],
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>, row: Row, i: number): void => {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    if (e.altKey && manual && editable && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const step = e.key === "ArrowUp" ? -1 : 1;
      const at = reorderWithin(rows, row.id, step);
      const prev = rows[i + 1]
        ? { before: (rows[i + 1] as Row).id }
        : rows[i - 1]
          ? { after: (rows[i - 1] as Row).id }
          : {}; // as-ok: guarded
      if (at)
        void history.moveRow(row, at, prev).then(() => {
          announce(t("database.row.moved"));
          goto(i + step);
        });
      return;
    }
    if (e.key === "ArrowDown") goto(i + 1);
    else if (e.key === "ArrowUp") goto(i - 1);
    else if (e.key === "Home") goto(0);
    else if (e.key === "End") goto(rows.length - 1);
    else if (e.key === "PageDown") goto(i + 8);
    else if (e.key === "PageUp") goto(i - 8);
    else if (e.key === "Enter") onOpenRow ? onOpenRow(row.id) : beginEdit(row);
    else if (e.key === "F2") beginEdit(row);
    else if (e.key === "Delete" && can("deleteRow"))
      void history.deleteRows([row]).then(() => announce(t("database.row.deleted", { count: 1 })));
    else return;
    e.preventDefault();
  };

  return (
    <div
      className="muharrir-db-list"
      role="list"
      aria-label={ui.schema.name || t("database.untitled")}
    >
      <div
        ref={setScroller}
        className="muharrir-db-scroll"
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        <div ref={setBody} className="muharrir-db-body" style={{ blockSize: range.total }}>
          {rows.slice(range.start, range.end).map((row, k) => {
            const i = range.start + k;
            return (
              <div
                key={row.id}
                role="listitem"
                aria-posinset={i + 1}
                aria-setsize={total}
                tabIndex={active === i ? 0 : -1}
                data-index={i}
                className="muharrir-db-list__row"
                data-narrow={narrow ? "" : undefined}
                style={{ insetBlockStart: i * ROW, blockSize: ROW }}
                onFocus={() => setActive(i)}
                onKeyDown={(e) => onKeyDown(e, row, i)}
                onDoubleClick={() => beginEdit(row)}
                onPointerDown={(e) => reorder.start(i, e)}
                onClick={() => {
                  if (!reorder.wasDragged()) onOpenRow?.(row.id);
                }}
              >
                {editing === row.id ? (
                  <input
                    className="muharrir-db-cell-input"
                    // biome-ignore lint/a11y/noAutofocus: editing was explicitly started by the user
                    autoFocus
                    dir="auto"
                    value={draft}
                    aria-label={title?.name ?? ""}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => commit(row)}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter") commit(row);
                      else if (e.key === "Escape") {
                        setEditing(null);
                        focusNext.current = true;
                      }
                    }}
                  />
                ) : (
                  <span className="muharrir-db-list__title" dir="auto">
                    {title
                      ? cellText(title, cellOf(row, title, ctx), ctx) || (
                          <span className="muharrir-db-muted">{t("database.board.cardTitle")}</span>
                        )
                      : ""}
                  </span>
                )}
                <span className="muharrir-db-list__props">
                  {props.map((f) => (
                    <PropView key={f.id} row={row} field={f} className="muharrir-db-list__prop" />
                  ))}
                </span>
              </div>
            );
          })}
          {reorder.drag && reorder.drag.gap !== reorder.drag.from ? (
            <div
              className="muharrir-db-drop"
              aria-hidden="true"
              style={{ insetBlockStart: reorder.drag.gap * ROW }}
            />
          ) : null}
        </div>
      </div>
      {ui.cap.addRows ? (
        <AddRowHandle
          rowHeight={ROW}
          trailingEmpty={structure.trailingEmpty}
          onAdd={structure.addRows}
          onTrim={structure.trimRows}
        />
      ) : null}
    </div>
  );
}

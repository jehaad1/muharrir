import { useEffect, useMemo, useRef, useState } from "react";
import { configString, isManualOrder, titleFieldOf, visibleFieldsOf } from "../view/model.ts";
import { planRowMove } from "../view/row-move.ts";
import { windowRange } from "../view/window.ts";
import { Card, coverOf } from "./card.tsx";
import { useDatabaseUI } from "./context.tsx";
import { useSize } from "./hooks.ts";
import { useRowStructure } from "./row-structure.ts";
import { AddRowHandle } from "./table/add-handles.tsx";
import { useReorderDrag } from "./use-reorder-drag.ts";
import type { ViewProps } from "./view-props.ts";

/**
 * Card sizes (px): the least width (cards share the rest of the line), and the fixed height of a card row, without and
 * with a cover, so windowing never measures.
 */
const SIZES = {
  s: { w: 180, h: 132, cover: 188 },
  m: { w: 230, h: 148, cover: 264 },
  l: { w: 340, h: 172, cover: 352 },
} as const;
const GAP = 16;

/**
 * The gallery: a responsive card grid (cover from a files / URL field), windowed by card rows. Arrow keys move between
 * cards in two dimensions (reading-direction aware); Enter opens the row or edits its title.
 */
export function GalleryView({ rows, hasMore, loadMore, loading }: ViewProps): React.JSX.Element {
  const ui = useDatabaseUI();
  const { view, fields, t, dir, can, history, announce, onOpenRow } = ui;
  const sizeKey = (["s", "m", "l"] as const).find((k) => k === configString(view, "size")) ?? "m";
  const title = titleFieldOf(fields);
  const coverField = fields.find((f) => f.id === configString(view, "coverField"));
  const cardH = coverField ? SIZES[sizeKey].cover : SIZES[sizeKey].h;
  const fit = configString(view, "fit") === "contain" ? "contain" : "cover";
  const shown = useMemo(
    () => visibleFieldsOf(view, fields).filter((f) => f.id !== title?.id),
    [view, fields, title],
  );
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const box = useSize(scroller);
  const inner = Math.max(0, box.width - 2 * GAP);
  const cols = Math.max(1, Math.floor((inner + GAP) / (SIZES[sizeKey].w + GAP)));
  const cardW = (inner - (cols - 1) * GAP) / cols;
  const lines = Math.ceil(rows.length / cols);
  const rowSize = cardH + GAP;
  const range = windowRange({
    scrollTop,
    viewport: box.height,
    rowSize,
    count: lines,
    overscan: 2,
  });
  const [focused, setFocused] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const focusNext = useRef(false);
  const { pendingRow, setPendingRow } = ui;
  const editable = can("updateRow") && !ui.readOnly;
  const manual = isManualOrder(view);
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const structure = useRowStructure(ui, rows, true, setPendingRow);
  const reorder = useReorderDrag({
    body,
    scroller,
    dir,
    enabled: editable && manual && ui.cap.reorderRows,
    // A grid of cards: the gap is before the card under the pointer's first half, after it for the second. A single
    // column (a phone) is a list: its halves are above and below.
    gapAt: ({ x, y }) => {
      if (cols === 1)
        return Math.max(0, Math.min(rows.length, Math.round((y - GAP / 2) / rowSize)));
      const line = Math.max(0, Math.floor((y - GAP) / rowSize));
      const col = Math.max(0, Math.min(cols - 1, Math.floor((x - GAP) / (cardW + GAP))));
      const right = x - GAP - col * (cardW + GAP) > cardW / 2 ? 1 : 0;
      return Math.max(0, Math.min(rows.length, line * cols + col + right));
    },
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
    if (hasMore && !loading && range.end >= lines - 2) loadMore();
  }, [hasMore, loading, range.end, lines, loadMore]);
  useEffect(() => {
    if (!focusNext.current) return;
    const el = scroller?.querySelector<HTMLElement>(`[data-index="${focused}"]`);
    if (el) {
      el.focus({ preventScroll: true });
      focusNext.current = false;
    }
  });
  useEffect(() => {
    const at = pendingRow ? rows.findIndex((r) => r.id === pendingRow) : -1;
    if (pendingRow && at >= 0) {
      setPendingRow(null);
      setEditing(pendingRow);
      setFocused(at);
    }
  }, [pendingRow, rows, setPendingRow]);
  const goto = (i: number): void => {
    const next = Math.max(0, Math.min(rows.length - 1, i));
    focusNext.current = true;
    setFocused(next);
    if (scroller) {
      const top = Math.floor(next / cols) * rowSize;
      if (top < scroller.scrollTop) scroller.scrollTop = top;
      else if (top + rowSize + GAP > scroller.scrollTop + box.height)
        scroller.scrollTop = top + rowSize + GAP - box.height;
    }
  };

  return (
    <div
      className="muharrir-db-gallery"
      role="list"
      aria-label={ui.schema.name || t("database.untitled")}
    >
      <div
        ref={setScroller}
        className="muharrir-db-scroll"
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        <div ref={setBody} className="muharrir-db-body" style={{ blockSize: range.total + GAP }}>
          {Array.from({ length: range.end - range.start }, (_, k) => range.start + k).map(
            (line) => (
              <div
                key={line}
                role="presentation"
                className="muharrir-db-gallery__line"
                style={{
                  insetBlockStart: GAP + line * rowSize,
                  blockSize: cardH,
                  gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                  gap: GAP,
                  paddingInline: GAP,
                }}
              >
                {rows.slice(line * cols, line * cols + cols).map((row, c) => {
                  const i = line * cols + c;
                  return (
                    <Card
                      key={row.id}
                      row={row}
                      title={title}
                      fields={shown}
                      cover={coverOf(row, coverField)}
                      fit={fit}
                      focused={focused === i}
                      draggable={editable && manual && ui.cap.reorderRows}
                      onPointerDown={(e) => reorder.start(i, e)}
                      asListItem
                      editingTitle={editing === row.id}
                      onFocusCard={() => setFocused(i)}
                      onEditTitle={(on) => setEditing(on ? row.id : null)}
                      onOpen={
                        onOpenRow && !reorder.wasDragged() ? () => onOpenRow(row.id) : undefined
                      }
                      onKeyDown={(e) => {
                        if ((e.target as HTMLElement).tagName === "INPUT") return;
                        const fwd = dir === "rtl" ? -1 : 1;
                        if (e.key === "ArrowRight") goto(i + fwd);
                        else if (e.key === "ArrowLeft") goto(i - fwd);
                        else if (e.key === "ArrowDown") goto(i + cols);
                        else if (e.key === "ArrowUp") goto(i - cols);
                        else if (e.key === "Home") goto(0);
                        else if (e.key === "End") goto(rows.length - 1);
                        else if (e.key === "Enter")
                          onOpenRow ? onOpenRow(row.id) : editable && setEditing(row.id);
                        else if (e.key === "F2" && editable) setEditing(row.id);
                        else if (e.key === "Delete" && can("deleteRow"))
                          void history
                            .deleteRows([row])
                            .then(() => announce(t("database.row.deleted", { count: 1 })));
                        else return;
                        e.preventDefault();
                      }}
                    />
                  );
                })}
              </div>
            ),
          )}
          {reorder.drag && reorder.drag.gap !== reorder.drag.from ? (
            <div
              className="muharrir-db-drop muharrir-db-drop--v"
              aria-hidden="true"
              style={gapBar(reorder.drag.gap, rows.length, cols, cardW, rowSize, cardH)}
            />
          ) : null}
        </div>
      </div>
      {ui.cap.addRows ? (
        <AddRowHandle
          rowHeight={rowSize}
          trailingEmpty={structure.trailingEmpty}
          onAdd={structure.addRows}
          onTrim={structure.trimRows}
        />
      ) : null}
    </div>
  );
}

/** Position of the vertical drop bar for a gap: before the card at that index, or after the last card of a full line. */
function gapBar(
  gap: number,
  count: number,
  cols: number,
  cardW: number,
  rowSize: number,
  cardH: number,
): React.CSSProperties {
  if (cols === 1)
    return {
      insetBlockStart: GAP / 2 + gap * rowSize - 1,
      insetInlineStart: GAP,
      inlineSize: cardW,
      blockSize: 2,
    };
  const atEnd = gap === count && gap > 0 && gap % cols === 0;
  const line = Math.floor((atEnd ? gap - 1 : gap) / cols);
  const col = atEnd ? cols : gap % cols;
  return {
    insetBlockStart: GAP + line * rowSize,
    insetInlineStart: GAP + col * (cardW + GAP) - GAP / 2,
    blockSize: cardH,
  };
}

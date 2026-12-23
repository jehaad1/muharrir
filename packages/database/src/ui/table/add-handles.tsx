import { Icon, useEdgeDrag } from "@muharrir/react";
import { useCallback } from "react";
import type { SchemaOp } from "../../model.ts";
import { COLUMN } from "../../view/model.ts";
import { useDatabaseUI } from "../context.tsx";
import { blankField } from "../field-editor.tsx";
import { useCoarsePointer } from "../hooks.ts";
import { gridSizes } from "./layout.ts";

/**
 * The "+" after the last column header: click adds one text field, dragging outward adds several (live ghost), all in
 * one schema update. Dragging back does nothing: removing a field destroys data, so that stays a deliberate menu action.
 */
export function AddFieldHandle({ fieldCount }: { readonly fieldCount: number }): React.JSX.Element {
  const { t, dir, adapter, databaseId, announce } = useDatabaseUI();
  const commit = useCallback(
    (_axis: "row" | "column", count: number) => {
      if (count < 1) return;
      const stamp = Date.now().toString(36);
      const ops: SchemaOp[] = Array.from({ length: count }, (_, k) => ({
        op: "addField",
        field: blankField(
          `f${stamp}${k}`,
          t("database.field.defaultName", { n: fieldCount + k + 1 }),
          "text",
        ),
      }));
      void adapter.updateSchema(databaseId, ops).then(() => {
        announce(t("database.field.addedMany", { count }));
      });
    },
    [adapter, databaseId, announce, fieldCount, t],
  );
  const edge = useEdgeDrag({
    unit: () => COLUMN.default,
    size: () => 1,
    rtl: dir === "rtl",
    onCommit: commit,
  });
  const coarse = useCoarsePointer();
  const ghost = edge.drag && edge.drag.count > 0 ? edge.drag.count : 0;
  return (
    <>
      <div role="columnheader" className="muharrir-db-th-add-cell">
        <button
          type="button"
          tabIndex={-1}
          className="muharrir-db-th-add"
          aria-label={t("database.field.addHandle")}
          title={t("database.field.addHandle")}
          onPointerDown={(e) => edge.start("column", e)}
          onClick={(e) => {
            if (e.detail === 0) commit("column", 1); // keyboard / assistive activation
          }}
        >
          <Icon name="plus" />
        </button>
      </div>
      {ghost > 0 ? (
        <div
          className="muharrir-db-ghost muharrir-db-ghost--col"
          aria-hidden="true"
          style={{ inlineSize: ghost * COLUMN.default, blockSize: gridSizes(coarse).header }}
        />
      ) : null}
    </>
  );
}

/** Props of {@link AddRowHandle}. */
export interface AddRowHandleProps {
  readonly rowHeight: number;
  /** Rows at the end that are completely empty (a drag back removes up to that many). */
  readonly trailingEmpty: number;
  readonly onAdd: (count: number) => void;
  readonly onTrim: (count: number) => void;
}

/**
 * The bar under the rows: click adds one row, dragging down adds several (live ghost), dragging back up removes the
 * EMPTY rows at the end (never a row with content). One drag is one history step.
 */
export function AddRowHandle({
  rowHeight,
  trailingEmpty,
  onAdd,
  onTrim,
}: AddRowHandleProps): React.JSX.Element {
  const { t, dir } = useDatabaseUI();
  const commit = useCallback(
    (_axis: "row" | "column", count: number) => (count > 0 ? onAdd(count) : onTrim(-count)),
    [onAdd, onTrim],
  );
  const edge = useEdgeDrag({
    unit: () => rowHeight,
    size: () => trailingEmpty + 1,
    rtl: dir === "rtl",
    onCommit: commit,
  });
  const ghost = edge.drag && edge.drag.count > 0 ? edge.drag.count : 0;
  return (
    <>
      <button
        type="button"
        className="muharrir-db-addrow"
        data-dragging={edge.drag ? "" : undefined}
        title={t("database.row.addHandle")}
        onPointerDown={(e) => edge.start("row", e)}
        onClick={(e) => {
          if (e.detail === 0) onAdd(1);
        }}
      >
        <Icon name="plus" /> {t("database.newRow")}
      </button>
      {ghost > 0 ? (
        <div
          className="muharrir-db-ghost"
          aria-hidden="true"
          style={{ blockSize: ghost * rowHeight }}
        />
      ) : null}
      {edge.drag && edge.drag.count < 0 ? (
        <div className="muharrir-db-ghost" data-remove="" aria-hidden="true" />
      ) : null}
    </>
  );
}

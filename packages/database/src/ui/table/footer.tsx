import { Menu } from "@muharrir/react";
import { Fragment, useEffect, useState } from "react";
import { aggregate, aggregatesFor } from "../../aggregate.ts";
import type { AggregateFn, Field, FieldId, Row } from "../../model.ts";
import { formatAggregate } from "../../view/summary.ts";
import { useDatabaseUI } from "../context.tsx";
import { useCoarsePointer } from "../hooks.ts";
import { type Column, gridSizes, templateOf, totalWidth } from "./layout.ts";

/** How much of a sum's cell must show for the sum to be readable. */
const SEEN = 0.6;

/** Props of {@link TableFooter}. */
export interface TableFooterProps {
  readonly columns: readonly Column[];
  readonly rows: readonly Row[];
  readonly summary: Readonly<Record<FieldId, AggregateFn>>;
  /** More rows exist than are loaded: summaries cover only the loaded ones (said in the tooltip). */
  readonly partial: boolean;
  /** Choose the summary of a column (the table view opens the {@link SummaryMenu}). */
  readonly onOpen: (menu: { field: FieldId; anchor: HTMLElement }) => void;
  readonly rowIndex: number;
}

/** The summary row (count, sum, average, … per column), computed over the loaded rows. Shown once a column has one. */
export function TableFooter({
  columns,
  rows,
  summary,
  partial,
  onOpen,
  rowIndex,
}: TableFooterProps): React.JSX.Element {
  const { t, ctx, can } = useDatabaseUI();
  const agg = (fn: AggregateFn): string => t(`database.agg.${fn}` as "database.agg.count");
  const height = gridSizes(useCoarsePointer()).footer;
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  const away = useOutOfView(
    row,
    columns
      .map((c) => c.field.id)
      .filter((id) => summary[id])
      .join(),
  );
  return (
    <div
      ref={setRow}
      role="row"
      aria-rowindex={rowIndex}
      className="muharrir-db-row muharrir-db-row--foot"
      style={{
        gridTemplateColumns: templateOf(columns),
        inlineSize: totalWidth(columns),
        blockSize: height,
      }}
    >
      <div
        role="gridcell"
        className="muharrir-db-td muharrir-db-td--lead"
        data-frozen=""
        style={{ insetInlineStart: 0 }}
      />
      {columns.map((c, i) => {
        const fn = summary[c.field.id];
        const value = fn ? aggregate(fn, c.field, rows, ctx) : null;
        return (
          <div
            key={c.field.id}
            role="gridcell"
            className="muharrir-db-td muharrir-db-td--sum"
            {...(c.frozen ? { "data-frozen": "" } : {})}
            data-sum={fn ? "" : undefined}
            style={c.frozen ? { insetInlineStart: c.offset } : undefined}
          >
            <button
              type="button"
              tabIndex={-1}
              className="muharrir-db-sum"
              aria-haspopup="menu"
              aria-label={`${c.field.name}: ${t("database.summary.title")}`}
              title={partial && fn ? t("database.summary.loaded") : t("database.summary.title")}
              disabled={!can("editView")}
              onClick={(e) => onOpen({ field: c.field.id, anchor: e.currentTarget })}
              data-col={i}
            >
              {fn ? <Sum name={agg(fn)} value={formatAggregate(fn, c.field, value, ctx)} /> : null}
            </button>
          </div>
        );
      })}
      {away ? (
        // The cells hold the same sums for assistive technology.
        <div className="muharrir-db-sum-away" aria-hidden="true">
          <span>
            {" "}
            {columns.map((c) => {
              const fn = summary[c.field.id];
              if (!fn) return null;
              const value = formatAggregate(fn, c.field, aggregate(fn, c.field, rows, ctx), ctx);
              return (
                <Fragment key={c.field.id}>
                  <span>{c.field.name}</span> <Sum name={agg(fn)} value={value} />
                </Fragment>
              );
            })}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function Sum({
  name,
  value,
}: {
  readonly name: string;
  readonly value: string;
}): React.JSX.Element {
  return (
    <>
      <span className="muharrir-db-sum__label">{name}</span>{" "}
      <span className="muharrir-db-sum__value">{value}</span>
    </>
  );
}

/**
 * Is every sum of the row scrolled out of view? On a wide table the row would look like an empty one, so it says its
 * sums at the start instead. `sums` names the shown columns that have one (another set is watched anew: a column that
 * comes back has a new cell).
 */
function useOutOfView(row: HTMLElement | null, sums: string): boolean {
  const [away, setAway] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `sums` decides which cells there are to watch
  useEffect(() => {
    const view = row?.ownerDocument.defaultView;
    if (!row || !view || !("IntersectionObserver" in view)) return;
    const seen = new Map<Element, boolean>();
    const observer = new view.IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target, e.intersectionRatio >= SEEN);
        setAway(![...seen.values()].includes(true));
      },
      { root: row.closest(".muharrir-db-scroll"), threshold: SEEN },
    );
    for (const cell of row.querySelectorAll("[data-sum]")) observer.observe(cell);
    return () => observer.disconnect();
  }, [row, sums]);
  return away;
}

/** The menu that chooses a column's summary, from the column header or from the summary row. */
export function SummaryMenu({
  field,
  anchor,
  fn,
  onPick,
  onClose,
}: {
  readonly field: Field;
  readonly anchor: HTMLElement;
  readonly fn: AggregateFn | undefined;
  readonly onPick: (fn: AggregateFn | null) => void;
  readonly onClose: () => void;
}): React.JSX.Element {
  const { t, dir } = useDatabaseUI();
  return (
    <Menu
      open
      anchor={anchor}
      dir={dir}
      label={t("database.summary.title")}
      items={[
        { id: "none", label: t("database.summary.none"), checked: fn === undefined },
        ...aggregatesFor(field).map((id) => ({
          id,
          label: t(`database.agg.${id}` as "database.agg.count"),
          checked: fn === id,
        })),
      ]}
      onSelect={(id) => {
        onClose();
        onPick(id === "none" ? null : (id as AggregateFn)); // as-ok: the ids are the aggregates listed above
      }}
      onDismiss={onClose}
    />
  );
}

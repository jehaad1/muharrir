import { Icon } from "@muharrir/react";
import type { Field } from "../../model.ts";
import type { TableItem } from "../../view/model.ts";
import { useDatabaseUI } from "../context.tsx";
import { groupLabel } from "../group-label.ts";
import { type Column, totalWidth } from "./layout.ts";

/** Props of {@link GroupRow}. */
export interface GroupRowProps {
  readonly item: Extract<TableItem, { kind: "group" }>;
  readonly index: number;
  readonly top: number;
  readonly height: number;
  readonly columns: readonly Column[];
  readonly field: Field | undefined;
  readonly onToggle: (key: string) => void;
}

/** A group header line of the table: a collapse toggle with the group's label and row count. */
export function GroupRow({
  item,
  index,
  top,
  height,
  columns,
  field,
  onToggle,
}: GroupRowProps): React.JSX.Element {
  const { t, ctx } = useDatabaseUI();
  const label = groupLabel(field, item.key, t, ctx.titleOf);
  return (
    <div
      role="row"
      aria-rowindex={index + 2}
      className="muharrir-db-row muharrir-db-row--group"
      style={{ insetBlockStart: top, blockSize: height, inlineSize: totalWidth(columns) }}
    >
      <div role="gridcell" aria-colspan={columns.length + 1} className="muharrir-db-group">
        <button
          type="button"
          aria-expanded={!item.collapsed}
          aria-label={`${item.collapsed ? t("database.group.expand") : t("database.group.collapse")}: ${t("database.group.label", { name: label, count: item.count })}`}
          onClick={() => onToggle(item.key ?? "")}
        >
          <Icon
            name="chevron-down"
            className="muharrir-db-group__chev"
            data-open={item.collapsed ? undefined : ""}
          />
          <span className="muharrir-db-group__name">{label}</span>
          <span className="muharrir-db-group__count">{item.count}</span>
        </button>
      </div>
    </div>
  );
}

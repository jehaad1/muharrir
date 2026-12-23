import { IconButton } from "@muharrir/react";
import { useEffect, useMemo, useState } from "react";
import { operatorsFor } from "../../filter.ts";
import type {
  Field,
  FilterCondition,
  FilterGroup,
  FilterOp,
  RelativeRange,
  RowQuery,
} from "../../model.ts";
import { rowTitle } from "../../relations.ts";
import {
  addAt,
  defaultValue,
  editAt,
  emptyGroup,
  valueKind,
  withField,
  withOperator,
} from "../../view/filter-ui.ts";
import { newCondition } from "../../view/model.ts";
import { Choice } from "../choice.tsx";
import { useDatabaseUI } from "../context.tsx";
import { useRows, useSchemaState } from "../hooks.ts";
import { Panel } from "../panel.tsx";

/** Props of {@link FilterPopover}. */
export interface FilterPopoverProps {
  readonly anchor: HTMLElement | null;
  readonly filter: FilterGroup;
  readonly onChange: (next: FilterGroup) => void;
  readonly onClose: () => void;
}

/** The filter editor: AND / OR groups (nested once), a row per condition (field, operator, value). */
export function FilterPopover({
  anchor,
  filter,
  onChange,
  onClose,
}: FilterPopoverProps): React.JSX.Element {
  const { t, dir, fields } = useDatabaseUI();
  const first = fields[0];
  return (
    <Panel anchor={anchor} dir={dir} label={t("database.filter.title")} onDismiss={onClose}>
      <div className="muharrir-db-dialog muharrir-db-filters">
        <p className="muharrir-db-dialog__title">{t("database.filter.title")}</p>
        <GroupEditor group={filter} path={[]} root={filter} onChange={onChange} depth={0} />
        <div className="muharrir-db-dialog__actions">
          {first ? (
            <button
              type="button"
              className="muharrir-btn"
              onClick={() => onChange(addAt(filter, [], newCondition(first)))}
            >
              + {t("database.filter.add")}
            </button>
          ) : null}
          <button
            type="button"
            className="muharrir-btn"
            onClick={() => onChange(addAt(filter, [], emptyGroup()))}
          >
            + {t("database.filter.addGroup")}
          </button>
        </div>
      </div>
    </Panel>
  );
}

function GroupEditor({
  group,
  path,
  root,
  onChange,
  depth,
}: {
  group: FilterGroup;
  path: readonly number[];
  root: FilterGroup;
  onChange: (next: FilterGroup) => void;
  depth: number;
}): React.JSX.Element {
  const { t, fields } = useDatabaseUI();
  return (
    <div className="muharrir-db-group-editor" data-depth={depth}>
      {group.items.length > 0 ? (
        <Choice
          label={t("database.filter.title")}
          value={group.mode}
          options={[
            { id: "and", label: t("database.filter.matchAll") },
            { id: "or", label: t("database.filter.matchAny") },
          ]}
          onChange={(mode) => onChange(editAt(root, path, { ...group, mode }))}
        />
      ) : (
        depth === 0 && <p className="muharrir-db-muted">{t("database.filter.none")}</p>
      )}
      {group.items.map((item, i) => {
        const here = [...path, i];
        const key = `${here.join(".")}:${item.kind === "condition" ? item.field : "g"}`;
        return item.kind === "group" ? (
          <div key={key} className="muharrir-db-subgroup">
            <GroupEditor
              group={item}
              path={here}
              root={root}
              onChange={onChange}
              depth={depth + 1}
            />
            {depth < 1 && fields[0] ? (
              <button
                type="button"
                className="muharrir-btn"
                onClick={() => onChange(addAt(root, here, newCondition(fields[0] as Field)))}
              >
                + {t("database.filter.add")}
              </button>
            ) : null}
            <IconButton
              icon="trash"
              label={t("database.filter.remove")}
              onClick={() => onChange(editAt(root, here, null))}
            />
          </div>
        ) : (
          <ConditionRow
            key={key}
            cond={item}
            onChange={(c) => onChange(editAt(root, here, c))}
            onRemove={() => onChange(editAt(root, here, null))}
          />
        );
      })}
    </div>
  );
}

function ConditionRow({
  cond,
  onChange,
  onRemove,
}: {
  cond: FilterCondition;
  onChange: (c: FilterCondition) => void;
  onRemove: () => void;
}): React.JSX.Element {
  const { t, fields } = useDatabaseUI();
  const field = fields.find((f) => f.id === cond.field);
  const kind = field ? valueKind(field, cond.op) : "none";
  return (
    <div className="muharrir-db-condition">
      <Choice
        label={t("database.filter.field")}
        value={cond.field}
        options={fields.map((f) => ({ id: f.id, label: f.name }))}
        placeholder={cond.field}
        onChange={(id) => {
          const f = fields.find((x) => x.id === id);
          if (f) onChange(withField(f));
        }}
      />
      {field ? (
        <Choice<FilterOp>
          label={t("database.filter.operator")}
          value={cond.op}
          options={operatorsFor(field).map((op) => ({
            id: op,
            label: t(`database.op.${op}` as "database.op.is"),
          }))}
          onChange={(op) => onChange(withOperator(field, cond, op))}
        />
      ) : null}
      {field ? (
        <ValueEditor
          field={field}
          kind={kind}
          value={cond.value}
          onChange={(value) => onChange({ ...cond, value })}
        />
      ) : null}
      <IconButton icon="trash" label={t("database.filter.remove")} onClick={onRemove} />
    </div>
  );
}

function ValueEditor({
  field,
  kind,
  value,
  onChange,
}: {
  field: Field;
  kind: ReturnType<typeof valueKind>;
  value: unknown;
  onChange: (v: unknown) => void;
}): React.JSX.Element | null {
  const { t } = useDatabaseUI();
  const label = t("database.filter.value");
  switch (kind) {
    case "none":
      return null;
    case "number":
      return (
        <input
          className="muharrir-db-input"
          type="number"
          aria-label={label}
          value={typeof value === "number" || typeof value === "string" ? String(value) : ""}
          onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
        />
      );
    case "date":
      return (
        <input
          className="muharrir-db-input"
          type="date"
          aria-label={label}
          value={typeof value === "string" ? value.slice(0, 10) : ""}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "option":
    case "options": {
      if (field.type !== "select" && field.type !== "multiSelect") return null;
      const ids = Array.isArray(value)
        ? value.map(String)
        : typeof value === "string" && value !== ""
          ? [value]
          : [];
      return (
        <fieldset className="muharrir-db-chips-edit">
          <legend className="muharrir-sr-only">{label}</legend>
          {field.options.map((o) => (
            <label
              key={o.id}
              className="muharrir-db-chip"
              data-color={o.color}
              data-on={ids.includes(o.id) ? "" : undefined}
            >
              <input
                type="checkbox"
                checked={ids.includes(o.id)}
                onChange={(e) => {
                  const next = e.target.checked ? [...ids, o.id] : ids.filter((x) => x !== o.id);
                  onChange(kind === "option" ? (e.target.checked ? o.id : "") : next);
                }}
              />
              {o.label}
            </label>
          ))}
        </fieldset>
      );
    }
    case "rows":
      return field.type === "relation" ? (
        <RowsValueEditor field={field} value={value} onChange={onChange} label={label} />
      ) : null;
    case "relative": {
      const r = (
        typeof value === "object" && value !== null ? value : defaultValue("relative")
      ) as RelativeRange; // as-ok: relative editor value
      return (
        <span className="muharrir-db-relative">
          <Choice
            label={label}
            value={r.dir}
            options={[
              { id: "past", label: t("database.within.past") },
              { id: "next", label: t("database.within.next") },
            ]}
            onChange={(to) => onChange({ ...r, dir: to })}
          />
          <input
            className="muharrir-db-input"
            type="number"
            min={1}
            max={999}
            aria-label={label}
            value={r.n}
            onChange={(e) => onChange({ ...r, n: Math.max(1, Number(e.target.value) || 1) })}
          />
          <Choice<RelativeRange["unit"]>
            label={label}
            value={r.unit}
            options={(["day", "week", "month", "year"] as const).map((u) => ({
              id: u,
              label: t(`database.unit.${u}` as "database.unit.day", { count: r.n }),
            }))}
            onChange={(unit) => onChange({ ...r, unit })}
          />
        </span>
      );
    }
    default:
      return (
        <input
          className="muharrir-db-input"
          type="text"
          dir="auto"
          aria-label={label}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}

/** Pick the linked rows a relation filter looks for (a searchable list of the related database's rows). */
function RowsValueEditor({
  field,
  value,
  onChange,
  label,
}: {
  field: Extract<Field, { type: "relation" }>;
  value: unknown;
  onChange: (v: unknown) => void;
  label: string;
}): React.JSX.Element {
  const { t, adapter, ctx, titles } = useDatabaseUI();
  const [query, setQuery] = useState("");
  const target = useSchemaState(adapter, field.target);
  const rowQuery = useMemo<RowQuery>(
    () => ({ limit: 30, ...(query.trim() !== "" ? { search: query.trim() } : {}) }),
    [query],
  );
  const { page } = useRows(adapter, field.target, rowQuery);
  const ids = Array.isArray(value) ? value.map(String) : [];
  const options =
    typeof target === "object"
      ? (page?.rows ?? []).map((r) => ({ id: r.id, title: rowTitle(target, r, ctx) }))
      : [];
  const idsKey = ids.join("\u0000");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `idsKey` is `ids` by value
  useEffect(() => titles.request(field.target, ids), [titles, field.target, idsKey]);
  return (
    <fieldset className="muharrir-db-chips-edit">
      <legend className="muharrir-sr-only">{label}</legend>
      <input
        className="muharrir-db-input"
        type="text"
        aria-label={t("database.cell.findRow")}
        placeholder={t("database.cell.findRow")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {[...new Set([...ids, ...options.map((o) => o.id)])].map((id) => (
        <label
          key={id}
          className="muharrir-db-chip"
          data-color="gray"
          data-on={ids.includes(id) ? "" : undefined}
        >
          <input
            type="checkbox"
            checked={ids.includes(id)}
            onChange={(e) =>
              onChange(e.target.checked ? [...ids, id] : ids.filter((x) => x !== id))
            }
          />
          {options.find((o) => o.id === id)?.title ??
            ctx.titleOf?.(field.target, id) ??
            t("database.cell.linkedRow")}
        </label>
      ))}
    </fieldset>
  );
}

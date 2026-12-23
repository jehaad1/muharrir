import { useEffect, useState } from "react";
import { aggregatesFor } from "../aggregate.ts";
import type { Field } from "../model.ts";
import { ChoiceField } from "./choice.tsx";
import { useDatabaseUI } from "./context.tsx";
import { useSchemaState } from "./hooks.ts";

export type RelationDraft = Extract<Field, { type: "relation" }>;
type RollupDraft = Extract<Field, { type: "rollup" }>;

/** Target database + "several links" of a relation field. */
export function RelationFields({
  draft,
  onChange,
}: {
  readonly draft: RelationDraft;
  readonly onChange: (field: Field) => void;
}): React.JSX.Element {
  const { t, adapter } = useDatabaseUI();
  const [targets, setTargets] = useState<readonly { id: string; name: string }[] | null>(null);
  useEffect(() => {
    let live = true;
    void (adapter.databases?.() ?? Promise.resolve([])).then((list) => {
      if (live) setTargets(list);
    });
    return () => {
      live = false;
    };
  }, [adapter]);
  return (
    <>
      <ChoiceField
        label={t("database.field.target")}
        value={draft.target}
        options={(targets ?? []).map((d) => ({ id: d.id, label: d.name }))}
        placeholder={targets && targets.length === 0 ? t("database.field.noTargets") : "—"}
        disabled={targets !== null && targets.length === 0}
        onChange={(target) => onChange({ ...draft, target })}
      />
      <label className="muharrir-db-check-row">
        <input
          type="checkbox"
          checked={draft.multiple !== false}
          onChange={(e) => onChange({ ...draft, multiple: e.target.checked })}
        />{" "}
        {t("database.field.multiple")}
      </label>
      <label className="muharrir-db-check-row">
        <input
          type="checkbox"
          checked={draft.reverse !== undefined}
          disabled={draft.target === ""}
          onChange={(e) => {
            const { reverse: _r, reverseName: _n, ...rest } = draft;
            onChange(e.target.checked ? { ...rest, reverse: `rev-${draft.id}` } : rest);
          }}
        />{" "}
        {t("database.field.twoWay")}
      </label>
      {draft.reverse !== undefined ? (
        <label className="muharrir-db-field">
          <span>{t("database.field.twoWayName")}</span>
          <input
            className="muharrir-db-input"
            value={draft.reverseName ?? ""}
            placeholder={t("database.field.twoWayNameHint")}
            onChange={(e) => onChange({ ...draft, reverseName: e.target.value })}
          />
        </label>
      ) : null}
    </>
  );
}

/** Which relation, which property of the related database and which calculation a rollup shows. */
export function RollupFields({
  draft,
  onChange,
}: {
  readonly draft: RollupDraft;
  readonly onChange: (field: Field) => void;
}): React.JSX.Element {
  const { t, fields, adapter } = useDatabaseUI();
  const relations = fields.filter(
    (f): f is RelationDraft => f.type === "relation" && f.id !== draft.id,
  );
  const relation = relations.find((f) => f.id === draft.relation);
  const target = useSchemaState(adapter, relation?.target ?? "");
  const targetFields = typeof target === "object" ? target.fields : [];
  const chosen = targetFields.find((f) => f.id === draft.field);
  const functions = chosen ? aggregatesFor(chosen) : (["count"] as const);
  return (
    <>
      <ChoiceField
        label={t("database.field.relation")}
        value={draft.relation}
        options={relations.map((f) => ({ id: f.id, label: f.name }))}
        placeholder="—"
        onChange={(relation) => onChange({ ...draft, relation, field: "", fn: "count" })}
      />
      <ChoiceField
        label={t("database.field.rollupField")}
        value={draft.field}
        options={targetFields.map((f) => ({ id: f.id, label: f.name }))}
        placeholder="—"
        disabled={!relation}
        onChange={(field) => onChange({ ...draft, field, fn: "count" })}
      />
      <ChoiceField<RollupDraft["fn"]>
        label={t("database.field.rollupFn")}
        value={draft.fn}
        options={functions.map((fn) => ({
          id: fn,
          label: t(`database.agg.${fn}` as "database.agg.count"),
        }))}
        disabled={!chosen}
        onChange={(fn) => onChange({ ...draft, fn })}
      />
    </>
  );
}

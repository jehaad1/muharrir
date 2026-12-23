import { useMemo, useState } from "react";
import { previewConversion } from "../convert.ts";
import { validateFormula } from "../formula/index.ts";
import type { ColorToken, Field, FieldId, FieldType, SchemaOp, SelectOption } from "../model.ts";
import { colorForOption, nextOptionId } from "../view/input.ts";
import { Choice, ChoiceField } from "./choice.tsx";
import { useDatabaseUI } from "./context.tsx";
import { RelationFields, RollupFields } from "./field-editor-relations.tsx";
import { FormulaEditor } from "./formula-editor.tsx";
import { useRows } from "./hooks.ts";
import { Panel } from "./panel.tsx";

/** Types a person can pick for a field (metadata fields are created by their own menu entries). */
export const PICKABLE_TYPES: readonly FieldType[] = [
  "text",
  "number",
  "select",
  "multiSelect",
  "date",
  "checkbox",
  "url",
  "email",
  "phone",
  "person",
  "files",
  "rating",
  "formula",
  "relation",
  "rollup",
  "createdAt",
  "updatedAt",
  "createdBy",
  "updatedBy",
];
const COLORS: readonly ColorToken[] = [
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "red",
];

/** A default field of a type (used when the type changes in the editor). */
export function blankField(id: FieldId, name: string, type: FieldType, previous?: Field): Field {
  switch (type) {
    case "select":
    case "multiSelect":
      return {
        id,
        name,
        type,
        options:
          previous && (previous.type === "select" || previous.type === "multiSelect")
            ? previous.options
            : [],
      };
    case "number":
      return { id, name, type, format: "plain" };
    case "date":
      return { id, name, type };
    case "rating":
      return { id, name, type, max: 5 };
    case "formula":
      return { id, name, type, expression: "", resultType: "text" };
    case "relation":
      return { id, name, type, target: "", multiple: true };
    case "rollup":
      return { id, name, type, relation: "", field: "", fn: "count" };
    default:
      return { id, name, type } as Field; // as-ok: simple types carry no extra keys
  }
}

/** Props of {@link FieldEditorDialog}. */
export interface FieldEditorDialogProps {
  /** `"new"` creates a field. */
  readonly fieldId: FieldId;
  readonly mode: "edit" | "delete";
  readonly anchor: HTMLElement | null;
  readonly onClose: () => void;
}

/**
 * Create / edit / delete a field. Changing the type of a field that has values shows what would be lost and offers
 * "Convert" or "Clear values" before anything is written; the adapter applies the change atomically.
 */
export function FieldEditorDialog({
  fieldId,
  mode,
  anchor,
  onClose,
}: FieldEditorDialogProps): React.JSX.Element {
  const ui = useDatabaseUI();
  const { t, dir, fields, adapter, databaseId, ctx } = ui;
  const original = fields.find((f) => f.id === fieldId);
  const isNew = fieldId === "new";
  const [draft, setDraft] = useState<Field>(
    () => original ?? blankField(`f${Date.now().toString(36)}`, "", "text"),
  );
  const [pending, setPending] = useState<{ draft: Field } | null>(null);
  const { page } = useRows(adapter, databaseId, { limit: 1000 });
  const typeChanged = !!original && original.type !== draft.type;
  const preview = useMemo(
    () =>
      typeChanged && original && page ? previewConversion(page.rows, original, draft, ctx) : null,
    [typeChanged, original, draft, page, ctx],
  );
  const error =
    draft.type === "formula" ? validateFormula(draft.expression, fields, draft.id) : null;
  // A relation without a target and a rollup without its relation / property cannot be saved.
  const incomplete =
    (draft.type === "relation" && draft.target === "") ||
    (draft.type === "rollup" && (draft.relation === "" || draft.field === ""));
  const run = async (ops: readonly SchemaOp[]): Promise<void> => {
    await adapter.updateSchema(databaseId, ops);
    onClose();
  };

  if (mode === "delete" && original)
    return (
      <Panel anchor={anchor} dir={dir} label={t("database.field.delete")} onDismiss={onClose}>
        <div className="muharrir-db-dialog">
          <p>{t("database.field.deleteConfirm", { name: original.name })}</p>
          <div className="muharrir-db-dialog__actions">
            <button type="button" className="muharrir-btn" onClick={onClose}>
              {t("database.cancel")}
            </button>
            <button
              type="button"
              className="muharrir-btn"
              data-variant="primary"
              onClick={() => void run([{ op: "deleteField", id: original.id }])}
            >
              {t("database.field.delete")}
            </button>
          </div>
        </div>
      </Panel>
    );

  const save = (convert: "convert" | "clear" | undefined): void => {
    const ops: SchemaOp[] = [];
    if (isNew) ops.push({ op: "addField", field: draft });
    else {
      if (original && original.name !== draft.name)
        ops.push({ op: "renameField", id: draft.id, name: draft.name });
      ops.push({ op: "updateField", field: draft, ...(convert ? { convert } : {}) });
    }
    void run(ops);
  };
  const setOption = (i: number, patch: Partial<SelectOption>): void => {
    if (draft.type !== "select" && draft.type !== "multiSelect") return;
    setDraft({
      ...draft,
      options: draft.options.map((o, k) => (k === i ? { ...o, ...patch } : o)),
    });
  };

  if (pending && preview)
    return (
      <Panel
        anchor={anchor}
        dir={dir}
        label={t("database.field.convertTitle")}
        onDismiss={() => setPending(null)}
      >
        <div className="muharrir-db-dialog">
          <p className="muharrir-db-dialog__title">{t("database.field.convertTitle")}</p>
          <p>
            {t("database.field.convertBody", {
              converted: preview.converted,
              total: preview.total,
              lost: preview.lost,
            })}
          </p>
          {preview.examples.length > 0 ? (
            <p className="muharrir-db-muted">{preview.examples.join(" · ")}</p>
          ) : null}
          <div className="muharrir-db-dialog__actions">
            <button type="button" className="muharrir-btn" onClick={() => setPending(null)}>
              {t("database.cancel")}
            </button>
            <button type="button" className="muharrir-btn" onClick={() => save("clear")}>
              {t("database.field.clear")}
            </button>
            <button
              type="button"
              className="muharrir-btn"
              data-variant="primary"
              onClick={() => save("convert")}
            >
              {t("database.field.convert")}
            </button>
          </div>
        </div>
      </Panel>
    );

  return (
    <Panel anchor={anchor} dir={dir} label={t("database.field.edit")} onDismiss={onClose}>
      <form
        className="muharrir-db-dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (error || incomplete || draft.name.trim() === "") return;
          if (preview && preview.total > 0) setPending({ draft });
          else save(undefined);
        }}
      >
        <label className="muharrir-db-field">
          <span>{t("database.field.name")}</span>
          <input
            className="muharrir-db-input"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
        <ChoiceField<FieldType>
          label={t("database.field.type")}
          value={draft.type}
          options={PICKABLE_TYPES.map((ty) => ({
            id: ty,
            label: t(`database.field.type.${ty}` as "database.field.type.text"),
          }))}
          onChange={(ty) => setDraft(blankField(draft.id, draft.name, ty, draft))}
        />
        {draft.type === "select" || draft.type === "multiSelect" ? (
          <fieldset className="muharrir-db-field">
            <legend>{t("database.field.options")}</legend>
            {draft.options.map((o, i) => (
              <div key={o.id} className="muharrir-db-option-row">
                <Choice<ColorToken>
                  label={t("database.field.color")}
                  value={o.color}
                  swatch={o.color}
                  options={COLORS.map((c) => ({
                    id: c,
                    label: t(`database.color.${c}` as "database.color.gray"),
                  }))}
                  onChange={(color) => setOption(i, { color })}
                />
                <input
                  className="muharrir-db-input"
                  aria-label={t("database.field.optionName")}
                  value={o.label}
                  onChange={(e) => setOption(i, { label: e.target.value })}
                />
                <button
                  type="button"
                  className="muharrir-btn"
                  aria-label={t("database.field.removeOption")}
                  onClick={() =>
                    setDraft({ ...draft, options: draft.options.filter((_, k) => k !== i) })
                  }
                >
                  ×
                </button>
              </div>
            ))}
            <button
              type="button"
              className="muharrir-btn"
              onClick={() =>
                setDraft({
                  ...draft,
                  options: [
                    ...draft.options,
                    {
                      id: nextOptionId(draft.options),
                      label: "",
                      color: colorForOption(draft.options.length),
                    },
                  ],
                })
              }
            >
              + {t("database.field.addOption")}
            </button>
          </fieldset>
        ) : null}
        {draft.type === "number" ? (
          <div className="muharrir-db-field-row">
            <ChoiceField
              label={t("database.field.format")}
              value={draft.format ?? "plain"}
              options={(["plain", "currency", "percent", "scientific"] as const).map((f) => ({
                id: f,
                label: t(`database.field.format.${f}` as "database.field.format.plain"),
              }))}
              onChange={(format) => setDraft({ ...draft, format })}
            />
            <label className="muharrir-db-field">
              <span>{t("database.field.precision")}</span>
              <input
                className="muharrir-db-input"
                type="number"
                min={0}
                max={10}
                value={draft.precision ?? ""}
                onChange={(e) => {
                  const { precision: _p, ...rest } = draft;
                  setDraft(
                    e.target.value === ""
                      ? rest
                      : { ...rest, precision: Math.max(0, Math.min(10, Number(e.target.value))) },
                  );
                }}
              />
            </label>
            {draft.format === "currency" ? (
              <label className="muharrir-db-field">
                <span>{t("database.field.currency")}</span>
                <input
                  className="muharrir-db-input"
                  maxLength={3}
                  value={draft.currency ?? "USD"}
                  onChange={(e) =>
                    setDraft({ ...draft, currency: e.target.value.toUpperCase().slice(0, 3) })
                  }
                />
              </label>
            ) : null}
          </div>
        ) : null}
        {draft.type === "date" ? (
          <>
            <label className="muharrir-db-check-row">
              <input
                type="checkbox"
                checked={draft.includeTime === true}
                onChange={(e) => setDraft({ ...draft, includeTime: e.target.checked })}
              />{" "}
              {t("database.field.includeTime")}
            </label>
            <label className="muharrir-db-check-row">
              <input
                type="checkbox"
                checked={draft.range === true}
                onChange={(e) => setDraft({ ...draft, range: e.target.checked })}
              />{" "}
              {t("database.field.range")}
            </label>
          </>
        ) : null}
        {draft.type === "rating" ? (
          <label className="muharrir-db-field">
            <span>{t("database.field.max")}</span>
            <input
              className="muharrir-db-input"
              type="number"
              min={1}
              max={10}
              value={draft.max ?? 5}
              onChange={(e) =>
                setDraft({ ...draft, max: Math.max(1, Math.min(10, Number(e.target.value) || 5)) })
              }
            />
          </label>
        ) : null}
        {draft.type === "relation" ? <RelationFields draft={draft} onChange={setDraft} /> : null}
        {draft.type === "rollup" ? <RollupFields draft={draft} onChange={setDraft} /> : null}
        {draft.type === "formula" ? (
          <FormulaEditor draft={draft} onChange={setDraft} error={error?.message ?? null} />
        ) : null}
        <div className="muharrir-db-dialog__actions">
          <button type="button" className="muharrir-btn" onClick={onClose}>
            {t("database.cancel")}
          </button>
          <button
            type="submit"
            className="muharrir-btn"
            data-variant="primary"
            disabled={!!error || incomplete || draft.name.trim() === ""}
          >
            {t("database.field.save")}
          </button>
        </div>
      </form>
    </Panel>
  );
}

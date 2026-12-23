import { IconButton } from "@muharrir/react";
import type { Field, FieldId, GroupSpec, SortSpec, View } from "../../model.ts";
import { setSort, toggleVisible } from "../../view/model.ts";
import { Choice, ChoiceField } from "../choice.tsx";
import { useDatabaseUI } from "../context.tsx";
import { Panel } from "../panel.tsx";

interface Base {
  readonly anchor: HTMLElement | null;
  readonly onClose: () => void;
}

/** The sort editor: an ordered list of (field, direction) keys. */
export function SortPopover({
  anchor,
  onClose,
  sort,
  onChange,
}: Base & {
  sort: readonly SortSpec[];
  onChange: (next: readonly SortSpec[]) => void;
}): React.JSX.Element {
  const { t, dir, fields } = useDatabaseUI();
  const unused = fields.filter((f) => !sort.some((s) => s.field === f.id));
  return (
    <Panel anchor={anchor} dir={dir} label={t("database.sort.title")} onDismiss={onClose}>
      <div className="muharrir-db-dialog">
        <p className="muharrir-db-dialog__title">{t("database.sort.title")}</p>
        {sort.length === 0 ? <p className="muharrir-db-muted">{t("database.sort.none")}</p> : null}
        {sort.map((s, i) => (
          <div key={s.field} className="muharrir-db-condition">
            <Choice
              label={t("database.filter.field")}
              value={s.field}
              options={fields
                .filter((f) => f.id === s.field || unused.includes(f))
                .map((f) => ({ id: f.id, label: f.name }))}
              onChange={(id) => onChange(sort.map((x, k) => (k === i ? { ...x, field: id } : x)))}
            />
            <Choice
              label={t("database.sort.title")}
              value={s.dir}
              options={[
                { id: "asc", label: t("database.sort.asc") },
                { id: "desc", label: t("database.sort.desc") },
              ]}
              onChange={(id) => onChange(sort.map((x, k) => (k === i ? { ...x, dir: id } : x)))}
            />
            <IconButton
              icon="trash"
              label={t("database.sort.remove")}
              onClick={() => onChange(setSort(sort, s.field, null))}
            />
          </div>
        ))}
        {unused[0] ? (
          <button
            type="button"
            className="muharrir-btn"
            onClick={() => onChange(setSort(sort, (unused[0] as Field).id, "asc"))}
          >
            + {t("database.sort.add")}
          </button>
        ) : null}
      </div>
    </Panel>
  );
}

const groupable = (type: string): boolean =>
  [
    "select",
    "multiSelect",
    "relation",
    "checkbox",
    "text",
    "number",
    "date",
    "person",
    "url",
    "email",
    "rating",
  ].includes(type);

/** The group editor: pick the field (and hide empty groups). */
export function GroupPopover({
  anchor,
  onClose,
  group,
  onChange,
}: Base & {
  group: GroupSpec | undefined;
  onChange: (next: GroupSpec | undefined) => void;
}): React.JSX.Element {
  const { t, dir, fields } = useDatabaseUI();
  return (
    <Panel anchor={anchor} dir={dir} label={t("database.group.title")} onDismiss={onClose}>
      <div className="muharrir-db-dialog">
        <ChoiceField
          label={t("database.group.title")}
          value={group?.field ?? ""}
          options={[
            { id: "", label: t("database.group.none") },
            ...fields.filter((f) => groupable(f.type)).map((f) => ({ id: f.id, label: f.name })),
          ]}
          onChange={(id) => onChange(id === "" ? undefined : { ...group, field: id })}
        />
        {group ? (
          <label className="muharrir-db-check-row">
            <input
              type="checkbox"
              checked={group.hideEmpty === true}
              onChange={(e) => onChange({ ...group, hideEmpty: e.target.checked })}
            />{" "}
            {t("database.group.hideEmpty")}
          </label>
        ) : null}
      </div>
    </Panel>
  );
}

/** Show / hide fields in this view and add a new field. */
export function FieldsPopover({
  anchor,
  onClose,
  view,
  onChange,
  onAdd,
}: Base & { view: View; onChange: (next: View) => void; onAdd: () => void }): React.JSX.Element {
  const { t, dir, fields, can } = useDatabaseUI();
  return (
    <Panel anchor={anchor} dir={dir} label={t("database.fields.title")} onDismiss={onClose}>
      <div className="muharrir-db-dialog">
        <p className="muharrir-db-dialog__title">{t("database.fields.title")}</p>
        <ul className="muharrir-db-fieldlist">
          {fields.map((f) => {
            const on = view.visibleFields.includes(f.id);
            return (
              <li key={f.id}>
                <label className="muharrir-db-check-row">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={on && view.visibleFields.length <= 1}
                    onChange={(e) =>
                      onChange(toggleVisible(view, fields, f.id as FieldId, e.target.checked))
                    }
                  />{" "}
                  {f.name}
                </label>
              </li>
            );
          })}
        </ul>
        {can("editSchema") ? (
          <button type="button" className="muharrir-btn" onClick={onAdd}>
            + {t("database.fields.add")}
          </button>
        ) : null}
      </div>
    </Panel>
  );
}
